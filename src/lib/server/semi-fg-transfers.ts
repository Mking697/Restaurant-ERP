import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { semiFgTransferBatchAllocations } from "../../db/schema/prepared-batches";
import { allocatePreparedConsume, creditPreparedBatch } from "./prepared-batches";
import { preparedDispatchInput } from "./semi-fg-dispatch-policy";
import { transferReceiptInput } from "./batch-policy";
import { semiFgTransfers, semiFgTransferReceipts } from "../../db/schema/semi-fg-transfers";
import { indentLines } from "../../db/schema/purchase";
import { semiFgStock } from "../../db/schema/production";
import { menuItems } from "../../db/schema/menu";
import { branches } from "../../db/schema/platform";
import { warehouses } from "../../db/schema/warehouses";
import { baseKitchenMenuItems, warehouseSemiFgStock } from "../../db/schema/base-kitchen";
import type { Executor } from "./auth";
import { assertBaseKitchenAccess, assertModule, branchScope, HttpError, type Identity } from "./permissions";
import { canonicalJson, numeric, string } from "./http";
import { MAX_QUANTITY, decimal, quantity } from "./production-quantity";
import { assertRequisitionLineFulfillable } from "./requisitions";
import { assertIndentLinePreparedFulfillable, maybeCloseFulfilledIndent } from "./purchase";

// GAP-013, extended Nov 2026 by the Owner's 8-point real-use-audit spec,
// point #2. Name-matched destination identity, full idempotent
// partial-receive flow. Cost-carry explicitly out of scope this pass.
//
// Owner decision (Nov 30, 2026): branches may no longer INITIATE a Semi-FG
// dispatch at all (self-production AND peer-to-peer transfer both removed)
// — the only path going forward is Base Kitchen -> branch, on that
// branch's own PREPARED requisition line (required, not optional, per the
// Owner's own words: dispatch happens "branch ki request par"). Historical
// branch-to-branch rows are untouched and still readable/receivable.

async function resolveDestinationItem(tx: Executor, toBranchId: string, sourceName: string, sourceOutputUnit: string) {
  const destCandidates = await tx.select().from(menuItems).where(and(eq(menuItems.branchId, toBranchId), eq(menuItems.isSemiFg, true), eq(menuItems.name, sourceName)));
  if (destCandidates.length === 0) throw new HttpError(409, `No Semi-FG item named "${sourceName}" exists at the destination branch; create one with the exact same name first`);
  if (destCandidates.length > 1) throw new HttpError(409, `Multiple Semi-FG items named "${sourceName}" exist at the destination branch; reconcile the catalog before transferring`);
  const destItem = destCandidates[0];
  if (destItem.outputUnit !== sourceOutputUnit) throw new HttpError(409, `Output unit mismatch: source is "${sourceOutputUnit}", destination is "${destItem.outputUnit}"`);
  return destItem;
}

async function dispatchFromBaseKitchen(tx: Executor, actor: Identity, raw: Record<string, unknown>) {
  assertBaseKitchenAccess(actor);
  const request = preparedDispatchInput(raw);
  const { fromWarehouseId, toBranchId, sourceBaseKitchenMenuItemId, qtyDispatched, idempotencyKey } = request;
  // Replay must precede demand/status/catalog checks: a prior dispatch may
  // already have been received and its Indent fulfilled.
  const [existing] = await tx.select().from(semiFgTransfers).where(and(eq(semiFgTransfers.fromWarehouseId, fromWarehouseId), eq(semiFgTransfers.idempotencyKey, idempotencyKey))).limit(1);
  if (existing) {
    if (canonicalJson(existing.dispatchRequest) !== canonicalJson(request)) throw new HttpError(409, "Dispatch key already used with different input");
    return existing;
  }

  const [warehouse] = await tx.select().from(warehouses).where(eq(warehouses.id, fromWarehouseId)).limit(1);
  if (!warehouse || warehouse.type !== "BASE_KITCHEN") throw new HttpError(400, "fromWarehouseId must be a BASE_KITCHEN warehouse");
  const [toBranch] = await tx.select().from(branches).where(eq(branches.id, toBranchId)).limit(1);
  if (!toBranch) throw new HttpError(400, "Destination branch not found");

  const [sourceItem] = await tx.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, sourceBaseKitchenMenuItemId)).limit(1);
  if (!sourceItem || !sourceItem.isActive) throw new HttpError(400, "Base Kitchen Semi-FG item not found or inactive");

  const destItem = await resolveDestinationItem(tx, toBranchId, sourceItem.name, sourceItem.outputUnit);

  // Owner decision: a Base Kitchen dispatch MUST be linked to the
  // destination branch's own approved PREPARED demand line — never
  // ad-hoc, matching "branch ki request par dispatch hoga" exactly. Dec
  // 2026 (Requisition -> Indent merge): the new path is an approved
  // PREPARED Indent line; requisitionLineId is kept working for any
  // already-existing Requisition still being fulfilled (no new ones can
  // be created — see /api/requisitions retirement), but exactly one of
  // the two must be given on a NEW dispatch.
  const requisitionLineIdRaw = raw.requisitionLineId;
  const indentLineIdRaw = raw.indentLineId;
  if (!requisitionLineIdRaw === !indentLineIdRaw) throw new HttpError(400, "Exactly one of requisitionLineId or indentLineId is required");
  let requisitionLineId: string | null = null;
  let indentLineId: string | null = null;
  if (indentLineIdRaw !== undefined) {
    indentLineId = string(indentLineIdRaw, "indentLineId");
    await assertIndentLinePreparedFulfillable(tx, indentLineId, toBranchId, qtyDispatched, destItem.id);
  } else {
    requisitionLineId = string(requisitionLineIdRaw, "requisitionLineId");
    await assertRequisitionLineFulfillable(tx, requisitionLineId, "PREPARED", toBranchId, qtyDispatched, destItem.id);
  }

  const amount = quantity(qtyDispatched, true);
  const [sourceStock] = await tx.select().from(warehouseSemiFgStock).where(and(eq(warehouseSemiFgStock.warehouseId, fromWarehouseId), eq(warehouseSemiFgStock.baseKitchenMenuItemId, sourceBaseKitchenMenuItemId))).for("update");
  if (!sourceStock || quantity(sourceStock.qtyOnHand, true) < amount) throw new HttpError(409, `Insufficient Base Kitchen prepared stock: needs ${qtyDispatched}, has ${sourceStock?.qtyOnHand ?? "0.000"}`);
  const id = randomUUID();
  const allocations = await allocatePreparedConsume(tx, { warehouseId: fromWarehouseId, baseKitchenMenuItemId: sourceBaseKitchenMenuItemId }, qtyDispatched, { actorId: actor.id, sourceType: "SEMI_FG_DISPATCH", sourceId: id });
  const changed = await tx.update(warehouseSemiFgStock).set({ qtyOnHand: decimal(quantity(sourceStock.qtyOnHand, true) - amount), updatedAt: new Date() })
    .where(eq(warehouseSemiFgStock.id, sourceStock.id)).returning({ id: warehouseSemiFgStock.id });
  if (!changed.length) throw new HttpError(409, "Base Kitchen prepared stock changed; retry");

  await tx.insert(semiFgTransfers).values({
    id, fromWarehouseId, toBranchId, sourceBaseKitchenMenuItemId, destMenuItemId: destItem.id, outputUnitAtDispatch: sourceItem.outputUnit,
    qtyDispatched, dispatchedById: actor.id, requisitionLineId, indentLineId, idempotencyKey, dispatchRequest: request,
  });
  for (const allocation of allocations) await tx.insert(semiFgTransferBatchAllocations).values({ id: randomUUID(), transferId: id, sourceBatchId: allocation.batchId, batchNo: allocation.batchNo, expiryDate: allocation.expiryDate, productionId: allocation.productionId, originBatchId: allocation.originBatchId, qtyDispatched: allocation.qty });
  const [transfer] = await tx.select().from(semiFgTransfers).where(eq(semiFgTransfers.id, id));
  return transfer;
}

export async function dispatchSemiFgTransfer(tx: Executor, actor: Identity, raw: Record<string, unknown>) {
  // Owner decision (Nov 30, 2026): branches no longer have ANY access to
  // initiate a Semi-FG dispatch — the only accepted shape going forward
  // is a Base-Kitchen-sourced one (fromWarehouseId). A request still
  // shaped like the old branch-to-branch call (fromBranchId) is refused
  // outright, never silently routed.
  if (raw.fromWarehouseId !== undefined) return dispatchFromBaseKitchen(tx, actor, raw);
  if (raw.fromBranchId !== undefined) throw new HttpError(403, "Branches can no longer dispatch Semi-FG directly — only Base Kitchen can, against your branch's own approved requisition");
  throw new HttpError(400, "fromWarehouseId is required");
}

export async function receiveSemiFgTransfer(tx: Executor, actor: Identity, id: string, raw: Record<string, unknown>) {
  const [transfer] = await tx.select().from(semiFgTransfers).where(eq(semiFgTransfers.id, id)).limit(1);
  if (!transfer) throw new HttpError(404, "Transfer not found");
  assertModule(actor, "MENU_BOM");
  branchScope(actor, transfer.toBranchId);

  const [existingReceipt] = await tx.select().from(semiFgTransferReceipts).where(eq(semiFgTransferReceipts.transferId, id)).limit(1);
  if (existingReceipt) {
    if (canonicalJson(existingReceipt.request) !== canonicalJson(raw)) throw new HttpError(409, "Transfer already received with a different request; reconciliation required");
    const [updated] = await tx.select().from(semiFgTransfers).where(eq(semiFgTransfers.id, id));
    const variance = decimal(quantity(transfer.qtyDispatched, true) - quantity(updated.qtyReceived ?? "0", true));
    return { transfer: updated, variance, replayed: true };
  }
  if (transfer.status !== "DISPATCHED") throw new HttpError(409, "Transfer is not awaiting receipt");

  const allocations = await tx.select().from(semiFgTransferBatchAllocations).where(eq(semiFgTransferBatchAllocations.transferId, id));
  // Legacy dispatches had no lot allocations. Preserve their receipt,
  // but credit UNKNOWN lots so no expiry is fabricated or consumable.
  const receipt = allocations.length ? transferReceiptInput(raw, allocations) : transferReceiptInput(raw, [{ id: "legacy", qtyDispatched: transfer.qtyDispatched }]);
  const qtyReceived = receipt.qtyReceived;
  const receivedAmount = quantity(qtyReceived, true);
  const dispatchedAmount = quantity(transfer.qtyDispatched, true);
  if (allocations.reduce((sum, row) => sum + quantity(row.qtyDispatched), 0n) !== dispatchedAmount && allocations.length) throw new HttpError(409, "Prepared dispatch allocation total mismatch");
  for (const allocation of allocations) {
    const count = receipt.allocations.find(row => row.allocationId === allocation.id)!;
    // Immutable dispatch evidence, not mutable catalog/source-lot state.
    if (quantity(count.qtyReceived, true) > 0n) await creditPreparedBatch(tx, { branchId: transfer.toBranchId, menuItemId: transfer.destMenuItemId }, count.qtyReceived, { batchNo: allocation.batchNo, expiryDate: allocation.expiryDate, productionId: allocation.productionId, originBatchId: allocation.originBatchId }, { actorId: actor.id, sourceType: "SEMI_FG_RECEIPT", sourceId: id });
    await tx.update(semiFgTransferBatchAllocations).set({ qtyReceived: count.qtyReceived }).where(eq(semiFgTransferBatchAllocations.id, allocation.id));
  }
  if (!allocations.length && receivedAmount > 0n) await creditPreparedBatch(tx, { branchId: transfer.toBranchId, menuItemId: transfer.destMenuItemId }, qtyReceived, { batchNo: `Legacy transfer ${id}`, expiryDate: null }, { actorId: actor.id, sourceType: "SEMI_FG_RECEIPT_LEGACY", sourceId: id });

  if (receivedAmount > 0n) {
    const [existingStock] = await tx.select().from(semiFgStock).where(and(eq(semiFgStock.branchId, transfer.toBranchId), eq(semiFgStock.menuItemId, transfer.destMenuItemId))).for("update");
    if (existingStock) {
      const newQty = quantity(existingStock.qtyOnHand, true) + receivedAmount;
      if (newQty > MAX_QUANTITY) throw new HttpError(409, "Prepared stock capacity exceeded");
      await tx.update(semiFgStock).set({ qtyOnHand: decimal(newQty), updatedAt: new Date() }).where(eq(semiFgStock.id, existingStock.id));
    } else {
      await tx.insert(semiFgStock).values({ id: randomUUID(), branchId: transfer.toBranchId, menuItemId: transfer.destMenuItemId, qtyOnHand: decimal(receivedAmount) });
    }
  }

  await tx.insert(semiFgTransferReceipts).values({ id: randomUUID(), transferId: id, actorId: actor.id, request: raw });
  await tx.update(semiFgTransfers).set({ status: "RECEIVED", qtyReceived, receivedById: actor.id, receivedAt: new Date() }).where(eq(semiFgTransfers.id, id));
  // Dec 2026 (Requisition -> Indent merge): mirrors the RAW stock-transfer
  // receive flow — a PREPARED Indent line's receipt can now be the thing
  // that closes out the whole Indent (every line, raw + prepared,
  // received in full), same idempotent no-op-if-not-ready check.
  if (transfer.indentLineId) {
    const [line] = await tx.select({ indentId: indentLines.indentId }).from(indentLines).where(eq(indentLines.id, transfer.indentLineId)).limit(1);
    if (line) await maybeCloseFulfilledIndent(tx, line.indentId);
  }
  const [updated] = await tx.select().from(semiFgTransfers).where(eq(semiFgTransfers.id, id));
  const variance = decimal(dispatchedAmount - receivedAmount);
  return { transfer: updated, variance, replayed: false };
}

export async function listSemiFgTransfers(tx: Executor, actor: Identity, query: { branchId?: string | null } = {}) {
  // Owner's 8-point real-use-audit spec, point #2: a Base Kitchen Manager
  // legitimately needs to see dispatches across every destination branch
  // (same shape of need as CENTRAL_STORE_MGR for raw stock-transfers) —
  // special-cased HERE only, not via branchScope's global bypass, so this
  // role does not accidentally gain cross-branch access to unrelated
  // systems (accounts/payroll/customers) that also call branchScope.
  let rows: (typeof semiFgTransfers.$inferSelect)[];
  if (actor.role === "BASE_KITCHEN_MGR") {
    assertBaseKitchenAccess(actor);
    const requested = query.branchId;
    rows = requested
      ? await tx.select().from(semiFgTransfers).where(eq(semiFgTransfers.toBranchId, requested)).orderBy(desc(semiFgTransfers.dispatchedAt)).limit(200)
      : await tx.select().from(semiFgTransfers).orderBy(desc(semiFgTransfers.dispatchedAt)).limit(200);
  } else {
    const scope = branchScope(actor, query.branchId);
    rows = scope
      ? await tx.select().from(semiFgTransfers).where(or(eq(semiFgTransfers.fromBranchId, scope), eq(semiFgTransfers.toBranchId, scope))).orderBy(desc(semiFgTransfers.dispatchedAt)).limit(200)
      : await tx.select().from(semiFgTransfers).orderBy(desc(semiFgTransfers.dispatchedAt)).limit(200);
  }
  const allocations = rows.length ? await tx.select().from(semiFgTransferBatchAllocations).where(inArray(semiFgTransferBatchAllocations.transferId, rows.map(row => row.id))) : [];
  return rows.map(row => ({ ...row, allocations: allocations.filter(lot => lot.transferId === row.id) }));
}
