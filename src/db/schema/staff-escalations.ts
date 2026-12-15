import { index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { branches } from "./platform";
import { users } from "./auth";

// Dec 2026 Owner request: when a hard safety-block error stops staff cold
// (POS "Insufficient NON-EXPIRED verified batch stock... requires Owner
// reconciliation", Cash Drop "Collection evidence missing... shift close
// blocked"), staff previously had no in-app next action — they had to
// separately find and message the Owner. This is a dead-simple, append-only
// actor-logged table (same shape/precedent as admin-audit-log.ts) backing a
// single "Escalate to Owner" button next to those exact error messages.
//
// This is DELIBERATELY NOT a generic support-ticket system: screen/
// errorMessage are plain free text captured from the real blocking error at
// the moment staff hit it, not a structured category picker — keeping this
// cheap to add next to any future hard-block error without a schema change.
//
// actorName is a snapshot of the escalating staff member's name at the time
// raised, same convention as admin_audit_log.actorName / system_resets.
// performedByName — this screen stays readable even if the actor's user row
// is later edited/deactivated/deleted.
export const staffEscalationStatusEnum = pgEnum("staff_escalation_status", ["OPEN", "ACKNOWLEDGED", "RESOLVED"]);

export const staffEscalations = pgTable(
  "staff_escalations",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull().references(() => users.id),
    actorName: text("actor_name").notNull(),
    branchId: text("branch_id").references(() => branches.id),
    // "POS" | "CASH_DROP" | other screen keys added later — free text, not a
    // closed pgEnum, so a new screen can start escalating without a migration.
    screen: text("screen").notNull(),
    // The exact blocking error text shown to staff at the moment of escalation.
    errorMessage: text("error_message").notNull(),
    // Optional short free text the staff member can add for extra context.
    contextNote: text("context_note"),
    status: staffEscalationStatusEnum("status").notNull().default("OPEN"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedById: text("resolved_by_id").references(() => users.id),
  },
  (table) => [
    index("staff_escalations_status_idx").on(table.status),
    index("staff_escalations_created_at_idx").on(table.createdAt),
    index("staff_escalations_branch_id_idx").on(table.branchId),
  ]
);
