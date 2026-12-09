// Dec 2026 (Owner-requested): two cross-cutting procurement reports —
// (1) Indent status/fulfillment compiled across all branches, (2) Central
// Warehouse / Base Kitchen vendor purchase status. Both answer the same
// real-use question: "kitna maanga, kitna mila, kitna abhi bhi short/pending
// hai" — without needing to open every individual indent/PO row one by one.
//
// Deliberately NOT a refactor of the existing GET /api/purchase/indents or
// GET /api/central-purchase/orders routes — this module re-derives the same
// numbers independently (same underlying tables, same shortfall definition)
// so this new reporting surface can never accidentally change already-tested
// production behavior on those live operational endpoints.
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Executor } from "./auth";
import { indents, indentLines } from "../../db/schema/purchase";
import { branches } from "../../db/schema/platform";
import { rawMaterials, menuItems } from "../../db/schema/menu";
import { stockTransfers } from "../../db/schema/warehouses";
import { semiFgTransfers } from "../../db/schema/semi-fg-transfers";
import { warehouses } from "../../db/schema/warehouses";
import { users } from "../../db/schema/auth";
import { centralPurchaseOrders, centralPurchaseOrderLines, centralGrns, centralGrnLines } from "../../db/schema/central-purchase";
import { assertModule, assertWarehouseManagerAccess, branchScope, HttpError, type Identity } from "./permissions";

export interface DateRange { start: Date; end: Date }

// ---------------------------------------------------------------------------
// 1) Indent status / fulfillment report
// ---------------------------------------------------------------------------
export interface IndentStatusBranchRow {
  branchId: string; branchName: string;
  total: number; draft: number; pendingApproval: number; approved: number; rejected: number; fulfilled: number;
  shortCount: number; inTransitCount: number;
}
export interface IndentShortageLine {
  indentId: string; indentNumber: string; branchName: string; status: string;
  material: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyReceived: string; qtyShort: string;
}
export interface IndentTransferEvent {
  id: string; status: string; qtyDispatched: string; qtyReceived: string | null;
  dispatchedAt: string | Date; receivedAt: string | Date | null; dispatchedBy: string; receivedBy: string | null;
}
export interface IndentDetailLine {
  lineType: "RAW" | "PREPARED"; material: string; unit: string;
  qtyRequested: string; qtyDispatched: string; qtyReceived: string; qtyInTransit: string; qtyShort: string;
  events: IndentTransferEvent[];
}
export interface IndentDetail {
  id: string; indentNumber: string; branchName: string; status: string; createdAt: string | Date; lineCount: number;
  lines: IndentDetailLine[] | null; // null = DRAFT/PENDING/REJECTED — never dispatched anything yet
}

export async function indentStatusReport(tx: Executor, actor: Identity, input: { branchId: string | null; range: DateRange | null }) {
  assertModule(actor, "PURCHASE_INDENT");
  const scope = branchScope(actor, input.branchId);
  const rows = await tx
    .select({ id: indents.id, indentNumber: indents.indentNumber, branchId: indents.branchId, branchName: branches.name, status: indents.status, createdAt: indents.createdAt })
    .from(indents)
    .innerJoin(branches, eq(branches.id, indents.branchId))
    .where(and(scope ? eq(indents.branchId, scope) : undefined, input.range ? gte(indents.createdAt, input.range.start) : undefined, input.range ? lt(indents.createdAt, input.range.end) : undefined))
    .orderBy(desc(indents.createdAt))
    .limit(300);

  const byBranch = new Map<string, IndentStatusBranchRow>();
  for (const row of rows) {
    const existing = byBranch.get(row.branchId) ?? { branchId: row.branchId, branchName: row.branchName, total: 0, draft: 0, pendingApproval: 0, approved: 0, rejected: 0, fulfilled: 0, shortCount: 0, inTransitCount: 0 };
    existing.total += 1;
    if (row.status === "DRAFT") existing.draft += 1;
    else if (row.status === "PENDING_APPROVAL") existing.pendingApproval += 1;
    else if (row.status === "APPROVED" || row.status === "PO_RAISED") existing.approved += 1;
    else if (row.status === "REJECTED") existing.rejected += 1;
    else if (row.status === "FULFILLED") existing.fulfilled += 1;
    byBranch.set(row.branchId, existing);
  }

  // Dec 2026 (Owner-requested): "Indent pr click karte hi uski puri
  // transaction history bhi dikhni chahiye" — per-indent detail with the
  // FULL dispatch/receive event history (who, when, exact qty), not just an
  // aggregate short/in-transit count. Same derivation (and same restriction:
  // only APPROVED/PO_RAISED/FULFILLED indents can have a real dispatch
  // history) as GET /api/purchase/indents's own fulfillment timeline.
  const lineCounts = rows.length
    ? await tx.select({ indentId: indentLines.indentId, count: sql<number>`count(*)::int` }).from(indentLines).where(inArray(indentLines.indentId, rows.map((r) => r.id))).groupBy(indentLines.indentId)
    : [];
  const lineCountMap = new Map(lineCounts.map((l) => [l.indentId, l.count]));

  const fulfillableIds = rows.filter((r) => r.status === "APPROVED" || r.status === "PO_RAISED" || r.status === "FULFILLED").map((r) => r.id);
  const shortageLines: IndentShortageLine[] = [];
  const linesByIndentId = new Map<string, IndentDetailLine[]>();
  if (fulfillableIds.length) {
    const lineRows = await tx
      .select({ indentId: indentLines.indentId, lineId: indentLines.id, lineType: indentLines.lineType, rawMaterialId: indentLines.rawMaterialId, menuItemId: indentLines.menuItemId, qty: indentLines.qty, rawName: rawMaterials.name, rawUnit: rawMaterials.unit, menuName: menuItems.name, menuUnit: menuItems.outputUnit })
      .from(indentLines)
      .leftJoin(rawMaterials, eq(rawMaterials.id, indentLines.rawMaterialId))
      .leftJoin(menuItems, eq(menuItems.id, indentLines.menuItemId))
      .where(inArray(indentLines.indentId, fulfillableIds));
    const rawLineIds = lineRows.filter((l) => l.lineType === "RAW").map((l) => l.lineId);
    const preparedLineIds = lineRows.filter((l) => l.lineType === "PREPARED").map((l) => l.lineId);
    const dispatcher = alias(users, "dispatcher");
    const receiver = alias(users, "receiver");
    const rawEvents = rawLineIds.length
      ? await tx.select({ indentLineId: stockTransfers.indentLineId, id: stockTransfers.id, status: stockTransfers.status, qtyDispatched: stockTransfers.qtyDispatched, qtyReceived: stockTransfers.qtyReceived, dispatchedAt: stockTransfers.dispatchedAt, receivedAt: stockTransfers.receivedAt, dispatchedBy: dispatcher.name, receivedBy: receiver.name })
          .from(stockTransfers).innerJoin(dispatcher, eq(dispatcher.id, stockTransfers.dispatchedById)).leftJoin(receiver, eq(receiver.id, stockTransfers.receivedById))
          .where(inArray(stockTransfers.indentLineId, rawLineIds)).orderBy(desc(stockTransfers.dispatchedAt))
      : [];
    const preparedEvents = preparedLineIds.length
      ? await tx.select({ indentLineId: semiFgTransfers.indentLineId, id: semiFgTransfers.id, status: semiFgTransfers.status, qtyDispatched: semiFgTransfers.qtyDispatched, qtyReceived: semiFgTransfers.qtyReceived, dispatchedAt: semiFgTransfers.dispatchedAt, receivedAt: semiFgTransfers.receivedAt, dispatchedBy: dispatcher.name, receivedBy: receiver.name })
          .from(semiFgTransfers).innerJoin(dispatcher, eq(dispatcher.id, semiFgTransfers.dispatchedById)).leftJoin(receiver, eq(receiver.id, semiFgTransfers.receivedById))
          .where(inArray(semiFgTransfers.indentLineId, preparedLineIds)).orderBy(desc(semiFgTransfers.dispatchedAt))
      : [];
    const eventsByLineId = new Map<string, (typeof rawEvents)[number][]>();
    for (const e of [...rawEvents, ...preparedEvents]) {
      if (!e.indentLineId) continue;
      const list = eventsByLineId.get(e.indentLineId) ?? [];
      list.push(e);
      eventsByLineId.set(e.indentLineId, list);
    }
    const indentById = new Map(rows.map((r) => [r.id, r]));
    const branchIndentHasShort = new Set<string>();
    const branchIndentHasInTransit = new Set<string>();
    for (const line of lineRows) {
      const events = eventsByLineId.get(line.lineId) ?? [];
      let dispatched = 0, received = 0, inTransit = 0, short = 0;
      for (const e of events) {
        dispatched += Number(e.qtyDispatched);
        if (e.status === "RECEIVED") { received += Number(e.qtyReceived ?? 0); short += Number(e.qtyDispatched) - Number(e.qtyReceived ?? 0); }
        else if (e.status === "DISPATCHED") inTransit += Number(e.qtyDispatched);
      }
      const indent = indentById.get(line.indentId);
      if (!indent) continue;
      const material = line.lineType === "PREPARED" ? (line.menuName ?? line.menuItemId ?? "") : (line.rawName ?? line.rawMaterialId ?? "");
      const unit = line.lineType === "PREPARED" ? (line.menuUnit ?? "") : (line.rawUnit ?? "");
      const detailLine: IndentDetailLine = {
        lineType: line.lineType, material, unit, qtyRequested: line.qty,
        qtyDispatched: dispatched.toFixed(3), qtyReceived: received.toFixed(3), qtyInTransit: inTransit.toFixed(3), qtyShort: short.toFixed(3),
        events: events.map((e) => ({ id: e.id, status: e.status, qtyDispatched: e.qtyDispatched, qtyReceived: e.qtyReceived, dispatchedAt: e.dispatchedAt, receivedAt: e.receivedAt, dispatchedBy: e.dispatchedBy, receivedBy: e.receivedBy })),
      };
      const list = linesByIndentId.get(line.indentId) ?? [];
      list.push(detailLine);
      linesByIndentId.set(line.indentId, list);
      if (short > 0.0005) {
        branchIndentHasShort.add(line.indentId);
        shortageLines.push({ indentId: line.indentId, indentNumber: indent.indentNumber, branchName: indent.branchName, status: indent.status, material, unit, qtyRequested: line.qty, qtyDispatched: dispatched.toFixed(3), qtyReceived: received.toFixed(3), qtyShort: short.toFixed(3) });
      } else if (inTransit > 0.0005) branchIndentHasInTransit.add(line.indentId);
    }
    for (const indentId of branchIndentHasShort) { const row = indentById.get(indentId); if (row) { const b = byBranch.get(row.branchId); if (b) b.shortCount += 1; } }
    for (const indentId of branchIndentHasInTransit) { if (branchIndentHasShort.has(indentId)) continue; const row = indentById.get(indentId); if (row) { const b = byBranch.get(row.branchId); if (b) b.inTransitCount += 1; } }
  }

  const indentDetails: IndentDetail[] = rows.map((r) => ({
    id: r.id, indentNumber: r.indentNumber, branchName: r.branchName, status: r.status, createdAt: r.createdAt,
    lineCount: lineCountMap.get(r.id) ?? 0,
    lines: fulfillableIds.includes(r.id) ? (linesByIndentId.get(r.id) ?? []) : null,
  }));

  const branchRows = [...byBranch.values()].sort((a, b) => a.branchName.localeCompare(b.branchName));
  const totals = branchRows.reduce((acc, b) => ({
    total: acc.total + b.total, draft: acc.draft + b.draft, pendingApproval: acc.pendingApproval + b.pendingApproval,
    approved: acc.approved + b.approved, rejected: acc.rejected + b.rejected, fulfilled: acc.fulfilled + b.fulfilled,
    shortCount: acc.shortCount + b.shortCount, inTransitCount: acc.inTransitCount + b.inTransitCount,
  }), { total: 0, draft: 0, pendingApproval: 0, approved: 0, rejected: 0, fulfilled: 0, shortCount: 0, inTransitCount: 0 });

  return { branches: branchRows, totals, shortageLines: shortageLines.sort((a, b) => Number(b.qtyShort) - Number(a.qtyShort)), indents: indentDetails };
}

// ---------------------------------------------------------------------------
// 2) Central Warehouse / Base Kitchen purchase status report
// ---------------------------------------------------------------------------
export interface WarehousePurchaseRow {
  warehouseId: string; warehouseName: string; warehouseType: "CENTRAL" | "BASE_KITCHEN";
  purchasedCount: number; purchasedValueTsh: string;
  receivedCount: number; pendingCount: number;
  shortReceivedCount: number; shortReceivedQty: string;
}
export interface WarehouseShortageLine {
  poNumber: string; warehouseName: string; material: string; qtyOrdered: string; qtyReceived: string; qtyShort: string; qualityResult: string;
}

export async function warehousePurchaseStatusReport(tx: Executor, actor: Identity, input: { warehouseId: string | null; range: DateRange | null }) {
  assertModule(actor, "PURCHASE_ORDER");
  if (actor.role !== "SUPER_ADMIN") {
    if (!input.warehouseId) throw new HttpError(400, "Select your own warehouse to view its purchase status");
    const [w] = await tx.select({ id: warehouses.id, type: warehouses.type }).from(warehouses).where(eq(warehouses.id, input.warehouseId)).limit(1);
    if (!w || (w.type !== "CENTRAL" && w.type !== "BASE_KITCHEN")) throw new HttpError(404, "Warehouse not found");
    assertWarehouseManagerAccess(actor, w.type);
  }

  const poRows = await tx
    .select({ id: centralPurchaseOrders.id, poNumber: centralPurchaseOrders.poNumber, warehouseId: centralPurchaseOrders.warehouseId, warehouseName: warehouses.name, warehouseType: warehouses.type, materialReceivedAt: centralPurchaseOrders.materialReceivedAt, boughtAt: centralPurchaseOrders.boughtAt })
    .from(centralPurchaseOrders)
    .innerJoin(warehouses, eq(warehouses.id, centralPurchaseOrders.warehouseId))
    .where(and(input.warehouseId ? eq(centralPurchaseOrders.warehouseId, input.warehouseId) : undefined, input.range ? gte(centralPurchaseOrders.boughtAt, input.range.start) : undefined, input.range ? lt(centralPurchaseOrders.boughtAt, input.range.end) : undefined))
    .orderBy(desc(centralPurchaseOrders.boughtAt));

  const byWarehouse = new Map<string, WarehousePurchaseRow>();
  const poIds = poRows.map((p) => p.id);
  const lineValueByPoId = new Map<string, number>();
  if (poIds.length) {
    const lines = await tx.select({ poId: centralPurchaseOrderLines.poId, qty: centralPurchaseOrderLines.qty, rate: centralPurchaseOrderLines.rate }).from(centralPurchaseOrderLines).where(inArray(centralPurchaseOrderLines.poId, poIds));
    for (const l of lines) lineValueByPoId.set(l.poId, (lineValueByPoId.get(l.poId) ?? 0) + Number(l.qty) * Number(l.rate));
  }
  for (const po of poRows) {
    const row = byWarehouse.get(po.warehouseId) ?? { warehouseId: po.warehouseId, warehouseName: po.warehouseName, warehouseType: po.warehouseType as "CENTRAL" | "BASE_KITCHEN", purchasedCount: 0, purchasedValueTsh: "0", receivedCount: 0, pendingCount: 0, shortReceivedCount: 0, shortReceivedQty: "0" };
    row.purchasedCount += 1;
    row.purchasedValueTsh = (Number(row.purchasedValueTsh) + (lineValueByPoId.get(po.id) ?? 0)).toFixed(2);
    if (po.materialReceivedAt) row.receivedCount += 1; else row.pendingCount += 1;
    byWarehouse.set(po.warehouseId, row);
  }

  const shortageLines: WarehouseShortageLine[] = [];
  if (poIds.length) {
    const grnRows = await tx
      .select({ id: centralGrns.id, poId: centralGrns.poId, warehouseId: centralGrns.warehouseId, qualityResult: centralGrns.qualityResult })
      .from(centralGrns).where(inArray(centralGrns.poId, poIds));
    const grnIds = grnRows.map((g) => g.id);
    if (grnIds.length) {
      const grnLineRows = await tx
        .select({ grnId: centralGrnLines.grnId, rawMaterialId: centralGrnLines.rawMaterialId, name: rawMaterials.name, qtyOrdered: centralGrnLines.qtyOrdered, qtyReceived: centralGrnLines.qtyReceived })
        .from(centralGrnLines).leftJoin(rawMaterials, eq(rawMaterials.id, centralGrnLines.rawMaterialId)).where(inArray(centralGrnLines.grnId, grnIds));
      const grnById = new Map(grnRows.map((g) => [g.id, g]));
      const poByIdMap = new Map(poRows.map((p) => [p.id, p]));
      const shortWarehouseIds = new Set<string>();
      for (const line of grnLineRows) {
        const ordered = Number(line.qtyOrdered), received = Number(line.qtyReceived), short = ordered - received;
        if (short <= 0.0005) continue;
        const grn = grnById.get(line.grnId); if (!grn) continue;
        const po = poByIdMap.get(grn.poId);
        const row = byWarehouse.get(grn.warehouseId);
        if (row) { row.shortReceivedQty = (Number(row.shortReceivedQty) + short).toFixed(3); shortWarehouseIds.add(`${grn.warehouseId}:${grn.poId}`); }
        shortageLines.push({ poNumber: po?.poNumber ?? grn.poId, warehouseName: row?.warehouseName ?? "", material: line.name ?? line.rawMaterialId ?? "", qtyOrdered: line.qtyOrdered, qtyReceived: line.qtyReceived, qtyShort: short.toFixed(3), qualityResult: grn.qualityResult });
      }
      for (const key of shortWarehouseIds) { const [warehouseId] = key.split(":"); const row = byWarehouse.get(warehouseId); if (row) row.shortReceivedCount += 1; }
    }
  }

  const warehouseRows = [...byWarehouse.values()].sort((a, b) => a.warehouseName.localeCompare(b.warehouseName));
  const totals = warehouseRows.reduce((acc, w) => ({
    purchasedCount: acc.purchasedCount + w.purchasedCount, purchasedValueTsh: (Number(acc.purchasedValueTsh) + Number(w.purchasedValueTsh)).toFixed(2),
    receivedCount: acc.receivedCount + w.receivedCount, pendingCount: acc.pendingCount + w.pendingCount,
    shortReceivedCount: acc.shortReceivedCount + w.shortReceivedCount, shortReceivedQty: (Number(acc.shortReceivedQty) + Number(w.shortReceivedQty)).toFixed(3),
  }), { purchasedCount: 0, purchasedValueTsh: "0", receivedCount: 0, pendingCount: 0, shortReceivedCount: 0, shortReceivedQty: "0" });

  return { warehouses: warehouseRows, totals, shortageLines: shortageLines.sort((a, b) => Number(b.qtyShort) - Number(a.qtyShort)) };
}
