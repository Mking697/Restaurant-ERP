import { boolean, date, index, jsonb, numeric, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { warehouses } from "./warehouses";
import { rawMaterials } from "./menu";
import { users } from "./auth";
import { vendors } from "./vendors";
import { paymentMethodEnum } from "./purchase";

// ---------------------------------------------------------------------------
// Central Warehouse Purchase Pipeline (November 2026, Owner-requested).
//
// Mirrors the branch Purchase pipeline (indents/purchaseOrders/grns/
// vendorInvoices/threeWayMatch in ./purchase.ts) one-for-one in SPIRIT, but
// as its OWN parallel set of tables — never touches the branch tables or
// their battle-tested server logic. Reasons: (1) branchId is NOT NULL across
// every branch-purchase table; making it nullable to also mean "central"
// would ripple through dozens of already-live call sites for zero benefit,
// (2) complete isolation means this new, less-tested pipeline can never
// corrupt a real branch's purchase/payment history.
//
// Deliberate v1 simplifications vs the branch pipeline (documented so a
// future pass can extend, not rediscover):
//  - One PO -> multiple delivery GRNs -> at most one invoice/match (after
//    every delivery and its quality decision; no physical-return dispatch).
//  - Failed quality creates delivery-specific vendor claim logs, not evidence
//    of physical returns, refunds, or financial claim settlement.
//  - Payment is a single PAID state flip (paidById/paidAt), not GAP-017's
//    full vendor-payments.ts evidence+idempotency record.
//  - No GAP-016-style separate "general purchase" (non-raw-material) lines —
//    every Central Purchase line is a real rawMaterialId.
//
// Quantity requests carry no vendor/rate or monetary approval. The Owner's
// configured value threshold is enforced at PO creation, when rates exist.
// A PO may consume several approved Indents or be created directly.
// ---------------------------------------------------------------------------

// Dec 2026 (Owner-requested gap fix: "no way to edit or cancel a PO/Indent
// once created, even before any bill/GRN exists"). CANCELLED is a new
// terminal status — the row is kept for audit, never deleted. Only an
// Indent with no PO yet can be cancelled (see cancelCentralPurchaseRequest);
// a CONSUMED Indent (already used by a PO) cannot.
export const centralPurchaseRequestStatusEnum = pgEnum("central_purchase_request_status", ["PENDING_APPROVAL", "APPROVED", "REJECTED", "CONSUMED", "CANCELLED"]);

export const centralPurchaseRequests = pgTable(
  "central_purchase_requests",
  {
    id: text("id").primaryKey(),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    requestedById: text("requested_by_id").notNull().references(() => users.id),
    vendorId: text("vendor_id").references(() => vendors.id),
    linesJson: jsonb("lines_json").notNull(), // [{ rawMaterialId, qty, rate }] — the exact lines this approval covers
    valueTsh: numeric("value_tsh", { precision: 14, scale: 2 }).notNull(),
    status: centralPurchaseRequestStatusEnum("status").notNull().default("PENDING_APPROVAL"),
    approvedById: text("approved_by_id").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("central_purchase_requests_warehouse_id_idx").on(table.warehouseId)]
);

// Dec 2026 (Owner-requested restructure: "Indent is a request from a
// branch, cannot have a price on that"). An Indent (Central Purchase
// Request) is now a pure QUANTITY request — no vendor, no rate, no
// value-gate at this stage (that was the OLD design; see git history for
// the pre-Dec-2026 comment). The Owner's value-threshold approval instead
// now applies at PO-creation time, once a real vendor+rate exist — see
// centralPoStatusEnum's PENDING_OWNER_APPROVAL and createCentralPurchaseOrder.
// Dec 2026 (Owner-requested gap fix): CANCELLED is a new terminal status for
// a PO that turns out to be unwanted before any real commitment exists —
// gated to only before a bill is uploaded AND before any GRN exists (see
// cancelCentralPurchaseOrder). The row stays for audit, never deleted.
// Dec 2026 (Owner-requested gap fix: multi-GRN partial receive). Mirrors
// the branch pipeline's poStatusEnum PARTIALLY_RECEIVED value (see
// src/db/schema/purchase.ts) — a PO whose FIRST receive did not cover
// every line's full ordered qty sits here, still open for a further GRN
// (see receiveCentralPo/computeCentralOutstandingReceive), until every
// line's cumulative received qty reaches its ordered qty, at which point
// it flips to RECEIVED exactly as before.
export const centralPoStatusEnum = pgEnum("central_po_status", ["CREATED", "PENDING_OWNER_APPROVAL", "PARTIALLY_RECEIVED", "RECEIVED", "CLOSED", "CANCELLED"]);

export const centralPurchaseOrders = pgTable(
  "central_purchase_orders",
  {
    id: text("id").primaryKey(),
    poNumber: text("po_number").notNull().unique(),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    vendorId: text("vendor_id").notNull().references(() => vendors.id),
    // Dec 2026 (Owner-requested restructure: "no option to raise a single PO
    // with multiple indents"). requestId (single) is kept only for any old
    // PO row created before this change; every NEW PO stores its full list
    // of consumed Indents in sourceRequestIds instead (empty array = a
    // direct PO raised with no Indent at all, also newly allowed).
    requestId: text("request_id").references(() => centralPurchaseRequests.id),
    sourceRequestIds: jsonb("source_request_ids").notNull().default([]),
    createdById: text("created_by_id").notNull().references(() => users.id),
    status: centralPoStatusEnum("status").notNull().default("CREATED"),
    // Dec 2026 (Owner-requested restructure): the real PO value (qty x rate,
    // excl. VAT) — now computable because rate is entered HERE (not at the
    // Indent anymore). Drives both the value-gate below and the "Total
    // Amount" the Owner asked to see on the PO screen itself.
    valueTsh: numeric("value_tsh", { precision: 14, scale: 2 }).notNull().default("0"),
    approvedById: text("approved_by_id").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    boughtAt: timestamp("bought_at", { withTimezone: true }).notNull().defaultNow(),
    billBlobPathname: text("bill_blob_pathname").notNull().default(""),
    billContentType: text("bill_content_type").notNull().default(""),
    billUploadedAt: timestamp("bill_uploaded_at", { withTimezone: true }),
    materialReceivedAt: timestamp("material_received_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("central_purchase_orders_warehouse_id_idx").on(table.warehouseId)]
);

export const centralPurchaseOrderLines = pgTable(
  "central_purchase_order_lines",
  {
    id: text("id").primaryKey(),
    poId: text("po_id").notNull().references(() => centralPurchaseOrders.id),
    rawMaterialId: text("raw_material_id").notNull().references(() => rawMaterials.id),
    qty: numeric("qty", { precision: 12, scale: 3 }).notNull(),
    rate: numeric("rate", { precision: 10, scale: 2 }).notNull(), // locked vendor rate at PO time, EXCLUDING VAT
    // Dec 2026 (Owner-requested purchase-flow spec addition): VAT is a
    // PER-LINE percentage (Tanzania TRA is flat 18%, but the spec explicitly
    // asks for an Owner-editable 18%/0% choice per line, e.g. a
    // zero-rated/exempt item) — defaults to 18 so every existing caller/test
    // that only ever sent rawMaterialId/qty/rate keeps working unchanged.
    // Purely a PO-document display/reference figure: the real amount paid is
    // still whatever the vendor's actual invoice says (see
    // centralVendorInvoices.amount) — this never feeds the 3-way match math.
    vatPercent: numeric("vat_percent", { precision: 5, scale: 2 }).notNull().default("18"),
    // Optional PO-stage placeholder (spec: "Auto date in yymmdd format,
    // editable ... Option to leave it blank") — the real, binding batch
    // number is still only captured at GRN time (centralGrnLines has no
    // batch column itself; see creditLocatedBatch in central-purchase.ts).
    // This is purely informational, shown on the PO document so the vendor
    // knows what batch label to expect, never read by any stock logic.
    batchNoHint: text("batch_no_hint").notNull().default(""),
    // Dec 2026 (Owner-requested: "ek hi PO me dono location ke liye
    // purchasing ho sake, item select karte hi decide ho jaaye ki Central
    // Warehouse ya Base Kitchen ke liye hai"). Each LINE now carries its own
    // real destination, independent of the PO header's own warehouseId —
    // one PO/vendor-bill/payment can mix items for both locations. Nullable
    // only so any PO line created before this column existed still reads
    // (falls back to its PO's own warehouseId, see central-purchase.ts);
    // every new line from submitCentralPurchaseRequest onward always has
    // this populated (never relies on the fallback going forward).
    warehouseId: text("warehouse_id").references(() => warehouses.id),
  },
  (table) => [index("central_purchase_order_lines_po_id_idx").on(table.poId)]
);

export const centralGrnQualityResultEnum = pgEnum("central_grn_quality_result", ["PENDING", "PASS", "FAIL", "PARTIAL"]);

export const centralGrns = pgTable(
  "central_grns",
  {
    id: text("id").primaryKey(),
    poId: text("po_id").notNull().references(() => centralPurchaseOrders.id),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    receivedById: text("received_by_id").notNull().references(() => users.id),
    qualityResult: centralGrnQualityResultEnum("quality_result").notNull().default("PENDING"),
    qualityPhotoUrl: text("quality_photo_url").notNull().default(""),
    qualityNote: text("quality_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("central_grns_warehouse_id_idx").on(table.warehouseId)]
);

export const centralGrnLines = pgTable(
  "central_grn_lines",
  {
    id: text("id").primaryKey(),
    grnId: text("grn_id").notNull().references(() => centralGrns.id),
    // Stable line identity; nullable only for pre-multi-delivery receipts.
    poLineId: text("po_line_id").references(() => centralPurchaseOrderLines.id),
    rawMaterialId: text("raw_material_id").notNull().references(() => rawMaterials.id),
    qtyOrdered: numeric("qty_ordered", { precision: 12, scale: 3 }).notNull(),
    qtyReceived: numeric("qty_received", { precision: 12, scale: 3 }).notNull(),
    qtyFailed: numeric("qty_failed", { precision: 12, scale: 3 }).notNull().default("0"),
    rateOrdered: numeric("rate_ordered", { precision: 10, scale: 2 }).notNull(),
    // Dec 2026 (Owner-requested purchase-flow spec: "GRN ... Batch number
    // entry mandatory here. Will also need an additional text field here
    // against each line item for notes."). batchNo is the REAL, binding
    // batch number for this receipt (distinct from the PO stage's optional
    // batchNoHint placeholder — that one was only ever a hint for the
    // vendor, never read by stock logic). Not-null with a "" default only
    // for backward compatibility with any GRN row created before this
    // column existed; every NEW receive enforces it non-empty at the
    // application layer (see parseGrnReceiveLines).
    batchNo: text("batch_no").notNull().default(""),
    note: text("note").notNull().default(""),
    // Dec 2026 (Owner-requested: "remove the extra Verify-lot step for every
    // fresh GRN" friction). Both OPTIONAL, captured directly in the Receive
    // dialog alongside batchNo/note. When set, the batch this line credits at
    // Quality time is born already DATED/NON_EXPIRING (never HELD); when left
    // blank, behavior is byte-for-byte the old default — expiryStatus UNKNOWN,
    // HELD until the Owner's separate Verify Lot action. See
    // recordCentralGrnQuality's creditLocatedBatch call and parseBatchInput's
    // skipNonExpiringGate option (no evidence/owner-only gate for THIS inline
    // path — the receiver physically present at delivery IS the evidence).
    expiryDate: date("expiry_date"),
    nonExpiring: boolean("non_expiring").notNull().default(false),
    // Dec 2026 (mixed-destination PO follow-up): copied straight from the
    // matching PO line's own warehouseId at receive time — see that
    // column's comment in centralPurchaseOrderLines. Nullable for the same
    // pre-existing-row reason; falls back to this GRN's own warehouseId.
    warehouseId: text("warehouse_id").references(() => warehouses.id),
  },
  (table) => [index("central_grn_lines_grn_id_idx").on(table.grnId)]
);

export const centralVendorInvoices = pgTable(
  "central_vendor_invoices",
  {
    id: text("id").primaryKey(),
    poId: text("po_id").notNull().unique().references(() => centralPurchaseOrders.id),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    vendorId: text("vendor_id").notNull().references(() => vendors.id),
    invoiceNumber: text("invoice_number").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    taxAdjustmentInr: numeric("tax_adjustment_inr", { precision: 12, scale: 2 }).notNull().default("0"),
    taxAdjustmentNote: text("tax_adjustment_note").notNull().default(""),
    blobPathname: text("blob_pathname").notNull().default(""),
    contentType: text("content_type").notNull().default(""),
    submittedById: text("submitted_by_id").notNull().references(() => users.id),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("central_vendor_invoices_warehouse_id_idx").on(table.warehouseId)]
);

export const centralPaymentStatusEnum = pgEnum("central_payment_status", ["PENDING", "THREE_WAY_LOCKED", "APPROVED", "PAID"]);

// grnId is a backward-compatible anchor; the frozen accepted total covers
// EVERY GRN for this PO. Further receiving is blocked once fully received.
export const centralThreeWayMatch = pgTable(
  "central_three_way_match",
  {
    id: text("id").primaryKey(),
    warehouseId: text("warehouse_id").notNull().references(() => warehouses.id),
    poId: text("po_id").notNull().unique().references(() => centralPurchaseOrders.id),
    grnId: text("grn_id").notNull().references(() => centralGrns.id),
    invoiceId: text("invoice_id").notNull().references(() => centralVendorInvoices.id),
    poTotalInr: numeric("po_total_inr", { precision: 12, scale: 2 }).notNull(),
    grnAcceptedTotalInr: numeric("grn_accepted_total_inr", { precision: 12, scale: 2 }).notNull(),
    invoiceAdjustedTotalInr: numeric("invoice_adjusted_total_inr", { precision: 12, scale: 2 }).notNull(),
    matched: boolean("matched").notNull().default(false),
    mismatchReason: text("mismatch_reason").notNull().default(""),
    paymentStatus: centralPaymentStatusEnum("payment_status").notNull().default("PENDING"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    approvedById: text("approved_by_id").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidById: text("paid_by_id").references(() => users.id),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    // Dec 2026 (real-use audit fix): previously "amount/date/method not
    // separately captured in v1" — now required to post a real journal
    // entry at markCentralThreeWayPaid time (see postCentralVendorPaymentJournal).
    // Nullable because every row created before this fix has none.
    paymentMethod: paymentMethodEnum("payment_method"),
  },
  (table) => [index("central_three_way_match_warehouse_id_idx").on(table.warehouseId)]
);

// Dec 2026 (Owner-requested improvement: "FAIL/PARTIAL quality → vendor
// refund claim — auto-trigger"). Deliberately NOT reusing the branch-level
// debit_notes table (purchase.ts) — that one is keyed to a branch
// materialReturn and isn't a fit for a Central/Base-Kitchen GRN line. This
// is a simple, additive claim LOG: whenever recordCentralGrnQuality finds a
// failed/short-delivered line, one row is auto-inserted here so Accounts
// has a visible list of "vendor owes us for this" instead of it only living
// inside a qtyFailed column nobody is reminded to look at. It does not
// touch payment/invoice amounts itself (that stays a manual follow-up with
// the vendor) — resolvedAt is just Accounts ticking it off once settled.
// Dec 2026 (Owner-requested gap fix: "Mark resolved" had zero financial
// linkage and could mislead Accounts into thinking money was actually
// recovered). resolutionType is now a REQUIRED choice at resolve time so
// there is at least a clear record of what actually happened — still no
// ledger posting/amount offset (that stays a deferred item; see the
// server-side acknowledgeCentralVendorClaim comment).
export const centralVendorClaimResolutionTypeEnum = pgEnum("central_vendor_claim_resolution_type", ["CREDITED_NEXT_INVOICE", "WRITTEN_OFF", "OTHER"]);

export const centralVendorClaims = pgTable(
  "central_vendor_claims",
  {
    id: text("id").primaryKey(),
    poId: text("po_id").notNull().references(() => centralPurchaseOrders.id),
    grnId: text("grn_id").notNull().references(() => centralGrns.id),
    vendorId: text("vendor_id").notNull().references(() => vendors.id),
    rawMaterialId: text("raw_material_id").notNull().references(() => rawMaterials.id),
    qtyFailed: numeric("qty_failed", { precision: 12, scale: 3 }).notNull(),
    valueTsh: numeric("value_tsh", { precision: 12, scale: 2 }).notNull(),
    reason: text("reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedById: text("resolved_by_id").references(() => users.id),
    resolutionNote: text("resolution_note").notNull().default(""),
    // Nullable only for backward compatibility with any claim resolved
    // before this column existed; every NEW acknowledgement requires it
    // (see acknowledgeCentralVendorClaim).
    resolutionType: centralVendorClaimResolutionTypeEnum("resolution_type"),
  },
  (table) => [index("central_vendor_claims_vendor_id_idx").on(table.vendorId)]
);

