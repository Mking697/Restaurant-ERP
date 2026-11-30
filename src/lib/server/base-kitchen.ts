import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { warehouses } from "../../db/schema/warehouses";
import { rawMaterials } from "../../db/schema/menu";
import {
  baseKitchenBomRecipes,
  baseKitchenMaterialRequests,
  baseKitchenMenuItems,
  baseKitchenSemiFgProductions,
  warehouseSemiFgStock,
} from "../../db/schema/base-kitchen";
import type { Executor } from "./auth";
import { assertBaseKitchenAccess, assertCentralStoreAccess, HttpError, type Identity } from "./permissions";
import { numeric, string } from "./http";
import { decimal, MAX_QUANTITY, quantity } from "./production-quantity";
import { allocateLocatedConsume, creditLocatedBatch } from "./stock-batches";
import { creditWarehouseStock, debitWarehouseStock } from "./warehouse-stock";

function identifier(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw new HttpError(400, `Invalid ${field}`);
  return value;
}

// ---------------------------------------------------------------------------
// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). See
// src/db/schema/base-kitchen.ts for the full design note and Owner
// decisions. This module is the server-side counterpart: Base Kitchen's
// own recipe/production/material-request lifecycle, kept deliberately
// separate from production.ts's branch-based Semi-FG system.
// ---------------------------------------------------------------------------

export async function getBaseKitchenWarehouse(tx: Executor) {
  const rows = await tx.select().from(warehouses).where(eq(warehouses.type, "BASE_KITCHEN")).limit(2);
  if (!rows.length) throw new HttpError(409, "No Base Kitchen warehouse is configured yet");
  if (rows.length > 1) throw new HttpError(409, "More than one Base Kitchen warehouse exists; Owner reconciliation required");
  return rows[0];
}

// --- Base Kitchen catalog (its own recipe/menu, independent of any branch) ---

export async function createBaseKitchenMenuItem(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const name = string(input.name, "name", 200);
  const outputUnit = string(input.outputUnit, "outputUnit", 30);
  if (!["kg", "g", "ltr", "ml", "pcs", "box", "pack"].includes(outputUnit)) throw new HttpError(400, "Invalid outputUnit");
  const [existing] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.name, name)).limit(1);
  if (existing) throw new HttpError(409, "A Base Kitchen item with this name already exists");
  const id = randomUUID();
  await tx.insert(baseKitchenMenuItems).values({ id, name, outputUnit });
  const [row] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, id));
  return row;
}

export async function saveBaseKitchenRecipe(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const baseKitchenMenuItemId = string(input.baseKitchenMenuItemId, "baseKitchenMenuItemId");
  const [item] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, baseKitchenMenuItemId)).limit(1);
  if (!item) throw new HttpError(404, "Base Kitchen item not found");
  const rawLines = input.lines;
  if (!Array.isArray(rawLines) || !rawLines.length || rawLines.length > 50) throw new HttpError(400, "lines must be a non-empty array (max 50)");
  const seen = new Set<string>();
  const parsed = rawLines.map((line) => {
    if (typeof line !== "object" || line === null) throw new HttpError(400, "Invalid recipe line");
    const row = line as Record<string, unknown>;
    const rawMaterialId = string(row.rawMaterialId, "rawMaterialId");
    const qtyPerUnit = numeric(row.qtyPerUnit, "qtyPerUnit");
    if (!(Number(qtyPerUnit) > 0)) throw new HttpError(400, "qtyPerUnit must be positive");
    if (seen.has(rawMaterialId)) throw new HttpError(400, "Duplicate rawMaterialId in recipe lines");
    seen.add(rawMaterialId);
    return { rawMaterialId, qtyPerUnit };
  });
  const materialRows = await tx.select({ id: rawMaterials.id }).from(rawMaterials);
  const validIds = new Set(materialRows.map((r) => r.id));
  for (const line of parsed) if (!validIds.has(line.rawMaterialId)) throw new HttpError(400, `Raw material ${line.rawMaterialId} not found`);
  // Replace-whole-recipe semantics, same convention as the branch bom.ts save.
  await tx.delete(baseKitchenBomRecipes).where(eq(baseKitchenBomRecipes.baseKitchenMenuItemId, baseKitchenMenuItemId));
  for (const line of parsed) {
    await tx.insert(baseKitchenBomRecipes).values({ id: randomUUID(), baseKitchenMenuItemId, rawMaterialId: line.rawMaterialId, qtyPerUnit: line.qtyPerUnit });
  }
  return tx.select().from(baseKitchenBomRecipes).where(eq(baseKitchenBomRecipes.baseKitchenMenuItemId, baseKitchenMenuItemId));
}

// --- Base Kitchen production: consumes ITS OWN raw stock, credits ITS OWN Semi-FG balance ---

export interface BaseKitchenProductionSnapshot {
  name: string;
  unit: string;
  quantity: string;
  recipe: { rawMaterialId: string; qtyPerUnit: string; name: string; unit: string }[];
  inputsConsumed: { rawMaterialId: string; qtyDeducted: string }[];
}

export async function produceBaseKitchenSemiFg(tx: Executor, actorId: string, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const warehouse = await getBaseKitchenWarehouse(tx);
  const baseKitchenMenuItemId = string(input.baseKitchenMenuItemId, "baseKitchenMenuItemId");
  const outputQty = numeric(input.quantity, "quantity");
  if (!(Number(outputQty) > 0)) throw new HttpError(400, "quantity must be positive");
  const idempotencyKey = identifier(input.idempotencyKey, "idempotencyKey", 128);

  const [existing] = await tx.select().from(baseKitchenSemiFgProductions).where(and(eq(baseKitchenSemiFgProductions.warehouseId, warehouse.id), eq(baseKitchenSemiFgProductions.idempotencyKey, idempotencyKey))).limit(1);
  if (existing) {
    if (existing.baseKitchenMenuItemId !== baseKitchenMenuItemId || quantity(existing.quantity) !== quantity(outputQty)) throw new HttpError(409, "Idempotency key already used with different production input");
    return { production: existing, replayed: true };
  }

  const [item] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, baseKitchenMenuItemId)).limit(1);
  if (!item || !item.isActive) throw new HttpError(404, "Base Kitchen item not found or inactive");
  const recipe = await tx.select().from(baseKitchenBomRecipes).where(eq(baseKitchenBomRecipes.baseKitchenMenuItemId, baseKitchenMenuItemId));
  if (!recipe.length) throw new HttpError(409, "No recipe configured for this Base Kitchen item");

  const outputScaled = quantity(outputQty);
  const materialIds = recipe.map((r) => r.rawMaterialId);
  const materialCatalog = materialIds.length ? await tx.select().from(rawMaterials).where(inArray(rawMaterials.id, materialIds)) : [];
  const materialById = new Map(materialCatalog.map((m) => [m.id, m]));

  const requiredByMaterial = new Map<string, bigint>();
  for (const line of recipe) {
    const amountExact = quantity(line.qtyPerUnit) * outputScaled; // scaled by 1000*1000
    const current = requiredByMaterial.get(line.rawMaterialId) ?? 0n;
    requiredByMaterial.set(line.rawMaterialId, current + amountExact);
  }
  // Round UP once per material (never round production output), same
  // convention as directRequirements (production-quantity.ts).
  for (const [id, scaled] of requiredByMaterial) {
    const rounded = (scaled + 999n) / 1000n;
    if (rounded > MAX_QUANTITY) throw new HttpError(409, "Required raw quantity exceeds capacity");
    requiredByMaterial.set(id, rounded);
  }

  const inputsConsumed: { rawMaterialId: string; qtyDeducted: string }[] = [];
  for (const [rawMaterialId, requiredAmount] of requiredByMaterial) {
    const amountStr = decimal(requiredAmount);
    // Base Kitchen's own raw-stock HARD BLOCK: FEFO-allocate against real
    // lots first (allowExpired: false), same discipline as every other
    // real RAW consumption in this project (production.ts, stock-transfers
    // dispatch). Then debit the flat warehouseStock balance.
    await allocateLocatedConsume(tx, { warehouseId: warehouse.id }, rawMaterialId, amountStr, { allowExpired: false, actorId, sourceType: "BASE_KITCHEN_PRODUCTION", sourceId: idempotencyKey });
    await debitWarehouseStock(tx, warehouse.id, rawMaterialId, amountStr);
    inputsConsumed.push({ rawMaterialId, qtyDeducted: amountStr });
  }

  // Credit Base Kitchen's own flat Semi-FG balance.
  const [existingStockRow] = await tx.select().from(warehouseSemiFgStock).where(and(eq(warehouseSemiFgStock.warehouseId, warehouse.id), eq(warehouseSemiFgStock.baseKitchenMenuItemId, baseKitchenMenuItemId))).limit(2).for("update");
  if (existingStockRow) {
    const newQty = quantity(existingStockRow.qtyOnHand, true) + quantity(outputQty, true);
    if (newQty > MAX_QUANTITY) throw new HttpError(409, "Base Kitchen Semi-FG stock capacity exceeded");
    await tx.update(warehouseSemiFgStock).set({ qtyOnHand: decimal(newQty), updatedAt: new Date() }).where(eq(warehouseSemiFgStock.id, existingStockRow.id));
  } else {
    await tx.insert(warehouseSemiFgStock).values({ id: randomUUID(), warehouseId: warehouse.id, baseKitchenMenuItemId, qtyOnHand: outputQty });
  }

  const snapshot: BaseKitchenProductionSnapshot = {
    name: item.name, unit: item.outputUnit, quantity: outputQty,
    recipe: recipe.map((r) => ({ rawMaterialId: r.rawMaterialId, qtyPerUnit: r.qtyPerUnit, name: materialById.get(r.rawMaterialId)?.name ?? r.rawMaterialId, unit: materialById.get(r.rawMaterialId)?.unit ?? "" })),
    inputsConsumed,
  };
  const [production] = await tx.insert(baseKitchenSemiFgProductions).values({ id: randomUUID(), warehouseId: warehouse.id, baseKitchenMenuItemId, quantity: outputQty, idempotencyKey, snapshot, producedById: actorId }).returning();
  return { production, replayed: false };
}

// --- Base Kitchen -> Central Warehouse raw-material request (mirrors ad-hoc-dispatch.ts, reversed roles) ---

export async function proposeBaseKitchenMaterialRequest(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const rawMaterialId = string(input.rawMaterialId, "rawMaterialId");
  const qty = numeric(input.qty, "qty");
  if (!(Number(qty) > 0)) throw new HttpError(400, "qty must be positive");
  const reasonNote = input.reasonNote === undefined ? "" : string(input.reasonNote, "reasonNote", 500);
  if (!(await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, rawMaterialId)).limit(1)).length) throw new HttpError(400, "Raw material not found");
  const id = randomUUID();
  await tx.insert(baseKitchenMaterialRequests).values({ id, rawMaterialId, qty, reasonNote, requestedById: actor.id });
  const [row] = await tx.select().from(baseKitchenMaterialRequests).where(eq(baseKitchenMaterialRequests.id, id));
  return row;
}

export async function decideBaseKitchenMaterialRequest(tx: Executor, actor: Identity, id: string, decision: "APPROVE" | "REJECT", decisionNote: string) {
  // The approver here is Central Warehouse's own authority, not Base
  // Kitchen's — same direction as a branch's ad-hoc-dispatch approval
  // being decided by that branch's own manager, mirrored.
  assertCentralStoreAccess(actor);
  const [request] = await tx.select().from(baseKitchenMaterialRequests).where(eq(baseKitchenMaterialRequests.id, id)).limit(1);
  if (!request) throw new HttpError(404, "Request not found");
  if (request.status !== "PENDING_APPROVAL") throw new HttpError(409, "Request already decided");
  const status = decision === "APPROVE" ? "APPROVED" : "REJECTED";
  await tx.update(baseKitchenMaterialRequests).set({ status, decidedById: actor.id, decidedAt: new Date(), decisionNote }).where(eq(baseKitchenMaterialRequests.id, id));
  const [updated] = await tx.select().from(baseKitchenMaterialRequests).where(eq(baseKitchenMaterialRequests.id, id));
  return updated;
}

// Called by the real CENTRAL -> BASE_KITCHEN dispatch (stock-transfers.ts)
// before it is allowed to proceed — consumes the request exactly once.
export async function assertBaseKitchenMaterialRequestFulfillable(tx: Executor, requestId: string, rawMaterialId: string, qty: string) {
  const [request] = await tx.select().from(baseKitchenMaterialRequests).where(eq(baseKitchenMaterialRequests.id, requestId)).limit(1);
  if (!request) throw new HttpError(400, "Base Kitchen material request not found");
  if (request.status !== "APPROVED") throw new HttpError(409, "Base Kitchen material request is not approved");
  if (request.rawMaterialId !== rawMaterialId) throw new HttpError(400, "Dispatch material does not match the approved request");
  if (quantity(qty, true) > quantity(request.qty, true)) throw new HttpError(400, "Dispatch quantity exceeds the approved request quantity");
  await tx.update(baseKitchenMaterialRequests).set({ status: "CONSUMED" }).where(eq(baseKitchenMaterialRequests.id, requestId));
}

// CENTRAL -> BASE_KITCHEN fulfillment of an already-APPROVED request. Both
// are internal non-branch supply points with no physical-transit
// discrepancy step to confirm (unlike a CENTRAL -> BRANCH two-step
// dispatch/receive), so this is one atomic debit-then-credit — same FEFO
// hard-block (allowExpired: false) and original-lot-identity preservation
// discipline as every other real warehouse movement in this project.
export async function fulfillBaseKitchenMaterialRequest(tx: Executor, actor: Identity, requestId: string, fromWarehouseId: string) {
  assertCentralStoreAccess(actor);
  const [request] = await tx.select().from(baseKitchenMaterialRequests).where(eq(baseKitchenMaterialRequests.id, requestId)).limit(1);
  if (!request) throw new HttpError(404, "Request not found");
  if (request.status !== "APPROVED") throw new HttpError(409, "Request is not approved");
  const [from] = await tx.select().from(warehouses).where(eq(warehouses.id, fromWarehouseId)).limit(1);
  if (!from || from.type !== "CENTRAL") throw new HttpError(400, "fromWarehouseId must be a CENTRAL warehouse");
  const baseKitchen = await getBaseKitchenWarehouse(tx);

  const allocations = await allocateLocatedConsume(tx, { warehouseId: fromWarehouseId }, request.rawMaterialId, request.qty, { allowExpired: false, actorId: actor.id, sourceType: "BASE_KITCHEN_FULFILL", sourceId: requestId });
  await debitWarehouseStock(tx, fromWarehouseId, request.rawMaterialId, request.qty);
  for (const allocation of allocations) {
    await creditLocatedBatch(tx, { warehouseId: baseKitchen.id }, request.rawMaterialId, allocation.qty, { batchNo: allocation.batchNo, expiryDate: allocation.expiryDate, expiryStatus: allocation.expiryStatus, evidence: "" }, { actorId: actor.id, sourceType: "BASE_KITCHEN_FULFILL", sourceId: requestId }, { originBatchId: allocation.originBatchId, unitCostTsh: allocation.unitCostTsh });
  }
  await creditWarehouseStock(tx, baseKitchen.id, request.rawMaterialId, request.qty);

  await assertBaseKitchenMaterialRequestFulfillable(tx, requestId, request.rawMaterialId, request.qty);
  const [updated] = await tx.select().from(baseKitchenMaterialRequests).where(eq(baseKitchenMaterialRequests.id, requestId));
  return updated;
}
