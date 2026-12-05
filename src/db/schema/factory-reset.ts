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
export const systemResets = pgTable("system_resets", {
  id: text("id").primaryKey(),
  performedBy: text("performed_by").notNull(),
  performedByName: text("performed_by_name").notNull(),
  reason: text("reason").notNull(),
  tablesReset: integer("tables_reset").notNull(),
  backupFilePath: text("backup_file_path").notNull(),
  performedAt: timestamp("performed_at", { withTimezone: true }).notNull().defaultNow(),
});
