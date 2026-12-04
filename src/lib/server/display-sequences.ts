import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Executor } from "./auth";

// Dec 2026 (Owner request: "Indent No./Order No. simple/sequential ho,
// 0001 se start, kabhi reset na ho") — mirrors the proven
// allocatePickupToken (GAP-029) atomic-counter pattern exactly: a single
// INSERT ... ON CONFLICT DO UPDATE ... RETURNING serializes on the row
// lock Postgres takes for the conflicting (branch, sequenceType) key, so
// two concurrent creates in the same branch can never receive the same
// number. Running inside the SAME transaction as the row it numbers means
// a rolled-back create also rolls back its reserved number — no permanent
// gap from a failed attempt, unlike a real DB SEQUENCE (which is
// non-transactional and would leak numbers on every rollback).
export type DisplaySequenceType = "INDENT" | "ORDER" | "KOT" | "BOT" | "PO" | "RECEIPT" | "COUNT";

export async function nextDisplayNumber(tx: Executor, branchId: string, type: DisplaySequenceType): Promise<string> {
  const result = await tx.execute<{ last_value: number }>(sql`
    insert into display_number_sequences (id, branch_id, sequence_type, last_value)
    values (${randomUUID()}, ${branchId}, ${type}, 1)
    on conflict (branch_id, sequence_type)
    do update set last_value = display_number_sequences.last_value + 1
    returning last_value
  `);
  const lastValue = Number(result.rows[0]?.last_value);
  if (!Number.isInteger(lastValue) || lastValue < 1) throw new Error("Display number allocation failed");
  // 4-digit zero-padded ("0001"..."9999"), then grows naturally beyond
  // (e.g. "10000") — never caps, never resets, per the Owner's own spec.
  return String(lastValue).padStart(4, "0");
}
