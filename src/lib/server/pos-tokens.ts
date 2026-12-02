import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Executor } from "./auth";
import { businessDateString } from "./business-calendar";
import type { OrderChannel } from "./pos-order-policy";

// ---------------------------------------------------------------------------
// GAP-029: an atomic, branch/business-day/channel-scoped customer-facing
// pickup token — distinct from the internal order id and from any
// statutory invoice number (pos_documents.number is a separate, legally
// approved identity; this token is never reused as one).
//
// Scoped to any PAYMENT_FIRST order (counter-service — Fast Food of any
// channel, or a Conventional branch's own takeaway/counter sale) — a
// Conventional dine-in table (PRODUCTION_FIRST) never gets a pickup token,
// since the table number already serves that purpose.
// Dec 2026 (real-use audit, GAP: a Fast Food order rung in as DINE_IN — a
// normal, UI-offered choice for "eats in at the counter" — got channel
// "DINE_IN" and so NEVER got a pickup token under the old TAKEAWAY-only
// allowlist, even though it is a PAYMENT_FIRST counter order exactly like
// TAKEAWAY. Now keyed off the order's flow, not its raw channel, so every
// PAYMENT_FIRST order (any channel) gets a callable "T-<n>" number and only
// a true Conventional dine-in table is excluded.
//
// Atomic under concurrency: the single INSERT ... ON CONFLICT DO UPDATE
// below serializes on the row lock Postgres takes for the conflicting
// unique (branch, business day, channel) key — two concurrent takeaway
// orders in the same branch on the same Tanzania business day can never
// receive the same number. The counter only ever increases: a cancelled or
// voided order's token is never freed or reassigned to a later order
// (deliberate gap, not a bug), and rollover is implicit — a new Tanzania
// business day is a new scope row starting back at 1. Two branches never
// collide because branchId is part of the scope key.
// ---------------------------------------------------------------------------

export async function allocatePickupToken(tx: Executor, branchId: string, channel: OrderChannel, now: Date, flow: "PAYMENT_FIRST" | "PRODUCTION_FIRST" = "PAYMENT_FIRST"): Promise<string> {
  if (flow !== "PAYMENT_FIRST") return "";
  const businessDate = businessDateString(now);
  const result = await tx.execute<{ last_value: number }>(sql`
    insert into pos_token_sequences (id, branch_id, business_date, channel, last_value)
    values (${randomUUID()}, ${branchId}, ${businessDate}, ${channel}, 1)
    on conflict (branch_id, business_date, channel)
    do update set last_value = pos_token_sequences.last_value + 1
    returning last_value
  `);
  const lastValue = Number(result.rows[0]?.last_value);
  if (!Number.isInteger(lastValue) || lastValue < 1) throw new Error("Pickup token allocation failed");
  return `T-${lastValue}`;
}
