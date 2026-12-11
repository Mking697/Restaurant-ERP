import { randomUUID } from "crypto";
import { adminAuditLog } from "@/db/schema/admin-audit-log";
import type { Executor } from "./auth";
import type { Identity } from "./permissions";

// Dead simple, no abstraction layers: one insert, one row. Call this from
// INSIDE the same transaction the real change already commits in (every
// call site below already has a `tx` from `mutate()`/`locked()`), so the
// audit row and the real change are atomic — either both land or neither
// does. Never log secrets: callers must pass only non-sensitive field
// snapshots in `before`/`after` (e.g. never passwordHash).
export interface RecordAdminAuditInput {
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  branchId?: string | null;
  before?: unknown;
  after?: unknown;
}

export async function recordAdminAudit(tx: Executor, input: RecordAdminAuditInput) {
  await tx.insert(adminAuditLog).values({
    id: randomUUID(),
    actorId: input.actorId,
    actorName: input.actorName,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    branchId: input.branchId ?? null,
    beforeJson: input.before ?? null,
    afterJson: input.after ?? null,
  });
}

// Convenience for actor snapshots — `Identity` always has id/name.
export function actorSnapshot(actor: Identity) {
  return { actorId: actor.id, actorName: actor.name };
}
