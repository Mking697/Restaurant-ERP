import { pgTable, text, timestamp, integer } from "drizzle-orm/pg-core";

// Owner-only "Factory Reset / Fresh Start" audit trail (Dec 2026 Owner
// request). This table MUST always be in factory-reset.ts's own
// KEEP_TABLES allow-list — a reset must never erase the record of resets
// themselves, or there would be no way to know one ever happened.
// performedByName is a SNAPSHOT of the actor's name at reset time, not a
// live join through performedBy — the users table itself survives every
// reset (it's also in KEEP_TABLES) so a join would normally still work,
// but a snapshot is one less place this audit depends on, and matches the
// "evidence must stand on its own" pattern used elsewhere in this app
// (e.g. wastage write-off evidence text).
//
// Dec 2026 follow-up (Owner request): a second, narrower "selective
// delete" mode (pick individual tables via checkboxes) alongside the
// original "everything" reset — scope + tableNames record which flavor
// ran and exactly which real tables were truncated (including any FK
// CASCADE-dependent tables pulled in automatically), so the history view
// is a complete, honest record either way, not just a bare count.
export const systemResets = pgTable("system_resets", {
  id: text("id").primaryKey(),
  performedBy: text("performed_by").notNull(),
  performedByName: text("performed_by_name").notNull(),
  reason: text("reason").notNull(),
  scope: text("scope").notNull().default("FULL"), // "FULL" | "SELECTIVE"
  tableNames: text("table_names").array().notNull().default([]),
  tablesReset: integer("tables_reset").notNull(),
  backupFilePath: text("backup_file_path").notNull(),
  performedAt: timestamp("performed_at", { withTimezone: true }).notNull().defaultNow(),
});
