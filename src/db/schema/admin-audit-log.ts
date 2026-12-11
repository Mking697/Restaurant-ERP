import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { branches } from "./platform";
import { users } from "./auth";

// Minimal, generic admin-configuration audit trail (Dec 2026 Owner
// request). This is DELIBERATELY separate from `system_resets`
// (factory-reset.ts) — that table already records its own
// reset-specific fields (scope, tableNames, backupFilePath) and stays
// the authoritative record for resets. This table instead covers the
// broader everyday admin surface that previously left zero trace:
// branch edits, user role/grant/status changes, Business Policy
// settings changes — and ALSO gets one row per factory-reset action, so
// a single screen (/admin/audit-log) shows every admin configuration
// change in one place, not just resets.
//
// actorName is a SNAPSHOT of the actor's name at the time of the
// change, not a live join through actorId — same convention as
// `system_resets.performedByName` — so this audit stands on its own
// even if the actor user row is later edited/deactivated/deleted.
//
// beforeJson/afterJson are plain snapshots of the relevant fields only
// (never full rows with secrets) — passwordHash is never included for
// user changes, and no password-like field exists on branches/settings.
export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull().references(() => users.id),
    actorName: text("actor_name").notNull(),
    // e.g. "branch.updated" | "branch.deleted" | "user.updated" |
    // "settings.business_policy_updated" | "factory_reset.full" |
    // "factory_reset.selective"
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(), // "branch" | "user" | "settings" | "system_reset"
    entityId: text("entity_id").notNull(),
    branchId: text("branch_id").references(() => branches.id),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("admin_audit_log_created_at_idx").on(table.createdAt),
    index("admin_audit_log_branch_id_idx").on(table.branchId),
    index("admin_audit_log_action_idx").on(table.action),
  ]
);
