import { HttpError, type Identity } from "./permissions";

export function lifecycleCapabilities(actor: Pick<Identity, "role" | "moduleAccess">) {
  const owner = actor.role === "SUPER_ADMIN";
  // Dec 2026 (Owner-requested Waiter workflow): serving food at the table
  // is floor work, not a billing action — a Waiter can mark a ticket SERVED
  // without gaining any payment/settle/close capability (those stay gated
  // directly to POS_CASHIER in pos-orders.ts/pos-lifecycle.ts, independent
  // of this flag).
  const canCashier = owner || actor.moduleAccess.includes("POS_CASHIER") || actor.moduleAccess.includes("POS_WAITER");
  // Dec 2026 security-audit fix (HIGH): canCashier above is deliberately
  // broad (POS_CASHIER OR POS_WAITER) because it is reused for the SERVE
  // step, which a Waiter must be allowed to do. A financial billing
  // authority — specifically voiding/cancelling an already-PAID order,
  // which reverses money/stock/reward state — must require POS_CASHIER
  // specifically; it must NEVER be satisfiable by a POS_WAITER-only grant.
  const canBill = owner || actor.moduleAccess.includes("POS_CASHIER");
  return { canCashier, canPrepare: owner || actor.moduleAccess.includes("POS_KITCHEN"), canCancel: owner || (actor.role === "BRANCH_MANAGER" && canBill) };
}
export function revisionGuard(current: number, expected: unknown) {
  if (!Number.isSafeInteger(expected) || Number(expected) < 1) throw new HttpError(400, "expectedRevision must be a positive integer");
  if (current !== expected) throw new HttpError(409, "Stale revision; reload the current work");
}
export function ticketTransition(actor: Pick<Identity, "role" | "moduleAccess">, status: string, action: unknown, revision: number, expected: unknown) {
  const caps = lifecycleCapabilities(actor);
  if (typeof action !== "string" || !["START", "READY", "SERVE"].includes(action)) throw new HttpError(400, "Invalid ticket action");
  if (action === "SERVE" ? !caps.canCashier : !caps.canPrepare) throw new HttpError(403, "Ticket action permission required");
  revisionGuard(revision, expected);
  const next = action === "START" && status === "SENT" ? "PREPARING" : action === "READY" && status === "PREPARING" ? "READY" : action === "SERVE" && status === "READY" ? "SERVED" : null;
  if (!next) throw new HttpError(409, "Ticket transition is not allowed");
  return next;
}
