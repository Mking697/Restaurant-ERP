import { boolean, index, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { rawMaterials } from "./menu";
import { branches } from "./platform";
import { users } from "./auth";

// ---------------------------------------------------------------------------
// GAP-015 (November 2026). Approved vendor onboarding and enforcement.
//
// Owner decisions (confirmed via clarify):
//   1. Owner-only to approve or suspend a vendor.
//   2. Simple applicability: ONE approval scope per vendor — an optional
//      single branch restriction (NULL = all branches) and an optional
//      single category restriction (NULL = all categories), not a
//      multi-row join. Vendor creation alone is never approval — status
//      defaults to DRAFT for every NEW vendor from this point forward.
//   3. One-time cutover (this migration's own data UPDATE, not the column
//      DEFAULT): every vendor that already existed BEFORE this migration
//      ran is backfilled to APPROVED (unrestricted) so existing purchasing
//      is never silently halted. A vendor created AFTER this migration
//      always starts DRAFT and needs an explicit Owner approval.
// ---------------------------------------------------------------------------
// VENDOR SCOPE (Owner-requested, Nov 2026): a vendor is either CENTRAL (bulk
// raw-material supplier, usable only from the Central Warehouse purchase
// pipeline, src/lib/server/central-purchase.ts) or STORE (branch-level
// General Purchase only — non-raw-material items, no Indent required; see
// parsePoLines' isGeneralPurchase branch in purchase.ts). A branch can never
// buy raw material directly from a vendor any more — that now only happens
// via Central Warehouse stock-in + stock-transfer to the branch. Every
// vendor that existed BEFORE this column was added is backfilled to STORE
// (the column DEFAULT), same one-time-cutover pattern as vendors.status
// above; Owner re-scopes any vendor that should actually be CENTRAL via the
// Vendor Approval panel.
// ---------------------------------------------------------------------------
export const vendorScopeEnum = pgEnum("vendor_scope", ["CENTRAL", "STORE"]);

export const vendors = pgTable("vendors", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  phoneE164: text("phone_e164").notNull().unique(), // vendor WhatsApp portal identity
  email: text("email").notNull().default(""),
  tin: text("tin").notNull().default(""), // Tanzania TRA Taxpayer Identification Number
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").$type<"DRAFT" | "APPROVED" | "SUSPENDED">().notNull().default("DRAFT"),
  approvedBranchId: text("approved_branch_id").references(() => branches.id),
  approvedCategory: text("approved_category"),
  scope: vendorScopeEnum("scope").notNull().default("STORE"),
  // Dec 2026 (Owner-requested Vendor Master addition): purchase-flow spec's
  // extra vendor profile fields. contactPerson is a human name distinct
  // from the vendor company's own phoneE164 WhatsApp identity; vrn is
  // Tanzania's separate VAT Registration Number (distinct from the TIN
  // already captured above). currency defaults to TZS (this app's own
  // base currency) but a vendor can be USD/EUR-denominated. paymentTerms
  // and bankDetails are free-text notes, not structured accounting data —
  // same convention as every other free-text vendor field here.
  contactPerson: text("contact_person").notNull().default(""),
  address: text("address").notNull().default(""),
  vrn: text("vrn").notNull().default(""),
  currency: text("currency").$type<"TZS" | "USD" | "EUR">().notNull().default("TZS"),
  paymentTerms: text("payment_terms").notNull().default(""),
  bankDetails: text("bank_details").notNull().default(""),
});

// Append-only review history — every approve/suspend action, who, when and
// why, plus a snapshot of the scope decided at that moment. Historical
// documents (POs already created) keep their own vendorId regardless of
// what this table or vendors.status says later — this table never rewrites
// a past purchase's vendor identity.
export const vendorReviewEvents = pgTable(
  "vendor_review_events",
  {
    id: text("id").primaryKey(),
    vendorId: text("vendor_id").notNull().references(() => vendors.id),
    action: text("action").$type<"APPROVE" | "SUSPEND">().notNull(),
    actorId: text("actor_id").notNull().references(() => users.id),
    reason: text("reason").notNull().default(""),
    branchIdAtReview: text("branch_id_at_review").references(() => branches.id),
    categoryAtReview: text("category_at_review"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("vendor_review_events_vendor_idx").on(table.vendorId)]
);

// Dec 2026 (Owner-requested trust/accountability fix: "updating a vendor
// rate silently overwrites the old value — nobody can see the rate trend or
// notice a vendor quietly raising prices"). Append-only history: setting a
// NEW rate for an existing (vendorId, rawMaterialId) pair NEVER updates the
// old row — it supersedes it (isActive -> false) and inserts a brand-new
// row as the current one. isActive keeps its original pre-existing meaning
// ("the one row every read call site resolves to" — see cogs.ts,
// inventory-adjustments.ts, purchase.ts, central-purchase/vendor-rates
// route, bom-recipes/explode) — only the WRITE path changed, from
// update-in-place to insert+supersede. The old plain unique index on
// (vendorId, rawMaterialId) would have made this impossible (it forbade a
// second row for the same pair outright); it is now a PARTIAL unique index
// restricted to isActive = true, so at most one CURRENT row exists per
// pair, while any number of superseded (isActive = false) history rows can
// coexist. See src/lib/server/vendor-rates.ts for the write/read path and
// GET /api/vendors/[id]/rate-history for the read-only history view.
export const vendorRates = pgTable(
  "vendor_rates",
  {
    id: text("id").primaryKey(),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id),
    rawMaterialId: text("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id),
    rate: numeric("rate", { precision: 10, scale: 2 }).notNull(),
    lockedByUserId: text("locked_by_user_id").notNull().default(""), // SUPER_ADMIN who locked it
    lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [uniqueIndex("vendor_rates_vendor_raw_active_unique").on(table.vendorId, table.rawMaterialId).where(sql`${table.isActive} = true`)]
);
