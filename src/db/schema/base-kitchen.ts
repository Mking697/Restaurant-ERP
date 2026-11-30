import { sql } from "drizzle-orm";
import { boolean, check, index, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { warehouses } from "./warehouses";
import { rawMaterials } from "./menu";
import { users } from "./auth";

// ---------------------------------------------------------------------------
// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). The Base Kitchen
// warehouse (see warehouses.ts, warehouseTypeEnum "BASE_KITCHEN", built for
// point #1) now ALSO produces Semi-FG items from its own raw stock — a
// closed catalog/recipe/stock loop deliberately kept SEPARATE from the core
// branch-based Semi-FG system (src/db/schema/production.ts, menuItems,
// bomRecipes). Those core tables are deeply branch-keyed and referenced
// across POS, COGS, reports and branch-clone — extending them with a
// warehouse-ownership variant would touch a very large, already-tested
// surface. A dedicated side-table set (same "additive sibling, don't
// rewire the shared table" convention as ad_hoc_dispatch_requests in
// warehouses.ts) achieves the identical business outcome with far smaller
// blast radius.
//
// Owner decisions (confirmed via clarify, November 30, 2026):
//   1. Base Kitchen's own recipe/catalog, independent of any branch's menu.
//   2. Base Kitchen's own raw-stock requirement; it can request additional
//      raw material from Central Warehouse (baseKitchenMaterialRequests
//      below), mirroring how a branch raises an indent.
//   3. Access: Owner + a dedicated BASE_KITCHEN_MGR role only (see
//      roleEnum in auth.ts, assertBaseKitchenAccess in permissions.ts).
//   4. Branches lose BOTH the ability to produce Semi-FG themselves AND the
//      ability to dispatch it to another branch — they may only RECEIVE
//      it, via an internal requisition (PREPARED line, already existing,
//      GAP-014) fulfilled by a Base-Kitchen-sourced semi_fg_transfers
//      dispatch (see semi-fg-transfers.ts's fromWarehouseId extension).
// ---------------------------------------------------------------------------

export const baseKitchenMenuItems = pgTable("base_kitchen_menu_items", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  outputUnit: text("output_unit").notNull().default("kg"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Base Kitchen recipes are RAW-MATERIAL-ONLY (no nested Semi_FG component) —
// Base Kitchen is the ultimate source of Semi-FG in this model, so a
// Semi-FG-of-Semi-FG recursive BOM (as the branch bomRecipes table supports)
// is deliberately out of scope here, matching the Owner's own description
// of a straightforward "raw material in, Semi-FG out" loop.
export const baseKitchenBomRecipes = pgTable(
  "base_kitchen_bom_recipes",
  {
    id: text("id").primaryKey(),
    baseKitchenMenuItemId: text("base_kitchen_menu_item_id").notNull().references(() => baseKitchenMenuItems.id),
    rawMaterialId: text("raw_material_id").notNull().references(() => rawMaterials.id),
    qtyPerUnit: numeric("qty_per_unit", { precision: 10, scale: 3 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("base_kitchen_bom_recipes_item_material_unique").on(table.baseKitchenMenuItemId, table.rawMaterialId),
    index("base_kitchen_bom_recipes_item_idx").on(table.baseKitchenMenuItemId),
    check("base_kitchen_bom_recipes_qty_positive", sql`${table.qtyPerUnit} > 0`),
  ]
);

// Base Kitchen's own Semi-FG balance — the warehouse-scoped sibling of
// semiFgStock (production.ts, branch-scoped). Named generically
// (warehouse, not "base kitchen") in case a second produce-capable
// warehouse type is ever approved later, but today only BASE_KITCHEN-type
// warehouses ever get a row here (enforced at the server layer, not a DB
// constraint, matching warehouseStock's existing convention).
export const warehouseSemiFgStock = pgTable(
  "warehouse_semi_fg_stock",
  {
    id: text("id").primaryKey(),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    baseKitchenMenuItemId: text("base_kitchen_menu_item_id").notNull().references(() => baseKitchenMenuItems.id),
    qtyOnHand: numeric("qty_on_hand", { precision: 12, scale: 3 }).notNull().default("0"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("warehouse_semi_fg_stock_wh_item_unique").on(table.warehouseId, table.baseKitchenMenuItemId),
    check("warehouse_semi_fg_stock_nonnegative", sql`${table.qtyOnHand} >= 0`),
  ]
);

// Append-only production audit, same convention as semiFgProductions.
export const baseKitchenSemiFgProductions = pgTable(
  "base_kitchen_semi_fg_productions",
  {
    id: text("id").primaryKey(),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    baseKitchenMenuItemId: text("base_kitchen_menu_item_id").notNull().references(() => baseKitchenMenuItems.id),
    quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    producedById: text("produced_by_id").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("base_kitchen_semi_fg_productions_wh_key_unique").on(table.warehouseId, table.idempotencyKey),
    index("base_kitchen_semi_fg_productions_wh_created_idx").on(table.warehouseId, table.createdAt),
    check("base_kitchen_semi_fg_productions_positive", sql`${table.quantity} > 0`),
  ]
);

// Base Kitchen -> Central Warehouse raw-material request, mirroring
// adHocDispatchRequests (warehouses.ts) exactly but with reversed roles:
// here the REQUESTER is Base Kitchen (BASE_KITCHEN_MGR/Owner) and the
// APPROVER is Central Warehouse's own authority (Owner/CENTRAL_STORE_MGR,
// assertCentralStoreAccess). One-time use — a consumed request can never
// authorize a second dispatch.
export const baseKitchenMaterialRequestStatusEnum = pgEnum("base_kitchen_material_request_status", [
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CONSUMED",
]);

export const baseKitchenMaterialRequests = pgTable("base_kitchen_material_requests", {
  id: text("id").primaryKey(),
  rawMaterialId: text("raw_material_id").notNull().references(() => rawMaterials.id),
  qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
  reasonNote: text("reason_note").notNull().default(""),
  requestedById: text("requested_by_id").notNull().references(() => users.id),
  status: baseKitchenMaterialRequestStatusEnum("status").notNull().default("PENDING_APPROVAL"),
  decidedById: text("decided_by_id").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
