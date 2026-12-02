import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { warehouses, stockTransfers } from "../../db/schema/warehouses";
import { rawMaterials } from "../../db/schema/menu";
import { branches } from "../../db/schema/platform";
import { indents, indentLines } from "../../db/schema/purchase";
import { internalRequisitions, internalRequisitionLines } from "../../db/schema/requisitions";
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
import { allocateLocatedConsume, creditLocatedBatch, type BatchAllocation } from "./stock-batches";
import { creditPreparedBatch } from "./prepared-batches";
import { creditWarehouseStock, debitWarehouseStock } from "./warehouse-stock";
import { warehouseStock } from "../../db/schema/warehouse-stock";
import { stockBatches } from "../../db/schema/inventory";
import { businessDateString } from "./business-calendar";
import { planBaseKitchenProduction } from "./base-kitchen-planning";
import { calendarDate, fields, text } from "./batch-policy";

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

async function loadProductionPlan(tx: Executor, warehouseId: string, baseKitchenMenuItemId: string, outputQty: string) {
  const [item] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, baseKitchenMenuItemId)).limit(1);
  if (!item || !item.isActive) throw new HttpError(404, "Base Kitchen item not found or inactive");
  const recipe = await tx.select().from(baseKitchenBomRecipes).where(eq(baseKitchenBomRecipes.baseKitchenMenuItemId, baseKitchenMenuItemId));
  const materialIds = [...new Set(recipe.map(row => row.rawMaterialId))];
  const materialCatalog = materialIds.length ? await tx.select().from(rawMaterials).where(inArray(rawMaterials.id, materialIds)) : [];
  const materialById = new Map(materialCatalog.map(row => [row.id, row]));
  const lines = recipe.map(row => {
    const material = materialById.get(row.rawMaterialId);
    if (!material) throw new HttpError(409, "Recipe raw material not found");
    return { ...row, name: material.name, unit: material.unit, sourceWarehouseType: material.sourceWarehouseType };
  });
  const balances = materialIds.length ? await tx.select().from(warehouseStock).where(and(eq(warehouseStock.warehouseId, warehouseId), inArray(warehouseStock.rawMaterialId, materialIds))) : [];
  const lots = materialIds.length ? await tx.select().from(stockBatches).where(and(eq(stockBatches.warehouseId, warehouseId), inArray(stockBatches.rawMaterialId, materialIds))) : [];
  const plan = planBaseKitchenProduction(outputQty, lines, balances, lots, businessDateString());
  return { item, lines, plan };
}

export async function previewBaseKitchenProduction(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const baseKitchenMenuItemId = string(input.baseKitchenMenuItemId, "baseKitchenMenuItemId");
  const outputQty = decimal(quantity(numeric(input.quantity, "quantity")));
  const warehouse = await getBaseKitchenWarehouse(tx);
  const { plan } = await loadProductionPlan(tx, warehouse.id, baseKitchenMenuItemId, outputQty);
  return { warehouseId: warehouse.id, baseKitchenMenuItemId, ...plan };
}

// --- Base Kitchen production: consumes ITS OWN raw stock, credits ITS OWN Semi-FG balance ---

export interface BaseKitchenProductionSnapshot {
  name: string;
  unit: string;
  quantity: string;
  recipe: { rawMaterialId: string; qtyPerUnit: string; name: string; unit: string }[];
  request?: { baseKitchenMenuItemId: string; quantity: string; batchNo: string; expiryDate: string; idempotencyKey: string };
  inputsConsumed: { rawMaterialId: string; qtyDeducted: string; allocations?: BatchAllocation[] }[];
}

function normalizedProductionRequest(input: Record<string, unknown>) {
  fields(input, ["baseKitchenMenuItemId", "quantity", "batchNo", "expiryDate", "idempotencyKey"]);
  const batchNo = text(input.batchNo, "batchNo", 200);
  if (/[\x00-\x1f\x7f]/.test(batchNo)) throw new HttpError(400, "Invalid batchNo");
  const expiryDate = calendarDate(input.expiryDate);
  if (!expiryDate) throw new HttpError(400, "A real output expiryDate is required");
  return { baseKitchenMenuItemId: string(input.baseKitchenMenuItemId, "baseKitchenMenuItemId"),
    quantity: decimal(quantity(numeric(input.quantity, "quantity"))), batchNo, expiryDate,
    idempotencyKey: identifier(input.idempotencyKey, "idempotencyKey", 128) };
}

export async function produceBaseKitchenSemiFg(tx: Executor, actorId: string, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const warehouse = await getBaseKitchenWarehouse(tx);
  const baseKitchenMenuItemId = string(input.baseKitchenMenuItemId, "baseKitchenMenuItemId");
  const outputQty = decimal(quantity(numeric(input.quantity, "quantity")));
  const idempotencyKey = identifier(input.idempotencyKey, "idempotencyKey", 128);

  const [existing] = await tx.select().from(baseKitchenSemiFgProductions).where(and(eq(baseKitchenSemiFgProductions.warehouseId, warehouse.id), eq(baseKitchenSemiFgProductions.idempotencyKey, idempotencyKey))).limit(1);
  if (existing) {
    const savedRequest = (existing.snapshot as BaseKitchenProductionSnapshot | null)?.request;
    if (savedRequest !== undefined) {
      // JSONB does not preserve object key order. Compare the complete canonical
      // object, not JSON.stringify order, and do not consult today's recipe/expiry.
      const request = normalizedProductionRequest(input);
      if (!savedRequest || Object.keys(savedRequest).length !== Object.keys(request).length ||
        Object.entries(request).some(([key, value]) => savedRequest[key as keyof typeof request] !== value)) {
        throw new HttpError(409, "Idempotency key already used with different production input");
      }
    } else if (existing.baseKitchenMenuItemId !== baseKitchenMenuItemId || quantity(existing.quantity) !== quantity(outputQty)) {
      // Historical rows predate output lots: preserve their original replay
      // identity, without inventing a batch or rechecking mutable recipe state.
      throw new HttpError(409, "Idempotency key already used with different production input");
    }
    return { production: existing, replayed: true };
  }

  const request = normalizedProductionRequest(input);
  const { batchNo, expiryDate } = request;
  if (expiryDate < businessDateString()) throw new HttpError(400, "A real, non-expired output expiryDate is required");

  const { item, lines: recipe, plan } = await loadProductionPlan(tx, warehouse.id, baseKitchenMenuItemId, outputQty);
  if (!plan.canProduce) throw new HttpError(409, "Insufficient usable RAW stock; review production shortages");
  // Validate the full output capacity before any raw-lot allocation.
  const existingStocks = await tx.select().from(warehouseSemiFgStock).where(and(eq(warehouseSemiFgStock.warehouseId, warehouse.id), eq(warehouseSemiFgStock.baseKitchenMenuItemId, baseKitchenMenuItemId))).limit(2).for("update");
  if (existingStocks.length > 1) throw new HttpError(409, "Duplicate Base Kitchen Semi-FG balances; Owner reconciliation required");
  const existingStockRow = existingStocks[0];
  const newQty = quantity(existingStockRow?.qtyOnHand ?? "0", true) + quantity(outputQty);
  if (newQty > MAX_QUANTITY) throw new HttpError(409, "Base Kitchen Semi-FG stock capacity exceeded");
  const inputsConsumed: { rawMaterialId: string; qtyDeducted: string; allocations: BatchAllocation[] }[] = [];
  for (const material of plan.materials) {
    const { rawMaterialId, requiredQty: amountStr } = material;
    // Base Kitchen's own raw-stock HARD BLOCK: FEFO-allocate against real
    // lots first (allowExpired: false), same discipline as every other
    // real RAW consumption in this project (production.ts, stock-transfers
    // dispatch). Then debit the flat warehouseStock balance.
    const allocations = await allocateLocatedConsume(tx, { warehouseId: warehouse.id }, rawMaterialId, amountStr, { allowExpired: false, actorId, sourceType: "BASE_KITCHEN_PRODUCTION", sourceId: idempotencyKey });
    await debitWarehouseStock(tx, warehouse.id, rawMaterialId, amountStr);
    inputsConsumed.push({ rawMaterialId, qtyDeducted: amountStr, allocations });
  }

  // Credit Base Kitchen's own flat Semi-FG balance.
  if (existingStockRow) {
    await tx.update(warehouseSemiFgStock).set({ qtyOnHand: decimal(newQty), updatedAt: new Date() }).where(eq(warehouseSemiFgStock.id, existingStockRow.id));
  } else {
    await tx.insert(warehouseSemiFgStock).values({ id: randomUUID(), warehouseId: warehouse.id, baseKitchenMenuItemId, qtyOnHand: outputQty });
  }

  const snapshot: BaseKitchenProductionSnapshot = {
    name: item.name, unit: item.outputUnit, quantity: outputQty,
    recipe: recipe.map((r) => ({ rawMaterialId: r.rawMaterialId, qtyPerUnit: r.qtyPerUnit, name: r.name, unit: r.unit })),
    request,
    inputsConsumed,
  };
  const [production] = await tx.insert(baseKitchenSemiFgProductions).values({ id: randomUUID(), warehouseId: warehouse.id, baseKitchenMenuItemId, quantity: outputQty, idempotencyKey, snapshot, producedById: actorId }).returning();
  await creditPreparedBatch(tx, { warehouseId: warehouse.id, baseKitchenMenuItemId }, outputQty,
    { batchNo, expiryDate, productionId: production.id },
    { actorId, sourceType: "BASE_KITCHEN_PRODUCTION", sourceId: production.id });
  return { production, replayed: false };
}

// --- Base Kitchen -> Central Warehouse raw-material request (mirrors ad-hoc-dispatch.ts, reversed roles) ---

export async function proposeBaseKitchenMaterialRequest(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const rawMaterialId = string(input.rawMaterialId, "rawMaterialId");
  const qty = numeric(input.qty, "qty");
  if (!(Number(qty) > 0)) throw new HttpError(400, "qty must be positive");
  const reasonNote = input.reasonNote === undefined ? "" : string(input.reasonNote, "reasonNote", 500);
  const [material] = await tx.select({ id: rawMaterials.id, sourceWarehouseType: rawMaterials.sourceWarehouseType }).from(rawMaterials).where(eq(rawMaterials.id, rawMaterialId)).limit(1);
  if (!material) throw new HttpError(400, "Raw material not found");
  if (material.sourceWarehouseType !== "CENTRAL") throw new HttpError(400, "Only CENTRAL-sourced RAW can be requested from Central");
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

// --- Pending requirements: branch Indents + internal Requisitions that are
// still waiting on a real dispatch, filtered by the raw material's own
// declared supply point. Generic over warehouse type (reused for both
// CENTRAL and BASE_KITCHEN) — read-only, no linkage/consumption here; the
// REAL dispatch (POST /api/stock-transfers) still does its own full
// assertIndentLineFulfillable/assertRequisitionLineFulfillable check,
// this is purely "what does Base Kitchen still owe, surfaced in one list"
// so the Base Kitchen Manager doesn't have to dig through Purchase & GRN's
// Indents tab or a branch-scoped requisitions screen to find it.

export interface PendingRequirement {
  kind: "INDENT" | "REQUISITION";
  lineId: string;
  branchId: string;
  branchName: string;
  rawMaterialId: string;
  materialName: string;
  unit: string;
  qtyRequested: string;
  qtyIssued: string;
  qtyRemaining: string;
  raisedAt: string;
}

export async function listPendingRawMaterialRequirements(tx: Executor, warehouseType: "CENTRAL" | "BASE_KITCHEN"): Promise<PendingRequirement[]> {
  const indentRows = await tx.select({ lineId: indentLines.id, branchId: indents.branchId, branchName: branches.name, rawMaterialId: indentLines.rawMaterialId, materialName: rawMaterials.name, unit: rawMaterials.unit, qty: indentLines.qty, raisedAt: indents.createdAt })
    .from(indentLines)
    .innerJoin(indents, eq(indents.id, indentLines.indentId))
    .innerJoin(rawMaterials, eq(rawMaterials.id, indentLines.rawMaterialId))
    .innerJoin(branches, eq(branches.id, indents.branchId))
    .where(and(eq(indents.status, "APPROVED"), eq(rawMaterials.sourceWarehouseType, warehouseType)))
    .orderBy(desc(indents.createdAt)).limit(300);
  const requisitionRows = await tx.select({ lineId: internalRequisitionLines.id, branchId: internalRequisitions.branchId, branchName: branches.name, rawMaterialId: internalRequisitionLines.rawMaterialId, materialName: rawMaterials.name, unit: rawMaterials.unit, qty: internalRequisitionLines.qtyApproved, raisedAt: internalRequisitions.createdAt })
    .from(internalRequisitionLines)
    .innerJoin(internalRequisitions, eq(internalRequisitions.id, internalRequisitionLines.requisitionId))
    .innerJoin(rawMaterials, eq(rawMaterials.id, internalRequisitionLines.rawMaterialId))
    .innerJoin(branches, eq(branches.id, internalRequisitions.branchId))
    .where(and(eq(internalRequisitionLines.lineType, "RAW"), eq(internalRequisitionLines.status, "APPROVED"), eq(rawMaterials.sourceWarehouseType, warehouseType)))
    .orderBy(desc(internalRequisitions.createdAt)).limit(300);

  const lineIds = [...indentRows.map((r) => r.lineId), ...requisitionRows.map((r) => r.lineId)];
  const issuedByLine = new Map<string, bigint>();
  const dispatchedRows = lineIds.length
    ? await tx.select({ indentLineId: stockTransfers.indentLineId, requisitionLineId: stockTransfers.requisitionLineId, qtyDispatched: stockTransfers.qtyDispatched }).from(stockTransfers)
        .where(or(inArray(stockTransfers.indentLineId, lineIds), inArray(stockTransfers.requisitionLineId, lineIds)))
    : [];
  for (const row of dispatchedRows) {
    const lineId = row.indentLineId ?? row.requisitionLineId;
    if (!lineId) continue;
    issuedByLine.set(lineId, (issuedByLine.get(lineId) ?? 0n) + quantity(row.qtyDispatched, true));
  }

  const toRequirement = (kind: "INDENT" | "REQUISITION", row: { lineId: string; branchId: string; branchName: string; rawMaterialId: string | null; materialName: string; unit: string; qty: string | null; raisedAt: Date }): PendingRequirement | null => {
    if (!row.qty || !row.rawMaterialId) return null; // a RAW requisition line always has rawMaterialId per its DB check constraint; defensive only
    const requested = quantity(row.qty, true);
    const issued = issuedByLine.get(row.lineId) ?? 0n;
    const remaining = requested - issued;
    if (remaining <= 0n) return null; // fully dispatched already — not a pending requirement anymore
    return { kind, lineId: row.lineId, branchId: row.branchId, branchName: row.branchName, rawMaterialId: row.rawMaterialId, materialName: row.materialName, unit: row.unit, qtyRequested: decimal(requested), qtyIssued: decimal(issued), qtyRemaining: decimal(remaining), raisedAt: row.raisedAt.toISOString() };
  };
  const results: PendingRequirement[] = [];
  for (const row of indentRows) { const r = toRequirement("INDENT", row); if (r) results.push(r); }
  for (const row of requisitionRows) { const r = toRequirement("REQUISITION", row); if (r) results.push(r); }
  results.sort((a, b) => a.raisedAt < b.raisedAt ? 1 : -1);
  return results;
}
