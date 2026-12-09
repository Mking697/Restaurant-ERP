import { and, desc, eq, gte, inArray, sum } from "drizzle-orm";
import { grnLines, grns, indents, indentLines } from "../../db/schema/purchase";
import { stockTransfers } from "../../db/schema/warehouses";
import { semiFgTransfers } from "../../db/schema/semi-fg-transfers";
import { vendorRates } from "../../db/schema/vendors";
import { numeric, string } from "./http";
import { HttpError } from "./permissions";
import type { Executor } from "./auth";
import { decimal, quantity } from "./production-quantity";
import { nextDisplayNumber } from "./display-sequences";
import { businessDateString } from "./business-calendar";

// Pure, side-effect-free validation/shaping helpers for the Indent + PO
// workflow — kept out of the route handlers so they can be unit tested
// directly (same convention as workforce-policy.ts / expenses.ts).

export function allowedFields(input: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(input).some((k) => !allowed.includes(k))) throw new HttpError(400, "Unexpected field");
}

export const INDENT_LINE_MAX = 50;
export const PO_LINE_MAX = 50;

export const INDENT_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "PO_RAISED"] as const;
export const PO_STATUSES = ["CREATED", "SENT", "DISPATCHED", "PARTIALLY_RECEIVED", "RECEIVED", "CLOSED"] as const;
export const GRN_STATUSES = ["PENDING", "RECEIVED", "QUALITY_HOLD", "APPROVED"] as const;

export function parseStatusFilter<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  if (!value) return undefined;
  if (!(allowed as readonly string[]).includes(value)) throw new HttpError(400, "Invalid status filter");
  return value as T;
}

export interface ParsedIndentLine { lineType: "RAW" | "PREPARED"; rawMaterialId: string | null; menuItemId: string | null; qty: string; }
// Dec 2026 (Requisition -> Indent merge): a line is now EITHER a raw
// material (unchanged shape) OR a PREPARED/Semi-FG menu item — mirrors
// internalRequisitionLines' own RAW/PREPARED split exactly. `lineType`
// defaults to RAW when omitted, so every pre-merge caller/test that only
// ever sent `{ rawMaterialId, qty }` keeps working unchanged.
export function parseIndentLines(value: unknown): ParsedIndentLine[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > INDENT_LINE_MAX) {
    throw new HttpError(400, `Indent needs 1-${INDENT_LINE_MAX} lines`);
  }
  return value.map((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `Invalid line ${i + 1}`);
    const line = raw as Record<string, unknown>;
    allowedFields(line, ["lineType", "rawMaterialId", "menuItemId", "qty"]);
    const lineType = line.lineType === "PREPARED" ? "PREPARED" : line.lineType === undefined || line.lineType === "RAW" ? "RAW" : (() => { throw new HttpError(400, `line ${i + 1} lineType must be RAW or PREPARED`); })();
    const qty = numeric(line.qty, `line ${i + 1} qty`);
    if (Number(qty) <= 0) throw new HttpError(400, `Line ${i + 1} qty must be greater than zero`);
    if (lineType === "PREPARED") {
      if (line.rawMaterialId !== undefined && line.rawMaterialId !== null) throw new HttpError(400, `Line ${i + 1}: a PREPARED line cannot reference a raw material`);
      const menuItemId = string(line.menuItemId, `line ${i + 1} menuItemId`);
      return { lineType, rawMaterialId: null, menuItemId, qty };
    }
    if (line.menuItemId !== undefined && line.menuItemId !== null) throw new HttpError(400, `Line ${i + 1}: a RAW line cannot reference a menu item`);
    const rawMaterialId = string(line.rawMaterialId, `line ${i + 1} rawMaterialId`);
    return { lineType, rawMaterialId, menuItemId: null, qty };
  });
}

export interface ParsedPoLine { rawMaterialId: string | null; itemDescription: string; qty: string; rate: string; }
export function parsePoLines(value: unknown, isGeneralPurchase: boolean): ParsedPoLine[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > PO_LINE_MAX) {
    throw new HttpError(400, `Purchase order needs 1-${PO_LINE_MAX} lines`);
  }
  return value.map((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `Invalid line ${i + 1}`);
    const line = raw as Record<string, unknown>;
    allowedFields(line, ["rawMaterialId", "itemDescription", "qty", "rate"]);
    const qty = numeric(line.qty, `line ${i + 1} qty`);
    if (Number(qty) <= 0) throw new HttpError(400, `Line ${i + 1} qty must be greater than zero`);
    const rate = numeric(line.rate, `line ${i + 1} rate`);
    if (isGeneralPurchase) {
      if (line.rawMaterialId !== undefined && line.rawMaterialId !== null) {
        throw new HttpError(400, `Line ${i + 1}: general purchase lines cannot reference a raw material`);
      }
      const itemDescription = string(line.itemDescription, `line ${i + 1} itemDescription`, 300);
      return { rawMaterialId: null, itemDescription, qty, rate };
    }
    if (line.itemDescription !== undefined && line.itemDescription !== null && line.itemDescription !== "") {
      throw new HttpError(400, `Line ${i + 1}: store purchase lines must reference a raw material, not free text`);
    }
    const rawMaterialId = string(line.rawMaterialId, `line ${i + 1} rawMaterialId`);
    return { rawMaterialId, itemDescription: "", qty, rate };
  });
}

export function parseGeneralPurchase(value: unknown): boolean {
  if (typeof value !== "boolean") throw new HttpError(400, "isGeneralPurchase must be a boolean");
  return value;
}

// GAP-005: the real COUNTED quantity at material-receive time may be LESS
// than what was ordered (vendor shortage) — qtyOrdered and qtyReceived are
// genuinely different numbers, not a copy of one another. Keyed the same
// way a PO line is addressed (rawMaterialId for a store line, itemDescription
// for a general-purchase line). Omitting a line's entry keeps the old
// default (received == the full cap passed in) for full back-compat.
// `poLines` here is really "the cap for THIS receive" — on a PO's FIRST
// receive that's simply the ordered qty; on a later delivery against a
// PARTIALLY_RECEIVED PO, the caller passes the REMAINING outstanding qty
// instead (see computeOutstandingReceive below) — this function itself is
// agnostic to which, it just enforces "cannot exceed the cap given".
export function parseReceiveLines(value: unknown, poLines: { rawMaterialId: string | null; itemDescription: string; qty: string }[]): Map<string, string> {
  const result = new Map<string, string>();
  const keyOf = (l: { rawMaterialId: string | null; itemDescription: string }) => l.rawMaterialId ?? `desc:${l.itemDescription}`;
  if (value === undefined || value === null) return result;
  if (!Array.isArray(value)) throw new HttpError(400, "lines must be an array");
  const byKey = new Map(poLines.map((l) => [keyOf(l), l]));
  const seen = new Set<string>();
  for (const [i, raw] of value.entries()) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new HttpError(400, `Invalid receive line ${i + 1}`);
    const line = raw as Record<string, unknown>;
    allowedFields(line, ["rawMaterialId", "itemDescription", "qtyReceived"]);
    const key = line.rawMaterialId !== undefined && line.rawMaterialId !== null ? string(line.rawMaterialId, `line ${i + 1} rawMaterialId`) : `desc:${string(line.itemDescription, `line ${i + 1} itemDescription`, 300)}`;
    const poLine = byKey.get(key);
    if (!poLine) throw new HttpError(400, `Receive line ${i + 1} does not match any line on this purchase order`);
    if (seen.has(key)) throw new HttpError(400, `Receive line ${i + 1} duplicates an earlier line`);
    seen.add(key);
    const qtyReceived = numeric(line.qtyReceived, `line ${i + 1} qtyReceived`);
    if (Number(qtyReceived) < 0) throw new HttpError(400, `Line ${i + 1} qtyReceived cannot be negative`);
    if (quantity(qtyReceived, true) > quantity(poLine.qty, true)) throw new HttpError(400, `Line ${i + 1} qtyReceived (${qtyReceived}) cannot exceed the remaining outstanding quantity (${poLine.qty})`);
    result.set(key, qtyReceived);
  }
  return result;
}

// GAP-005 multi-delivery follow-up: a PO can now be received across SEVERAL
// GRNs. Computes, per PO line, what's still outstanding = ordered - sum of
// every PRIOR GRN's qtyReceived for that same line (exact decimal, never
// floating point — same Map<string,bigint> aggregation convention as
// assertPoMatchesIndent). Lines fully received (remaining 0) are DROPPED
// from the returned array — they cannot be the target of a further receive.
export function computeOutstandingReceive(
  poLines: { rawMaterialId: string | null; itemDescription: string; qty: string }[],
  priorGrnLines: { rawMaterialId: string | null; itemDescription: string; qtyReceived: string }[]
): { rawMaterialId: string | null; itemDescription: string; qty: string }[] {
  const keyOf = (l: { rawMaterialId: string | null; itemDescription: string }) => l.rawMaterialId ?? `desc:${l.itemDescription}`;
  const received = new Map<string, bigint>();
  for (const line of priorGrnLines) {
    const key = keyOf(line);
    received.set(key, (received.get(key) ?? 0n) + quantity(line.qtyReceived, true));
  }
  return poLines
    .map((l) => {
      const remaining = quantity(l.qty, true) - (received.get(keyOf(l)) ?? 0n);
      if (remaining < 0n) throw new HttpError(409, "Received quantity exceeds ordered quantity; reconcile this purchase order first");
      return { rawMaterialId: l.rawMaterialId, itemDescription: l.itemDescription, qty: decimal(remaining) };
    })
    .filter((l) => Number(l.qty) > 0);
}

// A PO is still receivable as long as at least one line has a remaining
// outstanding quantity > 0. Once every line is fully received, a further
// receive attempt is rejected outright (there's nothing left to receive).
export function assertPoReceivable(outstanding: { qty: string }[]) {
  if (!outstanding.length) throw new HttpError(409, "This purchase order has already been fully received");
}

export function parsePoIndentId(value: unknown, isGeneralPurchase: boolean): string | null {
  const id = value === undefined || value === null || value === "" ? null : string(value, "indentId");
  if (isGeneralPurchase && id) throw new HttpError(400, "General purchases cannot reference an Indent");
  if (!isGeneralPurchase && !id) throw new HttpError(400, "Store purchases require an APPROVED indent");
  return id;
}

// Compare integer thousandths, never binary floating-point sums. Duplicate
// materials in either document count toward the same approved quantity.
export function assertPoMatchesIndent(lines: Pick<ParsedPoLine, "rawMaterialId" | "qty">[], approved: ParsedIndentLine[]) {
  const aggregate = (items: Pick<ParsedPoLine, "rawMaterialId" | "qty">[]) => {
    const totals = new Map<string, bigint>();
    if (!items.length) throw new HttpError(400, "Approved indent must contain materials");
    for (const line of items) {
      const id = string(line.rawMaterialId, "rawMaterialId");
      const [whole, fraction = ""] = numeric(line.qty, "qty").split(".");
      const qty = BigInt(whole) * BigInt(1000) + BigInt(fraction.padEnd(3, "0"));
      if (qty <= BigInt(0)) throw new HttpError(400, "Quantity must be greater than zero");
      totals.set(id, (totals.get(id) ?? BigInt(0)) + qty);
    }
    return totals;
  };
  const actual = aggregate(lines), expected = aggregate(approved);
  if (actual.size !== expected.size || [...expected].some(([id, qty]) => actual.get(id) !== qty)) {
    throw new HttpError(400, "PO materials and quantities must exactly match the approved indent");
  }
}

export async function generatePoNumber(tx: Executor): Promise<string> {
  // Dec 2026 (Owner request): a single GLOBAL sequential counter — not
  // per-warehouse — because poNumber must stay globally unique across both
  // the CENTRAL and BASE_KITCHEN warehouses (there is no branch to scope
  // this by; a PO belongs to a warehouse, and there are only two of those).
  // The counter itself NEVER resets (Owner's own earlier instruction:
  // "Indent No./Order No. simple/sequential ho, 0001 se start, kabhi reset
  // na ho") — Dec 2026 purchase-flow spec separately asked for a
  // YYMMDD-prefixed number "for eg. today's date is 261209"; the Owner's
  // resolution when the two conflicted was to keep both: prefix today's
  // business date (YYMMDD, Tanzania EAT) onto the SAME never-resetting
  // counter, e.g. "261209-0001", "261209-0002", ... "261210-0005" — the
  // counter itself never restarts, only the visible date prefix changes
  // day to day.
  const seq = await nextDisplayNumber(tx, "GLOBAL", "PO");
  const yymmdd = businessDateString().replace(/-/g, "").slice(2);
  return `${yymmdd}-${seq}`;
}

export function assertIndentDraft(status: string) {
  if (status !== "DRAFT") throw new HttpError(409, "Indent must be in DRAFT status to submit for approval");
}
export function assertIndentPending(status: string) {
  if (status !== "PENDING_APPROVAL") throw new HttpError(409, "Indent must be PENDING_APPROVAL to review");
}
export function assertIndentApprovedForPo(status: string) {
  if (status !== "APPROVED") throw new HttpError(409, "Only an APPROVED indent can be used to raise a Purchase Order");
}
export function assertPoNotBilled(billUploadedAt: Date | null) {
  if (billUploadedAt) throw new HttpError(409, "Bill already recorded for this purchase order");
}
export function assertPoNotReceived(materialReceivedAt: Date | null) {
  if (materialReceivedAt) throw new HttpError(409, "Material already received for this purchase order");
}
// Legacy free-text bill URL field — kept for back-compat alongside the real
// Vercel Blob upload path (billBlobPathname, see purchase-documents.ts and
// /api/purchase/orders/[id]/bill/upload).
export function billUrl(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  return string(value, "pdfUrl", 2000);
}

// --- PURCHASE-2: vendor refund/return settlement -----------------------------
// "Mark as Settled" is a manual, Owner/Accounts-only action (ACCOUNTS_EXPENSES
// module — VENDOR_REFUNDS itself stays strictly read-only per its own schema
// comment). Once-only: settledAt null -> set is the one-shot gate, same
// convention as purchaseOrders.billUploadedAt/assertPoNotBilled above. No
// bank/payment-gateway integration — this just records that money was
// received or a credit note was issued, with who/when/how much/note.
export function assertReturnNotSettled(settledAt: Date | null) {
  if (settledAt) throw new HttpError(409, "This vendor claim is already marked settled");
}
export interface ParsedSettleInput { settledAmountInr: string; settledNote: string; }
export function parseSettleInput(input: Record<string, unknown>): ParsedSettleInput {
  allowedFields(input, ["settledAmountInr", "settledNote"]);
  const settledAmountInr = numeric(input.settledAmountInr, "settledAmountInr");
  if (Number(settledAmountInr) <= 0) throw new HttpError(400, "settledAmountInr must be greater than zero");
  const settledNote = input.settledNote === undefined || input.settledNote === null || input.settledNote === ""
    ? ""
    : string(input.settledNote, "settledNote", 500);
  return { settledAmountInr, settledNote };
}

// --- PURCHASE-3: vendor invoice + real 3-way match ----------------------------
// Compares PO total (sum of locked PO line qty*rate), GRN accepted value (sum
// of (qtyReceived-qtyFailed)*rateOrdered — the same "accepted stock" figure
// GRN quality already persists, never a fabricated recomputation) and the
// vendor invoice's adjusted amount (invoice.amount + taxAdjustmentInr). A
// fixed tolerance absorbs genuine paisa-level rounding, same spirit as
// vendor-return-policy.ts's own paise()/amount() rounding helpers.
export const THREE_WAY_TOLERANCE_INR = "1.00";

export interface ParsedInvoiceInput { invoiceNumber: string; amount: string; taxAdjustmentInr: string; taxAdjustmentNote: string; }
function signedMoney(value: unknown, field: string, fallback = "0.00"): string {
  const result = value === undefined ? fallback : String(value);
  if (!/^-?\d{1,9}(\.\d{1,2})?$/.test(result)) throw new HttpError(400, `Invalid ${field}`);
  return result;
}
export function parseInvoiceInput(input: Record<string, unknown>): ParsedInvoiceInput {
  allowedFields(input, ["invoiceNumber", "amount", "taxAdjustmentInr", "taxAdjustmentNote"]);
  const invoiceNumber = string(input.invoiceNumber, "invoiceNumber", 100);
  const amount = numeric(input.amount, "amount");
  if (Number(amount) <= 0) throw new HttpError(400, "amount must be greater than zero");
  const taxAdjustmentInr = signedMoney(input.taxAdjustmentInr, "taxAdjustmentInr");
  const taxAdjustmentNote = input.taxAdjustmentNote === undefined || input.taxAdjustmentNote === null || input.taxAdjustmentNote === ""
    ? ""
    : string(input.taxAdjustmentNote, "taxAdjustmentNote", 500);
  if (Number(taxAdjustmentInr) !== 0 && !taxAdjustmentNote) throw new HttpError(400, "taxAdjustmentNote is required when taxAdjustmentInr is non-zero");
  return { invoiceNumber, amount, taxAdjustmentInr, taxAdjustmentNote };
}

function money(value: string): bigint {
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  const magnitude = BigInt(whole || "0") * 100n + BigInt((fraction.padEnd(2, "0")).slice(0, 2) || "0");
  return value.trim().startsWith("-") ? -magnitude : magnitude;
}
function moneyDecimal(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

export interface ThreeWayInputs {
  poLines: { qty: string; rate: string }[];
  grnLines: { qtyReceived: string; qtyFailed: string; rateOrdered: string }[];
  invoiceAmount: string;
  taxAdjustmentInr: string;
}
export interface ThreeWayResult {
  poTotalInr: string;
  grnAcceptedTotalInr: string;
  invoiceAdjustedTotalInr: string;
  matched: boolean;
  mismatchReason: string;
}
export function computeThreeWayMatch(inputs: ThreeWayInputs): ThreeWayResult {
  const poTotal = inputs.poLines.reduce((sum, l) => sum + (quantity(l.qty) * money(l.rate)) / 1000n, 0n);
  const grnTotal = inputs.grnLines.reduce((sum, l) => {
    const accepted = quantity(l.qtyReceived, true) - quantity(l.qtyFailed, true);
    return sum + (accepted > 0n ? (accepted * money(l.rateOrdered)) / 1000n : 0n);
  }, 0n);
  const invoiceAdjusted = money(inputs.invoiceAmount) + money(inputs.taxAdjustmentInr);
  const tolerance = money(THREE_WAY_TOLERANCE_INR);
  // PO total vs GRN accepted value is EXPECTED to differ whenever any
  // quality-failed quantity exists (the vendor is only owed for what was
  // actually accepted, see vendor-return-policy.ts's own refund claim for
  // the failed portion) — a quality failure is a normal, not-locked path,
  // so only GRN accepted value vs the vendor's (adjusted) invoice gates
  // payment. poTotalInr/poVsGrn stay informational-only in the result.
  const absDiff = (v: bigint) => (v < 0n ? -v : v);
  const grnVsInvoice = grnTotal - invoiceAdjusted;
  const matched = absDiff(grnVsInvoice) <= tolerance;
  const mismatchReason = matched ? "" : `GRN accepted value ${moneyDecimal(grnTotal)} vs invoice (adjusted) ${moneyDecimal(invoiceAdjusted)} differ by more than ${THREE_WAY_TOLERANCE_INR}`;
  return {
    poTotalInr: moneyDecimal(poTotal),
    grnAcceptedTotalInr: moneyDecimal(grnTotal),
    invoiceAdjustedTotalInr: moneyDecimal(invoiceAdjusted),
    matched,
    mismatchReason,
  };
}

// --- AUTOMATION-1c: real indent spike detection against the rolling average
// of actually-posted GRN receipts -------------------------------------------
//
// >25% spike threshold is fixed by the schema comment on indentStatusEnum
// (src/db/schema/purchase.ts) — not changed here. Window/minimum-samples are
// this pass's own scoped defaults, matching the project's existing "never
// fabricate from insufficient data" convention (VAT missing-rate handling,
// MIS component re-normalization): with fewer than
// ROLLING_AVERAGE_MIN_SAMPLES real data points in the trailing window for a
// (branch, material) pair, no average/spike figure is computed at all.
export const ROLLING_AVERAGE_WINDOW_DAYS = 30;
export const ROLLING_AVERAGE_MIN_SAMPLES = 3;
export const SPIKE_THRESHOLD_PERCENT = 25;

export interface MaterialRollingAverage { rawMaterialId: string; avgQtyMillis: bigint; sampleCount: number; }

// Only counts GRN lines that actually posted accepted stock into Inventory:
// grns.status === "APPROVED" (set exactly when the real quality decision was
// PASS/PARTIAL, see recordGrnQuality in grn-quality.ts) within the trailing
// window. A still-PENDING (not yet quality-checked) or QUALITY_HOLD (FAIL)
// GRN never posted real stock and is excluded — these are the real,
// already-posted inventory receipts, never draft/rejected quantities.
export async function computeRollingAverages(
  tx: Executor,
  branchId: string,
  rawMaterialIds: string[],
  now: Date = new Date(),
): Promise<Map<string, MaterialRollingAverage>> {
  const result = new Map<string, MaterialRollingAverage>();
  if (!rawMaterialIds.length) return result;
  const windowStart = new Date(now.getTime() - ROLLING_AVERAGE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const rows = await tx
    .select({ rawMaterialId: grnLines.rawMaterialId, qtyReceived: grnLines.qtyReceived, qtyFailed: grnLines.qtyFailed })
    .from(grnLines)
    .innerJoin(grns, eq(grns.id, grnLines.grnId))
    .where(and(
      eq(grns.branchId, branchId),
      eq(grns.status, "APPROVED"),
      inArray(grnLines.rawMaterialId, rawMaterialIds),
      gte(grns.createdAt, windowStart),
    ));
  const sums = new Map<string, { sum: bigint; count: number }>();
  for (const row of rows) {
    if (!row.rawMaterialId) continue;
    const accepted = quantity(row.qtyReceived, true) - quantity(row.qtyFailed, true);
    if (accepted <= 0n) continue; // a fully-failed line never posted any real stock
    const bucket = sums.get(row.rawMaterialId) ?? { sum: 0n, count: 0 };
    bucket.sum += accepted;
    bucket.count += 1;
    sums.set(row.rawMaterialId, bucket);
  }
  for (const [rawMaterialId, { sum, count }] of sums) {
    if (count < ROLLING_AVERAGE_MIN_SAMPLES) continue; // explicitly NOT a fabricated average
    result.set(rawMaterialId, { rawMaterialId, avgQtyMillis: sum / BigInt(count), sampleCount: count });
  }
  return result;
}

export interface IndentSpikeLineSnapshot { avgQty: string; sampleCount: number; requestedQty: string; pctOverAvg: number; }
export interface IndentSpikeResult {
  dailyAvgQtyJson: Record<string, IndentSpikeLineSnapshot> | null;
  spikePercent: string | null;
  hasData: boolean; // true only when every requested material has an adequate positive baseline
  isSpike: boolean;
}

// Pure comparison: real averages in, decision out — kept side-effect-free so
// it can be unit tested directly, same convention as the rest of this file.
// Multiple lines for the same material are aggregated first by the caller
// (assertPoMatchesIndent uses the same "aggregate before compare" pattern).
export function evaluateIndentSpike(
  lines: { rawMaterialId: string; qty: string }[],
  averages: Map<string, MaterialRollingAverage>,
): IndentSpikeResult {
  const snapshot: Record<string, IndentSpikeLineSnapshot> = {};
  let anySpike = false;
  let maxPct = -Infinity;
  for (const line of lines) {
    const avg = averages.get(line.rawMaterialId);
    if (!avg || avg.avgQtyMillis <= 0n || avg.sampleCount < ROLLING_AVERAGE_MIN_SAMPLES) {
      // A partial comparison cannot justify approving the whole request or
      // persisting an indent-wide spike figure. Unknown materials need review.
      return { dailyAvgQtyJson: null, spikePercent: null, hasData: false, isSpike: false };
    }
    const requestedMillis = quantity(line.qty);
    // Exact-integer threshold check (avoids any floating-point comparison):
    // requested > avg * (1 + threshold/100)  <=>  requested*100 > avg*(100+threshold)
    const exceeds = requestedMillis * 100n > avg.avgQtyMillis * BigInt(100 + SPIKE_THRESHOLD_PERCENT);
    const pct = (Number(requestedMillis - avg.avgQtyMillis) / Number(avg.avgQtyMillis)) * 100;
    snapshot[line.rawMaterialId] = {
      avgQty: decimal(avg.avgQtyMillis),
      sampleCount: avg.sampleCount,
      requestedQty: decimal(requestedMillis),
      pctOverAvg: Math.round(pct * 100) / 100,
    };
    if (exceeds) anySpike = true;
    if (pct > maxPct) maxPct = pct;
  }
  const hasData = Object.keys(snapshot).length > 0;
  if (!hasData || !anySpike) return { dailyAvgQtyJson: null, spikePercent: null, hasData, isSpike: false };
  const clamped = Math.min(999.99, Math.round(maxPct * 100) / 100); // numeric(5,2) column ceiling
  return { dailyAvgQtyJson: snapshot, spikePercent: clamped.toFixed(2), hasData: true, isSpike: true };
}

// Aggregates duplicate-material indent lines into one qty per material,
// exact-decimal (never binary floating point), same pattern as
// assertPoMatchesIndent's own aggregate() helper above.
export function aggregateIndentLinesByMaterial(lines: { rawMaterialId: string; qty: string }[]): { rawMaterialId: string; qty: string }[] {
  const totals = new Map<string, bigint>();
  for (const line of lines) totals.set(line.rawMaterialId, (totals.get(line.rawMaterialId) ?? 0n) + quantity(line.qty));
  return [...totals].map(([rawMaterialId, total]) => ({ rawMaterialId, qty: decimal(total) }));
}

// --- P0 decision (October 31, 2026): Owner-configurable value-based HO
// approval gate, on top of (not replacing) the quantity-spike check above. --
//
// Reuses the LATEST locked vendor rate per raw material, same lookup as
// src/lib/server/cogs.ts's real POS COGS pricing (desc lockedAt, desc id —
// first match wins). This is an APPROXIMATE estimate for approval-routing
// only (not an accounting-grade figure, no claim of exact decimal money
// matching GAP-008's eventual business-day/currency contract) — a missing
// rate for any requested material makes the whole estimate `unknown`, and
// (same fail-closed convention as cogsComplete/VAT missing-rate handling
// elsewhere in this project) an unknown estimate is treated as "exceeds the
// threshold" rather than silently auto-approved, so an untracked-cost
// indent never slips past Owner review by accident.
function toPaiseLocal(value: string): bigint {
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = raw.split(".");
  const amount = BigInt(whole || "0") * 100n + BigInt((fraction || "").padEnd(2, "0").slice(0, 2));
  return negative ? -amount : amount;
}
function fromPaiseLocal(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}

export interface IndentValueEstimate { valueTsh: string; allRatesKnown: boolean }

export async function estimateIndentValueTsh(
  tx: Executor,
  lines: { rawMaterialId: string; qty: string }[],
): Promise<IndentValueEstimate> {
  if (!lines.length) return { valueTsh: "0.00", allRatesKnown: true };
  const rawIds = lines.map((l) => l.rawMaterialId);
  const rateRows = await tx
    .select()
    .from(vendorRates)
    .where(inArray(vendorRates.rawMaterialId, rawIds))
    .orderBy(desc(vendorRates.lockedAt), desc(vendorRates.id));
  const rateByRaw = new Map<string, string>();
  for (const row of rateRows) if (!rateByRaw.has(row.rawMaterialId)) rateByRaw.set(row.rawMaterialId, row.rate);
  let totalPaise = 0n;
  let allRatesKnown = true;
  for (const line of lines) {
    const rate = rateByRaw.get(line.rawMaterialId);
    if (rate === undefined) { allRatesKnown = false; continue; }
    const qtyDecimal = Number(quantity(line.qty)) / 1000;
    const ratePaise = toPaiseLocal(rate);
    totalPaise += BigInt(Math.round(qtyDecimal * Number(ratePaise)));
  }
  return { valueTsh: fromPaiseLocal(totalPaise), allRatesKnown };
}

// Combines the real quantity-spike result with the Owner's configured
// value threshold (if any). Threshold absent/empty => value gate disabled,
// quantity-spike result alone decides. Threshold present => an unknown
// estimate OR an estimate at/above the threshold forces PENDING_APPROVAL
// even when the quantity-spike check alone would have auto-approved.
export function appliesValueThresholdGate(
  estimate: IndentValueEstimate,
  thresholdTsh: string | null,
): boolean {
  if (thresholdTsh === null || thresholdTsh.trim() === "") return false;
  if (!estimate.allRatesKnown) return true;
  const thresholdPaise = toPaiseLocal(thresholdTsh);
  return toPaiseLocal(estimate.valueTsh) >= thresholdPaise;
}

// --- Nov 2026: Indent fulfillment via Central Warehouse stock-transfer ------
//
// Owner decision: a branch's raw-material Indent no longer becomes a vendor
// Purchase Order (see orders/route.ts — that path is retired). Once an
// indent is APPROVED (by Owner or a CENTRAL_STORE_MGR / Warehouse Manager,
// see indents/[id]/approve/route.ts), it is fulfilled by a real
// CENTRAL -> BRANCH stock transfer (src/app/api/stock-transfers/route.ts)
// that optionally declares which indentLine it fulfills, same linkage
// pattern as the existing internal-requisition fulfillment
// (assertRequisitionLineFulfillable in requisitions.ts). qtyIssued is never
// stored on the line — it is derived by summing the linked transfers.
export async function assertIndentLineFulfillable(tx: Executor, indentLineId: string, expectedBranchId: string, qtyThisDispatch: string) {
  const [line] = await tx.select().from(indentLines).where(eq(indentLines.id, indentLineId)).limit(1);
  if (!line) throw new HttpError(400, "Indent line not found");
  if (line.lineType !== "RAW") throw new HttpError(400, "Indent line is PREPARED, not RAW — dispatch it via the Semi-FG transfer, not a raw stock transfer");
  const [indent] = await tx.select().from(indents).where(eq(indents.id, line.indentId)).limit(1);
  if (!indent) throw new HttpError(400, "Indent not found");
  if (indent.status !== "APPROVED") throw new HttpError(409, "Indent is not in an approved, fulfillable state");
  if (indent.branchId !== expectedBranchId) throw new HttpError(400, "Indent line does not belong to the destination branch of this dispatch");

  const issuedRow = (await tx.select({ total: sum(stockTransfers.qtyDispatched) }).from(stockTransfers).where(eq(stockTransfers.indentLineId, indentLineId)))[0];
  const issuedSoFar = quantity(issuedRow?.total ?? "0", true);
  const newTotal = issuedSoFar + quantity(qtyThisDispatch, true);
  if (newTotal > quantity(line.qty, true)) throw new HttpError(409, `This dispatch would exceed the approved indent quantity for line ${indentLineId} (requested ${line.qty}, already issued ${decimal(issuedSoFar)}, this dispatch ${qtyThisDispatch})`);
}

// Dec 2026 (Requisition -> Indent merge): the PREPARED-line counterpart of
// assertIndentLineFulfillable above — same approved/branch/not-exceeded
// checks, but summed from semiFgTransfers (linked via indentLineId) rather
// than stockTransfers, since a PREPARED item's dispatch mechanism is
// genuinely different (Base Kitchen -> branch, name-matched, no warehouse
// stock_transfers row at all — see semi-fg-transfers.ts).
export async function assertIndentLinePreparedFulfillable(tx: Executor, indentLineId: string, expectedBranchId: string, qtyThisDispatch: string, expectedMenuItemId: string) {
  const [line] = await tx.select().from(indentLines).where(eq(indentLines.id, indentLineId)).limit(1);
  if (!line) throw new HttpError(400, "Indent line not found");
  if (line.lineType !== "PREPARED") throw new HttpError(400, "Indent line is RAW, not PREPARED — dispatch it via the raw stock transfer, not a Semi-FG transfer");
  if (!expectedMenuItemId || line.menuItemId !== expectedMenuItemId) throw new HttpError(400, "Dispatched Semi-FG does not match the approved Indent item");
  const [indent] = await tx.select().from(indents).where(eq(indents.id, line.indentId)).limit(1);
  if (!indent) throw new HttpError(400, "Indent not found");
  if (indent.status !== "APPROVED") throw new HttpError(409, "Indent is not in an approved, fulfillable state");
  if (indent.branchId !== expectedBranchId) throw new HttpError(400, "Indent line does not belong to the destination branch of this dispatch");

  const issuedRow = (await tx.select({ total: sum(semiFgTransfers.qtyDispatched) }).from(semiFgTransfers).where(eq(semiFgTransfers.indentLineId, indentLineId)))[0];
  const issuedSoFar = quantity(issuedRow?.total ?? "0", true);
  const newTotal = issuedSoFar + quantity(qtyThisDispatch, true);
  if (newTotal > quantity(line.qty, true)) throw new HttpError(409, `This dispatch would exceed the approved indent quantity for line ${indentLineId} (requested ${line.qty}, already issued ${decimal(issuedSoFar)}, this dispatch ${qtyThisDispatch})`);
}

// Called after a stock-transfer receive completes for a transfer linked to
// an indent line — recomputes whether EVERY line of that indent has now
// received at least its requested qty (summed from real linked transfers,
// never a second source of truth), and marks the indent FULFILLED exactly
// once that is true. Safe to call repeatedly (idempotent no-op once
// FULFILLED, and a no-op if any line is still short). Checks RAW lines
// against stockTransfers and PREPARED lines against semiFgTransfers —
// whichever mechanism actually dispatched that line.
export async function maybeCloseFulfilledIndent(tx: Executor, indentId: string) {
  const [indent] = await tx.select().from(indents).where(eq(indents.id, indentId)).limit(1);
  if (!indent || indent.status !== "APPROVED") return;
  const lines = await tx.select().from(indentLines).where(eq(indentLines.indentId, indentId));
  for (const line of lines) {
    const receivedRow = line.lineType === "PREPARED"
      ? (await tx.select({ total: sum(semiFgTransfers.qtyReceived) }).from(semiFgTransfers).where(eq(semiFgTransfers.indentLineId, line.id)))[0]
      : (await tx.select({ total: sum(stockTransfers.qtyReceived) }).from(stockTransfers).where(eq(stockTransfers.indentLineId, line.id)))[0];
    const receivedSoFar = quantity(receivedRow?.total ?? "0", true);
    if (receivedSoFar < quantity(line.qty, true)) return; // at least one line still short — not fulfilled yet
  }
  await tx.update(indents).set({ status: "FULFILLED" }).where(eq(indents.id, indentId));
}
