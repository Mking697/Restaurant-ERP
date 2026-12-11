import { boolean, check, date, index, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { branches } from "./platform";
import { users } from "./auth";

export const productionStationEnum = pgEnum("production_station", ["KITCHEN", "BAR"]);

export const menuItems = pgTable(
  "menu_items",
  {
    id: text("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    name: text("name").notNull(),
    category: text("category").notNull().default(""),
    outputUnit: text("output_unit").notNull().default("portion"),
    price: numeric("price", { precision: 10, scale: 2 }).notNull(),
    productionStation: productionStationEnum("production_station").notNull().default("KITCHEN"),
    isActive: boolean("is_active").notNull().default(true),
    // Semi-FG (base gravy/sauce/marinade): own recipe, not sold directly to a
    // customer. isSellable false keeps it off the customer menu while it can
    // still be referenced as a BOM component of other dishes (see bomRecipes
    // below). Both flags are independent — a branch could in theory sell a
    // semi-FG item directly (e.g. a takeaway gravy jar), so this is not
    // collapsed into one column.
    isSemiFg: boolean("is_semi_fg").notNull().default(false),
    isSellable: boolean("is_sellable").notNull().default(true),
    // Branch-local EAT calendar date; stale dates expire without a cron/write.
    soldOutOn: date("sold_out_on"),
    // Tanzania VAT (TRA) — flat 18% standard rate by default, per item so a
    // genuinely zero-rated/exempt item can be set to 0.00 explicitly. A
    // branch can override this for every item it sells via
    // branches.vatRatePercent (see src/db/schema/platform.ts) — when a
    // branch override is set, it wins over this item-level value at billing
    // time; see src/lib/server/vat.ts. productCode is an optional internal
    // product/category code (NOT a statutory HSN/SAC filing field — Tanzania
    // has no GSTR-1/HSN filing requirement).
    productCode: text("product_code").notNull().default(""),
    vatRatePercent: numeric("vat_rate_percent", { precision: 5, scale: 2 }).notNull().default("18.00"),
    // GAP-028: optional dish photo for the POS touch-tile picker. Public
    // Vercel Blob URL (dish photos are not sensitive, unlike purchase/task
    // evidence) — null means "no photo yet", never a fabricated placeholder
    // URL. Upload/replace/remove is MENU_BOM-only; see menu-images.ts.
    imageUrl: text("image_url"),
    imageUpdatedAt: timestamp("image_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("menu_items_branch_id_idx").on(table.branchId)]
);

// Owner's 8-point real-use-audit spec, point #1 (Nov 2026): a raw material
// is sourced from EXACTLY ONE of two supply points — the bulk CENTRAL
// Warehouse, or the (single) BASE_KITCHEN that preps/portions certain
// materials before a branch can use them. This tag drives indent-time
// auto-routing (src/lib/server/replenishment.ts) and which warehouse type a
// stock-transfer dispatch for this material is allowed to originate from
// (src/app/api/stock-transfers/route.ts) — see warehouseTypeEnum in
// warehouses.ts for the matching warehouse-side type. Default CENTRAL is
// fully backward compatible: every existing material behaves exactly as it
// did before this column existed.
export const rawMaterialSourceEnum = pgEnum("raw_material_source", ["CENTRAL", "BASE_KITCHEN"]);

export const rawMaterials = pgTable("raw_materials", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  unit: text("unit").notNull(), // UOM — g, ml, pcs, kg, ltr, box, etc.
  category: text("category").notNull().default(""),
  isHighValue: boolean("is_high_value").notNull().default(false), // Top-20 night variance watchlist
  shelfLifeDays: numeric("shelf_life_days"),
  sourceWarehouseType: rawMaterialSourceEnum("source_warehouse_type").notNull().default("CENTRAL"),
  // Dec 2026 (Owner-requested Item Master addition): free-text catalog
  // detail fields the Owner's purchase-flow spec asked for. description is
  // a plain note (not used in any business logic); brand defaults to the
  // generic placeholder the spec specified, editable per item; price is a
  // REFERENCE/default price only (the real transaction price always comes
  // from vendor_rates/PO lines at purchase time — this never drives a
  // calculation, purely informational for quick reference in Item Master).
  description: text("description").notNull().default(""),
  brand: text("brand").notNull().default("Generic"),
  price: numeric("price", { precision: 12, scale: 2 }),
  // Dec 2026 (real-use audit): a discontinued material had no way to be
  // retired other than a hard DELETE, which 409s the instant it has ANY
  // reference anywhere (recipes, stock, purchases, ledger — see the
  // delete route's own comment). isActive is the soft-retire path: it
  // never removes the row (every historical reference keeps resolving
  // the same name/unit), it only hides the material from NEW-selection
  // pickers (stock-in, stock-count start, recipe BOM ingredient-add) —
  // see the client-side filters next to each of those pickers. Default
  // true is fully backward compatible: every existing material behaves
  // exactly as it did before this column existed.
  isActive: boolean("is_active").notNull().default(true),
});

// Optional grouping links for real child dishes. Each child has its own price,
// BOM and stable order-line identity. qtyMultiplier records only the initial
// copy operation; it is never applied during order, stock or COGS processing.
// Legacy metadata rows without a child link are not advertised as variants.
export const menuItemVariants = pgTable(
  "menu_item_variants",
  {
    id: text("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id),
    variantMenuItemId: text("variant_menu_item_id").references(() => menuItems.id),
    label: text("label").notNull(), // e.g. "Half", "Full", "Extra Spicy"
    qtyMultiplier: numeric("qty_multiplier", { precision: 10, scale: 3 }).notNull().default("1.000"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("menu_item_variants_menu_item_label_unique").on(table.menuItemId, table.label),
    uniqueIndex("menu_item_variants_dish_unique").on(table.variantMenuItemId),
    index("menu_item_variants_menu_item_id_idx").on(table.menuItemId),
  ]
);

// Dec 2026 (real-use audit): a recipe PUT silently overwrote the previous
// ingredient list with zero trace of what it used to be. This is a plain
// append-only log — one row per PUT /api/bom-recipes, written with the
// PRE-edit component snapshot (never the post-edit state, since that is
// already the live bom_recipes rows) inside the SAME transaction as the
// update itself, so a write that fails never leaves an orphaned history
// row. componentsSnapshot is a plain JSON array (shape mirrors BomRow in
// src/lib/server/bom.ts) — read-only, never replayed/restored by code; a
// human reads it from the Recipe Builder's "Recipe history" panel. This
// is purely an audit trail: it does NOT change how COGS is computed for
// already-placed orders (src/lib/server/cogs.ts reads the LIVE
// bom_recipes rows at order-confirm time, same as before this table
// existed, and never reads this history table).
export const bomRecipeHistory = pgTable(
  "bom_recipe_history",
  {
    id: text("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id),
    componentsSnapshot: jsonb("components_snapshot").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("bom_recipe_history_menu_item_id_idx").on(table.menuItemId),
    index("bom_recipe_history_created_at_idx").on(table.createdAt),
  ]
);

// ---------------------------------------------------------------------------
// BOM COMPONENT TYPE — a recipe row's component is EITHER a raw material OR
// another menu_item that is itself a Semi-FG (isSemiFg = true), never both
// and never neither. This makes the BOM tree recursive: a final dish can
// reference a semi-FG (e.g. "Butter Chicken Gravy"), and that semi-FG has
// its own bom_recipes rows pointing at raw materials (or a deeper semi-FG).
// Order-confirm explosion walks this tree to the raw-material leaves — see
// src/lib/server/bom.ts (explodeBom / computeRecipeCost). Cycle prevention
// (a dish can never depend on itself, directly or transitively) is an
// API-layer rule (assertAcyclicInsert in that same file), not a DB
// constraint — Postgres has no portable recursive-FK cycle check.
// ---------------------------------------------------------------------------

export const bomComponentTypeEnum = pgEnum("bom_component_type", ["RAW_MATERIAL", "SEMI_FG"]);

export const bomRecipes = pgTable(
  "bom_recipes",
  {
    id: text("id").primaryKey(),
    branchId: text("branch_id")
      .notNull()
      .references(() => branches.id),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id),
    componentType: bomComponentTypeEnum("component_type").notNull().default("RAW_MATERIAL"),
    // Exactly one of these two is set, enforced by the check constraint below
    // and re-validated at the API layer (parseBomRow in src/lib/server/bom.ts).
    rawMaterialId: text("raw_material_id").references(() => rawMaterials.id),
    componentMenuItemId: text("component_menu_item_id").references(() => menuItems.id),
    qtyPerUnit: numeric("qty_per_unit", { precision: 10, scale: 3 }).notNull(), // in the component's own UOM, per 1 unit of menuItemId sold/produced
    lockedByHq: boolean("locked_by_hq").notNull().default(true), // branch cannot edit when true
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bom_recipes_branch_menu_raw_unique").on(
      table.branchId,
      table.menuItemId,
      table.rawMaterialId
    ),
    uniqueIndex("bom_recipes_branch_menu_component_unique").on(
      table.branchId,
      table.menuItemId,
      table.componentMenuItemId
    ),
    index("bom_recipes_branch_id_idx").on(table.branchId),
    index("bom_recipes_component_menu_item_idx").on(table.componentMenuItemId),
    check(
      "bom_recipes_component_xor",
      sql`(${table.componentType} = 'RAW_MATERIAL' and ${table.rawMaterialId} is not null and ${table.componentMenuItemId} is null) or (${table.componentType} = 'SEMI_FG' and ${table.componentMenuItemId} is not null and ${table.rawMaterialId} is null and ${table.componentMenuItemId} <> ${table.menuItemId})`
    ),
  ]
);
