import { auditLog } from "../../db/schema/whatsapp";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { preparedBatches, preparedBatchMovements } from "../../db/schema/prepared-batches";
import type { Executor } from "./auth";
import { assertAnyModule, assertBaseKitchenAccess, assertOwner, branchScope, HttpError, type Identity } from "./permissions";
import { semiFgStock } from "../../db/schema/production";
import { baseKitchenMenuItems, warehouseSemiFgStock } from "../../db/schema/base-kitchen";
import { menuItems } from "../../db/schema/menu";
import { warehouses } from "../../db/schema/warehouses";
import { decimal, quantity } from "./production-quantity";
import { calendarDate, fields, text } from "./batch-policy";
import { businessDateString } from "./business-calendar";
import { postStockMovement } from "./stock-ledger";

export type PreparedLocation =
  | { warehouseId: string; baseKitchenMenuItemId: string; branchId?: never; menuItemId?: never }
  | { branchId: string; menuItemId: string; warehouseId?: never; baseKitchenMenuItemId?: never };
export interface PreparedSource { actorId: string; sourceType: string; sourceId: string; evidence?: string }
export interface PreparedLot { batchNo: string; expiryDate: string | null; productionId?: string | null; originBatchId?: string | null }
export interface PreparedAllocation { batchId: string; batchNo: string; expiryDate: string | null; qty: string; productionId: string | null; originBatchId: string }

function condition(location: PreparedLocation) {
  const warehouse = !!location.warehouseId && !!location.baseKitchenMenuItemId && !location.branchId && !location.menuItemId;
  const branch = !!location.branchId && !!location.menuItemId && !location.warehouseId && !location.baseKitchenMenuItemId;
  if (!warehouse && !branch) throw new HttpError(400, "Supply warehouse/baseKitchenMenuItem XOR branch/menuItem");
  return warehouse
    ? and(eq(preparedBatches.warehouseId, location.warehouseId!), eq(preparedBatches.baseKitchenMenuItemId, location.baseKitchenMenuItemId!))
    : and(eq(preparedBatches.branchId, location.branchId!), eq(preparedBatches.menuItemId, location.menuItemId!));
}
function auditSource(source: PreparedSource) {
  text(source.actorId, "actorId"); text(source.sourceType, "sourceType"); text(source.sourceId, "sourceId");
}
// Shared by credit/consume/reconciliation; serializes even a location with no
// rows yet. Callers must use a transaction; callers own aggregate stock changes.
export async function lockPreparedLocation(tx: Executor, location: PreparedLocation) {
  condition(location);
  const key = JSON.stringify(location.warehouseId ? ["warehouse", location.warehouseId, location.baseKitchenMenuItemId] : ["branch", location.branchId, location.menuItemId]);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'prepared-stock:' + key}))`);
}
async function movement(tx: Executor, batchId: string, delta: bigint, source: PreparedSource) {
  await tx.insert(preparedBatchMovements).values({ id: randomUUID(), batchId, qtyDelta: delta < 0n ? `-${decimal(-delta)}` : decimal(delta), actorId: source.actorId, sourceType: source.sourceType, sourceId: source.sourceId, evidence: source.evidence ?? "" });
}
export async function creditPreparedBatch(tx: Executor, location: PreparedLocation, qty: string, lot: PreparedLot, source: PreparedSource) {
  condition(location); auditSource(source);
  const amount = quantity(qty), batchNo = text(lot.batchNo, "batchNo"), expiryDate = calendarDate(lot.expiryDate);
  if (!expiryDate && (source.sourceType !== "SEMI_FG_RECEIPT_LEGACY" || lot.productionId)) throw new HttpError(400, "A real prepared lot expiryDate is required; unknown legacy expiry must not be invented");
  await lockPreparedLocation(tx, location);
  const [row] = await tx.insert(preparedBatches).values({ id: randomUUID(), warehouseId: location.warehouseId ?? null, baseKitchenMenuItemId: location.baseKitchenMenuItemId ?? null, branchId: location.branchId ?? null, menuItemId: location.menuItemId ?? null, batchNo, expiryDate, productionId: lot.productionId ?? null, originBatchId: lot.originBatchId ?? null, qtyReceived: decimal(amount), qtyRemaining: decimal(amount) }).returning();
  await movement(tx, row.id, amount, source);
  return row;
}

export async function allocatePreparedConsume(tx: Executor, location: PreparedLocation, qty: string, source: PreparedSource): Promise<PreparedAllocation[]> {
  condition(location); auditSource(source);
  const amount = quantity(qty);
  await lockPreparedLocation(tx, location);
  const today = businessDateString();
  const rows = await tx.select().from(preparedBatches).where(and(condition(location), gt(preparedBatches.qtyRemaining, "0"))).orderBy(asc(preparedBatches.expiryDate), asc(preparedBatches.id)).for("update");
  const usable = rows.filter(row => row.expiryDate !== null && row.expiryDate >= today);
  const available = usable.reduce((sum, row) => sum + quantity(row.qtyRemaining, true), 0n);
  if (available < amount) throw new HttpError(409, `Insufficient unexpired verified prepared batch stock: available ${decimal(available)}, requested ${decimal(amount)}; unknown/unbatched stock requires Owner evidence reconciliation`);
  let remaining = amount;
  const allocations: PreparedAllocation[] = [];
  for (const row of usable) {
    if (!remaining) break;
    const balance = quantity(row.qtyRemaining, true), take = balance < remaining ? balance : remaining;
    const changed = await tx.update(preparedBatches).set({ qtyRemaining: decimal(balance - take) }).where(and(eq(preparedBatches.id, row.id), eq(preparedBatches.qtyRemaining, row.qtyRemaining))).returning({ id: preparedBatches.id });
    if (!changed.length) throw new HttpError(409, "Prepared batch stock changed; retry");
    await movement(tx, row.id, -take, source);
    allocations.push({ batchId: row.id, batchNo: row.batchNo, expiryDate: row.expiryDate, qty: decimal(take), productionId: row.productionId, originBatchId: row.originBatchId ?? row.id });
    remaining -= take;
  }
  return allocations;
}

function optionalId(input: Record<string, unknown>, key: string) {
  return input[key] === undefined || input[key] === null ? undefined : text(input[key], key);
}
async function readScope(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  const warehouseId = optionalId(input, "warehouseId"), requestedBranch = optionalId(input, "branchId");
  const baseKitchenMenuItemId = optionalId(input, "baseKitchenMenuItemId"), menuItemId = optionalId(input, "menuItemId");
  if (warehouseId && requestedBranch || warehouseId && menuItemId || !warehouseId && baseKitchenMenuItemId) throw new HttpError(400, "Supply warehouse/baseKitchenMenuItem XOR branch/menuItem");
  assertAnyModule(actor, ["MENU_BOM", "INVENTORY", "WAREHOUSE_TRANSFER"]);
  if (warehouseId) {
    assertBaseKitchenAccess(actor);
    const [warehouse] = await tx.select().from(warehouses).where(eq(warehouses.id, warehouseId));
    if (!warehouse || warehouse.type !== "BASE_KITCHEN") throw new HttpError(400, "Prepared stock requires the Base Kitchen warehouse");
    return { warehouseId, baseKitchenMenuItemId, branchId: undefined, menuItemId: undefined };
  }
  if (actor.role === "BASE_KITCHEN_MGR" || actor.role === "CENTRAL_STORE_MGR") throw new HttpError(403, "Branch prepared stock requires branch membership or Owner access");
  const branchId = branchScope(actor, requestedBranch);
  if (!branchId) throw new HttpError(400, "Select a branch or Base Kitchen warehouse");
  return { branchId, menuItemId, warehouseId: undefined, baseKitchenMenuItemId: undefined };
}

export async function reconcilePreparedBatches(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  assertOwner(actor);
  fields(input, ["warehouseId", "baseKitchenMenuItemId", "branchId", "menuItemId", "evidence", "lots"]);
  const scope = await readScope(tx, actor, input);
  let location: PreparedLocation;
  if (scope.warehouseId) {
    if (!scope.baseKitchenMenuItemId) throw new HttpError(400, "Select a Base Kitchen item");
    const [item] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, scope.baseKitchenMenuItemId));
    if (!item) throw new HttpError(400, "Base Kitchen item not found");
    location = { warehouseId: scope.warehouseId, baseKitchenMenuItemId: scope.baseKitchenMenuItemId };
  } else {
    if (!scope.menuItemId) throw new HttpError(400, "Select a branch prepared item");
    const [item] = await tx.select().from(menuItems).where(and(eq(menuItems.id, scope.menuItemId), eq(menuItems.branchId, scope.branchId!)));
    if (!item || !item.isSemiFg) throw new HttpError(400, "Prepared item not found in this branch");
    location = { branchId: scope.branchId!, menuItemId: scope.menuItemId };
  }
  const evidence = text(input.evidence, "evidence", 2000);
  if (evidence.length < 3) throw new HttpError(400, "Auditable evidence is required");
  if (!Array.isArray(input.lots) || !input.lots.length || input.lots.length > 100) throw new HttpError(400, "Supply 1-100 real lots");
  // Validate EVERY lot before any write, including date/reference/precision.
  const lots = input.lots.map(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Invalid lot");
    const lot = value as Record<string, unknown>;
    fields(lot, ["batchNo", "expiryDate", "qty"]);
    const batchNo = text(lot.batchNo, "batchNo"), expiryDate = calendarDate(lot.expiryDate), qty = decimal(quantity(lot.qty));
    if (!expiryDate) throw new HttpError(400, "Every prepared reconciliation lot needs a real expiryDate");
    return { batchNo, expiryDate, qty };
  });
  if (new Set(lots.map(lot => lot.batchNo)).size !== lots.length) throw new HttpError(400, "Duplicate lot reference");
  // Same lock order as consumption/transfer: aggregate row, then prepared lot lock.
  const aggregates = location.warehouseId
    ? await tx.select().from(warehouseSemiFgStock).where(and(eq(warehouseSemiFgStock.warehouseId, location.warehouseId), eq(warehouseSemiFgStock.baseKitchenMenuItemId, location.baseKitchenMenuItemId!))).for("update")
    : await tx.select().from(semiFgStock).where(and(eq(semiFgStock.branchId, location.branchId!), eq(semiFgStock.menuItemId, location.menuItemId!))).for("update");
  if (aggregates.length !== 1) throw new HttpError(409, "Prepared aggregate balance missing or duplicated; reconcile balances first");
  await lockPreparedLocation(tx, location);
  const rows = await tx.select().from(preparedBatches).where(condition(location)).for("update");
  const difference = quantity(aggregates[0].qtyOnHand, true) - rows.reduce((sum, row) => sum + quantity(row.qtyRemaining, true), 0n);
  if (difference <= 0n) throw new HttpError(409, "No positive unbatched difference; reconcile balances first");
  if (lots.reduce((sum, lot) => sum + quantity(lot.qty), 0n) !== difference) throw new HttpError(409, "Lot total must equal the exact positive unbatched difference");
  const sourceId = randomUUID(), batches = [];
  for (const lot of lots) batches.push(await creditPreparedBatch(tx, location, lot.qty, lot, { actorId: actor.id, sourceType: "OWNER_PREPARED_RECONCILIATION", sourceId, evidence }));
  return { batches, reconciliationId: sourceId, qtyReconciled: decimal(difference) };
}

export async function verifyPreparedBatch(tx: Executor, actor: Identity, id: string, input: Record<string, unknown>) {
  assertOwner(actor);
  fields(input, ["expiryDate", "evidence"]);
  const expiryDate = calendarDate(input.expiryDate), evidence = text(input.evidence, "evidence", 2000);
  if (!expiryDate || evidence.length < 3) throw new HttpError(400, "Real expiry and auditable evidence are required");
  const [batch] = await tx.select().from(preparedBatches).where(eq(preparedBatches.id, id)).for("update");
  if (!batch) throw new HttpError(404, "Prepared batch not found");
  if (batch.expiryDate !== null) throw new HttpError(409, "Only unknown-expiry lots may be verified; known dates cannot be rewritten");
  const [updated] = await tx.update(preparedBatches).set({ expiryDate }).where(eq(preparedBatches.id, id)).returning();
  await tx.insert(auditLog).values({ id: randomUUID(), userId: actor.id, action: "PREPARED_BATCH_VERIFY", entityType: "prepared_batch", entityId: id, metadataJson: { evidence, priorExpiryDate: null, expiryDate, batchNo: batch.batchNo, branchId: batch.branchId, warehouseId: batch.warehouseId } });
  return updated;
}

// Dec 2026 (Owner-requested): a prepared/Semi-FG lot that goes past its real
// expiry was already correctly BLOCKED from dispatch/consumption
// (disposition "HOLD_EXPIRED" in listPreparedBatches) but there was no way
// to ever actually remove it from stock -- it just sat held forever.
// Mirrors logWastage's RAW-material contract (inventory-adjustments.ts):
// real evidence required, fails closed if the lot isn't genuinely expired
// or the requested qty exceeds what's actually left on that ONE lot (this
// targets a specific already-identified expired lot, not a FEFO sweep
// across a whole item the way allocatePreparedConsume is -- that function
// deliberately excludes expired lots and must stay that way).
export async function wasteExpiredPreparedBatch(tx: Executor, actor: Identity, id: string, input: Record<string, unknown>) {
  fields(input, ["qty", "evidence"]);
  const evidence = text(input.evidence, "evidence", 2000);
  if (evidence.length < 3) throw new HttpError(400, "Auditable evidence is required to write off an expired lot");
  const [batch] = await tx.select().from(preparedBatches).where(eq(preparedBatches.id, id)).for("update");
  if (!batch) throw new HttpError(404, "Prepared batch not found");
  const today = businessDateString();
  if (!batch.expiryDate || batch.expiryDate >= today) throw new HttpError(409, "Only a genuinely expired lot can be written off as waste");
  const remaining = quantity(batch.qtyRemaining, true);
  if (remaining <= 0n) throw new HttpError(409, "This lot has no remaining quantity to write off");
  const amount = input.qty === undefined || input.qty === null ? remaining : quantity(input.qty);
  if (amount > remaining) throw new HttpError(409, `Cannot waste more than the ${decimal(remaining)} remaining on this lot`);
  const location: PreparedLocation = batch.warehouseId
    ? { warehouseId: batch.warehouseId, baseKitchenMenuItemId: batch.baseKitchenMenuItemId! }
    : { branchId: batch.branchId!, menuItemId: batch.menuItemId! };
  if (location.warehouseId) assertBaseKitchenAccess(actor);
  else {
    if (actor.role === "BASE_KITCHEN_MGR" || actor.role === "CENTRAL_STORE_MGR") throw new HttpError(403, "Branch prepared stock requires branch membership or Owner access");
    if (actor.role !== "SUPER_ADMIN" && actor.branchId !== location.branchId) throw new HttpError(403, "Not your branch");
  }
  assertAnyModule(actor, ["MENU_BOM", "INVENTORY", "WAREHOUSE_TRANSFER"]);
  await lockPreparedLocation(tx, location);
  const sourceId = randomUUID();
  const changed = await tx.update(preparedBatches).set({ qtyRemaining: decimal(remaining - amount) }).where(and(eq(preparedBatches.id, id), eq(preparedBatches.qtyRemaining, batch.qtyRemaining))).returning({ id: preparedBatches.id });
  if (!changed.length) throw new HttpError(409, "Prepared batch stock changed; retry");
  await movement(tx, id, -amount, { actorId: actor.id, sourceType: "PREPARED_WASTAGE", sourceId, evidence });
  if (location.warehouseId) {
    const updated = await tx.update(warehouseSemiFgStock).set({ qtyOnHand: sql`${warehouseSemiFgStock.qtyOnHand} - ${decimal(amount)}::numeric`, updatedAt: new Date() }).where(and(eq(warehouseSemiFgStock.warehouseId, location.warehouseId), eq(warehouseSemiFgStock.baseKitchenMenuItemId, location.baseKitchenMenuItemId))).returning({ id: warehouseSemiFgStock.id });
    if (!updated.length) throw new HttpError(409, "Aggregate prepared stock missing; reconcile balances first");
  } else {
    const updated = await tx.update(semiFgStock).set({ qtyOnHand: sql`${semiFgStock.qtyOnHand} - ${decimal(amount)}::numeric`, updatedAt: new Date() }).where(and(eq(semiFgStock.branchId, location.branchId!), eq(semiFgStock.menuItemId, location.menuItemId!))).returning({ id: semiFgStock.id });
    if (!updated.length) throw new HttpError(409, "Aggregate prepared stock missing; reconcile balances first");
    await postStockMovement(tx, { branchId: location.branchId!, menuItemId: location.menuItemId!, qtyDelta: -amount, movementType: "WASTAGE_WRITE_OFF", sourceType: "SEMI_FG_WASTAGE", sourceId, actorId: actor.id });
  }
  const [updatedBatch] = await tx.select().from(preparedBatches).where(eq(preparedBatches.id, id));
  return updatedBatch;
}

export async function listPreparedBatches(tx: Executor, actor: Identity, input: Record<string, unknown>) {
  fields(input, ["warehouseId", "baseKitchenMenuItemId", "branchId", "menuItemId"]);
  const scope = await readScope(tx, actor, input), today = businessDateString();
  // No arbitrary LIMIT on rows used for reconciliation: expired and unknown
  // remainders still count toward tracked stock, though they are never usable.
  const rows = await tx.select().from(preparedBatches).where(and(
    scope.warehouseId ? eq(preparedBatches.warehouseId, scope.warehouseId) : eq(preparedBatches.branchId, scope.branchId!),
    scope.baseKitchenMenuItemId ? eq(preparedBatches.baseKitchenMenuItemId, scope.baseKitchenMenuItemId) : undefined,
    scope.menuItemId ? eq(preparedBatches.menuItemId, scope.menuItemId) : undefined,
    gt(preparedBatches.qtyRemaining, "0"),
  )).orderBy(asc(preparedBatches.expiryDate), asc(preparedBatches.id));
  const batches = rows.map(row => {
    const expired = row.expiryDate !== null && row.expiryDate < today, unknown = row.expiryDate === null;
    return { ...row, expired, held: expired || unknown, disposition: unknown ? "HOLD_UNKNOWN_EXPIRY" : expired ? "HOLD_EXPIRED" : "USABLE" };
  });
  const aggregates = scope.warehouseId
    ? await tx.select().from(warehouseSemiFgStock).where(and(eq(warehouseSemiFgStock.warehouseId, scope.warehouseId), scope.baseKitchenMenuItemId ? eq(warehouseSemiFgStock.baseKitchenMenuItemId, scope.baseKitchenMenuItemId) : undefined))
    : await tx.select().from(semiFgStock).where(and(eq(semiFgStock.branchId, scope.branchId!), scope.menuItemId ? eq(semiFgStock.menuItemId, scope.menuItemId) : undefined));
  const catalog = scope.warehouseId
    ? await tx.select({ id: baseKitchenMenuItems.id, name: baseKitchenMenuItems.name, unit: baseKitchenMenuItems.outputUnit }).from(baseKitchenMenuItems)
    : await tx.select({ id: menuItems.id, name: menuItems.name, unit: menuItems.outputUnit }).from(menuItems).where(eq(menuItems.branchId, scope.branchId!));
  const items = new Map(catalog.map(item => [item.id, item]));
  const totals = new Map<string, { aggregate: bigint; batch: bigint; usable: bigint }>();
  for (const row of aggregates) {
    const id = "baseKitchenMenuItemId" in row ? row.baseKitchenMenuItemId : row.menuItemId;
    if (totals.has(id)) throw new HttpError(409, "Duplicate prepared aggregate balance; reconcile balances first");
    totals.set(id, { aggregate: quantity(row.qtyOnHand, true), batch: 0n, usable: 0n });
  }
  for (const row of batches) {
    const id = row.baseKitchenMenuItemId ?? row.menuItemId!;
    const total = totals.get(id) ?? { aggregate: 0n, batch: 0n, usable: 0n }, amount = quantity(row.qtyRemaining, true);
    total.batch += amount;
    if (!row.held) total.usable += amount;
    totals.set(id, total);
  }
  const reconciliation = [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([id, total]) => {
    const difference = total.aggregate - total.batch;
    return { warehouseId: scope.warehouseId ?? null, baseKitchenMenuItemId: scope.warehouseId ? id : null, branchId: scope.branchId ?? null, menuItemId: scope.branchId ? id : null, name: items.get(id)?.name ?? id, unit: items.get(id)?.unit ?? null, qtyOnHand: decimal(total.aggregate), batchQty: decimal(total.batch), usableQty: decimal(total.usable), heldQty: decimal(total.batch - total.usable), unbatchedQty: difference < 0n ? `-${decimal(-difference)}` : decimal(difference) };
  });
  return { batches, reconciliation, asOf: today };
}
