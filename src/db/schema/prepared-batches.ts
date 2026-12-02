import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, date, index, jsonb, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { branches } from "./platform";
import { warehouses } from "./warehouses";
import { menuItems } from "./menu";
import { baseKitchenMenuItems, baseKitchenSemiFgProductions } from "./base-kitchen";
import { users } from "./auth";
import { semiFgTransfers } from "./semi-fg-transfers";

// Additive tracking only: no fabricated backfill of legacy balances/expiry.
export const preparedBatches = pgTable("prepared_batches", {
  id: text("id").primaryKey(),
  warehouseId: text("warehouse_id").references(() => warehouses.id),
  baseKitchenMenuItemId: text("base_kitchen_menu_item_id").references(() => baseKitchenMenuItems.id),
  branchId: text("branch_id").references(() => branches.id),
  menuItemId: text("menu_item_id").references(() => menuItems.id),
  batchNo: text("batch_no").notNull(),
  expiryDate: date("expiry_date", { mode: "string" }),
  productionId: text("production_id").references(() => baseKitchenSemiFgProductions.id),
  originBatchId: text("origin_batch_id").references((): AnyPgColumn => preparedBatches.id),
  qtyReceived: numeric("qty_received", { precision: 12, scale: 3 }).notNull(),
  qtyRemaining: numeric("qty_remaining", { precision: 12, scale: 3 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("prepared_batches_location_item_xor", sql`(${table.warehouseId} is not null and ${table.baseKitchenMenuItemId} is not null and ${table.branchId} is null and ${table.menuItemId} is null) or (${table.branchId} is not null and ${table.menuItemId} is not null and ${table.warehouseId} is null and ${table.baseKitchenMenuItemId} is null)`),
  check("prepared_batches_qty_positive_bounded", sql`${table.qtyReceived} > 0 and ${table.qtyRemaining} >= 0 and ${table.qtyRemaining} <= ${table.qtyReceived}`),
  check("prepared_batches_reference_required", sql`length(trim(${table.batchNo})) > 0`),
  check("prepared_batches_manufactured_expiry_required", sql`${table.productionId} is null or ${table.expiryDate} is not null`),
  index("prepared_batches_warehouse_fefo_idx").on(table.warehouseId, table.baseKitchenMenuItemId, table.expiryDate, table.id),
  index("prepared_batches_branch_fefo_idx").on(table.branchId, table.menuItemId, table.expiryDate, table.id),
]);

// Append-only service audit. No edit/delete API.
export const preparedBatchMovements = pgTable("prepared_batch_movements", {
  id: text("id").primaryKey(),
  batchId: text("batch_id").notNull().references(() => preparedBatches.id),
  qtyDelta: numeric("qty_delta", { precision: 12, scale: 3 }).notNull(),
  actorId: text("actor_id").notNull().references(() => users.id),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  evidence: text("evidence").notNull().default(""),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  check("prepared_batch_movements_nonzero", sql`${table.qtyDelta} <> 0`),
  index("prepared_batch_movements_batch_idx").on(table.batchId, table.createdAt),
]);

export const semiFgTransferBatchAllocations = pgTable("semi_fg_transfer_batch_allocations", {
  id: text("id").primaryKey(),
  transferId: text("transfer_id").notNull().references(() => semiFgTransfers.id),
  sourceBatchId: text("source_batch_id").notNull().references(() => preparedBatches.id),
  batchNo: text("batch_no").notNull(),
  expiryDate: date("expiry_date", { mode: "string" }),
  productionId: text("production_id").references(() => baseKitchenSemiFgProductions.id),
  originBatchId: text("origin_batch_id").notNull().references(() => preparedBatches.id),
  qtyDispatched: numeric("qty_dispatched", { precision: 12, scale: 3 }).notNull(),
  qtyReceived: numeric("qty_received", { precision: 12, scale: 3 }),
}, table => [
  uniqueIndex("semi_fg_transfer_batch_allocations_transfer_batch_unique").on(table.transferId, table.sourceBatchId),
  check("semi_fg_transfer_batch_allocations_positive", sql`${table.qtyDispatched} > 0`),
  check("semi_fg_transfer_batch_allocations_received_bounded", sql`${table.qtyReceived} is null or (${table.qtyReceived} >= 0 and ${table.qtyReceived} <= ${table.qtyDispatched})`),
]);
