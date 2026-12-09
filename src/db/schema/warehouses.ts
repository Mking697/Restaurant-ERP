import { index, numeric, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { branches } from "./platform";
import { rawMaterials } from "./menu";
import { users } from "./auth";
import { internalRequisitionLines } from "./requisitions";
import { indents, indentLines } from "./purchase";

// ---------------------------------------------------------------------------
// WAREHOUSE — 2-level stock model (per the process-flow roadmap): one or
// more CENTRAL warehouses (bulk, not branch-scoped) feed each branch's own
// local store (type BRANCH, branchId set). This table is schema groundwork
// only this pass — inventory_stock (src/db/schema/inventory.ts) still keys
// stock by branchId directly, NOT by warehouseId yet. Wiring inventory_stock
// to a real warehouseId (and updating the POS order-confirm deduction path
// in src/app/api/pos/orders/route.ts accordingly) is a separate follow-up —
// don't assume stock is warehouse-scoped anywhere until that lands.
// ---------------------------------------------------------------------------

// Owner's 8-point real-use-audit spec, point #1 (Nov 2026): BASE_KITCHEN is
// a second, SEPARATE bulk supply point from CENTRAL — a single Base Kitchen
// that preps/portions certain raw materials before any branch indent can
// draw them, distinct from the Central Warehouse's bulk-commodity stock.
// Only one BASE_KITCHEN warehouse is ever created (enforced in
// src/app/api/warehouses/route.ts), matching how the Owner actually runs
// this today ("Central Warehouse" also happens to be singular in practice,
// though nothing enforces that for CENTRAL — BASE_KITCHEN is enforced
// explicitly since it is brand new and the Owner confirmed exactly one).
// Which raw materials come from which of the two is tagged on the material
// itself (rawMaterials.sourceWarehouseType in menu.ts), not inferred here.
export const warehouseTypeEnum = pgEnum("warehouse_type", ["CENTRAL", "BRANCH", "BASE_KITCHEN"]);

export const warehouses = pgTable(
  "warehouses",
  {
    id: text("id").primaryKey(),
    type: warehouseTypeEnum("type").notNull(),
    // Set for BRANCH warehouses, null for CENTRAL ones (a central warehouse
    // is not owned by any single branch).
    branchId: text("branch_id").references(() => branches.id),
    name: text("name").notNull(),
    // Dec 2026 (Owner-requested purchase-flow spec: "In the PO, should
    // reflect the detailed address of the specified location for the
    // vendor to understand"). Only meaningful for CENTRAL/BASE_KITCHEN rows
    // (a BRANCH warehouse already has a real address on its own `branches`
    // row — see platform.ts — so this stays blank there by convention,
    // never a second source of truth for a branch's address).
    address: text("address").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("warehouses_branch_id_idx").on(table.branchId)]
);

// ---------------------------------------------------------------------------
// STOCK TRANSFER — central-to-branch (or branch-to-branch) movement of a raw
// material, dispatch-then-receive verified same as the existing 3-way-match
// GRN pattern (purchase.ts) so shrinkage/pilferage in transit is traceable
// the same way a vendor delivery is. qtyReceived can differ from qtyDispatched
// (damage/shortage in transit) — that variance is the whole point of the
// 2-step verify, mirroring grnLines.qtyFailed in purchase.ts.
// ---------------------------------------------------------------------------

export const stockTransferStatusEnum = pgEnum("stock_transfer_status", ["DISPATCHED", "RECEIVED", "CANCELLED"]);

export const stockTransfers = pgTable(
  "stock_transfers",
  {
    id: text("id").primaryKey(),
    fromWarehouseId: text("from_warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    toWarehouseId: text("to_warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    rawMaterialId: text("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id),
    qtyDispatched: numeric("qty_dispatched", { precision: 12, scale: 3 }).notNull(),
    qtyReceived: numeric("qty_received", { precision: 12, scale: 3 }), // null until received
    status: stockTransferStatusEnum("status").notNull().default("DISPATCHED"),
    dispatchedById: text("dispatched_by_id")
      .notNull()
      .references(() => users.id),
    receivedById: text("received_by_id").references(() => users.id),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }).notNull().defaultNow(),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    // GAP-014: optional link to the internal-requisition line this real
    // dispatch fulfills — NULL for an ad-hoc transfer with no requisition
    // (fully backward compatible). Never a second source of truth for
    // qtyIssued; that is always derived by summing linked transfers.
    requisitionLineId: text("requisition_line_id").references(() => internalRequisitionLines.id),
    // Nov 2026 (Owner-requested): a branch "Raise Indent" (raw material) no
    // longer becomes a vendor Purchase Order — it is fulfilled from the
    // Central Warehouse via this SAME transfer mechanism. indentId/
    // indentLineId are optional (an ad-hoc dispatch with no indent stays
    // unlinked) and are validated against the indent's APPROVED status and
    // requested qty in assertIndentLineFulfillable (src/lib/server/purchase.ts)
    // — never a duplicated dispatch path, same pattern as requisitionLineId.
    indentId: text("indent_id").references(() => indents.id),
    indentLineId: text("indent_line_id").references(() => indentLines.id),
    // Nov 2026 (real-use audit, GAP: ad-hoc dispatch with no request at
    // all had no guard — Owner-requested: a branch requisition/indent
    // should still dispatch normally, but a Central Warehouse Manager
    // sending stock with NEITHER must first get the destination branch's
    // own Branch Manager to approve it; see adHocDispatchRequests below).
    // Optional link to the consumed approval that authorized THIS
    // specific ad-hoc dispatch — never a second source of truth for
    // "was this approved", enforced at the API layer in
    // src/app/api/stock-transfers/route.ts.
    adHocRequestId: text("ad_hoc_request_id").references(() => adHocDispatchRequests.id),
  },
  (table) => [
    index("stock_transfers_from_idx").on(table.fromWarehouseId),
    index("stock_transfers_to_idx").on(table.toWarehouseId),
  ]
);

// ---------------------------------------------------------------------------
// AD-HOC DISPATCH APPROVAL (Nov 2026, real-use audit). A Central Warehouse
// dispatch that is NOT fulfilling any branch requisition/indent line
// previously had no guard at all — anyone with INVENTORY access could send
// stock to a branch it never asked for. This table is the missing approval
// gate: the destination branch's own Branch Manager (or Owner) must
// approve a specific (branch, raw material, qty) proposal BEFORE the real
// stock-transfers POST can dispatch against it. One-time use — a consumed
// approval can never authorize a second dispatch (same discipline as
// GAP-014's requisitionLineId / Nov 2026's indentLineId linkage above).
// ---------------------------------------------------------------------------
export const adHocDispatchStatusEnum = pgEnum("ad_hoc_dispatch_status", ["PENDING_APPROVAL", "APPROVED", "REJECTED", "CONSUMED"]);

export const adHocDispatchRequests = pgTable(
  "ad_hoc_dispatch_requests",
  {
    id: text("id").primaryKey(),
    branchId: text("branch_id").notNull().references(() => branches.id), // destination branch
    rawMaterialId: text("raw_material_id").notNull().references(() => rawMaterials.id),
    qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
    reasonNote: text("reason_note").notNull().default(""), // why the warehouse wants to send this unsolicited
    requestedById: text("requested_by_id").notNull().references(() => users.id),
    status: adHocDispatchStatusEnum("status").notNull().default("PENDING_APPROVAL"),
    decidedById: text("decided_by_id").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ad_hoc_dispatch_requests_branch_id_idx").on(table.branchId)]
);
