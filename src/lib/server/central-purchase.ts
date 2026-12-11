import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { centralPurchaseRequests, centralPurchaseOrders, centralPurchaseOrderLines, centralGrns, centralGrnLines, centralVendorInvoices, centralThreeWayMatch, centralVendorClaims } from "../../db/schema/central-purchase";
import { vendorInvoices, purchaseOrders } from "../../db/schema/purchase";
import type { Executor } from "./auth";
import { assertModule, assertOwner, assertWarehouseManagerAccess, HttpError, type Identity } from "./permissions";
import { assertCentralWarehouse, creditWarehouseStock } from "./warehouse-stock";
import { creditLocatedBatch } from "./stock-batches";
import { parseBatchInput } from "./batch-policy";
import { allowedFields, computeThreeWayMatch, generatePoNumber, parseInvoiceInput } from "./purchase";
import { assertCentralVendorEligible } from "./vendor-approval";
import { numeric, string } from "./http";
import { decimal, quantity } from "./production-quantity";
import { postCentralGrnAcceptedJournal, postCentralVendorPaymentJournal } from "./accounts-ledger";

// See src/db/schema/central-purchase.ts for the full design note — this is
// the server-side business logic for the Central Warehouse purchase
// pipeline (Owner-requested, November 2026), modeled on ./purchase.ts +
// ./general-purchase-approval.ts + ./grn-quality.ts + ./vendor-invoices.ts
// but kept as its own self-contained, simpler module (see the schema file's
// comment for the exact list of deliberate v1 simplifications).

export interface CentralLineInput { rawMaterialId: string; qty: string; rate: string; warehouseId?: string }
export const CENTRAL_PO_LINE_MAX = 50;

export function parseCentralLines(value: unknown, options?: { requireRate?: boolean }): CentralLineInput[] {
  const requireRate = options?.requireRate ?? true;
  if (!Array.isArray(value) || value.length < 1 || value.length > CENTRAL_PO_LINE_MAX) {
    throw new HttpError(400, `Central purchase needs 1-${CENTRAL_PO_LINE_MAX} lines`);
  }
  return value.map((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `Invalid line ${i + 1}`);
    const line = raw as Record<string, unknown>;
    // Dec 2026 (Owner-requested: "ek hi PO me dono location ke liye
    // purchasing ho sake, item select karte hi decide ho jaaye ki Central
    // Warehouse ya Base Kitchen ke liye hai"). warehouseId here is an
    // OPTIONAL per-line destination override — omit it and the line falls
    // back to whichever warehouse the Indent/PO header itself uses (the
    // original, single-destination behaviour, unchanged). See
    // resolveAndAuthorizeDestinations below for the real resolve+access gate.
    allowedFields(line, ["rawMaterialId", "qty", "rate", "warehouseId"]);
    const rawMaterialId = string(line.rawMaterialId, `line ${i + 1} rawMaterialId`);
    const qty = numeric(line.qty, `line ${i + 1} qty`);
    if (Number(qty) <= 0) throw new HttpError(400, `Line ${i + 1} qty must be greater than zero`);
    // Dec 2026 (Owner-requested restructure: "Indent is a request from a
    // branch, cannot have a price on that"). An Indent line has no rate at
    // all (requireRate: false) — stored internally as "0", never shown or
    // used for any value computation at that stage. A PO/direct-PO line
    // (requireRate: true, the default) still requires a real rate, entered
    // only once vendor+rate are actually known.
    let rate = "0";
    if (requireRate || (line.rate !== undefined && line.rate !== null && line.rate !== "")) {
      rate = numeric(line.rate, `line ${i + 1} rate`);
      if (requireRate && Number(rate) <= 0) throw new HttpError(400, `Line ${i + 1} rate must be greater than zero`);
    }
    const warehouseId = line.warehouseId === undefined || line.warehouseId === null || line.warehouseId === "" ? undefined : string(line.warehouseId, `line ${i + 1} warehouseId`);
    return warehouseId ? { rawMaterialId, qty, rate, warehouseId } : { rawMaterialId, qty, rate };
  });
}

// Exact bigint math: qty (scale 3) x rate (scale 2), summed before rounding
// once at the end — same discipline as computeGeneralPurchaseValueTsh.
export function computeCentralPurchaseValueTsh(lines: CentralLineInput[]): string {
  let numerator = 0n;
  for (const line of lines) {
    const qtyMicro = quantity(line.qty, true);
    const [whole, fraction = ""] = line.rate.split(".");
    const rateCenti = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
    numerator += qtyMicro * rateCenti;
  }
  const valueCenti = (numerator + 500n) / 1000n;
  return `${valueCenti / 100n}.${(valueCenti % 100n).toString().padStart(2, "0")}`;
}

export function appliesCentralValueGate(valueTsh: string, thresholdTsh: string | null): boolean {
  if (thresholdTsh === null || thresholdTsh.trim() === "") return false;
  const centi = (v: string) => { const [w, f = ""] = v.split("."); return BigInt(w) * 100n + BigInt(f.padEnd(2, "0").slice(0, 2)); };
  return centi(valueTsh) >= centi(thresholdTsh);
}

// Dec 2026 (Owner-requested restructure: no longer used — replaced by
// assertRequestsConsumable's own material-level qty-coverage check below.

// Dec 2026 (Owner-requested: "ek hi PO me dono location ke liye purchasing
// ho sake, item select karte hi decide ho jaaye ki Central Warehouse ya
// Base Kitchen ke liye hai"). Resolves every line's real destination
// (its own warehouseId override, or the header's if the line didn't set
// one) and asserts the actor has manager access to EVERY distinct
// warehouse TYPE actually used — not just the header's. A CENTRAL_STORE_MGR
// therefore still cannot sneak a Base-Kitchen-destined line into their own
// Indent; only Owner (who passes every type check) can genuinely mix both
// in one request/PO. Returns the lines with warehouseId always populated
// (never left undefined), ready to persist.
async function resolveAndAuthorizeDestinations(tx: Executor, actor: Identity, headerWarehouseId: string, lines: CentralLineInput[]): Promise<CentralLineInput[]> {
  const typeCache = new Map<string, "CENTRAL" | "BASE_KITCHEN">();
  const checkedTypes = new Set<string>();
  const resolved: CentralLineInput[] = [];
  for (const line of lines) {
    const whId = line.warehouseId || headerWarehouseId;
    let type = typeCache.get(whId);
    if (!type) { const wh = await assertCentralWarehouse(tx, whId); type = wh.type; typeCache.set(whId, type); }
    if (!checkedTypes.has(type)) { assertWarehouseManagerAccess(actor, type); checkedTypes.add(type); }
    resolved.push({ ...line, warehouseId: whId });
  }
  return resolved;
}

// --- Dec 2026 (Owner-requested purchase-flow spec addition): per-line VAT%,
// captured at PO-create time. Kept as a SEPARATE optional input from
// `lines` above. Dec 2026 restructure: batchNoHint REMOVED entirely per
// Owner's explicit ask ("batch number sirf GRN par, PO/Indent par nahi") —
// the real, binding batch number is only ever entered at GRN (Receive
// Material); centralPurchaseOrderLines.batchNoHint column is kept (always
// "") only so older rows that already have a value still read fine.
export interface CentralPoLineExtra { vatPercent: string }
export function parseCentralPoLineExtras(value: unknown, lines: CentralLineInput[]): Map<string, CentralPoLineExtra> {
  const result = new Map<string, CentralPoLineExtra>();
  for (const line of lines) result.set(line.rawMaterialId, { vatPercent: "18" });
  if (value === undefined || value === null) return result;
  if (!Array.isArray(value)) throw new HttpError(400, "lineExtras must be an array");
  const known = new Set(lines.map((l) => l.rawMaterialId));
  for (const [i, raw] of value.entries()) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `Invalid lineExtras entry ${i + 1}`);
    const entry = raw as Record<string, unknown>;
    allowedFields(entry, ["rawMaterialId", "vatPercent"]);
    const rawMaterialId = string(entry.rawMaterialId, `lineExtras ${i + 1} rawMaterialId`);
    if (!known.has(rawMaterialId)) throw new HttpError(400, `lineExtras ${i + 1} rawMaterialId does not match any PO line`);
    let vatPercent = "18";
    if (entry.vatPercent !== undefined && entry.vatPercent !== null && entry.vatPercent !== "") {
      vatPercent = numeric(entry.vatPercent, `lineExtras ${i + 1} vatPercent`);
      if (Number(vatPercent) < 0 || Number(vatPercent) > 100) throw new HttpError(400, `lineExtras ${i + 1} vatPercent must be 0-100`);
    }
    result.set(rawMaterialId, { vatPercent });
  }
  return result;
}

// --- Step 0: Central Purchase Request / Indent (pure quantity request,
// no vendor, no rate, no value-gate — see centralPurchaseRequests' own
// schema comment for why this moved to PO-creation time) -----------------

export async function submitCentralPurchaseRequest(tx: Executor, actor: Identity, warehouseId: string, lines: CentralLineInput[]) {
  const warehouse = await assertCentralWarehouse(tx, warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  const resolvedLines = await resolveAndAuthorizeDestinations(tx, actor, warehouseId, lines);
  const id = randomUUID();
  await tx.insert(centralPurchaseRequests).values({
    id, warehouseId, requestedById: actor.id, vendorId: null, linesJson: resolvedLines, valueTsh: "0",
    status: "APPROVED", approvedById: actor.id, approvedAt: new Date(),
  });
  const [row] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id));
  return { request: row, gated: false };
}

export async function approveCentralPurchaseRequest(tx: Executor, actor: Identity, id: string) {
  assertOwner(actor);
  const [request] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id)).limit(1);
  if (!request) throw new HttpError(404, "Central purchase request not found");
  if (request.status !== "PENDING_APPROVAL") throw new HttpError(409, "Request already decided or already consumed");
  await tx.update(centralPurchaseRequests).set({ status: "APPROVED", approvedById: actor.id, approvedAt: new Date() }).where(eq(centralPurchaseRequests.id, id));
  const [row] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id));
  return row;
}

export async function rejectCentralPurchaseRequest(tx: Executor, actor: Identity, id: string) {
  assertOwner(actor);
  const [request] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id)).limit(1);
  if (!request) throw new HttpError(404, "Central purchase request not found");
  if (request.status !== "PENDING_APPROVAL") throw new HttpError(409, "Request already decided or already consumed");
  await tx.update(centralPurchaseRequests).set({ status: "REJECTED", approvedById: actor.id, approvedAt: new Date() }).where(eq(centralPurchaseRequests.id, id));
  const [row] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id));
  return row;
}

// Dec 2026 (Owner-requested gap fix: "no way to edit or cancel a PO/Indent
// once created, even before any bill/GRN exists"). An Indent can be
// cancelled by whoever could still act on it (that warehouse's own
// manager, or Owner) as long as no PO has consumed it yet — PENDING_APPROVAL
// or APPROVED are both fine; CONSUMED/REJECTED/CANCELLED are not. The row
// is kept (status flip only) so it stays visible for audit.
export async function cancelCentralPurchaseRequest(tx: Executor, actor: Identity, id: string) {
  const [request] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id)).limit(1);
  if (!request) throw new HttpError(404, "Central purchase request not found");
  const warehouse = await assertCentralWarehouse(tx, request.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  if (request.status !== "PENDING_APPROVAL" && request.status !== "APPROVED") {
    throw new HttpError(409, `Cannot cancel an Indent that is already ${request.status}`);
  }
  await tx.update(centralPurchaseRequests).set({ status: "CANCELLED" }).where(eq(centralPurchaseRequests.id, id));
  const [row] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, id));
  return row;
}

// Dec 2026 (Owner-requested restructure: "no option to raise a single PO
// with multiple indents"). Replaces the old exact-match linesEqual gate:
// an Indent (now qty-only, no rate) is "consumable" by a PO as long as
// EVERY one of its lines (by material) is fully covered by the PO's own
// lines for that material — summed across every selected Indent, since a
// single PO can now combine several. Rate/VAT/destination are decided
// fresh at PO time and never compared back to the Indent.
async function assertRequestsConsumable(tx: Executor, requestIds: string[], warehouseId: string, poLines: CentralLineInput[]) {
  if (!requestIds.length) return;
  if (new Set(requestIds).size !== requestIds.length) throw new HttpError(400, "Duplicate Indent in this Purchase Order");
  const poQtyByMaterial = new Map<string, bigint>();
  for (const line of poLines) poQtyByMaterial.set(line.rawMaterialId, (poQtyByMaterial.get(line.rawMaterialId) ?? 0n) + quantity(line.qty, true));
  const requiredQtyByMaterial = new Map<string, bigint>();
  for (const requestId of requestIds) {
    const [request] = await tx.select().from(centralPurchaseRequests).where(eq(centralPurchaseRequests.id, requestId)).limit(1);
    if (!request) throw new HttpError(400, `Indent ${requestId} not found`);
    if (request.status !== "APPROVED") throw new HttpError(409, `Indent is ${request.status}, not an approved, consumable Indent`);
    if (request.warehouseId !== warehouseId) throw new HttpError(400, "Indent does not match this Purchase Order's warehouse");
    for (const line of request.linesJson as CentralLineInput[]) requiredQtyByMaterial.set(line.rawMaterialId, (requiredQtyByMaterial.get(line.rawMaterialId) ?? 0n) + quantity(line.qty, true));
  }
  for (const [rawMaterialId, requiredQty] of requiredQtyByMaterial) {
    const covered = poQtyByMaterial.get(rawMaterialId) ?? 0n;
    if (covered < requiredQty) throw new HttpError(409, `Purchase Order does not cover the full Indent quantity for material ${rawMaterialId}`);
  }
  for (const requestId of requestIds) await tx.update(centralPurchaseRequests).set({ status: "CONSUMED" }).where(and(eq(centralPurchaseRequests.id, requestId), eq(centralPurchaseRequests.status, "APPROVED")));
}

// --- Step 1: Buy (create the Central PO from 0+ APPROVED Indents, or a
// fully direct PO with none at all) ------------------------------------

export async function createCentralPurchaseOrder(tx: Executor, actor: Identity, warehouseId: string, vendorId: string, requestIds: string[], lines: CentralLineInput[], lineExtras: Map<string, CentralPoLineExtra> | undefined, thresholdTsh: string | null) {
  const warehouse = await assertCentralWarehouse(tx, warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  assertModule(actor, "PURCHASE_ORDER");
  const resolvedLines = await resolveAndAuthorizeDestinations(tx, actor, warehouseId, lines);
  await assertCentralVendorEligible(tx, vendorId);
  await assertRequestsConsumable(tx, requestIds, warehouseId, resolvedLines);
  // Dec 2026 (Owner-requested restructure): the value-gate moves here from
  // the old Indent stage — real rate only exists now, once a vendor is
  // actually chosen. A gated PO is created but held PENDING_OWNER_APPROVAL;
  // see approveCentralPurchaseOrder for the Owner's sign-off step, and
  // receiveCentralPo/bill-upload for the guard blocking it from proceeding
  // until approved.
  const valueTsh = computeCentralPurchaseValueTsh(resolvedLines);
  const gated = appliesCentralValueGate(valueTsh, thresholdTsh);

  const id = randomUUID();
  const poNumber = await generatePoNumber(tx);
  await tx.insert(centralPurchaseOrders).values({
    id, poNumber, warehouseId, vendorId, requestId: requestIds[0] ?? null, sourceRequestIds: requestIds, createdById: actor.id,
    status: gated ? "PENDING_OWNER_APPROVAL" : "CREATED", valueTsh,
    approvedById: gated ? null : actor.id, approvedAt: gated ? null : new Date(),
    boughtAt: new Date(),
  });
  await tx.insert(centralPurchaseOrderLines).values(resolvedLines.map((l) => {
    const extra = lineExtras?.get(l.rawMaterialId);
    return { id: randomUUID(), poId: id, rawMaterialId: l.rawMaterialId, qty: l.qty, rate: l.rate, vatPercent: extra?.vatPercent ?? "18", batchNoHint: "", warehouseId: l.warehouseId ?? warehouseId };
  }));
  const [row] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, id));
  return { purchaseOrder: row, lines: resolvedLines, gated };
}

// Dec 2026 (Owner-requested restructure): Owner-only sign-off for a PO the
// value-gate held back at creation time. Flips PENDING_OWNER_APPROVAL ->
// CREATED so Bill Upload / Receive Material can proceed.
export async function approveCentralPurchaseOrder(tx: Executor, actor: Identity, poId: string) {
  assertOwner(actor);
  const [po] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId)).limit(1);
  if (!po) throw new HttpError(404, "Central purchase order not found");
  if (po.status !== "PENDING_OWNER_APPROVAL") throw new HttpError(409, "This purchase order is not pending Owner approval");
  await tx.update(centralPurchaseOrders).set({ status: "CREATED", approvedById: actor.id, approvedAt: new Date() }).where(eq(centralPurchaseOrders.id, poId));
  const [row] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId));
  return row;
}

// Dec 2026 (Owner-requested gap fix: "no way to edit or cancel a PO/Indent
// once created, even before any bill/GRN exists"). A PO can be cancelled
// only while it is still a pure paper commitment — no bill uploaded and no
// GRN/material received yet. The row (and its lines) stay for audit, never
// deleted; any Indents it had consumed stay CONSUMED (they were real
// quantity requests that were genuinely acted on, even if the PO itself is
// now abandoned — re-raising a fresh Indent is the correct next step).
export async function cancelCentralPurchaseOrder(tx: Executor, actor: Identity, poId: string) {
  const [po] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId)).limit(1);
  if (!po) throw new HttpError(404, "Central purchase order not found");
  const warehouse = await assertCentralWarehouse(tx, po.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  if (po.status === "CANCELLED") throw new HttpError(409, "This purchase order is already cancelled");
  if (po.status === "RECEIVED" || po.status === "CLOSED" || po.materialReceivedAt) throw new HttpError(409, "Cannot cancel a purchase order once material has been received");
  assertCentralPoNotBilled(po.billUploadedAt);
  await tx.update(centralPurchaseOrders).set({ status: "CANCELLED" }).where(eq(centralPurchaseOrders.id, poId));
  const [row] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId));
  return row;
}

export function assertCentralPoNotBilled(billUploadedAt: Date | null) {
  if (billUploadedAt) throw new HttpError(409, "Bill already recorded for this Central purchase order");
}
export function assertCentralPoNotReceived(materialReceivedAt: Date | null) {
  if (materialReceivedAt) throw new HttpError(409, "Material already received for this Central purchase order");
}

// Dec 2026 (Owner-requested purchase-flow spec: "GRN ... Batch number entry
// mandatory here. Will also need an additional text field here against
// each line item for notes."). Dec 2026 follow-up (Owner): receive-time qty
// must be a REAL verification entry, not an assumed ordered=received copy —
// the vendor may genuinely short/over-deliver a line. qtyReceived is now
// taken from this input (defaults to the ordered qty in the UI, but is
// editable); batchNo is required only when something was actually received
// on that line (qtyReceived > 0) — a zero-received line has nothing to
// batch-tag. Keyed by rawMaterialId — every Central Purchase line is always
// a real raw material (never a free-text general-purchase line, see the
// schema file's own v1-simplifications note), so this is a safe, exhaustive
// key.
export interface GrnReceiveLineInput { qtyReceived: string; batchNo: string; note: string }
export function parseGrnReceiveLines(value: unknown, poLines: { rawMaterialId: string }[]): Map<string, GrnReceiveLineInput> {
  if (!Array.isArray(value) || value.length !== poLines.length) throw new HttpError(400, `Receive needs a qty and batch number for exactly these ${poLines.length} line(s)`);
  const known = new Set(poLines.map((l) => l.rawMaterialId));
  const result = new Map<string, GrnReceiveLineInput>();
  for (const [i, raw] of value.entries()) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `Invalid receive line ${i + 1}`);
    const entry = raw as Record<string, unknown>;
    allowedFields(entry, ["rawMaterialId", "qtyReceived", "batchNo", "note"]);
    const rawMaterialId = string(entry.rawMaterialId, `line ${i + 1} rawMaterialId`);
    if (!known.has(rawMaterialId)) throw new HttpError(400, `Line ${i + 1} rawMaterialId does not match any line on this purchase order`);
    if (result.has(rawMaterialId)) throw new HttpError(400, `Line ${i + 1} duplicates an earlier line`);
    if (entry.qtyReceived === undefined || entry.qtyReceived === null) throw new HttpError(400, `Line ${i + 1} needs a received qty`);
    const qtyReceived = numeric(entry.qtyReceived, `line ${i + 1} qtyReceived`);
    const batchNo = string(entry.batchNo, `line ${i + 1} batchNo`, 50);
    if (quantity(qtyReceived, true) > 0n && !batchNo.trim()) throw new HttpError(400, `Line ${i + 1} needs a batch number — something was actually received on it`);
    const note = entry.note === undefined || entry.note === null ? "" : string(entry.note, `line ${i + 1} note`, 500);
    result.set(rawMaterialId, { qtyReceived, batchNo, note });
  }
  if (result.size !== known.size) throw new HttpError(400, "Every purchase order line needs a receive entry");
  return result;
}

// --- Step 3: Material Receive (creates a GRN, no stock posted yet) --------

export async function receiveCentralPo(tx: Executor, actor: Identity, poId: string, receiveLines: Map<string, GrnReceiveLineInput>) {
  assertModule(actor, "PURCHASE_ORDER");
  const [po] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId)).limit(1);
  if (!po) throw new HttpError(404, "Central purchase order not found");
  if (po.status === "PENDING_OWNER_APPROVAL") throw new HttpError(409, "This purchase order needs Owner approval before Material can be received");
  const warehouse = await assertCentralWarehouse(tx, po.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  assertCentralPoNotReceived(po.materialReceivedAt);
  const lines = await tx.select().from(centralPurchaseOrderLines).where(eq(centralPurchaseOrderLines.poId, poId));
  if (!lines.length) throw new Error("Central purchase order has no lines");
  for (const l of lines) if (!receiveLines.has(l.rawMaterialId)) throw new HttpError(400, "Every purchase order line needs a receive entry");
  // Dec 2026 (mixed-destination PO): a PO's lines may each target a
  // different warehouse (Central vs Base Kitchen) — re-check access per
  // distinct type actually present before letting this receive proceed.
  await resolveAndAuthorizeDestinations(tx, actor, po.warehouseId, lines.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qty, rate: l.rate, warehouseId: l.warehouseId ?? undefined })));

  const grnId = randomUUID();
  await tx.insert(centralGrns).values({ id: grnId, poId, warehouseId: po.warehouseId, receivedById: actor.id, qualityResult: "PENDING" });
  await tx.insert(centralGrnLines).values(lines.map((l) => {
    const receive = receiveLines.get(l.rawMaterialId)!;
    return { id: randomUUID(), grnId, rawMaterialId: l.rawMaterialId, qtyOrdered: l.qty, qtyReceived: receive.qtyReceived, rateOrdered: l.rate, batchNo: receive.batchNo, note: receive.note, warehouseId: l.warehouseId ?? po.warehouseId };
  }));
  await tx.update(centralPurchaseOrders).set({ materialReceivedAt: new Date(), status: "RECEIVED" }).where(eq(centralPurchaseOrders.id, poId));

  const [grn] = await tx.select().from(centralGrns).where(eq(centralGrns.id, grnId));
  const grnLines = await tx.select().from(centralGrnLines).where(eq(centralGrnLines.grnId, grnId));
  return { grn, lines: grnLines };
}

// Dec 2026 (Owner-requested purchase-flow spec: "GRN ... Option to select
// multiple POs" — a vendor's single delivery trip can cover several POs at
// once). Deliberately a thin loop over the existing, already-battle-tested
// receiveCentralPo — every PO still gets its own real GRN row (so quality/
// invoice/3-way-match/payment stay exactly one-PO-at-a-time, unchanged and
// zero regression risk); this just lets the Owner do the data entry for
// several POs in one screen/click instead of repeating the whole flow per
// PO. All POs in one batch must share the same vendor (a real multi-PO
// receive is "this vendor's truck brought several orders at once", never
// an arbitrary mix of unrelated vendors).
export async function receiveCentralPosBatch(tx: Executor, actor: Identity, items: { poId: string; receiveLines: Map<string, GrnReceiveLineInput> }[]) {
  if (!items.length) throw new HttpError(400, "Select at least one purchase order to receive");
  if (new Set(items.map((i) => i.poId)).size !== items.length) throw new HttpError(400, "Duplicate purchase order in this batch");
  const vendorIds = new Set<string>();
  for (const item of items) {
    const [po] = await tx.select({ vendorId: centralPurchaseOrders.vendorId }).from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, item.poId)).limit(1);
    if (!po) throw new HttpError(404, `Central purchase order ${item.poId} not found`);
    vendorIds.add(po.vendorId);
  }
  if (vendorIds.size > 1) throw new HttpError(400, "All purchase orders in one receive batch must be from the same vendor");
  const results: { grn: typeof centralGrns.$inferSelect; lines: (typeof centralGrnLines.$inferSelect)[] }[] = [];
  for (const item of items) results.push(await receiveCentralPo(tx, actor, item.poId, item.receiveLines));
  return { received: results };
}

// --- Quality check: PASS/FAIL/PARTIAL -> credits Central warehouse stock --

export interface CentralQualityLineInput { lineId: string; qtyFailed: string }
export async function recordCentralGrnQuality(tx: Executor, actor: Identity, grnId: string, result: "PASS" | "FAIL" | "PARTIAL", note: string, failedLines: CentralQualityLineInput[]) {
  assertModule(actor, "PURCHASE_ORDER");
  assertModule(actor, "WAREHOUSE_TRANSFER");
  const [grn] = await tx.select().from(centralGrns).where(eq(centralGrns.id, grnId)).limit(1);
  if (!grn) throw new HttpError(404, "Central GRN not found");
  const warehouse = await assertCentralWarehouse(tx, grn.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  if (grn.qualityResult !== "PENDING") throw new HttpError(409, "Quality already recorded for this GRN");
  const lines = await tx.select().from(centralGrnLines).where(eq(centralGrnLines.grnId, grnId));
  // Dec 2026 (mixed-destination PO): re-check access per distinct
  // destination type among this GRN's own lines before crediting stock —
  // the manager recording quality might differ from whoever received it.
  await resolveAndAuthorizeDestinations(tx, actor, grn.warehouseId, lines.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qtyOrdered, rate: l.rateOrdered, warehouseId: l.warehouseId ?? undefined })));
  if (result !== "PASS" && !failedLines.length) throw new HttpError(400, "FAIL/PARTIAL requires at least one failed line");
  if (result === "PASS" && failedLines.length) throw new HttpError(400, "PASS cannot have failed lines");

  const failedByLine = new Map(failedLines.map((f) => [f.lineId, f.qtyFailed]));
  for (const line of lines) {
    const qtyFailed = failedByLine.get(line.id);
    if (qtyFailed === undefined) continue;
    if (quantity(qtyFailed, true) > quantity(line.qtyReceived, true)) throw new HttpError(400, `qtyFailed exceeds qtyReceived for line ${line.id}`);
    await tx.update(centralGrnLines).set({ qtyFailed }).where(eq(centralGrnLines.id, line.id));
  }

  // Dec 2026 (real-use audit fix): exact accepted-value accumulation for
  // postCentralGrnAcceptedJournal below — same bigint-scale discipline as
  // grn-quality.ts's branch-level equivalent (qty scale 3 x rate scale 2,
  // summed before rounding once at the end).
  let acceptedValueNumerator = 0n;
  for (const line of lines) {
    const qtyFailed = failedByLine.get(line.id) ?? "0";
    const accepted = quantity(line.qtyReceived, true) - quantity(qtyFailed, true);
    if (accepted <= 0n) continue;
    const [whole, fraction = ""] = line.rateOrdered.split(".");
    const rateCenti = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
    acceptedValueNumerator += accepted * rateCenti;
  }
  const acceptedValueCenti = (acceptedValueNumerator + 500n) / 1000n;
  const acceptedValueTsh = `${acceptedValueCenti / 100n}.${(acceptedValueCenti % 100n).toString().padStart(2, "0")}`;

  for (const line of lines) {
    const qtyFailed = failedByLine.get(line.id) ?? "0";
    const accepted = quantity(line.qtyReceived, true) - quantity(qtyFailed, true);
    if (accepted > 0n) {
      // Dec 2026 (mixed-destination PO): credit THIS line's own destination,
      // not blindly the GRN header's warehouseId — a single GRN can now
      // contain lines bound for both Central Warehouse and Base Kitchen.
      const destWarehouseId = line.warehouseId ?? grn.warehouseId;
      await creditWarehouseStock(tx, destWarehouseId, line.rawMaterialId, decimal(accepted));
      await creditLocatedBatch(tx, { warehouseId: destWarehouseId }, line.rawMaterialId, decimal(accepted), parseBatchInput(line.batchNo ? { batchNo: line.batchNo } : {}, false), { actorId: actor.id, sourceType: "CENTRAL_GRN", sourceId: grnId }, { unitCostTsh: line.rateOrdered });
    }
    // Dec 2026 (Owner-requested improvement: "FAIL/PARTIAL quality → vendor
    // refund claim — auto-trigger"). A real shortfall/failure auto-logs a
    // claim row for Accounts to follow up on — see centralVendorClaims'
    // own comment for why this is a separate log, not the branch debit-note
    // pipeline.
    if (quantity(qtyFailed, true) > 0n) {
      const [po] = await tx.select({ vendorId: centralPurchaseOrders.vendorId }).from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, grn.poId)).limit(1);
      if (po) {
        const [whole, fraction = ""] = line.rateOrdered.split(".");
        const rateCenti = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
        const valueCenti = (quantity(qtyFailed, true) * rateCenti + 500n) / 1000n;
        const valueTsh = `${valueCenti / 100n}.${(valueCenti % 100n).toString().padStart(2, "0")}`;
        await tx.insert(centralVendorClaims).values({ id: randomUUID(), poId: grn.poId, grnId, vendorId: po.vendorId, rawMaterialId: line.rawMaterialId, qtyFailed, valueTsh, reason: result === "FAIL" ? "Full line failed quality check" : "Partial shortfall/quality failure" });
      }
    }
  }

  await tx.update(centralGrns).set({ qualityResult: result, qualityNote: note }).where(eq(centralGrns.id, grnId));
  await postCentralGrnAcceptedJournal(tx, actor, { id: grnId }, acceptedValueTsh);
  const [updated] = await tx.select().from(centralGrns).where(eq(centralGrns.id, grnId));
  const updatedLines = await tx.select().from(centralGrnLines).where(eq(centralGrnLines.grnId, grnId));
  return { grn: updated, lines: updatedLines };
}

// --- Vendor invoice + 3-way match ------------------------------------------

export interface CreateCentralInvoiceDocument { blobPathname: string; contentType: string }
// Dec 2026 (Owner-requested trust/accountability fix): see
// assertVendorInvoiceNumberNotDuplicated's twin in vendor-invoices.ts for the
// full rationale. This is the Central Warehouse pipeline's own mirror —
// checks the Central table first, then the branch table, since a vendor can
// have POs under either pipeline. Deliberately a separate, duplicated
// function (not a shared import) — same "complete isolation, never share
// server logic across the two pipelines" convention as the rest of this file.
async function findDuplicateCentralVendorInvoiceNumber(tx: Executor, vendorId: string, invoiceNumber: string) {
  const [centralHit] = await tx.select({ poId: centralVendorInvoices.poId, uploadedAt: centralVendorInvoices.uploadedAt })
    .from(centralVendorInvoices)
    .where(and(eq(centralVendorInvoices.vendorId, vendorId), eq(centralVendorInvoices.invoiceNumber, invoiceNumber)))
    .limit(1);
  if (centralHit) {
    const [po] = await tx.select({ poNumber: centralPurchaseOrders.poNumber }).from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, centralHit.poId)).limit(1);
    return { poNumber: po?.poNumber ?? centralHit.poId, recordedAt: centralHit.uploadedAt };
  }
  const [branchHit] = await tx.select({ poId: vendorInvoices.poId, uploadedAt: vendorInvoices.uploadedAt })
    .from(vendorInvoices)
    .where(and(eq(vendorInvoices.vendorId, vendorId), eq(vendorInvoices.invoiceNumber, invoiceNumber)))
    .limit(1);
  if (branchHit) {
    const [po] = await tx.select({ poNumber: purchaseOrders.poNumber }).from(purchaseOrders).where(eq(purchaseOrders.id, branchHit.poId)).limit(1);
    return { poNumber: po?.poNumber ?? branchHit.poId, recordedAt: branchHit.uploadedAt };
  }
  return null;
}
export async function assertCentralVendorInvoiceNumberNotDuplicated(tx: Executor, vendorId: string, invoiceNumber: string) {
  const dup = await findDuplicateCentralVendorInvoiceNumber(tx, vendorId, invoiceNumber);
  if (dup) {
    const date = new Date(dup.recordedAt).toISOString().slice(0, 10);
    throw new HttpError(409, `Invoice ${invoiceNumber} was already recorded for this vendor against a different PO (${dup.poNumber}) on ${date} — check it is not a duplicate before continuing.`);
  }
}
export async function createCentralVendorInvoice(tx: Executor, actor: Identity, poId: string, input: Record<string, unknown>, document: CreateCentralInvoiceDocument) {
  assertModule(actor, "PURCHASE_ORDER");
  const [po] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId)).limit(1);
  if (!po) throw new HttpError(404, "Central purchase order not found");
  const warehouse = await assertCentralWarehouse(tx, po.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  if (po.status !== "RECEIVED") throw new HttpError(409, "Material must be received before recording an invoice");
  const [grn] = await tx.select().from(centralGrns).where(eq(centralGrns.poId, poId)).limit(1);
  if (!grn || grn.qualityResult === "PENDING") throw new HttpError(409, "Quality check must be recorded before recording an invoice");
  const [existing] = await tx.select({ id: centralVendorInvoices.id }).from(centralVendorInvoices).where(eq(centralVendorInvoices.poId, poId)).limit(1);
  if (existing) throw new HttpError(409, "An invoice is already recorded for this purchase order");

  const parsed = parseInvoiceInput(input);
  await assertCentralVendorInvoiceNumberNotDuplicated(tx, po.vendorId, parsed.invoiceNumber);
  const poLines = await tx.select({ qty: centralPurchaseOrderLines.qty, rate: centralPurchaseOrderLines.rate }).from(centralPurchaseOrderLines).where(eq(centralPurchaseOrderLines.poId, poId));
  const grnLines = await tx.select({ qtyReceived: centralGrnLines.qtyReceived, qtyFailed: centralGrnLines.qtyFailed, rateOrdered: centralGrnLines.rateOrdered }).from(centralGrnLines).where(eq(centralGrnLines.grnId, grn.id));
  const match = computeThreeWayMatch({ poLines, grnLines, invoiceAmount: parsed.amount, taxAdjustmentInr: parsed.taxAdjustmentInr });

  const invoiceId = randomUUID();
  await tx.insert(centralVendorInvoices).values({
    id: invoiceId, poId, warehouseId: po.warehouseId, vendorId: po.vendorId,
    invoiceNumber: parsed.invoiceNumber, amount: parsed.amount, taxAdjustmentInr: parsed.taxAdjustmentInr, taxAdjustmentNote: parsed.taxAdjustmentNote,
    blobPathname: document.blobPathname, contentType: document.contentType, submittedById: actor.id,
  });
  const matchId = randomUUID();
  await tx.insert(centralThreeWayMatch).values({
    id: matchId, warehouseId: po.warehouseId, poId, grnId: grn.id, invoiceId,
    poTotalInr: match.poTotalInr, grnAcceptedTotalInr: match.grnAcceptedTotalInr, invoiceAdjustedTotalInr: match.invoiceAdjustedTotalInr,
    matched: match.matched, mismatchReason: match.mismatchReason,
    paymentStatus: match.matched ? "PENDING" : "THREE_WAY_LOCKED", lockedAt: match.matched ? null : new Date(),
  });
  const [invoice] = await tx.select().from(centralVendorInvoices).where(eq(centralVendorInvoices.id, invoiceId));
  const [matchRow] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.invoiceId, invoiceId));
  return { invoice, match: matchRow };
}

export async function readCentralPoInvoice(tx: Executor, poId: string) {
  const [invoice] = await tx.select().from(centralVendorInvoices).where(eq(centralVendorInvoices.poId, poId)).limit(1);
  if (!invoice) return { invoice: null, match: null };
  const [match] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.invoiceId, invoice.id)).limit(1);
  return { invoice, match: match ?? null };
}

// Dec 2026 security-audit fix (HIGH): a shared, reusable per-PO scope guard
// for GET routes keyed off orders/[id] — resolves the PO's own warehouse and
// asserts the actor manages THAT warehouse (or is Owner). Without this,
// assertAnyWarehouseManagerRole alone lets a CENTRAL_STORE_MGR read a Base
// Kitchen PO's invoice/match/document just by knowing its id.
export async function assertCentralPoWarehouseAccess(tx: Executor, actor: Identity, poId: string) {
  const [po] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId)).limit(1);
  if (!po) throw new HttpError(404, "Central purchase order not found");
  if (actor.role !== "SUPER_ADMIN") {
    const warehouse = await assertCentralWarehouse(tx, po.warehouseId);
    assertWarehouseManagerAccess(actor, warehouse.type);
  }
  return po;
}

export async function approveCentralThreeWayPayment(tx: Executor, actor: Identity, poId: string) {
  assertModule(actor, "ACCOUNTS_EXPENSES");
  const [row] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.poId, poId)).limit(1);
  if (!row) throw new HttpError(404, "No invoice/3-way match recorded for this purchase order");
  const warehouse = await assertCentralWarehouse(tx, row.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  if (!row.matched) throw new HttpError(409, "PO, GRN and invoice do not match; cannot approve payment");
  if (row.paymentStatus !== "PENDING") throw new HttpError(409, `Payment is already ${row.paymentStatus}`);
  await tx.update(centralThreeWayMatch).set({ paymentStatus: "APPROVED", approvedById: actor.id, approvedAt: new Date() }).where(eq(centralThreeWayMatch.id, row.id));
  const [updated] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.id, row.id));
  return { match: updated };
}

// Dec 2026 (Owner-requested gap fix: "a THREE_WAY_LOCKED PO permanently
// blocks payment with no documented or coded recovery path"). Lets the same
// role that can approve/pay (ACCOUNTS_EXPENSES) correct the recorded
// invoice amount/tax adjustment on a LOCKED match and re-run the exact same
// 3-way comparison used at creation time — this is the real way out of a
// stuck THREE_WAY_LOCKED PO (e.g. the invoice was mistyped, or the PO's own
// rate was wrong — see this function's own worked example below). Only
// ever usable while the match is actually THREE_WAY_LOCKED, never on an
// already-PENDING/APPROVED/PAID one (those go through the normal payment
// steps instead, never silently re-opened here).
//
// Worked example this unblocks: a PO line was created with rate "0" (bad
// test data), so the GRN-accepted value computed to 0, but a real nonzero
// vendor invoice amount was then recorded — the two numbers can never
// match no matter how many times the invoice is retyped. The PO's own
// locked line rate is NOT editable after the fact (rates are locked at
// PO-creation time by design, see centralPurchaseOrderLines' own comment),
// so the correct fix for THAT specific case is to re-record the invoice
// amount to equal the real GRN-accepted value (0 or whatever it should
// genuinely be) — the UI surfaces this explicitly rather than pretending
// the invoice number was the mistake.
export async function resubmitCentralVendorInvoice(tx: Executor, actor: Identity, poId: string, input: Record<string, unknown>) {
  assertModule(actor, "ACCOUNTS_EXPENSES");
  const [po] = await tx.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, poId)).limit(1);
  if (!po) throw new HttpError(404, "Central purchase order not found");
  const warehouse = await assertCentralWarehouse(tx, po.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  const [invoice] = await tx.select().from(centralVendorInvoices).where(eq(centralVendorInvoices.poId, poId)).limit(1);
  if (!invoice) throw new HttpError(404, "No invoice recorded for this purchase order yet");
  const [match] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.poId, poId)).limit(1);
  if (!match) throw new HttpError(404, "No 3-way match recorded for this purchase order");
  if (match.paymentStatus !== "THREE_WAY_LOCKED") throw new HttpError(409, "This purchase order is not locked on a 3-way mismatch — nothing to correct");

  const parsed = parseInvoiceInput(input);
  const [grn] = await tx.select().from(centralGrns).where(eq(centralGrns.poId, poId)).limit(1);
  if (!grn) throw new HttpError(409, "No GRN recorded for this purchase order");
  const poLines = await tx.select({ qty: centralPurchaseOrderLines.qty, rate: centralPurchaseOrderLines.rate }).from(centralPurchaseOrderLines).where(eq(centralPurchaseOrderLines.poId, poId));
  const grnLines = await tx.select({ qtyReceived: centralGrnLines.qtyReceived, qtyFailed: centralGrnLines.qtyFailed, rateOrdered: centralGrnLines.rateOrdered }).from(centralGrnLines).where(eq(centralGrnLines.grnId, grn.id));
  const recomputed = computeThreeWayMatch({ poLines, grnLines, invoiceAmount: parsed.amount, taxAdjustmentInr: parsed.taxAdjustmentInr });

  await tx.update(centralVendorInvoices).set({
    invoiceNumber: parsed.invoiceNumber, amount: parsed.amount, taxAdjustmentInr: parsed.taxAdjustmentInr, taxAdjustmentNote: parsed.taxAdjustmentNote, submittedById: actor.id, uploadedAt: new Date(),
  }).where(eq(centralVendorInvoices.id, invoice.id));
  await tx.update(centralThreeWayMatch).set({
    invoiceAdjustedTotalInr: recomputed.invoiceAdjustedTotalInr, matched: recomputed.matched, mismatchReason: recomputed.mismatchReason,
    paymentStatus: recomputed.matched ? "PENDING" : "THREE_WAY_LOCKED", lockedAt: recomputed.matched ? null : new Date(),
  }).where(eq(centralThreeWayMatch.id, match.id));

  const [updatedInvoice] = await tx.select().from(centralVendorInvoices).where(eq(centralVendorInvoices.id, invoice.id));
  const [updatedMatch] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.id, match.id));
  return { invoice: updatedInvoice, match: updatedMatch };
}

// Dec 2026 (Owner-requested gap fix: "Mark resolved" has zero financial
// linkage and can mislead Accounts into thinking money was recovered").
// Renamed in spirit (and in the UI label) to an honest acknowledgement that
// manual follow-up actually happened — resolutionType is now a REQUIRED
// record of what that follow-up actually was. Still deliberately does NOT
// post a ledger entry/offset (that full accounting linkage is out of scope
// for this pass — a real future extension would debit a vendor-receivable
// account here when resolutionType is CREDITED_NEXT_INVOICE).
export async function acknowledgeCentralVendorClaim(tx: Executor, actor: Identity, claimId: string, resolutionType: "CREDITED_NEXT_INVOICE" | "WRITTEN_OFF" | "OTHER", resolutionNote: string) {
  assertModule(actor, "PURCHASE_ORDER");
  assertOwner(actor);
  const [claim] = await tx.select().from(centralVendorClaims).where(eq(centralVendorClaims.id, claimId)).limit(1);
  if (!claim) throw new HttpError(404, "Claim not found");
  if (claim.resolvedAt) throw new HttpError(409, "Claim already acknowledged");
  await tx.update(centralVendorClaims).set({ resolvedAt: new Date(), resolvedById: actor.id, resolutionType, resolutionNote }).where(eq(centralVendorClaims.id, claimId));
  const [row] = await tx.select().from(centralVendorClaims).where(eq(centralVendorClaims.id, claimId));
  return row;
}

// Single state-flip evidence (amount/date/method not separately captured in
// v1 — see the schema file's comment on why this is simpler than GAP-017's
// vendor-payments.ts). Owner/Accounts can extend to full evidence later.
export async function markCentralThreeWayPaid(tx: Executor, actor: Identity, poId: string, rawInput: Record<string, unknown> = {}) {
  assertModule(actor, "ACCOUNTS_EXPENSES");
  const [row] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.poId, poId)).limit(1);
  if (!row) throw new HttpError(404, "No invoice/3-way match recorded for this purchase order");
  const warehouse = await assertCentralWarehouse(tx, row.warehouseId);
  assertWarehouseManagerAccess(actor, warehouse.type);
  if (row.paymentStatus !== "APPROVED") throw new HttpError(409, "Payment must be APPROVED before it can be marked paid");
  // Dec 2026 (real-use audit fix): paymentMethod now required so the real
  // cash-out journal entry (postCentralVendorPaymentJournal) can debit the
  // right Cash/Bank account — previously this was a bare status flip with
  // no financial trace at all.
  const paymentMethod = string(rawInput.paymentMethod, "paymentMethod", 20);
  if (!["CASH", "BANK_TRANSFER", "CHEQUE", "MOBILE_MONEY", "CC"].includes(paymentMethod)) throw new HttpError(400, "Invalid paymentMethod");
  await tx.update(centralThreeWayMatch).set({ paymentStatus: "PAID", paidById: actor.id, paidAt: new Date(), paymentMethod: paymentMethod as "CASH" | "BANK_TRANSFER" | "CHEQUE" | "MOBILE_MONEY" | "CC" }).where(eq(centralThreeWayMatch.id, row.id));
  await postCentralVendorPaymentJournal(tx, actor, { id: row.id, paymentMethod }, row.invoiceAdjustedTotalInr);
  const [updated] = await tx.select().from(centralThreeWayMatch).where(eq(centralThreeWayMatch.id, row.id));
  return { match: updated };
}
