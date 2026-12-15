import { randomUUID } from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { staffEscalations } from "@/db/schema/staff-escalations";
import type { Executor } from "./auth";
import { assertOwner, HttpError, type Identity } from "./permissions";
import { string } from "./http";

// Dead simple, no abstraction layers — same convention as admin-audit-log.ts.
// Any authenticated staff member can create an escalation (there is no
// module gate: anyone who can hit a POS/Cash Drop hard-block error must be
// able to escalate it). Listing and resolving are Owner-only.
const MAX_ROWS = 200;
export const MAX_ERROR_MESSAGE_LEN = 1000;
export const MAX_NOTE_LEN = 500;
export type EscalationStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";

export interface CreateEscalationInput {
  screen: string;
  errorMessage: string;
  contextNote?: string | null;
  branchId?: string | null;
}

export async function createEscalation(tx: Executor, actor: Identity, input: CreateEscalationInput) {
  const screen = string(input.screen, "screen", 40);
  const errorMessage = string(input.errorMessage, "errorMessage", MAX_ERROR_MESSAGE_LEN);
  const contextNote = input.contextNote && input.contextNote.trim() ? input.contextNote.trim().slice(0, MAX_NOTE_LEN) : null;
  const [row] = await tx
    .insert(staffEscalations)
    .values({
      id: randomUUID(),
      actorId: actor.id,
      actorName: actor.name,
      branchId: input.branchId ?? actor.branchId ?? null,
      screen,
      errorMessage,
      contextNote,
      status: "OPEN",
    })
    .returning();
  return row;
}

// Owner-only listing — capped, newest first, same investigative-tool shape
// as admin-audit-log's GET route.
export async function listEscalations(actor: Identity, status?: EscalationStatus) {
  assertOwner(actor);
  return db
    .select()
    .from(staffEscalations)
    .where(status ? eq(staffEscalations.status, status) : undefined)
    .orderBy(desc(staffEscalations.createdAt))
    .limit(MAX_ROWS);
}

// Owner-only count of OPEN escalations — backs the PendingWorkWidget badge.
export async function countOpenEscalations() {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(staffEscalations)
    .where(eq(staffEscalations.status, "OPEN"));
  return row?.count ?? 0;
}

export async function markResolved(tx: Executor, actor: Identity, id: string) {
  assertOwner(actor);
  const [row] = await tx
    .update(staffEscalations)
    .set({ status: "RESOLVED", resolvedAt: new Date(), resolvedById: actor.id })
    .where(and(eq(staffEscalations.id, id), eq(staffEscalations.status, "OPEN")))
    .returning();
  if (!row) throw new HttpError(404, "Escalation not found or already resolved");
  return row;
}
