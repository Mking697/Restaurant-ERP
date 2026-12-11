import { randomUUID } from "node:crypto";
import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { aggregatorOrders, bankReconciliations, ledgerAccounts, journalEntries, journalPostingFailures, pettyCashEntries } from "@/db/schema/accounts";
import { branches } from "@/db/schema/platform";
import type { Executor } from "./auth";
import { assertModule, branchScope, HttpError, type Identity } from "./permissions";
import { businessDateRange, businessDateString } from "./business-calendar";

// ---------------------------------------------------------------------------
// Petty Cash Book / Aggregator Recon / Balance Sheet — real DB-backed routes
// for the 3 tabs that used to be mock-data.ts in accounts/legacy-demos.tsx.
// Expenses/P&L (src/lib/server/expenses.ts, src/app/api/accounts/expenses|
// profit-loss) are a separate, already-real pass — this file does not import
// from or modify that one; money/date helpers below are local copies of the
// same fixed-point-paise convention used throughout this project (expenses.ts,
// vat.ts) rather than a cross-module dependency.
// ---------------------------------------------------------------------------

function text(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== "string" || value.length > max || value.trim().length < min || /[\u0000-\u001f\u007f]/.test(value)) throw new HttpError(400, `Invalid ${field}`);
  return value.trim();
}
function paise(value: string): bigint {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) throw new Error("Invalid persisted money");
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = raw.split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -amount : amount;
}
function decimal(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}
function money(value: unknown, field: string, fallback?: string): string {
  const raw = value === undefined ? fallback : value;
  if (raw === undefined || typeof raw !== "string" || !/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(raw)) throw new HttpError(400, `Invalid ${field}`);
  const [whole, fraction = ""] = raw.split(".");
  return whole + "." + fraction.padEnd(2, "0");
}
function positiveMoney(value: unknown, field: string): string {
  const amount = money(value, field);
  if (amount === "0.00") throw new HttpError(400, `${field} must be positive`);
  return amount;
}
export function ledgerMonth(value: unknown): { month: string; start: Date; end: Date } {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new HttpError(400, "Invalid month");
  const start = new Date(`${value}-01T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) throw new HttpError(400, "Invalid month");
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return { month: value, start, end };
}
export function ledgerDate(value: unknown): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, "Invalid date");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new HttpError(400, "Invalid date");
  return date;
}
/** Converts an absent/empty query param into "no branch filter" without
 * misreading "" as a mismatched branch id and 403-ing a non-Owner reader. */
export function queryBranchId(value: string | null): string | null {
  return value === null || value === "" ? null : value;
}
export async function ensureLedgerBranch(tx: Executor, branchId: string | null) {
  if (branchId && !(await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, branchId)).limit(1)).length) throw new HttpError(404, "Branch not found");
}

// ---------------------------------------------------------------------------
// FINANCE-1: real double-entry journal postings for petty cash, posted
// expenses, finalized payroll and aggregator settlements, against the
// 12-account user-approved chart of accounts seeded by seedLedgerAccounts
// (Cash, Bank, Sales Revenue, Purchases/COGS, VAT Payable (18%), Accounts
// Payable, Rent/Utilities/Marketing/Other/Salary Expense, Owner's Equity).
//
// Idempotency/replay-safety: every posting goes through postJournalLeg,
// which is keyed by (referenceType, referenceId, leg) — the same triple is
// enforced UNIQUE at the DB level (journal_entries_posting_key_unique).
// Posting the same source event twice (client retry, webhook replay) is a
// silent, safe no-op: the existing row is returned, nothing is re-inserted
// and no duplicate ever reaches the Balance Sheet. All postings run inside
// the caller's own transaction (always the single global advisory-lock
// `mutate()`/`locked()` transaction already used throughout this codebase),
// so a rolled-back source event (e.g. a failed insert) always rolls its
// journal rows back with it — never an orphan journal.
//
// Rounding: every amount here is already a persisted 2-decimal-place value
// (numeric(_, 2) columns) by the time it reaches these functions, and no
// division ever occurs in this file, so no fractional residue can arise;
// if a future posting rule did need to split an amount, any residual cent
// must be accumulated into Other Expense (5400)/Sales Revenue, per the
// documented convention, rather than silently dropped.
// ---------------------------------------------------------------------------

const EXPENSE_ACCOUNT_CODE: Record<string, string> = { RENT: "5100", UTILITIES: "5200", MARKETING: "5300", OTHER: "5400" };

async function accountsByCode(tx: Executor): Promise<Map<string, string>> {
  const rows = await tx.select({ id: ledgerAccounts.id, code: ledgerAccounts.code }).from(ledgerAccounts).where(isNull(ledgerAccounts.branchId));
  return new Map(rows.map(r => [r.code, r.id]));
}
function requireAccount(byCode: Map<string, string>, code: string): string {
  const id = byCode.get(code);
  if (!id) throw new HttpError(409, `Chart of accounts not seeded: account ${code} missing. POST /api/accounts/balance-sheet as Owner first.`);
  return id;
}
/** Posts one balanced debit/credit journal row for a single "leg" of a
 * source event, or silently returns the existing row if this exact
 * (referenceType, referenceId, leg) was already posted — the real replay
 * guard. Skips (returns null) for a zero amount leg rather than posting a
 * meaningless 0.00 double-entry row.
 *
 * branchId is nullable ONLY for the two genuinely branch-less HQ-level
 * events (see journalEntries schema comment) — every other caller in this
 * file still always passes a real branch id. */
export async function postJournalLeg(tx: Executor, params: {
  branchId: string | null; description: string; debitAccountId: string; creditAccountId: string;
  amount: string; referenceType: string; referenceId: string; leg?: number; createdById: string | null;
}) {
  const { branchId, description, debitAccountId, creditAccountId, amount, referenceType, referenceId, createdById } = params;
  const leg = params.leg ?? 0;
  if (paise(amount) === 0n) return null;
  const [existing] = await tx.select().from(journalEntries)
    .where(and(eq(journalEntries.referenceType, referenceType), eq(journalEntries.referenceId, referenceId), eq(journalEntries.leg, leg))).limit(1);
  if (existing) return existing;
  const [row] = await tx.insert(journalEntries).values({
    id: randomUUID(), branchId, description, debitAccountId, creditAccountId, amount,
    referenceType, referenceId, leg, createdById,
  }).returning();
  return row;
}
/** Dec 2026 (real-use audit, GAP: a fail-safe posting function's swallowed
 * error was only ever console.error'd — invisible to the Owner. Every
 * catch block in this file's fail-safe postings now calls this instead of
 * (or alongside) console.error, so Accounts has a durable, reviewable
 * record of exactly which real-world events never got their journal leg
 * posted, and why. Insert itself is best-effort: if even THIS insert
 * fails (e.g. mid-outage), it falls back to console.error rather than
 * throwing a second, unrelated exception on top of the original one. */
async function recordJournalPostingFailure(tx: Executor, params: { branchId: string | null; referenceType: string; referenceId: string; description: string; error: unknown }) {
  const errorMessage = params.error instanceof Error ? params.error.message : String(params.error);
  try {
    await tx.insert(journalPostingFailures).values({ id: randomUUID(), branchId: params.branchId, referenceType: params.referenceType, referenceId: params.referenceId, description: params.description, errorMessage });
  } catch (err) {
    console.error(`recordJournalPostingFailure itself failed for ${params.referenceType} ${params.referenceId}:`, err instanceof Error ? err.message : err);
  }
  console.error(`${params.referenceType} ${params.referenceId} journal posting skipped:`, errorMessage);
}
/** Petty cash IN (HQ top-up/refund credit): Debit Cash, Credit Owner's
 * Equity. Petty cash entries have no "source" field beyond IN/OUT, and the
 * schema's own comment documents IN as "top-up from HQ" — Owner's Equity is
 * the one reasonable existing account for that without fabricating a new
 * concept. Petty cash OUT (branch expense): Debit Other Expense, Credit
 * Cash. Petty cash entries also carry no category field (only free-text
 * description), so the 1:1 RENT/UTILITIES/MARKETING/OTHER category mapping
 * used for /api/accounts/expenses cannot be applied here without guessing a
 * category from text — posting every petty cash OUT to Other Expense is the
 * one documented, consistent rule instead. Both directions use the approved
 * chart's "Cash" account (1000), never the separate legacy "Petty Cash"
 * (1010) sub-asset row. */
export async function postPettyCashJournal(tx: Executor, actor: Identity, entry: { id: string; branchId: string; entryType: "IN" | "OUT"; amount: string }) {
  const byCode = await accountsByCode(tx);
  const cash = requireAccount(byCode, "1000");
  if (entry.entryType === "IN") {
    const equity = requireAccount(byCode, "3000");
    return postJournalLeg(tx, { branchId: entry.branchId, description: "Petty cash top-up", debitAccountId: cash, creditAccountId: equity, amount: entry.amount, referenceType: "PETTY_CASH_IN", referenceId: entry.id, createdById: actor.id });
  }
  const otherExpense = requireAccount(byCode, "5400");
  return postJournalLeg(tx, { branchId: entry.branchId, description: "Petty cash expense", debitAccountId: otherExpense, creditAccountId: cash, amount: entry.amount, referenceType: "PETTY_CASH_OUT", referenceId: entry.id, createdById: actor.id });
}
/** Accounts expense posting (/api/accounts/expenses POST): Debit the
 * category's mapped Expense account, Credit Accounts Payable — NOT Cash.
 * Rule (documented, single and consistent): this endpoint records a vendor/
 * branch expense being recognized, not a cash disbursement event on its own
 * — petty cash OUT (postPettyCashJournal above) is the dedicated cash-
 * settlement path for branch expenses actually paid from the till. Keeping
 * the two event types financially distinct (branchExpenses always credits
 * Accounts Payable; pettyCashEntries OUT always credits Cash) avoids
 * guessing a payment method from free text and avoids double-crediting Cash
 * for the same real-world expense if a branch later also logs a petty cash
 * OUT for it. */
export async function postExpenseJournal(tx: Executor, actor: Identity, expense: { id: string; branchId: string; category: string; amount: string }) {
  const byCode = await accountsByCode(tx);
  const expenseCode = EXPENSE_ACCOUNT_CODE[expense.category];
  if (!expenseCode) throw new HttpError(409, `No chart-of-accounts mapping for expense category ${expense.category}`);
  const debit = requireAccount(byCode, expenseCode), payable = requireAccount(byCode, "2000");
  return postJournalLeg(tx, { branchId: expense.branchId, description: "Branch expense posted", debitAccountId: debit, creditAccountId: payable, amount: expense.amount, referenceType: "EXPENSE", referenceId: expense.id, createdById: actor.id });
}
/** Voided expense: an EXACT reversing entry (debit/credit swapped vs the
 * original posting), keyed as a separate reference type ("EXPENSE_VOID")
 * against the same expense id — the original EXPENSE journal row is never
 * mutated or deleted (immutable audit trail, same principle as GRN/payroll
 * elsewhere in this codebase). */
export async function postExpenseVoidJournal(tx: Executor, actor: Identity, expense: { id: string; branchId: string; category: string; amount: string }) {
  const [original] = await tx.select().from(journalEntries)
    .where(and(eq(journalEntries.referenceType, "EXPENSE"), eq(journalEntries.referenceId, expense.id), eq(journalEntries.leg, 0))).limit(1);
  // Legacy expenses predate journal posting: void the source without inventing
  // a reversal of a debit/credit that never existed.
  if (!original) return null;
  return postJournalLeg(tx, { branchId: original.branchId, description: "Reversal of voided branch expense", debitAccountId: original.creditAccountId, creditAccountId: original.debitAccountId, amount: original.amount, referenceType: "EXPENSE_VOID", referenceId: expense.id, leg: original.leg, createdById: actor.id });
}
/** Nov 2026 (Owner-requested): real GRN-time purchase posting. Until now
 * "5000 Purchases/COGS" was only ever CREDITED (postVendorReturnClaimJournal
 * reversing a failed-quality claim) and never DEBITED anywhere — the actual
 * cost of goods received from a vendor never touched the General Ledger at
 * all, silently excluding it from the Balance Sheet/P&L.
 *
 * Posted once per GRN id, at the exact moment quality is recorded
 * (recordGrnQuality in grn-quality.ts, for the ACCEPTED portion only —
 * qtyReceived minus any qtyFailed on that same decision): Debit Purchases/
 * COGS (5000) for the accepted-line value, Credit Accounts Payable (2000)
 * — goods received but not yet paid for is a real liability.
 * A FAIL/fully-rejected GRN (accepted value "0.00") posts nothing:
 * postJournalLeg already skips a zero-amount leg.
 *
 * Fail-safe by design, same as postPosSaleJournal: GRN quality recording's
 * primary job is crediting real physical stock onto the shelf — it must
 * never be blocked by a General Ledger concern (chart of accounts not yet
 * seeded on a fresh branch/environment, or any transient posting error).
 * On any failure this silently skips the posting (logged server-side); the
 * stock credit, batch/quality record, and vendor-return claim all still
 * complete untouched.
 *
 * Central/HQ purchase (central-purchase.ts, warehouse-scoped, no branchId)
 * deliberately does NOT call this yet — journalEntries.branchId is a
 * NOT NULL foreign key to branches, and central purchase has no branch to
 * attribute the entry to. Wiring that in needs its own schema decision
 * (nullable branchId, or a separate warehouse-level ledger) — out of scope
 * here; central purchase cost still has zero GL presence today. */
export async function postPurchaseGrnJournal(tx: Executor, actor: Identity, grn: { id: string; branchId: string }, acceptedValueTsh: string) {
  try {
    const byCode = await accountsByCode(tx);
    const cogs = requireAccount(byCode, "5000"), payable = requireAccount(byCode, "2000");
    return await postJournalLeg(tx, { branchId: grn.branchId, description: "Purchase GRN accepted (goods received)", debitAccountId: cogs, creditAccountId: payable, amount: acceptedValueTsh, referenceType: "PURCHASE_GRN", referenceId: grn.id, createdById: actor.id });
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: grn.branchId, referenceType: "PURCHASE_GRN", referenceId: grn.id, description: "Purchase GRN accepted (goods received)", error: err });
    return null;
  }
}
/** Nov 2026 (Owner-requested): the matching Accounts-Payable-clearing leg
 * for postPurchaseGrnJournal above — posted once per vendor payment id, at
 * the exact moment recordVendorPayment (vendor-payments.ts) records a real
 * payment against an approved 3-way match: Debit Accounts Payable (2000),
 * Credit Cash (1000) or Bank (1020) depending on paymentMethod (CASH debits
 * Cash; BANK_TRANSFER/CHEQUE/MOBILE_MONEY all settle electronically/via a
 * bank instrument, never the physical drawer — same CASH-vs-everything-else
 * split already used by postPosSaleJournal). Without this, Accounts
 * Payable could only ever grow (credited by expenses/payroll/this GRN
 * posting) and never shrink even after a vendor was actually paid.
 *
 * Fail-safe by design, same as postPosSaleJournal/postPurchaseGrnJournal:
 * recording a vendor payment's primary job is durable payment evidence
 * (amount/date/method/reference) — it must never be blocked by a General
 * Ledger concern. On any failure this silently skips the posting (logged
 * server-side); the payment record and match status update still complete
 * untouched. */
export async function postVendorPaymentJournal(tx: Executor, actor: Identity, payment: { id: string; branchId: string; paymentMethod: string }, amountTsh: string) {
  try {
    const byCode = await accountsByCode(tx);
    const payable = requireAccount(byCode, "2000"), cashOrBank = requireAccount(byCode, payment.paymentMethod === "CASH" ? "1000" : "1020");
    return await postJournalLeg(tx, { branchId: payment.branchId, description: "Vendor payment recorded", debitAccountId: payable, creditAccountId: cashOrBank, amount: amountTsh, referenceType: "VENDOR_PAYMENT", referenceId: payment.id, createdById: actor.id });
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: payment.branchId, referenceType: "VENDOR_PAYMENT", referenceId: payment.id, description: "Vendor payment recorded", error: err });
    return null;
  }
}
/** Dec 2026 (real-use audit fix, supersedes the Nov 2026 note below): the
 * previous version of this function credited the receiving BRANCH's own
 * Accounts Payable (2000) — but the branch never actually owes the vendor
 * anything; HQ already recognized (postCentralGrnAcceptedJournal) and pays
 * off (postCentralVendorPaymentJournal) that liability at the HQ level.
 * Crediting branch AP a second time here would create a liability nobody
 * will ever actually clear (the branch has no vendor relationship to pay).
 *
 * Now credits the shared "1200 HQ Inventory Asset" account instead: the
 * branch's own Debit Purchases/COGS (5000) is unchanged (it genuinely
 * consumed real HQ-owned stock), but the credit now correctly reduces the
 * HQ-level asset that was debited when the goods were first GRN-accepted,
 * rather than inventing a new branch debt. This row still carries the
 * receiving branch's own branchId (a real branch event, unlike the two
 * purely HQ-level postings below) — only the ACCOUNT on the credit side
 * changed, not which branch's books this row belongs to.
 *
 * Old note (kept for history): Central purchase cost previously had zero
 * General Ledger presence anywhere — the real cost-incurred moment,
 * matching this app's branch-scoped GL architecture, is still when a
 * BRANCH actually RECEIVES stock via a transfer FROM a CENTRAL warehouse.
 * A transfer between two BRANCH warehouses is NOT posted here (that
 * stock's cost was already posted to the ORIGINATING branch via a normal
 * branch-level GRN — posting again at the destination would double-count).
 *
 * A fully-zero-cost receipt (unitCostTsh never recorded on the dispatched
 * lot) posts nothing: postJournalLeg already skips a zero-amount leg.
 * Fail-safe by design — stock receiving's primary job is crediting real
 * physical stock; it must never be blocked by a General Ledger concern. */
export async function postCentralStockReceiveJournal(tx: Executor, actor: Identity, transfer: { id: string; branchId: string }, acceptedValueTsh: string) {
  try {
    const byCode = await accountsByCode(tx);
    const cogs = requireAccount(byCode, "5000"), hqInventory = requireAccount(byCode, "1200");
    return await postJournalLeg(tx, { branchId: transfer.branchId, description: "Central warehouse stock received (purchase cost)", debitAccountId: cogs, creditAccountId: hqInventory, amount: acceptedValueTsh, referenceType: "CENTRAL_STOCK_RECEIVE", referenceId: transfer.id, createdById: actor.id });
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: transfer.branchId, referenceType: "CENTRAL_STOCK_RECEIVE", referenceId: transfer.id, description: "Central warehouse stock received (purchase cost)", error: err });
    return null;
  }
}
/** Dec 2026 (real-use audit fix): the matching HQ-level half of
 * postCentralStockReceiveJournal above — Central/Base Kitchen purchase
 * cost previously had ZERO ledger presence until (if ever) a branch
 * requested and received a transfer; if no branch ever did, the real
 * goods HQ paid for simply never appeared in any book. Posted once per
 * central GRN id, at the exact moment central-purchase.ts's
 * recordCentralGrnQuality records the accepted quantity (before any
 * branch dispatch/receive): Debit "1200 HQ Inventory Asset" (a real,
 * HQ-level asset — goods HQ now owns, sitting in the Central/Base
 * Kitchen warehouse, not yet attributed to any branch), Credit "2050 HQ
 * Vendor Payable" (a real HQ-level liability — goods received but not
 * yet paid for). branchId is deliberately null: this is a genuinely
 * branch-less HQ event (see journalEntries schema comment).
 *
 * When a branch later receives a transfer of this same stock,
 * postCentralStockReceiveJournal credits this SAME 1200 account back down
 * (Debit branch COGS / Credit HQ Inventory Asset) — so the asset exists
 * only between "HQ received it" and "a branch actually consumed it",
 * exactly matching physical reality; nothing is ever double-counted.
 * Fail-safe by design, same convention as every other GRN/receive
 * posting in this file. */
export async function postCentralGrnAcceptedJournal(tx: Executor, actor: Identity, grn: { id: string }, acceptedValueTsh: string) {
  try {
    const byCode = await accountsByCode(tx);
    const hqInventory = requireAccount(byCode, "1200"), hqPayable = requireAccount(byCode, "2050");
    return await postJournalLeg(tx, { branchId: null, description: "Central/HQ purchase GRN accepted (goods received by HQ)", debitAccountId: hqInventory, creditAccountId: hqPayable, amount: acceptedValueTsh, referenceType: "CENTRAL_GRN_ACCEPTED", referenceId: grn.id, createdById: actor.id });
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: null, referenceType: "CENTRAL_GRN_ACCEPTED", referenceId: grn.id, description: "Central/HQ purchase GRN accepted (goods received by HQ)", error: err });
    return null;
  }
}
/** Dec 2026 (real-use audit fix): the real cash-out event for a Central/
 * Base Kitchen vendor "Mark Paid" — previously a bare status flip with no
 * amount/journal trace at all, meaning real cash leaving the business to
 * pay an HQ vendor had zero ledger presence under any circumstance (not
 * even the deferred-until-branch-receives trace the old design relied on).
 * Posted once per central three-way-match id, at the exact moment
 * markCentralThreeWayPaid records it: Debit "2050 HQ Vendor Payable",
 * Credit Cash (1000) or Bank (1020) by payment method — clearing the
 * liability recognized by postCentralGrnAcceptedJournal above. branchId is
 * deliberately null (same genuinely branch-less HQ event). Fail-safe by
 * design, same convention as postVendorPaymentJournal. */
export async function postCentralVendorPaymentJournal(tx: Executor, actor: Identity, payment: { id: string; paymentMethod: string }, amountTsh: string) {
  try {
    const byCode = await accountsByCode(tx);
    const hqPayable = requireAccount(byCode, "2050"), cashOrBank = requireAccount(byCode, payment.paymentMethod === "CASH" ? "1000" : "1020");
    return await postJournalLeg(tx, { branchId: null, description: "Central/HQ vendor payment recorded", debitAccountId: hqPayable, creditAccountId: cashOrBank, amount: amountTsh, referenceType: "CENTRAL_VENDOR_PAYMENT", referenceId: payment.id, createdById: actor.id });
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: null, referenceType: "CENTRAL_VENDOR_PAYMENT", referenceId: payment.id, description: "Central/HQ vendor payment recorded", error: err });
    return null;
  }
}
/** Finalized (FINAL, immutable) payroll run: Debit Salary Expense, Credit
 * Accounts Payable for the exact finalized total — payroll not yet
 * disbursed is a real liability, not cash paid out yet. Posted once per
 * payroll run id (payrollRuns has its own (branchId, month) uniqueness, so
 * this can only ever be reached once per branch/month in the first place —
 * see workforce.ts `payroll()`'s `if (run) return ...` early-exit on
 * replay — the journal-level idempotency key is defense in depth on top of
 * that). */
export async function postPayrollFinalizeJournal(tx: Executor, actor: Identity, run: { id: string; branchId: string }, totalAmount: string) {
  const byCode = await accountsByCode(tx);
  const salary = requireAccount(byCode, "5500"), payable = requireAccount(byCode, "2000");
  return postJournalLeg(tx, { branchId: run.branchId, description: "Payroll finalized", debitAccountId: salary, creditAccountId: payable, amount: totalAmount, referenceType: "PAYROLL_RUN", referenceId: run.id, createdById: actor.id });
}
/** Dec 2026 (Owner-requested): the matching reversal for an Owner-reversed
 * payroll finalization (see workforce.ts's reversePayrollFinalization) —
 * an EXACT reversing entry (debit/credit swapped vs the original
 * postPayrollFinalizeJournal posting), keyed as a separate reference type
 * ("PAYROLL_RUN_REVERSAL") against the same run id — the original
 * PAYROLL_RUN journal row is never mutated or deleted (immutable audit
 * trail, same convention as postExpenseVoidJournal). A run with no original
 * journal leg (e.g. the chart of accounts wasn't seeded when it was
 * finalized) reverses nothing rather than inventing a swap that never
 * existed. */
export async function postPayrollReversalJournal(tx: Executor, actor: Identity, run: { id: string; branchId: string }) {
  const [original] = await tx.select().from(journalEntries)
    .where(and(eq(journalEntries.referenceType, "PAYROLL_RUN"), eq(journalEntries.referenceId, run.id), eq(journalEntries.leg, 0))).limit(1);
  if (!original) return null;
  return postJournalLeg(tx, { branchId: original.branchId, description: "Payroll finalization reversed", debitAccountId: original.creditAccountId, creditAccountId: original.debitAccountId, amount: original.amount, referenceType: "PAYROLL_RUN_REVERSAL", referenceId: run.id, createdById: actor.id });
}

/** Vendor refund/credit claim (material_returns, created from a FAIL/PARTIAL
 * GRN quality decision — see src/lib/server/vendor-returns.ts): Debit
 * Accounts Receivable for the claimed refundAmountInr, Credit Purchases/COGS
 * (reversing the expense recognized for the quantity that failed quality
 * and is being returned to the vendor). This money is EXPECTED, not yet
 * received — matches the existing "Vendor refunds" tab's own description
 * ("expected refund/credit claims, not money received"). */
export async function postVendorReturnClaimJournal(tx: Executor, actor: Identity, claim: { id: string; branchId: string; refundAmountInr: string }) {
  const byCode = await accountsByCode(tx);
  const receivable = requireAccount(byCode, "1100"), cogs = requireAccount(byCode, "5000");
  return postJournalLeg(tx, { branchId: claim.branchId, description: "Vendor refund/credit claim recorded", debitAccountId: receivable, creditAccountId: cogs, amount: claim.refundAmountInr, referenceType: "VENDOR_RETURN_CLAIM", referenceId: claim.id, createdById: actor.id });
}
/** Vendor refund/credit claim settled ("Mark as Settled" — the one-shot
 * money-received/credit-note write in settleVendorReturn): Debit Cash for
 * the settledAmountInr actually received, Credit Accounts Receivable —
 * clearing the matching claim leg above. Posted once per claim id (the
 * claim's own settledAt column is itself a once-only gate, so this can only
 * ever be reached once; the journal-level idempotency key is defense in
 * depth on top of that, same convention as postPayrollFinalizeJournal). */
export async function postVendorReturnSettledJournal(tx: Executor, actor: Identity, claim: { id: string; branchId: string; settledAmountInr: string }) {
  const byCode = await accountsByCode(tx);
  const cash = requireAccount(byCode, "1000"), receivable = requireAccount(byCode, "1100");
  return postJournalLeg(tx, { branchId: claim.branchId, description: "Vendor refund/credit claim settled", debitAccountId: cash, creditAccountId: receivable, amount: claim.settledAmountInr, referenceType: "VENDOR_RETURN_SETTLED", referenceId: claim.id, createdById: actor.id });
}

/** Dec 2026 (real-use audit fix): wastage write-off (logWastage) and a
 * physical-count shortage (submitNightVariance) previously moved real
 * stock with NO journal entry at all — not because nothing needed
 * posting, but because this chart recognizes Purchases/COGS (5000) as an
 * expense at PURCHASE time (no perpetual Inventory asset account exists
 * here to credit), so the wasted/shortage item's cost was already
 * expensed the day it was bought. This posts a RECLASSIFICATION, not a
 * new expense: Debit "5600 Wastage/Shrinkage Expense", Credit "5000
 * Purchases/COGS" for the wasted/shortage value — total EXPENSE on the
 * P&L is unchanged (moving between two expense accounts nets to the same
 * bottom line), but an Owner can now see exactly how much of total cost
 * was genuine wastage/shrinkage versus actually sold, which was
 * previously invisible. Deliberately only for a real LOSS (wastage, or a
 * physical-count SHORTAGE) — a count SURPLUS (more stock found than
 * recorded) is never posted here: nothing was ever debited extra for
 * untracked/found stock, so there is no matching COGS to reclassify out
 * of; call this with the shortage/waste magnitude only, never a surplus.
 * Fail-safe by design, same convention as every other posting in this
 * file — a wastage/variance write must never be blocked by a General
 * Ledger concern. */
export async function postWastageReclassJournal(tx: Executor, actor: Identity, event: { id: string; branchId: string }, wastedValueTsh: string, referenceType: "WASTAGE_WRITE_OFF" | "PHYSICAL_COUNT_SHORTAGE" = "WASTAGE_WRITE_OFF") {
  try {
    const byCode = await accountsByCode(tx);
    const wastage = requireAccount(byCode, "5600"), cogs = requireAccount(byCode, "5000");
    return await postJournalLeg(tx, { branchId: event.branchId, description: referenceType === "WASTAGE_WRITE_OFF" ? "Stock wastage write-off (reclassified from Purchases/COGS)" : "Physical count shortage (reclassified from Purchases/COGS)", debitAccountId: wastage, creditAccountId: cogs, amount: wastedValueTsh, referenceType, referenceId: event.id, createdById: actor.id });
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: event.branchId, referenceType, referenceId: event.id, description: "Wastage/shortage reclassification", error: err });
    return null;
  }
}

/** Nov 2026 (Owner-requested): real revenue posting for a confirmed POS
 * sale (dine-in/takeaway, tendered CASH/UPI/CREDIT_CARD/DEBIT_CARD) — the
 * money a customer actually pays at the counter. Previously this never
 * touched the General Ledger at all (Sales Revenue/Cash/Bank were only ever
 * posted to by the separate, manually-entered Aggregator Recon tab for
 * Piki/Bolt Food/Selcom Duka/Kukurico), so the Balance Sheet silently excluded all dine-in/
 * takeaway income. Posted once per order id, at the exact moment the order
 * becomes PAID (createPosOrder's PAYMENT_FIRST flow, or settlePosOrder) —
 * see pos-orders.ts.
 *
 * Deliberately SKIPPED for an aggregator tenderType (Piki/Bolt Food/
 * Selcom Duka/Kukurico, or a legacy SWIGGY/ZOMATO order): those orders'
 * real revenue (net of commission/ads/refund penalty) is already booked by
 * postAggregatorJournal when Accounts manually reconciles the aggregator
 * settlement — posting here too would double-count the same sale.
 *
 * Two legs: leg 0 is Debit Cash-or-Bank / Credit Sales Revenue for the
 * tax-exclusive subtotal; leg 1 is Debit Cash-or-Bank / Credit VAT Payable
 * for the tax collected (postJournalLeg already skips a zero-amount leg,
 * so a VAT-exempt/zero-tax order simply posts leg 0 only). CASH tenders
 * debit the Cash account (1000); UPI/CREDIT_CARD/DEBIT_CARD debit Bank
 * (1020) since those settle electronically, never through the physical
 * drawer — matching the existing shift cash-reconciliation convention
 * (shifts.ts/shift-summary.ts only ever expect CASH tenders in the
 * drawer). */
// Nov 2026 (Bill-Split): `splitTenders`, when given (2+ rows, order.tenderType
// === "SPLIT"), is the real captured payment breakdown for this order. The
// debit side is split proportionally between Cash (1000) and Bank (1020) by
// the ACTUAL cash:non-cash ratio of what was collected, while the credit
// side (Revenue 4000 / VAT Payable 2100) is untouched — so the four legs
// below still net to exactly Debit Cash+Bank = Credit Revenue+VAT, just
// spread realistically across both asset accounts instead of all-or-nothing
// on one. Omitted (every normal, non-split sale) this behaves exactly as
// before — two legs, one account, zero behavior change.
// Nov 2026: shared by postPosSaleJournal/postPosSaleVoidJournal below (see
// AGGREGATOR_CHANNELS/LEGACY_AGGREGATOR_CHANNELS further down this file —
// referencing a later-declared module const from here is safe: this
// function only ever runs at request time, long after the whole module has
// finished evaluating).
function isAggregatorTenderType(tenderType: string): boolean {
  return (AGGREGATOR_CHANNELS as readonly string[]).includes(tenderType) || (LEGACY_AGGREGATOR_CHANNELS as readonly string[]).includes(tenderType);
}
export async function postPosSaleJournal(tx: Executor, actor: Identity, order: { id: string; branchId: string; tenderType: string; subtotal: string; taxAmount: string; tipAmount?: string }, splitTenders?: { tenderType: string; amount: string }[]) {
  if (isAggregatorTenderType(order.tenderType)) return null;
  // Fail-safe by design, unlike every other posting function in this file:
  // a POS sale happens dozens of times a minute from Cashier/Waiter devices
  // and must NEVER be blocked by a General Ledger concern (e.g. the chart
  // of accounts not yet seeded on a fresh branch/environment, or any other
  // transient posting error). The whole body is one try/catch — on any
  // failure this silently skips the posting (logging it server-side) and
  // the sale itself (stock deduction, receipt, payment capture) still
  // completes untouched. Once Owner seeds the chart (POST
  // /api/accounts/balance-sheet), only FUTURE sales post; nothing retries
  // retroactively for sales made before seeding or during an outage.
  try {
    const byCode = await accountsByCode(tx);
    const revenue = requireAccount(byCode, "4000"), vatPayable = requireAccount(byCode, "2100");
    // Dec 2026 (Tier2 #10, Owner decision): a tip/service-charge is a pure
    // pass-through liability to staff — Debit the SAME Cash-or-Bank account
    // the sale itself debited (money genuinely received), Credit Tips
    // Payable (2200). Never touches Sales Revenue or VAT Payable.
    const tipPaise = order.tipAmount ? paise(order.tipAmount) : 0n;
    if (!splitTenders || splitTenders.length <= 1) {
      const debit = requireAccount(byCode, order.tenderType === "CASH" ? "1000" : "1020");
      const net = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale revenue", debitAccountId: debit, creditAccountId: revenue, amount: order.subtotal, referenceType: "POS_SALE", referenceId: order.id, leg: 0, createdById: actor.id });
      const vat = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale VAT collected", debitAccountId: debit, creditAccountId: vatPayable, amount: order.taxAmount, referenceType: "POS_SALE", referenceId: order.id, leg: 1, createdById: actor.id });
      let tip: Awaited<ReturnType<typeof postJournalLeg>> | null = null;
      if (tipPaise > 0n) {
        const tipsPayable = requireAccount(byCode, "2200");
        tip = await postJournalLeg(tx, { branchId: order.branchId, description: "POS tip/service-charge collected (owed to staff)", debitAccountId: debit, creditAccountId: tipsPayable, amount: order.tipAmount!, referenceType: "POS_SALE", referenceId: order.id, leg: 2, createdById: actor.id });
      }
      return { net, vat, tip };
    }
    const cash = requireAccount(byCode, "1000"), bank = requireAccount(byCode, "1020");
    const totalPaise = paise(order.subtotal) + paise(order.taxAmount);
    const cashPaise = splitTenders.filter(t => t.tenderType === "CASH").reduce((sum, t) => sum + paise(t.amount), 0n);
    const subtotalPaise = paise(order.subtotal), taxPaise = paise(order.taxAmount);
    const cashSubtotalPaise = totalPaise === 0n ? 0n : (subtotalPaise * cashPaise) / totalPaise;
    const cashTaxPaise = totalPaise === 0n ? 0n : (taxPaise * cashPaise) / totalPaise;
    const netCash = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale revenue (cash portion of split)", debitAccountId: cash, creditAccountId: revenue, amount: decimal(cashSubtotalPaise), referenceType: "POS_SALE", referenceId: order.id, leg: 0, createdById: actor.id });
    const netBank = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale revenue (non-cash portion of split)", debitAccountId: bank, creditAccountId: revenue, amount: decimal(subtotalPaise - cashSubtotalPaise), referenceType: "POS_SALE", referenceId: order.id, leg: 1, createdById: actor.id });
    const vatCash = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale VAT collected (cash portion of split)", debitAccountId: cash, creditAccountId: vatPayable, amount: decimal(cashTaxPaise), referenceType: "POS_SALE", referenceId: order.id, leg: 2, createdById: actor.id });
    const vatBank = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale VAT collected (non-cash portion of split)", debitAccountId: bank, creditAccountId: vatPayable, amount: decimal(taxPaise - cashTaxPaise), referenceType: "POS_SALE", referenceId: order.id, leg: 3, createdById: actor.id });
    let tipCash: Awaited<ReturnType<typeof postJournalLeg>> | null = null, tipBank: Awaited<ReturnType<typeof postJournalLeg>> | null = null;
    if (tipPaise > 0n) {
      const tipsPayable = requireAccount(byCode, "2200");
      // Same cash:total split ratio used for the sale/VAT legs above, so a
      // split-tender tip still reconciles exactly against the physical
      // cash drawer vs electronic settlement, never guessed.
      const cashTipPaise = totalPaise === 0n ? tipPaise : (tipPaise * cashPaise) / totalPaise;
      if (cashTipPaise > 0n) tipCash = await postJournalLeg(tx, { branchId: order.branchId, description: "POS tip collected (cash portion of split, owed to staff)", debitAccountId: cash, creditAccountId: tipsPayable, amount: decimal(cashTipPaise), referenceType: "POS_SALE", referenceId: order.id, leg: 4, createdById: actor.id });
      const bankTipPaise = tipPaise - cashTipPaise;
      if (bankTipPaise > 0n) tipBank = await postJournalLeg(tx, { branchId: order.branchId, description: "POS tip collected (non-cash portion of split, owed to staff)", debitAccountId: bank, creditAccountId: tipsPayable, amount: decimal(bankTipPaise), referenceType: "POS_SALE", referenceId: order.id, leg: 5, createdById: actor.id });
    }
    return { net: netCash ?? netBank, vat: vatCash ?? vatBank, tip: tipCash ?? tipBank };
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: order.branchId, referenceType: "POS_SALE", referenceId: order.id, description: "POS sale revenue/VAT", error: err });
    return null;
  }
}

/** Nov 2026: exact reversing entry for a voided POS sale (voidPosOrder —
 * see pos-order-reversals.ts), posted once per order id at the moment of
 * void. The original postPosSaleJournal legs are never edited/deleted
 * (immutable audit trail, same convention as postExpenseVoidJournal) —
 * this posts the exact debit/credit-swapped counterpart under a DIFFERENT
 * referenceType ("POS_SALE_VOID") so it can never collide with or be
 * mistaken for the original "POS_SALE" rows, and the two net to exactly
 * zero across both legs: Debit Sales Revenue / Credit Cash-or-Bank for the
 * subtotal, Debit VAT Payable / Credit Cash-or-Bank for the tax. Without
 * this, a voided sale would permanently overstate Sales Revenue, VAT
 * Payable and Cash/Bank on the Balance Sheet forever.
 *
 * Same aggregator-tender skip and fail-safe try/catch convention as
 * postPosSaleJournal (a void must never be blocked by a General Ledger
 * concern — the void itself, restock/waste and the reversal audit record
 * always complete regardless; a swallowed failure here is logged, not
 * silently invisible). */
export async function postPosSaleVoidJournal(tx: Executor, actor: Identity, order: { id: string; branchId: string; tenderType: string; subtotal: string; taxAmount: string; tipAmount?: string }, splitTenders?: { tenderType: string; amount: string }[]) {
  if (isAggregatorTenderType(order.tenderType)) return null;
  try {
    const byCode = await accountsByCode(tx);
    const revenue = requireAccount(byCode, "4000"), vatPayable = requireAccount(byCode, "2100");
    const tipPaise = order.tipAmount ? paise(order.tipAmount) : 0n;
    if (!splitTenders || splitTenders.length <= 1) {
      const cashOrBank = requireAccount(byCode, order.tenderType === "CASH" ? "1000" : "1020");
      const net = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale reversed (void)", debitAccountId: revenue, creditAccountId: cashOrBank, amount: order.subtotal, referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 0, createdById: actor.id });
      const vat = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale VAT reversed (void)", debitAccountId: vatPayable, creditAccountId: cashOrBank, amount: order.taxAmount, referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 1, createdById: actor.id });
      let tip: Awaited<ReturnType<typeof postJournalLeg>> | null = null;
      if (tipPaise > 0n) {
        const tipsPayable = requireAccount(byCode, "2200");
        tip = await postJournalLeg(tx, { branchId: order.branchId, description: "POS tip reversed (void, owed to staff cancelled)", debitAccountId: tipsPayable, creditAccountId: cashOrBank, amount: order.tipAmount!, referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 2, createdById: actor.id });
      }
      return { net, vat, tip };
    }
    const cash = requireAccount(byCode, "1000"), bank = requireAccount(byCode, "1020");
    const totalPaise = paise(order.subtotal) + paise(order.taxAmount);
    const cashPaise = splitTenders.filter(t => t.tenderType === "CASH").reduce((sum, t) => sum + paise(t.amount), 0n);
    const subtotalPaise = paise(order.subtotal), taxPaise = paise(order.taxAmount);
    const cashSubtotalPaise = totalPaise === 0n ? 0n : (subtotalPaise * cashPaise) / totalPaise;
    const cashTaxPaise = totalPaise === 0n ? 0n : (taxPaise * cashPaise) / totalPaise;
    const netCash = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale revenue reversed (void, cash portion of split)", debitAccountId: revenue, creditAccountId: cash, amount: decimal(cashSubtotalPaise), referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 0, createdById: actor.id });
    const netBank = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale revenue reversed (void, non-cash portion of split)", debitAccountId: revenue, creditAccountId: bank, amount: decimal(subtotalPaise - cashSubtotalPaise), referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 1, createdById: actor.id });
    const vatCash = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale VAT reversed (void, cash portion of split)", debitAccountId: vatPayable, creditAccountId: cash, amount: decimal(cashTaxPaise), referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 2, createdById: actor.id });
    const vatBank = await postJournalLeg(tx, { branchId: order.branchId, description: "POS sale VAT reversed (void, non-cash portion of split)", debitAccountId: vatPayable, creditAccountId: bank, amount: decimal(taxPaise - cashTaxPaise), referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 3, createdById: actor.id });
    let tipCash: Awaited<ReturnType<typeof postJournalLeg>> | null = null, tipBank: Awaited<ReturnType<typeof postJournalLeg>> | null = null;
    if (tipPaise > 0n) {
      const tipsPayable = requireAccount(byCode, "2200");
      const cashTipPaise = totalPaise === 0n ? tipPaise : (tipPaise * cashPaise) / totalPaise;
      if (cashTipPaise > 0n) tipCash = await postJournalLeg(tx, { branchId: order.branchId, description: "POS tip reversed (void, cash portion of split)", debitAccountId: tipsPayable, creditAccountId: cash, amount: decimal(cashTipPaise), referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 4, createdById: actor.id });
      const bankTipPaise = tipPaise - cashTipPaise;
      if (bankTipPaise > 0n) tipBank = await postJournalLeg(tx, { branchId: order.branchId, description: "POS tip reversed (void, non-cash portion of split)", debitAccountId: tipsPayable, creditAccountId: bank, amount: decimal(bankTipPaise), referenceType: "POS_SALE_VOID", referenceId: order.id, leg: 5, createdById: actor.id });
    }
    return { net: netCash ?? netBank, vat: vatCash ?? vatBank, tip: tipCash ?? tipBank };
  } catch (err) {
    await recordJournalPostingFailure(tx, { branchId: order.branchId, referenceType: "POS_SALE_VOID", referenceId: order.id, description: "POS sale reversed (void)", error: err });
    return null;
  }
}

/** Aggregator settlement (manual, server-computed netPayout): Debit Bank for
 * the netPayout actually due to be received (not Accounts Receivable — the
 * aggregator order record here IS the settlement itself, server-computed
 * from gross/commission/ads/refund, not a pending invoice awaiting
 * collection, so Bank is the more correct real-world account), Credit Sales
 * Revenue for the gross orderValue. The schema already separates
 * commissionAmount/adsAmount/refundPenalty from netPayout, so their combined
 * total (the gap between gross revenue and net cash) is debited to Other
 * Expense in a second leg — two legs because this table is single-debit/
 * single-credit per row; both legs credit Sales Revenue so the two rows
 * together still net to Debit Bank + Debit Other Expense = Credit Sales
 * Revenue = orderValue, i.e. debit totals always equal credit totals for
 * the event as a whole. */
export async function postAggregatorJournal(tx: Executor, actor: Identity, order: { id: string; branchId: string; commissionAmount: string; adsAmount: string; refundPenalty: string; netPayout: string }) {
  const byCode = await accountsByCode(tx);
  const bank = requireAccount(byCode, "1020"), revenue = requireAccount(byCode, "4000"), otherExpense = requireAccount(byCode, "5400");
  const deductions = decimal(paise(order.commissionAmount) + paise(order.adsAmount) + paise(order.refundPenalty));
  const net = await postJournalLeg(tx, { branchId: order.branchId, description: "Aggregator settlement net payout", debitAccountId: bank, creditAccountId: revenue, amount: order.netPayout, referenceType: "AGGREGATOR_ORDER", referenceId: order.id, leg: 0, createdById: actor.id });
  const fees = await postJournalLeg(tx, { branchId: order.branchId, description: "Aggregator commission/ads/refund penalty", debitAccountId: otherExpense, creditAccountId: revenue, amount: deductions, referenceType: "AGGREGATOR_ORDER", referenceId: order.id, leg: 1, createdById: actor.id });
  return { net, fees };
}

// ---------------------------------------------------------------------------
// Petty Cash Book
// ---------------------------------------------------------------------------

export const pettyCashColumns = {
  id: pettyCashEntries.id, branchId: pettyCashEntries.branchId, loggedById: pettyCashEntries.loggedById,
  entryType: pettyCashEntries.entryType, amount: pettyCashEntries.amount, description: pettyCashEntries.description,
  photoUrl: pettyCashEntries.photoUrl, dailyCapInr: pettyCashEntries.dailyCapInr,
  balanceAfterInr: pettyCashEntries.balanceAfterInr, entryDate: pettyCashEntries.entryDate,
};
export function parsePettyCashInput(input: Record<string, unknown>) {
  const fields = ["branchId", "entryType", "amount", "description", "photoUrl"];
  if (Object.keys(input).some(key => !fields.includes(key))) throw new HttpError(400, "Unexpected field");
  const branchId = text(input.branchId, "branchId", 1, 200);
  if (input.entryType !== "IN" && input.entryType !== "OUT") throw new HttpError(400, "Invalid entryType");
  const amount = positiveMoney(input.amount, "amount");
  const description = text(input.description, "description", 2, 500);
  const photoUrl = input.photoUrl === undefined || input.photoUrl === "" ? "" : text(input.photoUrl, "photoUrl", 1, 2000);
  return { branchId, entryType: input.entryType as "IN" | "OUT", amount, description, photoUrl };
}
/** Balance is always re-derived from every real row for the branch (sum IN
 * minus sum OUT), never from "the last row read" — correct regardless of
 * row ordering, and safe inside the single advisory-lock mutate() transaction. */
export async function postPettyCashEntry(tx: Executor, actor: Identity, rawInput: Record<string, unknown>) {
  assertModule(actor, "PETTY_CASH");
  const input = parsePettyCashInput(rawInput);
  const branchId = branchScope(actor, input.branchId);
  if (!branchId) throw new HttpError(400, "Select a branch");
  await ensureLedgerBranch(tx, branchId);
  const [sums] = await tx.select({
    totalIn: sql<string>`coalesce(sum(case when ${pettyCashEntries.entryType} = 'IN' then ${pettyCashEntries.amount} else 0 end), 0)`,
    totalOut: sql<string>`coalesce(sum(case when ${pettyCashEntries.entryType} = 'OUT' then ${pettyCashEntries.amount} else 0 end), 0)`,
  }).from(pettyCashEntries).where(eq(pettyCashEntries.branchId, branchId));
  const prevBalance = paise(sums.totalIn) - paise(sums.totalOut);
  const delta = paise(input.amount);
  const newBalance = input.entryType === "IN" ? prevBalance + delta : prevBalance - delta;
  if (newBalance < 0n) throw new HttpError(400, "Petty cash balance cannot go negative");
  // Nov 2026: dailyCapInr was stored and displayed on every row but never
  // actually enforced — a cosmetic control that implied a limit existed
  // when it didn't. Enforce it here for OUT entries: sum today's (Tanzania
  // EAT business day) OUT entries for this branch and reject if this entry
  // would push the total above the branch's own most-recent dailyCapInr
  // (falls back to the schema default "2000.00" if no prior row exists —
  // same value the column itself defaults new rows to).
  if (input.entryType === "OUT") {
    const { start, end } = businessDateRange(businessDateString());
    const [latest] = await tx.select({ cap: pettyCashEntries.dailyCapInr }).from(pettyCashEntries).where(eq(pettyCashEntries.branchId, branchId)).orderBy(sql`${pettyCashEntries.entryDate} desc`).limit(1);
    const cap = paise(latest?.cap ?? "2000.00");
    const [todayOut] = await tx.select({ total: sql<string>`coalesce(sum(${pettyCashEntries.amount}), 0)` }).from(pettyCashEntries).where(and(eq(pettyCashEntries.branchId, branchId), eq(pettyCashEntries.entryType, "OUT"), gte(pettyCashEntries.entryDate, start), lt(pettyCashEntries.entryDate, end)));
    if (paise(todayOut.total) + delta > cap) throw new HttpError(400, `Daily petty cash OUT cap (${decimal(cap)}) exceeded for today`);
  }
  const [row] = await tx.insert(pettyCashEntries).values({
    id: randomUUID(), branchId, loggedById: actor.id, entryType: input.entryType,
    amount: input.amount, description: input.description, photoUrl: input.photoUrl,
    balanceAfterInr: decimal(newBalance),
  }).returning(pettyCashColumns);
  await postPettyCashJournal(tx, actor, { id: row.id, branchId, entryType: input.entryType, amount: input.amount });
  return row;
}
export function pettyCashWindow(branchId: string | null, range: { start: Date; end: Date }) {
  return and(branchId ? eq(pettyCashEntries.branchId, branchId) : undefined, gte(pettyCashEntries.entryDate, range.start), lt(pettyCashEntries.entryDate, range.end));
}

// ---------------------------------------------------------------------------
// Aggregator (Piki / Bolt Food / Selcom Duka / Kukurico) Recon
// ---------------------------------------------------------------------------

// Nov 2026 (real-use audit): SWIGGY/ZOMATO are India-only and never operated
// in Tanzania; kept out of the NEW-entry allowlist below (a fresh settlement
// can only log one of the 4 real Tanzania aggregators) but the GL skip-check
// below (postPosSaleJournal/postPosSaleVoidJournal) still recognizes them so
// any pre-existing historical SWIGGY/ZOMATO order keeps behaving exactly as
// it always did.
export const AGGREGATOR_CHANNELS = ["PIKI", "BOLT_FOOD", "SELCOM_DUKA", "KUKURICO"] as const;
export const LEGACY_AGGREGATOR_CHANNELS = ["SWIGGY", "ZOMATO"] as const;
export const aggregatorColumns = {
  id: aggregatorOrders.id, branchId: aggregatorOrders.branchId, channel: aggregatorOrders.channel,
  orderValue: aggregatorOrders.orderValue, commissionAmount: aggregatorOrders.commissionAmount,
  adsAmount: aggregatorOrders.adsAmount, refundPenalty: aggregatorOrders.refundPenalty,
  netPayout: aggregatorOrders.netPayout, orderDate: aggregatorOrders.orderDate,
};
// Nov 2026 (real-use audit, GAP: Reports' aggregator-recon showed a raw
// branch UUID, never a name, because the SELECT never joined branches).
// A separate object from aggregatorColumns above — `.returning()` on the
// INSERT in postAggregatorOrder can only return columns of the table being
// inserted into, never a joined branches.name, so that insert path keeps
// using the plain aggregatorColumns; only the GET-list SELECT (which can
// freely join) uses this one.
export const aggregatorColumnsWithBranch = { ...aggregatorColumns, branchName: branches.name };
export function parseAggregatorInput(input: Record<string, unknown>) {
  const fields = ["branchId", "channel", "orderValue", "commissionAmount", "adsAmount", "refundPenalty", "orderDate"];
  if (Object.keys(input).some(key => !fields.includes(key))) throw new HttpError(400, "Unexpected field");
  const branchId = text(input.branchId, "branchId", 1, 200);
  if (!(AGGREGATOR_CHANNELS as readonly unknown[]).includes(input.channel)) throw new HttpError(400, "Invalid channel");
  const orderValue = positiveMoney(input.orderValue, "orderValue");
  const commissionAmount = money(input.commissionAmount, "commissionAmount", "0.00");
  const adsAmount = money(input.adsAmount, "adsAmount", "0.00");
  const refundPenalty = money(input.refundPenalty, "refundPenalty", "0.00");
  const orderDate = ledgerDate(input.orderDate);
  return { branchId, channel: input.channel as "PIKI" | "BOLT_FOOD" | "SELCOM_DUKA" | "KUKURICO", orderValue, commissionAmount, adsAmount, refundPenalty, orderDate };
}
/** netPayout is ALWAYS server-computed from the other 4 fields — a client-sent
 * netPayout is never trusted/accepted (it isn't even in the field allowlist). */
export async function postAggregatorOrder(tx: Executor, actor: Identity, rawInput: Record<string, unknown>) {
  assertModule(actor, "AGGREGATOR_RECON");
  const input = parseAggregatorInput(rawInput);
  const branchId = branchScope(actor, input.branchId);
  if (!branchId) throw new HttpError(400, "Select a branch");
  await ensureLedgerBranch(tx, branchId);
  const netPayout = decimal(paise(input.orderValue) - paise(input.commissionAmount) - paise(input.adsAmount) - paise(input.refundPenalty));
  const [row] = await tx.insert(aggregatorOrders).values({
    id: randomUUID(), branchId, channel: input.channel, orderValue: input.orderValue,
    commissionAmount: input.commissionAmount, adsAmount: input.adsAmount, refundPenalty: input.refundPenalty,
    netPayout, orderDate: input.orderDate,
  }).returning(aggregatorColumns);
  await postAggregatorJournal(tx, actor, { id: row.id, branchId, commissionAmount: input.commissionAmount, adsAmount: input.adsAmount, refundPenalty: input.refundPenalty, netPayout });
  return row;
}
export function aggregatorWindow(branchId: string | null, range: { start: Date; end: Date }) {
  return and(branchId ? eq(aggregatorOrders.branchId, branchId) : undefined, gte(aggregatorOrders.orderDate, range.start), lt(aggregatorOrders.orderDate, range.end));
}
export function aggregatorTotals(rows: { orderValue: string; commissionAmount: string; adsAmount: string; refundPenalty: string; netPayout: string }[]) {
  const sum = (key: "orderValue" | "commissionAmount" | "adsAmount" | "refundPenalty" | "netPayout") => decimal(rows.reduce((s, r) => s + paise(r[key]), 0n));
  return { orderValue: sum("orderValue"), commissionAmount: sum("commissionAmount"), adsAmount: sum("adsAmount"), refundPenalty: sum("refundPenalty"), netPayout: sum("netPayout") };
}

// ---------------------------------------------------------------------------
// Balance Sheet — real aggregation over ledgerAccounts + journalEntries.
// The chart of accounts (ledgerAccounts) is seeded as HQ-level rows
// (branchId = null) because `code` is globally unique in the schema, not
// unique-per-branch — one shared chart, branch-scoped journal entries on top
// of it. See `seedLedgerAccounts` for exactly what it creates.
// ---------------------------------------------------------------------------

export const SEED_LEDGER_ACCOUNTS = [
  { code: "1000", name: "Cash", type: "ASSET" as const },
  { code: "1010", name: "Petty Cash", type: "ASSET" as const }, // legacy sub-asset row, kept but unused by journal postings below (see FINANCE-1 notes)
  { code: "1020", name: "Bank", type: "ASSET" as const },
  // Nov 2026 (Owner-requested): real Accounts Receivable line for vendor
  // refund/credit claims (material_returns — see postVendorReturnClaimJournal
  // below), which previously only existed as a separate tracked table with
  // no General Ledger presence.
  { code: "1100", name: "Accounts Receivable", type: "ASSET" as const },
  // Dec 2026 (Tier2 #10, Owner decision): a collected tip/service-charge is
  // the STAFF's money, never the restaurant's own revenue — it is a pure
  // pass-through liability (owed OUT to staff), never touches Sales
  // Revenue/VAT. See postPosSaleJournal's tip leg below.
  { code: "2200", name: "Tips Payable", type: "LIABILITY" as const },
  // Dec 2026 (real-use audit fix): HQ-level asset — goods HQ has received
  // from a vendor and paid/will pay for, sitting in the Central/Base
  // Kitchen warehouse, not yet attributed to any branch. Debited at Central
  // GRN accepted time, credited back down when a branch actually receives
  // a transfer of that same stock (see postCentralGrnAcceptedJournal /
  // postCentralStockReceiveJournal).
  { code: "1200", name: "HQ Inventory Asset (Central/Base Kitchen)", type: "ASSET" as const },
  { code: "2000", name: "Accounts Payable", type: "LIABILITY" as const },
  // Dec 2026 (real-use audit fix): the HQ-level counterpart to 1200 above —
  // what HQ owes a vendor for a Central/Base Kitchen purchase, independent
  // of any branch. Credited at Central GRN accepted time, debited (cleared)
  // when the vendor is actually marked Paid (see postCentralVendorPaymentJournal).
  { code: "2050", name: "HQ Vendor Payable (Central/Base Kitchen)", type: "LIABILITY" as const },
  { code: "2100", name: "VAT Payable", type: "LIABILITY" as const }, // 18% Tanzania VAT, not GST/GSTR
  { code: "3000", name: "Owner's Equity", type: "EQUITY" as const },
  { code: "4000", name: "Sales Revenue", type: "INCOME" as const },
  { code: "5000", name: "Purchases/COGS", type: "EXPENSE" as const },
  { code: "5100", name: "Rent Expense", type: "EXPENSE" as const },
  { code: "5200", name: "Utilities Expense", type: "EXPENSE" as const },
  { code: "5300", name: "Marketing Expense", type: "EXPENSE" as const },
  { code: "5400", name: "Other Expense", type: "EXPENSE" as const },
  { code: "5500", name: "Salary Expense", type: "EXPENSE" as const },
  // Dec 2026 (real-use audit fix): wastage write-off and physical-count
  // shortage previously posted NO journal entry at all (see
  // postWastageReclassJournal below) — this chart recognizes Purchases/
  // COGS as an expense at PURCHASE time, not at point of sale (no
  // perpetual Inventory asset account exists here), so a wasted/shortage
  // item's cost was already expensed when it was bought; this account
  // doesn't change that total expense, it RECLASSIFIES part of it out of
  // "Purchases/COGS" into its own visible line so an Owner can actually
  // see how much of total cost was wastage/shrinkage vs. genuinely sold.
  { code: "5600", name: "Wastage/Shrinkage Expense", type: "EXPENSE" as const },
];
/** Idempotent: inserts the 14 standard HQ-level accounts only if their code
 * doesn't already exist (onConflictDoNothing on the unique `code` column).
 * 12 of these are the original user-approved FINANCE-1 chart of accounts
 * (Cash, Bank, Sales Revenue, Purchases/COGS, VAT Payable, Accounts Payable,
 * Rent/Utilities/Marketing/Other/Salary Expense, Owner's Equity); "1010 Petty
 * Cash" is an earlier, separate sub-asset row kept for backward compatibility
 * but deliberately NOT used by any of the real journal postings added in
 * FINANCE-1 — those always debit/credit "1000 Cash" for petty cash events,
 * matching the approved chart (see postPettyCashJournal). "1100 Accounts
 * Receivable" was added later (Nov 2026) for vendor refund/credit claims —
 * see postVendorReturnClaimJournal/postVendorReturnSettledJournal. */
export async function seedLedgerAccounts(tx: Executor) {
  const inserted = await tx.insert(ledgerAccounts)
    .values(SEED_LEDGER_ACCOUNTS.map(a => ({ id: randomUUID(), code: a.code, name: a.name, type: a.type, branchId: null })))
    .onConflictDoNothing({ target: ledgerAccounts.code })
    .returning({ code: ledgerAccounts.code });
  return { created: inserted.map(r => r.code), accounts: SEED_LEDGER_ACCOUNTS.map(a => a.code) };
}
const BALANCE_SHEET_NOTES = [
  "Real aggregation from ledger_accounts + journal_entries only — no hardcoded or estimated figures.",
  "The chart of accounts is HQ-level and shared across branches; journal entries are always branch-scoped.",
  "INCOME and EXPENSE account balances are rolled up into a single synthetic \"Retained Earnings (Net Income)\" Equity line (net income = total INCOME minus total EXPENSE) so Assets = Liabilities + Equity holds for real FINANCE-1 postings — this line has no ledger_accounts row of its own and is never a journal entry target; it is the standard trial-balance-to-balance-sheet closing step, computed fresh on every read, never persisted/fabricated.",
];
export async function computeBalanceSheet(tx: Executor, branchId: string) {
  const accounts = await tx.select().from(ledgerAccounts).where(or(eq(ledgerAccounts.branchId, branchId), isNull(ledgerAccounts.branchId)));
  const zeroTotals = { asset: "0.00", liability: "0.00", equity: "0.00" };
  if (!accounts.length) {
    return { branchId, seeded: false, assets: [], liabilities: [], equity: [], totals: zeroTotals, balanced: true,
      notes: [...BALANCE_SHEET_NOTES, "No ledger accounts exist yet for this branch or HQ-level — nothing to aggregate; these are real zeros, not a fabricated balance. Seed the chart of accounts first (POST this same endpoint as Owner)."] };
  }
  const entries = await tx.select({ debitAccountId: journalEntries.debitAccountId, creditAccountId: journalEntries.creditAccountId, amount: journalEntries.amount })
    .from(journalEntries).where(eq(journalEntries.branchId, branchId));
  // Raw net is always "debit minus credit". ASSET/EXPENSE accounts have a
  // normal debit balance, so that raw value IS the amount to display.
  // LIABILITY/EQUITY/INCOME accounts have a normal CREDIT balance, so the
  // sign must flip for them to show as a positive balance when credited
  // (e.g. a 1000 credit to Owner's Equity must display as +1000 equity, not
  // -1000) — this is standard double-entry convention, not a fabricated flip.
  const net = new Map<string, bigint>(accounts.map(a => [a.id, 0n]));
  for (const entry of entries) {
    net.set(entry.debitAccountId, (net.get(entry.debitAccountId) ?? 0n) + paise(entry.amount));
    net.set(entry.creditAccountId, (net.get(entry.creditAccountId) ?? 0n) - paise(entry.amount));
  }
  const creditNormal = (type: string) => type === "LIABILITY" || type === "EQUITY" || type === "INCOME";
  const rows = accounts.filter(a => a.isActive).map(a => {
    const raw = net.get(a.id) ?? 0n;
    return { id: a.id, code: a.code, name: a.name, type: a.type, amountInr: decimal(creditNormal(a.type) ? -raw : raw) };
  }).sort((a, b) => a.code.localeCompare(b.code));
  const section = (type: string) => rows.filter(r => r.type === type);
  const sumSection = (sectionRows: typeof rows) => decimal(sectionRows.reduce((s, r) => s + paise(r.amountInr), 0n));
  const assets = section("ASSET"), liabilities = section("LIABILITY");
  // Net income = total INCOME minus total EXPENSE (both already displayed as
  // positive-normal-balance amounts above) — the real double-entry fact that
  // closes every INCOME/EXPENSE account into Equity at period end, so a real
  // posted expense/revenue journal never silently breaks Assets = Liabilities
  // + Equity just because this chart keeps Income/Expense as separate rows
  // instead of a persisted retained-earnings account.
  const netIncome = decimal(paise(sumSection(section("INCOME"))) - paise(sumSection(section("EXPENSE"))));
  const equity = [...section("EQUITY"), { id: "", code: "3900", name: "Retained Earnings (Net Income)", type: "EQUITY" as const, amountInr: netIncome }].sort((a, b) => a.code.localeCompare(b.code));
  const totals = { asset: sumSection(assets), liability: sumSection(liabilities), equity: sumSection(equity) };
  const balanced = paise(totals.asset) === paise(totals.liability) + paise(totals.equity);
  return { branchId, seeded: true, assets, liabilities, equity, totals, balanced, notes: BALANCE_SHEET_NOTES };
}

// Dated, append-only checkpoints. Ledger posting date is authoritative;
// a bank statement day closes at the following midnight in Tanzania EAT.
function assertBankReconciliationActor(actor: Identity) {
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ACCOUNTANT") throw new HttpError(403, "Owner or Accountant access required");
}
export const BANK_ACCOUNT_CODE = "1020";
export function parseBankReconciliationInput(input: Record<string, unknown>) {
  const fields = ["branchId", "statementDate", "enteredBalanceTsh"];
  if (Object.keys(input).some(key => !fields.includes(key))) throw new HttpError(400, "Unexpected field");
  const branchId = text(input.branchId, "branchId", 1, 200);
  const statementDate = ledgerDate(input.statementDate);
  if ((input.statementDate as string) > businessDateString()) throw new HttpError(400, "Future statement date forbidden");
  const raw=input.enteredBalanceTsh;
  if(typeof raw!=="string"||! /^-?(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(raw))throw new HttpError(400,"Invalid enteredBalanceTsh");
  const enteredBalanceTsh=decimal(paise(raw));
  return { branchId, statementDate, enteredBalanceTsh };
}
export async function computeBankBalanceAsOf(tx:Executor,branchId:string,statementDate:string){
  ledgerDate(statementDate);
  const accounts=await tx.select({id:ledgerAccounts.id}).from(ledgerAccounts).where(and(eq(ledgerAccounts.code,BANK_ACCOUNT_CODE),or(eq(ledgerAccounts.branchId,branchId),isNull(ledgerAccounts.branchId))));
  if(!accounts.length)throw new HttpError(409,"Bank account 1020 is not seeded");
  const accountIds=accounts.map(a=>a.id),cutoff=businessDateRange(statementDate).end;
  const [row]=await tx.select({balance:sql<string>`coalesce(sum(case when ${journalEntries.debitAccountId} in ${accountIds} then ${journalEntries.amount} else 0 end - case when ${journalEntries.creditAccountId} in ${accountIds} then ${journalEntries.amount} else 0 end),0)::numeric(20,2)::text`}).from(journalEntries).where(and(eq(journalEntries.branchId,branchId),lt(journalEntries.entryDate,cutoff)));
  return row.balance;
}
export async function recordBankReconciliation(tx: Executor, actor: Identity, rawInput: Record<string, unknown>) {
  assertBankReconciliationActor(actor);
  const input = parseBankReconciliationInput(rawInput);
  const branchId = branchScope(actor, input.branchId);
  if (!branchId) throw new HttpError(400, "Select a branch");
  await ensureLedgerBranch(tx, branchId);
  const statementDay=input.statementDate.toISOString().slice(0,10);
  const computedBalanceTsh=await computeBankBalanceAsOf(tx,branchId,statementDay);
  const deltaTsh = decimal(paise(input.enteredBalanceTsh) - paise(computedBalanceTsh));
  const [row] = await tx.insert(bankReconciliations).values({
    id: randomUUID(), branchId, statementDate: input.statementDate, enteredBalanceTsh: input.enteredBalanceTsh,
    computedBalanceTsh, deltaTsh, actorId: actor.id,
  }).returning();
  return row;
}
export async function listBankReconciliations(tx: Executor, actor: Identity, branchIdInput: string | null) {
  assertBankReconciliationActor(actor);
  const branchId = branchScope(actor, branchIdInput);
  if (!branchId) throw new HttpError(400, "Select a branch");
  await ensureLedgerBranch(tx, branchId);
  const rows = await tx.select().from(bankReconciliations).where(eq(bankReconciliations.branchId, branchId)).orderBy(sql`${bankReconciliations.statementDate} desc, ${bankReconciliations.createdAt} desc`);
  return {branchId,checkpoints:rows,notes:["Computed balance includes Bank (1020) debits minus credits posted before the next Tanzania EAT midnight after the statement date.","Checkpoints are append-only. Later postings, including backdated corrections, never rewrite a saved checkpoint. Record a new checkpoint to compare again."]};
}
