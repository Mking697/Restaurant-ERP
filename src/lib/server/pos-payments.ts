import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { posOrders, posReceipts } from "../../db/schema/pos";
import { posDocuments } from "../../db/schema/pos-documents";
import { posPayments, posPaymentAllocations } from "../../db/schema/pos-payments";
import { TENDERS } from "./pos-order-policy";
import type { Payment } from "../pos-payments";
import type { Executor } from "./auth";
import { assertModule, branchScope, HttpError, type Identity } from "./permissions";
import { businessDayRange, businessDateRange } from "./business-calendar";

type Order = typeof posOrders.$inferSelect;
type Evidence = { payments: (typeof posPayments.$inferSelect)[]; allocations: (typeof posPaymentAllocations.$inferSelect)[]; receipts: (typeof posReceipts.$inferSelect)[]; finals: (typeof posDocuments.$inferSelect)[] };
const unavailable = () => new HttpError(409, 'Collection evidence missing or inconsistent');
// CRITICAL fix (real-use audit, Dec 2026): this whitelist had drifted from
// pos-orders.ts's own TENDERS constant and was missing all 4 real Tanzania
// aggregator channels (PIKI, BOLT_FOOD, SELCOM_DUKA, KUKURICO) — every
// payment captured with one of those tender types failed verification here,
// which made listPosPayments mark the order UNAVAILABLE and made
// endShiftAndHandover/liveShiftSummary (which both call this transitively)
// throw 409 for the WHOLE branch the moment even one such order existed in
// the shift, blocking shift close entirely. Now imports the single real
// TENDERS list instead of hand-duplicating it, plus "CARD" (not in TENDERS
// — it predates the CREDIT_CARD/DEBIT_CARD split and only ever appears on
// historical orders; shifts.ts/shift-summary.ts still classify it, so it
// must stay accepted here even though it's no longer offered as a new
// choice) so the two lists can never silently diverge again.
const ALLOWED_TENDER_TYPES: readonly string[] = [...TENDERS, 'CARD'];
function money(value: string): string {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw unavailable();
  const [whole, fraction = ''] = value.split('.');
  return `${BigInt(whole)}.${fraction.padEnd(2, '0')}`;
}
function toPaise(value: string): bigint {
  const normalized = money(value);
  const [whole, fraction] = normalized.split('.');
  return BigInt(whole) * 100n + BigInt(fraction);
}
export async function readPosPaymentEvidence(tx: Executor, ids: string[]): Promise<Evidence> {
  if (!ids.length) return { payments: [], allocations: [], receipts: [], finals: [] };
  const payments = await tx.select().from(posPayments).where(inArray(posPayments.orderId, ids));
  const allocations = await tx.select().from(posPaymentAllocations).where(inArray(posPaymentAllocations.orderId, ids));
  const receipts = await tx.select().from(posReceipts).where(inArray(posReceipts.orderId, ids));
  const finals = await tx.select().from(posDocuments).where(and(inArray(posDocuments.orderId, ids), eq(posDocuments.kind, 'FINAL')));
  return {payments, allocations, receipts, finals};
}
// Nov 2026 (Bill-Split, real-use audit): a settled table can now be paid
// with MORE THAN ONE tender (e.g. half cash, half card between two
// guests) — see settlePosOrder's split path in pos-orders.ts. This
// verifies the WHOLE set of payment rows for one order (1 row for a
// normal sale, 2+ for a split) rather than assuming exactly one, keeping
// every one of the original per-row consistency checks, plus a rule
// unique to the split case: every individual tender amount must sum to
// EXACTLY the order's totalAmount, never more, never less, or the whole
// set is rejected as unavailable.
export function verifiedPosPayments(order: Order, evidence: Evidence): Payment[] {
  const payments = evidence.payments.filter(p => p.orderId === order.id).sort((a, b) => a.id.localeCompare(b.id));
  const allocations = evidence.allocations.filter(a => a.orderId === order.id);
  const receipts = evidence.receipts.filter(r => r.orderId === order.id);
  const finals = evidence.finals.filter(f => f.orderId === order.id);
  if (!order.paymentCaptured || !['PAID', 'COMPLETED'].includes(order.status) || !payments.length || allocations.length !== payments.length || receipts.length !== 1 || finals.length > 1) throw unavailable();
  const r = receipts[0], f = finals[0];
  const isSplit = payments.length > 1;
  // Non-split orders keep storing the real tender on order.tenderType, same
  // as always. A split settle stores the sentinel "SPLIT" there instead —
  // the real per-tender breakdown lives only in these payment rows.
  if (isSplit !== (order.tenderType === 'SPLIT')) throw unavailable();
  let sumPaise = 0n;
  const results: Payment[] = [];
  for (const p of payments) {
    const a = allocations.find(x => x.paymentId === p.id);
    if (!a) throw unavailable();
    if (
      p.branchId !== order.branchId || r.branchId !== order.branchId || p.receiptId !== r.id || p.receiptNumber !== r.receiptNumber ||
      a.paymentId !== p.id || a.receiptId !== r.id || money(a.amount) !== money(p.amount) ||
      p.tenderCurrencyCode !== order.tenderCurrencyCode || p.fxRateToInr !== order.fxRateToInr ||
      !Number.isFinite(Number(p.fxRateToInr)) || Number(p.fxRateToInr) <= 0 ||
      p.shiftRunId !== order.shiftRunId || !p.collectorId || !p.collectorName?.trim() ||
      !['CREATE', 'SETTLE'].includes(p.sourceAction) || !ALLOWED_TENDER_TYPES.includes(p.tenderType) ||
      !/^[A-Z]{3}$/.test(p.tenderCurrencyCode) ||
      p.finalDocumentId !== (f?.id ?? null) || p.finalDocumentNumber !== (f?.number ?? null) || a.finalDocumentId !== p.finalDocumentId
    ) throw unavailable();
    if (!isSplit && p.tenderType !== order.tenderType) throw unavailable();
    if (!isSplit && money(p.tenderCurrencyAmount) !== money(order.tenderCurrencyAmount)) throw unavailable();
    sumPaise += toPaise(p.amount);
    const date = new Date(p.collectedAt); if (!Number.isFinite(date.getTime())) throw unavailable();
    results.push({ id: p.id, branchId: p.branchId, orderId: p.orderId, receiptId: p.receiptId, receiptNumber: p.receiptNumber, amount: money(p.amount), tenderType: p.tenderType, tenderCurrencyCode: p.tenderCurrencyCode, tenderCurrencyAmount: p.tenderCurrencyAmount, fxRateToInr: p.fxRateToInr, collectorId: p.collectorId, collectorName: p.collectorName, shiftRunId: p.shiftRunId, collectedAt: date.toISOString(), sourceAction: p.sourceAction as 'CREATE' | 'SETTLE', finalDocumentId: p.finalDocumentId, finalDocumentNumber: p.finalDocumentNumber, allocation: { id: a.id, orderId: a.orderId, receiptId: a.receiptId, finalDocumentId: a.finalDocumentId, amount: money(a.amount) } });
  }
  if (sumPaise !== toPaise(order.totalAmount)) throw unavailable();
  if (f && (f.branchId !== order.branchId || f.sourceType !== 'ORDER' || f.sourceId !== order.id || f.snapshot.orderId !== order.id || f.snapshot.receiptNumber !== r.receiptNumber || money(f.snapshot.totalAmount) !== money(order.totalAmount))) throw unavailable();
  return results;
}
export async function listPosPayments(tx: Executor, actor: Identity, options: {branchId?: unknown; orderId?: unknown; from?: unknown; to?: unknown} = {}): Promise<import('../pos-payments').PaymentList> {
  assertModule(actor, 'POS_CASHIER');
  function identifier(v: unknown): string { if (typeof v !== 'string' || !v.trim() || v.length > 128) throw new HttpError(400,'Invalid identifier'); return v; }
  const scope = branchScope(actor, options.branchId === undefined ? undefined : identifier(options.branchId));
  const id = options.orderId === undefined ? undefined : identifier(options.orderId);
  // Dec 2026 (Owner-requested: "sirf current date dikhna chahiye, date
  // range filter daalo" — history was unbounded and this list was used for
  // both the Payments page AND Void eligibility): PAID/COMPLETED default to
  // TODAY only; an explicit from/to opens a historical lookup. A still-OPEN
  // order is always included regardless of the date filter — Void and the
  // settle flow both need to see it, same reasoning as the orders list.
  if ((options.from === undefined) !== (options.to === undefined)) throw new HttpError(400, 'Both from and to are required together');
  const { start, end } = options.from !== undefined && options.to !== undefined
    ? { start: businessDateRange(identifier(options.from)).start, end: businessDateRange(identifier(options.to)).end }
    : businessDayRange();
  const dated = or(eq(posOrders.status, 'OPEN'), and(inArray(posOrders.status, ['PAID', 'COMPLETED']), gte(posOrders.createdAt, start), lt(posOrders.createdAt, end)));
  const rows = await tx.select().from(posOrders).where(and(scope ? eq(posOrders.branchId,scope) : undefined, id ? eq(posOrders.id,id) : undefined, actor.role === 'SUPER_ADMIN' ? undefined : eq(posOrders.ownerOnly,false), inArray(posOrders.status,['OPEN','PAID','COMPLETED']), dated)).orderBy(desc(posOrders.createdAt),desc(posOrders.id)).limit(201);
  if (id && !rows.length) throw new HttpError(404,'Order not found');
  const orders = rows.slice(0,200), evidence = await readPosPaymentEvidence(tx,orders.map(o=>o.id));
  const summaries = orders.map(o => {
    const base = {id:o.id,branchId:o.branchId,orderNumber:o.orderNumber,status:o.status as 'OPEN'|'PAID'|'COMPLETED',totalAmount:o.totalAmount,collectedAmount:null as string|null,outstandingAmount:null as string|null,legacyRecordedAmount:null as string|null,unavailableReason:null as string|null,payment:null as Payment|null,payments:null as Payment[]|null};
    try {
      if (o.paymentCaptured) {
        const all = verifiedPosPayments(o, evidence);
        const collectedAmount = all.reduce((sum, p) => (Number(sum) + Number(p.amount)).toFixed(2), '0.00');
        return {...base, coverage:'CAPTURED' as const, collectedAmount, outstandingAmount:'0.00', payment: all.length === 1 ? all[0] : null, payments: all};
      }
      if (evidence.payments.some(p=>p.orderId===o.id) || evidence.allocations.some(a=>a.orderId===o.id)) throw unavailable();
      if (o.status==='OPEN') return {...base,coverage:'OPEN' as const,collectedAmount:'0.00',outstandingAmount:money(o.totalAmount)};
      return {...base,coverage:'LEGACY' as const,legacyRecordedAmount:o.totalAmount};
    } catch { return {...base,coverage:'UNAVAILABLE' as const,unavailableReason:'Collection evidence missing or inconsistent'}; }
  });
  return {orders:summaries,visibilityScope:actor.role==='SUPER_ADMIN'?'actual':'access-filtered',limit:200,truncated:rows.length>200,legacyNotice:'Legacy paid orders preserve recorded totals; historical collection and collector evidence is unavailable.'};
}

// Nov 2026 (Bill-Split): captures ONE OR MORE tender rows for an order.
// `tenders` omitted (the overwhelming majority of calls, unchanged from
// before) captures exactly one payment for order.totalAmount at
// order.tenderType — identical behavior to the pre-split code. `tenders`
// given (only from settlePosOrder's split path) captures one row PER
// tender; caller is responsible for having already validated the amounts
// sum to order.totalAmount and for having stored order.tenderType =
// "SPLIT" so verifiedPosPayments' isSplit check matches. Split payments
// are always local-currency only (no foreign-currency tenderCurrencyCode)
// — each row's own tenderCurrencyAmount is just its own amount.
export async function capturePosPayment(tx: Executor, actor: Identity, orderId: string, sourceAction: 'CREATE' | 'SETTLE', tenders?: { tenderType: string; amount: string }[]): Promise<{ payment: Payment; payments: Payment[] }> {
  assertModule(actor, "POS_CASHIER");
  const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).limit(1);
  if (!order || (order.ownerOnly && actor.role !== 'SUPER_ADMIN')) throw new HttpError(404, 'Order not found');
  branchScope(actor, order.branchId);
  const [receipt] = await tx.select().from(posReceipts).where(eq(posReceipts.orderId, orderId)).limit(1);
  const [final] = await tx.select().from(posDocuments).where(and(eq(posDocuments.orderId, orderId), eq(posDocuments.kind, 'FINAL'))).limit(1);
  const isSplit = !!(tenders && tenders.length);
  const rows = (isSplit ? tenders! : [{ tenderType: order.tenderType, amount: order.totalAmount }]).map(t => ({
    id: randomUUID(), branchId: order.branchId, orderId, receiptId: receipt.id, receiptNumber: receipt.receiptNumber,
    amount: t.amount, tenderType: t.tenderType, tenderCurrencyCode: order.tenderCurrencyCode, tenderCurrencyAmount: isSplit ? t.amount : order.tenderCurrencyAmount, fxRateToInr: order.fxRateToInr,
    collectorId: actor.id, collectorName: actor.name, shiftRunId: order.shiftRunId, collectedAt: new Date(), sourceAction,
    finalDocumentId: final?.id ?? null, finalDocumentNumber: final?.number ?? null,
  }));
  const allocationRows = rows.map(payment => ({ id: randomUUID(), paymentId: payment.id, orderId, receiptId: receipt.id, finalDocumentId: payment.finalDocumentId, amount: payment.amount }));
  await tx.insert(posPayments).values(rows);
  await tx.insert(posPaymentAllocations).values(allocationRows);
  await tx.update(posOrders).set({ paymentCaptured: true }).where(eq(posOrders.id, orderId));
  const payments: Payment[] = rows.map((payment, i) => ({ ...payment, collectedAt: payment.collectedAt.toISOString(), allocation: { id: allocationRows[i].id, orderId, receiptId: allocationRows[i].receiptId, finalDocumentId: allocationRows[i].finalDocumentId, amount: allocationRows[i].amount } }));
  return { payment: payments[0], payments };
}
