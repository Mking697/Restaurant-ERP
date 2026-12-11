import { randomUUID } from "node:crypto";
import { listPosTableStatus } from "./pos-tables";
import { issueFinalPosDocument } from "./pos-documents";
import { capturePosPayment } from "./pos-payments";
import { and, eq, inArray } from "drizzle-orm";
import { currencyRates } from "../../db/schema/currency";
import { menuItems } from "../../db/schema/menu";
import { branches } from "../../db/schema/platform";
import { posOrderAttempts, posOrderLines, posOrders, posProductionTicketLines, posProductionTickets, posReceipts, posAlerts } from "../../db/schema/pos";
import type { Executor } from "./auth";
import { computeOrderCogs } from "./cogs";
import { assertAnyModule, assertModule, branchScope, hasModule, HttpError, type Identity } from "./permissions";
import { deductStock, lockRecipeStock, readStockRecipe } from "./production";
import { directRequirements } from "./production-quantity";
import { requireOperableShift } from "./shifts";
import { allocatePickupToken } from "./pos-tokens";
import { businessDateString } from "./business-calendar";
import { nextDisplayNumber } from "./display-sequences";
import { vatInvoiceSummary } from "./vat";
import { validOptionalPhone } from "./whatsapp-triggers";
import { postPosSaleJournal } from "./accounts-ledger";
import { findOrCreateCustomer } from "./customers";
import { earnPoints } from "./rewards";
import { assertAllowedFields, idempotencyKey, ORDER_CHANNELS, orderFlow, parsePolicyLines, productionTickets, sameReplayPayload, tableNumber, TENDERS, type BranchConcept, type OrderChannel, type ProductionStation } from "./pos-order-policy";

// Dec 2026 (fix): TENDERS now lives in pos-order-policy.ts (shared,
// cycle-free) — re-exported here for backward compatibility since other
// files already import it from "./pos-orders". See pos-order-policy.ts's
// own comment for why defining it here caused a circular-import bug.
export { TENDERS };
const POS_COUNTERS = ["COUNTER_1", "COUNTER_2"] as const;
type Action = "CREATE" | "ADD_LINES" | "SETTLE" | "CHANGE_TABLE";
type InputLine = { menuItemId: string; qty: number };
type Item = { id: string; branchId: string; name: string; price: string; isActive: boolean; isSellable: boolean; vatRatePercent: string; productCode: string; productionStation: ProductionStation };

export function parseOrderLines(value: unknown): InputLine[] {
  return parsePolicyLines(value);
}

function tender(value: unknown) {
  if (typeof value !== "string" || !(TENDERS as readonly string[]).includes(value)) throw new HttpError(400, "Invalid tenderType");
  return value;
}

// Nov 2026 (Bill-Split, real-use audit): originally the same POS_CASHIER
// permission as Discount (owner's explicit decision at the time — not
// Owner/Branch-Manager-only). Dec 2026 (TRUST/FRAUD fix): a split-tender
// bill now ALSO requires Branch-Manager/Owner authorization regardless of
// amount — see assertDiscountOrSplitAuthority in pos-orders.ts, called
// from both createPosOrder and settlePosOrder once a split is confirmed
// valid here. Validates the cashier's manual split entries against the ACTUAL amount
// due (post-discount): 2-6 portions, each a real tender type + a positive
// amount, and the portions must sum to EXACTLY totalAmount in paise — not
// "close enough", since this is the money the drawer/bank must reconcile
// against. Returns null when splitPayments was not supplied at all (the
// normal, non-split path), so callers can tell "no split requested" apart
// from "split requested but invalid" (which throws).
function splitTenders(value: unknown, totalAmount: string): { tenderType: string; amount: string }[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) throw new HttpError(400, "A split bill needs between 2 and 6 payment portions");
  const rows = value.map(entry => {
    if (!entry || typeof entry !== "object") throw new HttpError(400, "Invalid split payment entry");
    const tenderType = tender((entry as Record<string, unknown>).tenderType);
    const amountRaw = (entry as Record<string, unknown>).amount;
    if (typeof amountRaw !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(amountRaw) || toPaise(amountRaw) <= 0n) throw new HttpError(400, "Invalid split payment amount");
    return { tenderType, amount: amountRaw };
  });
  const sum = rows.reduce((total, row) => total + toPaise(row.amount), 0n);
  if (sum !== toPaise(totalAmount)) throw new HttpError(400, `Split payment portions (TSh ${fromPaise(sum)}) must add up to exactly the bill total (TSh ${totalAmount})`);
  return rows;
}

function assertOrderVisible(actor: Identity, order: { ownerOnly: boolean } | undefined) {
  if (!order || (order.ownerOnly && actor.role !== "SUPER_ADMIN")) throw new HttpError(404, "Order not found");
}

async function replay(tx: Executor, branchId: string, actor: Identity, action: Action, key: string, requestJson: unknown, orderId?: string) {
  const [attempt] = await tx.select().from(posOrderAttempts).where(and(eq(posOrderAttempts.branchId, branchId), eq(posOrderAttempts.idempotencyKey, key))).limit(1);
  if (!attempt) return null;
  // Cached responses are not authority: Owner visibility changes apply to retries too.
  const [liveOrder] = await tx.select().from(posOrders).where(eq(posOrders.id, attempt.orderId)).limit(1);
  assertOrderVisible(actor, liveOrder);
  const actorId = actor.id;
  if (attempt.actorId !== actorId) throw new HttpError(409, "idempotencyKey belongs to a different POS actor");
  if (attempt.action !== action || (orderId !== undefined && attempt.orderId !== orderId) || !sameReplayPayload(attempt.requestJson, requestJson)) throw new HttpError(409, "idempotencyKey was already used for a different POS request");
  return { ...(attempt.responseJson as Record<string, unknown>), replayed: true };
}

async function saveAttempt(tx: Executor, branchId: string, orderId: string, actorId: string, action: Action, key: string, requestJson: unknown, responseJson: unknown) {
  await tx.insert(posOrderAttempts).values({ id: randomUUID(), branchId, orderId, actorId, action, idempotencyKey: key, requestJson, responseJson });
}

async function branchSettings(tx: Executor, branchId: string) {
  const [row] = await tx.select({ id: branches.id, name: branches.name, operatingConcept: branches.operatingConcept, vatRatePercent: branches.vatRatePercent }).from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!row) throw new HttpError(404, "Branch not found");
  return row;
}

async function loadItems(tx: Executor, branchId: string, lines: InputLine[]) {
  const ids = [...new Set(lines.map(line => line.menuItemId))];
  const rows = await tx.select({ id: menuItems.id, branchId: menuItems.branchId, name: menuItems.name, price: menuItems.price, isActive: menuItems.isActive, isSellable: menuItems.isSellable, vatRatePercent: menuItems.vatRatePercent, productCode: menuItems.productCode, productionStation: menuItems.productionStation, soldOutOn: menuItems.soldOutOn }).from(menuItems).where(inArray(menuItems.id, ids));
  const byId = new Map(rows.map(row => [row.id, row as Item & { soldOutOn: string | null }]));
  const today = businessDateString();
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) throw new HttpError(400, `Menu item ${id} not found`);
    if (item.branchId !== branchId) throw new HttpError(400, `Menu item ${id} is not in this branch`);
    if (!item.isActive) throw new HttpError(400, `Menu item ${item.name} is inactive`);
    if (!item.isSellable) throw new HttpError(400, `${item.name} is a Semi-FG base and cannot be ordered directly`);
    // Dec 2026 (Tier2 #23): a manager's temporary "sold out today" mark
    // must block NEW/additional demand server-side too, not just hide the
    // Add button in the UI — same fail-closed convention as isActive, but
    // scoped to today's business date so it self-clears at EAT midnight
    // without anyone remembering to flip it back.
    if (item.soldOutOn === today) throw new HttpError(400, `${item.name} is marked sold out today`);
  }
  return byId;
}

function toPaise(value: string): bigint {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw new HttpError(500, "Invalid persisted money value");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function fromPaise(value: bigint): string {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

function addMoney(left: string, right: string): string {
  return fromPaise(toPaise(left) + toPaise(right));
}

// Nov 2026 (real-use audit): a real restaurant needs to give a discount at
// the till — staff meal, birthday, complaint comp — in seconds, not through
// a separate approvals pipeline. discountPercent/discountAmount columns
// already existed on pos_orders (unused) with a HIGH_DISCOUNT posAlerts
// type already anticipated in schema — this wires both up.
//
// The discount is applied PRE-TAX, proportionally scaling the tax down with
// it (standard VAT treatment: tax is charged on the net selling price after
// discount) — this keeps subtotal/taxAmount/totalAmount internally
// consistent so postPosSaleJournal's Cash-or-Bank/Sales Revenue/VAT Payable
// legs always reconcile exactly with the money actually collected
// (capturePosPayment records order.totalAmount verbatim). A reason is
// mandatory whenever a discount is given, so a HIGH_DISCOUNT alert (and any
// future review) always has context, never a bare percentage.
const HIGH_DISCOUNT_THRESHOLD_PERCENT = 15;
function applyOrderDiscount(subtotal: string, taxAmount: string, input: Record<string, unknown>): { subtotal: string; taxAmount: string; totalAmount: string; discountPercent: string; discountAmount: string; discountReason: string; isHighDiscount: boolean } {
  const hasPercent = input.discountPercent !== undefined;
  const hasAmount = input.discountAmount !== undefined;
  if (hasPercent && hasAmount) throw new HttpError(400, "Provide only one of discountPercent or discountAmount, not both");
  if (!hasPercent && !hasAmount) return { subtotal, taxAmount, totalAmount: addMoney(subtotal, taxAmount), discountPercent: "0.00", discountAmount: "0.00", discountReason: "", isHighDiscount: false };
  if (input.discountReason !== undefined && typeof input.discountReason !== "string") throw new HttpError(400, "Invalid discountReason");
  const discountReason = typeof input.discountReason === "string" ? input.discountReason.trim() : "";
  if (!discountReason || discountReason.length > 200) throw new HttpError(400, "A short reason (1-200 characters) is required when applying a discount");
  const subtotalPaise = toPaise(subtotal);
  let discountPaise: bigint;
  if (hasPercent) {
    const pct = Number(input.discountPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new HttpError(400, "discountPercent must be between 0 and 100");
    discountPaise = (subtotalPaise * BigInt(Math.round(pct * 100))) / 10000n;
  } else {
    if (typeof input.discountAmount !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(input.discountAmount)) throw new HttpError(400, "Invalid discountAmount");
    discountPaise = toPaise(input.discountAmount);
    if (discountPaise > subtotalPaise) discountPaise = subtotalPaise; // never discount more than the bill itself
  }
  if (discountPaise <= 0n) throw new HttpError(400, "Discount must be greater than zero");
  const discountPercentValue = subtotalPaise > 0n ? Number((discountPaise * 10000n) / subtotalPaise) / 100 : 0;
  const newSubtotalPaise = subtotalPaise - discountPaise;
  const taxPaise = toPaise(taxAmount);
  const newTaxPaise = subtotalPaise > 0n ? (taxPaise * newSubtotalPaise) / subtotalPaise : 0n;
  const newSubtotal = fromPaise(newSubtotalPaise);
  const newTax = fromPaise(newTaxPaise);
  return { subtotal: newSubtotal, taxAmount: newTax, totalAmount: addMoney(newSubtotal, newTax), discountPercent: discountPercentValue.toFixed(2), discountAmount: fromPaise(discountPaise), discountReason, isHighDiscount: discountPercentValue > HIGH_DISCOUNT_THRESHOLD_PERCENT };
}

async function maybeAlertHighDiscount(tx: Executor, branchId: string, orderId: string, discount: { isHighDiscount: boolean; discountReason: string }) {
  if (!discount.isHighDiscount) return;
  await tx.insert(posAlerts).values({ id: randomUUID(), orderId, branchId, alertType: "HIGH_DISCOUNT", reason: discount.discountReason, sentToOwner: false });
}

// Dec 2026 (Tier2 #10, Owner decision): tip/service-charge collection is now
// enabled — a pure pass-through to a "Tips Payable" liability account (never
// Sales Revenue, never VAT; see postPosSaleJournal's tip leg), so a Cashier
// can accept it without any tax/revenue mis-statement.
function tipAmountFrom(value: unknown): string {
  if (value === undefined || value === null || value === "") return "0.00";
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw new HttpError(400, "Invalid tipAmount");
  return fromPaise(toPaise(value));
}

// Dec 2026 (TRUST/FRAUD fix, real-use audit): a >15% discount (already
// flagged by isHighDiscount above for a HIGH_DISCOUNT owner alert) and any
// split-tender bill were both previously reachable by ANY Cashier with
// nothing more than a free-text reason — no manager/owner approval at all,
// despite being exactly the two levers a dishonest cashier would use to
// mask till skimming (comp most of a real bill "for a reason", then pocket
// cash; or split a bill across tenders to hide a short cash drawer). This
// mirrors the existing Void role gate's pattern (assertVoidAuthority in
// pos-order-reversals.ts: role check -> HttpError(403)), reusing the SAME
// HIGH_DISCOUNT_THRESHOLD_PERCENT the codebase already treats as the
// boundary between "ordinary till discretion" and "needs real oversight" —
// a discount at or below the threshold, with no split, stays exactly as
// fast as before (no new approval step for a normal staff-meal/birthday
// comp). Above the threshold, or any split (which has no "small" variant),
// now requires the actor actually performing this request to hold
// Branch-Manager (own branch, already enforced earlier by branchScope) or
// Owner — never satisfiable by a plain Cashier, same as Void.
function assertDiscountOrSplitAuthority(actor: Identity, opts: { isHighDiscount: boolean; isSplit: boolean }) {
  if (!opts.isHighDiscount && !opts.isSplit) return;
  if (actor.role === "SUPER_ADMIN" || actor.role === "BRANCH_MANAGER") return;
  const reasons = [opts.isHighDiscount ? `a discount above ${HIGH_DISCOUNT_THRESHOLD_PERCENT}%` : null, opts.isSplit ? "a split-tender bill" : null].filter((v): v is string => !!v).join(" and ");
  throw new HttpError(403, `Manager or Owner authorization is required for ${reasons}`);
}

function bill(lines: InputLine[], itemById: Map<string, Item>, branchVatOverride: string | null) {
  const snapshots = lines.map(line => {
    const item = itemById.get(line.menuItemId)!;
    return { ...line, item, vatRatePercent: branchVatOverride ?? item.vatRatePercent, lineTotal: fromPaise(toPaise(item.price) * BigInt(line.qty)) };
  });
  const vat = vatInvoiceSummary(snapshots.map(line => ({ grossAmountDecimal: line.lineTotal, ratePercent: line.vatRatePercent })));
  return { snapshots, subtotal: vat.grandTaxable, taxAmount: vat.grandTotalTax, totalAmount: vat.grandTotal, vat };
}

async function currency(tx: Executor, codeValue: unknown, totalAmount: string) {
  if (codeValue !== undefined && (typeof codeValue !== "string" || !/^[A-Za-z]{3}$/.test(codeValue.trim()))) throw new HttpError(400, "Invalid tenderCurrencyCode");
  const tenderCurrencyCode = typeof codeValue === "string" ? codeValue.trim().toUpperCase() : "INR";
  let fxRateToInr = 1;
  if (tenderCurrencyCode !== "INR") {
    const [row] = await tx.select({ rateToInr: currencyRates.rateToInr }).from(currencyRates).where(eq(currencyRates.currencyCode, tenderCurrencyCode)).limit(1);
    if (!row) throw new HttpError(400, `No exchange rate configured for ${tenderCurrencyCode} — ask the Owner to set one first.`);
    fxRateToInr = Number(row.rateToInr);
  }
  return { tenderCurrencyCode, fxRateToInr: fxRateToInr.toFixed(6), tenderCurrencyAmount: tenderCurrencyCode === "INR" ? totalAmount : (Number(totalAmount) / fxRateToInr).toFixed(2) };
}

async function insertLinesAndTickets(tx: Executor, orderId: string, branchId: string, lines: InputLine[], itemById: Map<string, Item>, vatOverride: string | null) {
  const rows = lines.map(line => {
    const item = itemById.get(line.menuItemId)!;
    return { id: randomUUID(), orderId, menuItemId: line.menuItemId, nameSnapshot: item.name, productCodeSnapshot: item.productCode, qty: line.qty, price: item.price, vatRatePercent: vatOverride ?? item.vatRatePercent };
  });
  await tx.insert(posOrderLines).values(rows);
  const plans = productionTickets(rows.map(row => ({ orderLineId: row.id, menuItemId: row.menuItemId, name: itemById.get(row.menuItemId)!.name, qty: row.qty, productionStation: itemById.get(row.menuItemId)!.productionStation })));
  const tickets = [];
  for (const plan of plans) {
    const ticketId = randomUUID();
    const ticketNumber = `${plan.ticketType}-${await nextDisplayNumber(tx, branchId, plan.ticketType)}`;
    await tx.insert(posProductionTickets).values({ id: ticketId, orderId, branchId, station: plan.station, ticketNumber, status: "SENT", revision: 1, snapshotLines: plan.lines.map(line => ({ orderLineId: line.orderLineId, menuItemId: line.menuItemId, name: line.name, qty: line.qty })) });
    await tx.insert(posProductionTicketLines).values(plan.lines.map(line => ({ id: randomUUID(), ticketId, orderLineId: line.orderLineId })));
    tickets.push({ id: ticketId, ticketNumber, station: plan.station, ticketType: plan.ticketType, lines: plan.lines.map(({ orderLineId: _orderLineId, ...line }) => line) });
  }
  return tickets;
}

function receipt(lines: { menuItemId: string; name: string; qty: number; price: string; vatRatePercent: string; productCode: string }[], subtotal: string, taxAmount: string, totalAmount: string, tenderCurrencyCode: string, fxRateToInr: string, tenderCurrencyAmount: string) {
  const receiptLines = lines.map(line => ({ ...line, lineTotal: fromPaise(toPaise(line.price) * BigInt(line.qty)) }));
  const vat = vatInvoiceSummary(receiptLines.map(line => ({ grossAmountDecimal: line.lineTotal, ratePercent: line.vatRatePercent })));
  return { lines: receiptLines, subtotal, taxAmount, totalAmount, vat, currency: tenderCurrencyCode === "INR" ? null : { tenderCurrencyCode, fxRateToInr, tenderCurrencyAmount } };
}

export async function createPosOrder(tx: Executor, actor: Identity, branchId: string, input: Record<string, unknown>, documentContext?: { draftId: string; draftRevision: number }) {
  assertAnyModule(actor, ["POS_CASHIER", "POS_WAITER"]);
  branchScope(actor, branchId);
  assertAllowedFields(input, ["branchId", "channel", "tableNo", "counterNo", "customerPhone", "customerName", "tenderType", "tenderCurrencyCode", "lines", "idempotencyKey", "discountPercent", "discountAmount", "discountReason"]);
  const key = idempotencyKey(input.idempotencyKey);
  const previous = await replay(tx, branchId, actor, "CREATE", key, input); if (previous) return previous;
  const branch = await branchSettings(tx, branchId);
  const channel = input.channel as OrderChannel;
  if (!(ORDER_CHANNELS as readonly string[]).includes(channel)) throw new HttpError(400, "Invalid channel");
  const flow = orderFlow(branch.operatingConcept as BranchConcept, channel);
  // A Waiter-only actor (no POS_CASHIER) never collects payment: only the
  // unpaid, kitchen-first flow (Conventional dine-in) may be created this way.
  if (!hasModule(actor, "POS_CASHIER") && flow !== "PRODUCTION_FIRST") throw new HttpError(403, "Waiters can only send dine-in orders at a Conventional (dine-in) branch. Use POS / Cashier for this order.");
  const tableNo = tableNumber(input.tableNo, flow);
  if (input.counterNo !== undefined && (typeof input.counterNo !== "string" || !(POS_COUNTERS as readonly string[]).includes(input.counterNo))) throw new HttpError(400, "Invalid counterNo");
  const counterNo = typeof input.counterNo === "string" ? input.counterNo : "COUNTER_1";
  if (input.customerName !== undefined && (typeof input.customerName !== "string" || input.customerName.length > 80)) throw new HttpError(400, "Invalid customerName");
  const customerName = typeof input.customerName === "string" ? input.customerName.trim() : "";
  const customerPhone = validOptionalPhone(input.customerPhone);
  const lines = parseOrderLines(input.lines);
  const itemById = await loadItems(tx, branchId, lines);
  // Lock order fixed (Nov 2026): must take recipe-stock BEFORE shift-state
  // here, matching the documented convention in shifts.ts's
  // requireOperableShift ("POS takes recipe-stock then shift-state; never
  // acquire recipe-stock while holding shift-state — that would invert the
  // order"). This function previously did the opposite, which is a live
  // deadlock risk the instant any other code path legitimately takes the
  // two locks in the documented order while this one holds them reversed.
  await lockRecipeStock(tx, branchId);
  const billing = bill(lines, itemById, branch.vatRatePercent);
  // Discount only makes sense where money is actually collected right now
  // (PAYMENT_FIRST) — a PRODUCTION_FIRST conventional dine-in order isn't
  // billed until settlePosOrder, which has its own discount support.
  if (flow !== "PAYMENT_FIRST" && (input.discountPercent !== undefined || input.discountAmount !== undefined)) throw new HttpError(400, "A discount can only be applied when the order is actually being paid — settle this table's bill instead");
  const discount = flow === "PAYMENT_FIRST" ? applyOrderDiscount(billing.subtotal, billing.taxAmount, input) : { subtotal: billing.subtotal, taxAmount: billing.taxAmount, totalAmount: billing.totalAmount, discountPercent: "0.00", discountAmount: "0.00", discountReason: "", isHighDiscount: false };
  assertDiscountOrSplitAuthority(actor, { isHighDiscount: discount.isHighDiscount, isSplit: false });
  const payment = flow === "PAYMENT_FIRST" ? await currency(tx, input.tenderCurrencyCode, discount.totalAmount) : { tenderCurrencyCode: "INR", fxRateToInr: "1.000000", tenderCurrencyAmount: "0.00" };
  const tenderType = flow === "PAYMENT_FIRST" ? tender(input.tenderType) : "";
  const orderId = randomUUID();
  const { shiftRunId } = await requireOperableShift(tx, branchId);
  const recipeRows = await readStockRecipe(tx, branchId, [...itemById.keys()]);
  const required = directRequirements(branchId, recipeRows, lines.map(line => ({ menuItemId: line.menuItemId, quantity: String(line.qty) })), new Map([...itemById].map(([id, item]) => [id, item.name])));
  const deductions = await deductStock(tx, branchId, required, { type: "POS_ORDER", id: orderId, actorId: actor.id });
  // Cost belongs to this dispatch, including an unpaid conventional table.
  // Discount never changes COGS — it only reduces the selling price.
  const cogs = await computeOrderCogs(tx, branchId, lines);
  const now = new Date();
  // Dec 2026 (Owner request): simple per-branch sequential order number
  // ("0001", "0002"...) staff can actually read/call out, replacing the
  // old `ORD-<timestamp>-<suffix>` display value. `orderId` (the real
  // system id used everywhere internally/in the API) is untouched.
  const orderNumber = await nextDisplayNumber(tx, branchId, "ORDER");
  const pickupToken = await allocatePickupToken(tx, branchId, channel, now, flow);
  await tx.insert(posOrders).values({ id: orderId, branchId, orderNumber, channel, operatingConcept: branch.operatingConcept, tableNo, counterNo, customerPhone, customerName, serviceStatus: "ACTIVE", revision: 1, subtotal: discount.subtotal, discountPercent: discount.discountPercent, discountAmount: discount.discountAmount, discountReason: discount.discountReason, taxAmount: discount.taxAmount, totalAmount: discount.totalAmount, tenderCurrencyCode: payment.tenderCurrencyCode, fxRateToInr: payment.fxRateToInr, tenderCurrencyAmount: payment.tenderCurrencyAmount, tenderType, status: flow === "PRODUCTION_FIRST" ? "OPEN" : "PAID", cashierId: actor.id, shiftRunId, cogsAmount: cogs.cogsAmount, cogsComplete: cogs.complete, stockDeductedAt: now, settledAt: flow === "PAYMENT_FIRST" ? now : null, pickupToken });
  await maybeAlertHighDiscount(tx, branchId, orderId, discount);
  const tickets = await insertLinesAndTickets(tx, orderId, branchId, lines, itemById, branch.vatRatePercent);
  let receiptResult = null;
  if (flow === "PAYMENT_FIRST") {
    const receiptNumber = `RCP-${await nextDisplayNumber(tx, branchId, "RECEIPT")}`;
    await tx.insert(posReceipts).values({ id: randomUUID(), orderId, branchId, receiptNumber });
    receiptResult = { receiptNumber, pickupToken, discountPercent: discount.discountPercent, discountAmount: discount.discountAmount, ...receipt(billing.snapshots.map(line => ({ menuItemId: line.menuItemId, name: line.item.name, qty: line.qty, price: line.item.price, vatRatePercent: line.vatRatePercent, productCode: line.item.productCode })), discount.subtotal, discount.taxAmount, discount.totalAmount, payment.tenderCurrencyCode, payment.fxRateToInr, payment.tenderCurrencyAmount) };
  }
  const final = flow === "PAYMENT_FIRST" ? await issueFinalPosDocument(tx, actor, orderId, documentContext) : null;
  const collection = flow === "PAYMENT_FIRST" ? await capturePosPayment(tx, actor, orderId, "CREATE") : {};
  if (flow === "PAYMENT_FIRST") await postPosSaleJournal(tx, actor, { id: orderId, branchId, tenderType, subtotal: discount.subtotal, taxAmount: discount.taxAmount });
  // Nov 2026 (real-use audit, GAP: Customers/Rewards was a dead feature).
  // Same auto-earn as settlePosOrder below — a PAYMENT_FIRST order (e.g.
  // takeaway/counter) is PAID the moment it is created, so it never goes
  // through settlePosOrder at all; without this duplicate hook here, a
  // captured customer phone on this flow would silently never earn points.
  if (flow === "PAYMENT_FIRST" && customerPhone) {
    try {
      const { customer } = await findOrCreateCustomer(tx, actor, branchId, { phone: customerPhone, name: customerName || customerPhone });
      await earnPoints(tx, actor, branchId, customer.id, orderId);
    } catch { /* best-effort — never block an already-settled sale on a rewards hiccup */ }
  }
  const result = { order: { id: orderId, orderNumber, pickupToken, branchId, branchName: branch.name, channel, tableNo, status: flow === "PRODUCTION_FIRST" ? "OPEN" : "PAID", flow, customerPhone, customerName }, tickets: tickets.map(ticket => ({ ...ticket, pickupToken })), kot: tickets.flatMap(ticket => ticket.lines), receipt: receiptResult, ...(final ? { finalDocument: final.document, ...(final.unavailableReason ? { documentUnavailableReason: final.unavailableReason } : {}) } : {}), inventoryDeducted: deductions.inventoryDeducted.map(row => ({ ...row, qtyDeducted: Number(row.qtyDeducted) })), semiFgDeducted: deductions.semiFgDeducted.map(row => ({ ...row, qtyDeducted: Number(row.qtyDeducted) })) };
  Object.assign(result, collection);
  await saveAttempt(tx, branchId, orderId, actor.id, "CREATE", key, input, result);
  return result;
}

export async function addPosOrderLines(tx: Executor, actor: Identity, orderId: string, input: Record<string, unknown>) {
  assertAnyModule(actor, ["POS_CASHIER", "POS_WAITER"]);
  assertAllowedFields(input, ["lines", "idempotencyKey"]);
  const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).limit(1);
  assertOrderVisible(actor, order);
  branchScope(actor, order.branchId);
  const key = idempotencyKey(input.idempotencyKey);
  const previous = await replay(tx, order.branchId, actor, "ADD_LINES", key, input, orderId); if (previous) return previous;
  if (["CLOSED", "CANCELLED"].includes(order.serviceStatus)) throw new HttpError(409, "Order service is closed or cancelled");
  const branch = await branchSettings(tx, order.branchId);
  if (order.operatingConcept !== "CONVENTIONAL" || order.channel !== "DINE_IN" || order.status !== "OPEN") throw new HttpError(409, "Only an OPEN conventional dine-in order can accept more lines");
  const lines = parseOrderLines(input.lines);
  const itemById = await loadItems(tx, order.branchId, lines);
  // Lock order fixed (Nov 2026) — see the matching comment in createPosOrder:
  // recipe-stock must be taken before shift-state, never the reverse.
  await lockRecipeStock(tx, order.branchId);
  await requireOperableShift(tx, order.branchId);
  const billing = bill(lines, itemById, branch.vatRatePercent);
  const recipeRows = await readStockRecipe(tx, order.branchId, [...itemById.keys()]);
  const required = directRequirements(order.branchId, recipeRows, lines.map(line => ({ menuItemId: line.menuItemId, quantity: String(line.qty) })), new Map([...itemById].map(([id, item]) => [id, item.name])));
  const deductions = await deductStock(tx, order.branchId, required, { type: "POS_ORDER", id: orderId, eventId: `${orderId}:ADD_LINES:${key}`, actorId: actor.id });
  const cogs = await computeOrderCogs(tx, order.branchId, lines);
  const tickets = await insertLinesAndTickets(tx, orderId, order.branchId, lines, itemById, branch.vatRatePercent);
  const subtotal = addMoney(order.subtotal, billing.subtotal);
  const taxAmount = addMoney(order.taxAmount, billing.taxAmount);
  const totalAmount = addMoney(order.totalAmount, billing.totalAmount);
  // Dec 2026 (Owner real-use review): fresh unserved items just hit the
  // kitchen — any earlier "Send for Billing" request from the Waiter is now
  // stale and must clear, or the Cashier's board keeps showing "Ready for
  // billing" on a table that just ordered more food.
  const [updated] = await tx.update(posOrders).set({ revision: (order.revision ?? 1) + 1, subtotal, taxAmount, totalAmount, cogsAmount: addMoney(order.cogsAmount, cogs.cogsAmount), cogsComplete: order.cogsComplete && cogs.complete, readyForBilling: false }).where(and(eq(posOrders.id, orderId), eq(posOrders.revision, order.revision))).returning({ id: posOrders.id });
  if (!updated) throw new HttpError(409, "Order changed concurrently; reload and retry");
  const result = { order: { id: orderId, orderNumber: order.orderNumber, status: "OPEN", subtotal, taxAmount, totalAmount }, tickets, inventoryDeducted: deductions.inventoryDeducted.map(row => ({ ...row, qtyDeducted: Number(row.qtyDeducted) })), semiFgDeducted: deductions.semiFgDeducted.map(row => ({ ...row, qtyDeducted: Number(row.qtyDeducted) })) };
  await saveAttempt(tx, order.branchId, orderId, actor.id, "ADD_LINES", key, input, result);
  return result;
}

export async function settlePosOrder(tx: Executor, actor: Identity, orderId: string, input: Record<string, unknown>) {
  assertModule(actor, "POS_CASHIER");
  assertAllowedFields(input, ["tenderType", "tenderCurrencyCode", "idempotencyKey", "discountPercent", "discountAmount", "discountReason", "splitPayments", "tipAmount"]);
  const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).limit(1);
  assertOrderVisible(actor, order);
  branchScope(actor, order.branchId);
  const key = idempotencyKey(input.idempotencyKey);
  const previous = await replay(tx, order.branchId, actor, "SETTLE", key, input, orderId); if (previous) return previous;
  if (["CLOSED", "CANCELLED"].includes(order.serviceStatus)) throw new HttpError(409, "Order service is closed or cancelled");
  const branch = await branchSettings(tx, order.branchId);
  if (order.operatingConcept !== "CONVENTIONAL" || order.channel !== "DINE_IN" || order.status !== "OPEN") throw new HttpError(409, "Only an OPEN conventional dine-in order can be settled");
  if (!order.stockDeductedAt) throw new HttpError(409, "Order stock has not been posted; do not settle until the kitchen posting is verified");
  // Dec 2026 (real-use audit, GAP: a bill could be settled/PAID while its
  // kitchen/bar tickets were still SENT/PREPARING/READY, with no signal
  // anywhere that payment and food-ready status had diverged — payment
  // status and food-ready status are intentionally independent (see
  // requestPosOrderBilling's comment: a guest may pay before dessert
  // arrives), so this is deliberately NON-blocking — but the Cashier must
  // see it. unservedTicketCount rides on the success result so the UI can
  // surface a clear warning instead of silence.
  const pendingTicketsAtSettle = await tx.select({ status: posProductionTickets.status }).from(posProductionTickets).where(eq(posProductionTickets.orderId, orderId));
  const unservedTicketCount = pendingTicketsAtSettle.filter(t => t.status !== "SERVED" && t.status !== "CANCELLED").length;
  const { shiftRunId } = await requireOperableShift(tx, order.branchId);
  // Discount decided at the moment the bill is actually settled — the
  // natural point to comp a table (complaint, staff meal, birthday). See
  // applyOrderDiscount's comment for why this is pre-tax and reconciles
  // exactly with postPosSaleJournal/capturePosPayment below.
  const discount = applyOrderDiscount(order.subtotal, order.taxAmount, input);
  // No nonzero extras until explicit policy is configured (see tipAmountFrom).
  const tip = tipAmountFrom(input.tipAmount);
  const grandTotal = addMoney(discount.totalAmount, tip);
  // Nov 2026 (Bill-Split): split payments are local-currency only (a split
  // settle with foreign-currency tenders is an edge case this pass does
  // not support) — reject tenderCurrencyCode alongside splitPayments so a
  // cashier gets a clear error instead of a silently-ignored currency.
  const split = splitTenders(input.splitPayments, grandTotal);
  if (split && input.tenderCurrencyCode !== undefined) throw new HttpError(400, "A split bill cannot also use a foreign tenderCurrencyCode");
  assertDiscountOrSplitAuthority(actor, { isHighDiscount: discount.isHighDiscount, isSplit: !!split });
  const tenderType = split ? "SPLIT" : tender(input.tenderType);
  const payment = await currency(tx, input.tenderCurrencyCode, grandTotal);
  const savedLines = await tx.select({ id: posOrderLines.id, menuItemId: posOrderLines.menuItemId, qty: posOrderLines.qty, price: posOrderLines.price, vatRatePercent: posOrderLines.vatRatePercent, nameSnapshot: posOrderLines.nameSnapshot, productCodeSnapshot: posOrderLines.productCodeSnapshot, name: menuItems.name, productCode: menuItems.productCode }).from(posOrderLines).innerJoin(menuItems, eq(menuItems.id, posOrderLines.menuItemId)).where(eq(posOrderLines.orderId, orderId));
  if (!savedLines.length) throw new HttpError(409, "Open order has no lines");
  // Collection changes the shift attribution, never the dispatch-time stock/COGS.
  const now = new Date();
  const receiptNumber = `RCP-${await nextDisplayNumber(tx, order.branchId, "RECEIPT")}`;
  await tx.insert(posReceipts).values({ id: randomUUID(), orderId, branchId: order.branchId, receiptNumber });
  const [settled] = await tx.update(posOrders).set({ revision: (order.revision ?? 1) + 1, tenderType, tenderCurrencyCode: payment.tenderCurrencyCode, fxRateToInr: payment.fxRateToInr, tenderCurrencyAmount: payment.tenderCurrencyAmount, status: "PAID", settledAt: now, shiftRunId, subtotal: discount.subtotal, taxAmount: discount.taxAmount, totalAmount: grandTotal, tipAmount: tip, discountPercent: discount.discountPercent, discountAmount: discount.discountAmount, discountReason: discount.discountReason, readyForBilling: false }).where(and(eq(posOrders.id, orderId), eq(posOrders.revision, order.revision), eq(posOrders.status, "OPEN"))).returning({ id: posOrders.id });
  if (!settled) throw new HttpError(409, "Order changed concurrently; reload and retry");
  await maybeAlertHighDiscount(tx, order.branchId, orderId, discount);
  const receiptLines = savedLines.map(({ nameSnapshot, productCodeSnapshot, ...line }) => ({ ...line, name: nameSnapshot ?? line.name, productCode: productCodeSnapshot ?? line.productCode, vatRatePercent: line.vatRatePercent ?? branch.vatRatePercent ?? "18.00" }));
  const receiptResult = { receiptNumber, discountPercent: discount.discountPercent, discountAmount: discount.discountAmount, tipAmount: tip, ...receipt(receiptLines, discount.subtotal, discount.taxAmount, grandTotal, payment.tenderCurrencyCode, payment.fxRateToInr, payment.tenderCurrencyAmount) };
  const final = await issueFinalPosDocument(tx, actor, orderId);
  const collection = await capturePosPayment(tx, actor, orderId, "SETTLE", split ?? undefined);
  await postPosSaleJournal(tx, actor, { id: orderId, branchId: order.branchId, tenderType, subtotal: discount.subtotal, taxAmount: discount.taxAmount, tipAmount: tip }, split ?? undefined);
  // Nov 2026 (real-use audit, GAP: Customers/Rewards was a dead feature —
  // POS checkout captured a customer phone/name but never actually linked
  // it to the real membership/rewards ledger). If the cashier captured a
  // real phone on this order, auto-register (idempotent find-or-create)
  // and earn points on this exact settled order — never a client-supplied
  // amount, always derived from the order's own just-settled totalAmount
  // (see earnPoints). Best-effort: a membership/rewards hiccup must never
  // block a sale that has already been correctly settled and journaled.
  if (order.customerPhone) {
    try {
      const { customer } = await findOrCreateCustomer(tx, actor, order.branchId, { phone: order.customerPhone, name: order.customerName || order.customerPhone });
      await earnPoints(tx, actor, order.branchId, customer.id, orderId);
    } catch { /* best-effort — never block settlement on a rewards hiccup */ }
  }
  const result = { order: { id: orderId, orderNumber: order.orderNumber, status: "PAID", tenderType, tipAmount: tip, totalAmount: grandTotal }, receipt: receiptResult, finalDocument: final.document, ...(final.unavailableReason ? { documentUnavailableReason: final.unavailableReason } : {}), inventoryDeducted: [], semiFgDeducted: [], unservedTicketCount };
  Object.assign(result, collection);
  await saveAttempt(tx, order.branchId, orderId, actor.id, "SETTLE", key, input, result);
  return result;
}

// Relocation only: no bill merge/split and no reassignment of stock or tickets.
export async function changePosOrderTable(tx: Executor, actor: Identity, orderId: string, input: Record<string, unknown>) {
  assertModule(actor, "POS_CASHIER");
  const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId)).limit(1);
  assertOrderVisible(actor, order);
  branchScope(actor, order.branchId);
  assertAllowedFields(input, ["tableNo", "expectedRevision", "idempotencyKey"]);
  const key = idempotencyKey(input.idempotencyKey);
  const previous = await replay(tx, order.branchId, actor, "CHANGE_TABLE", key, input, orderId); if (previous) return previous;
  if (["CLOSED", "CANCELLED"].includes(order.serviceStatus)) throw new HttpError(409, "Order service is closed or cancelled");
  if (order.operatingConcept !== "CONVENTIONAL" || order.channel !== "DINE_IN" || order.status !== "OPEN") throw new HttpError(409, "Only an OPEN conventional dine-in order can change its table");
  if (typeof input.expectedRevision !== "number" || !Number.isInteger(input.expectedRevision) || input.expectedRevision !== order.revision) throw new HttpError(409, "Order changed concurrently; reload and retry");
  const tableNo = tableNumber(input.tableNo, "PRODUCTION_FIRST");
  if (tableNo === order.tableNo) throw new HttpError(400, "New table number must be different from the current one");
  await requireOperableShift(tx, order.branchId);
  const { tables } = await listPosTableStatus(tx, actor, order.branchId);
  const target = tables.find(table => table.tableNo === tableNo);
  if (!target) throw new HttpError(409, "Configure the destination table before moving an order");
  if (target.status !== "FREE") throw new HttpError(409, "Destination table must be free and explicitly acknowledged clean; table move does not merge bills");
  const [updated] = await tx.update(posOrders).set({ tableNo, revision: order.revision + 1 }).where(and(eq(posOrders.id, orderId), eq(posOrders.revision, order.revision))).returning({ id: posOrders.id, branchId: posOrders.branchId, revision: posOrders.revision, status: posOrders.status, orderNumber: posOrders.orderNumber, tableNo: posOrders.tableNo });
  if (!updated) throw new HttpError(409, "Order changed concurrently; reload and retry");
  const result = { order: updated, fromTableNo: order.tableNo, toTableNo: tableNo, previousRevision: order.revision };
  await saveAttempt(tx, order.branchId, orderId, actor.id, "CHANGE_TABLE", key, input, result);
  return result;
}

export { listPosTableStatus } from "./pos-tables";
