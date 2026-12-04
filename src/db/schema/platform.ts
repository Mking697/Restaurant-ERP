import { boolean, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const branchOperatingConceptEnum = pgEnum("branch_operating_concept", ["FAST_FOOD", "CONVENTIONAL"]);

/**
 * Tenancy root. One row per branch, B1..B6+ — scales to N branches without a
 * schema change. isTemplate/clonedFromId back the Clone Branch Wizard: cloning
 * is a row-copy of MenuItems/BomRecipes/ChecklistTemplates into a new branchId,
 * not a schema change.
 */
export const branches = pgTable(
  "branches",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    code: text("code").notNull().unique(), // "B1".."B6"
    address: text("address").notNull().default(""),
    operatingConcept: branchOperatingConceptEnum("operating_concept").notNull().default("FAST_FOOD"),
    // Tanzania VAT is a flat national rate (18% standard, TRA) — no state/
    // CGST-SGST-IGST concept exists here. This column is an OPTIONAL
    // branch-level override of that flat rate (e.g. a branch not VAT
    // registered, or a special zone) — null means "use each menu item's
    // own vatRatePercent (defaults 18.00)". See src/lib/server/vat.ts.
    vatRatePercent: numeric("vat_rate_percent", { precision: 5, scale: 2 }),
    lat: numeric("lat").notNull(),
    lng: numeric("lng").notNull(),
    geofenceRadiusM: integer("geofence_radius_m").notNull().default(50),
    isTemplate: boolean("is_template").notNull().default(false),
    clonedFromId: text("cloned_from_id"),
    // Per-branch brand override (e.g. a chain running two distinct brands,
    // like a Fast Food chain + a separately-branded Dine-in Bar, under one
    // shared ERP). Null means "use the global Restaurant Branding settings"
    // — same optional-override convention as vatRatePercent above. Stored as
    // base64 PNG (same convention as settings.RESTAURANT_LOGO), not a Blob
    // URL — logos are small (<=128KB post-normalize) and this avoids a new
    // storage dependency.
    brandName: text("brand_name"),
    brandLogo: text("brand_logo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("branches_code_idx").on(table.code)]
);

// Dec 2026 (Owner request: "Indent No./Order No. simple/sequential ho,
// 0001 se start, kabhi reset na ho") — a generic, atomic, per-branch,
// per-concept display-number counter, mirroring the proven
// posTokenSequences pattern (GAP-029) but WITHOUT the business-day reset
// (this one only ever grows for the life of the branch). `sequenceType`
// distinguishes independent counters sharing the same branch (e.g.
// "INDENT" vs "ORDER" — each starts its own 1, 2, 3... run). The internal
// system id (indents.id / posOrders.id) is completely untouched by this —
// it only backs the human-facing indentNumber/orderNumber DISPLAY fields.
export const displayNumberSequences = pgTable(
  "display_number_sequences",
  {
    id: text("id").primaryKey(),
    // Dec 2026: widened from a pure branch-scope key — PO numbers are
    // warehouse-scoped (warehouses has no FK-compatible parent shared with
    // branches), so this intentionally has NO foreign key any more. It is a
    // generic scope key: a real branchId, a real warehouseId, or the fixed
    // sentinel "GLOBAL" for a single shared counter (e.g. central-purchase
    // PO numbers, which must stay globally unique across both the CENTRAL
    // and BASE_KITCHEN warehouses).
    branchId: text("branch_id").notNull(),
    sequenceType: text("sequence_type").notNull(), // "INDENT" | "ORDER" | "KOT" | "BOT" | "PO" | "RECEIPT" | "COUNT"
    lastValue: integer("last_value").notNull().default(0),
  },
  (table) => [uniqueIndex("display_number_sequences_scope_unique").on(table.branchId, table.sequenceType)]
);

// Dec 2026 (Owner-requested "what can we improve" pass, final item: trend
// / day-over-day-week-over-week value change): one row per warehouse TYPE
// per calendar day, written once daily by the warehouse-valuation-snapshot
// cron (see src/app/api/cron/warehouse-valuation-snapshot/route.ts), never
// recomputed retroactively for a past date — a day's snapshot is whatever
// the valuation genuinely was at the time the cron ran that day, a real
// point-in-time fact, not a backfilled estimate. No history exists before
// this table was introduced, so trend only becomes visible once a few
// days/weeks of snapshots have accumulated.
export const warehouseValuationSnapshots = pgTable(
  "warehouse_valuation_snapshots",
  {
    id: text("id").primaryKey(),
    snapshotDate: text("snapshot_date").notNull(), // YYYY-MM-DD, business-calendar date
    warehouseType: text("warehouse_type").notNull(), // "CENTRAL" | "BASE_KITCHEN"
    itemCount: integer("item_count").notNull(),
    totalValue: numeric("total_value", { precision: 14, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("warehouse_valuation_snapshots_date_type_unique").on(table.snapshotDate, table.warehouseType)]
);
