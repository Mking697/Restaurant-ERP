/**
 * Module keys for users.moduleAccess (text[]) — granular per-module access on
 * top of `role`. Mirrors Pro ERP's src/lib/moduleAccess.ts convention: role
 * decides the default bundle, moduleAccess can grant/narrow individual modules
 * without inventing a new role per combination.
 */
export const MODULE_KEYS = [
  "DASHBOARD_OWNER", // compiled + per-branch drill-down dashboard
  "BRANCH_ADMIN", // create/edit branches, clone branch wizard
  "USER_ADMIN", // create users, assign role + moduleAccess
  "MENU_BOM", // menu items + BOM recipes (HQ lock editing)
  "VENDOR_RATES", // vendor master + HQ-locked rates
  "INVENTORY", // branch-level stock, batches, wastage, stock counts, night variance (the /inventory page)
  "WAREHOUSE_TRANSFER", // Central Warehouse / Base Kitchen stock, dispatch/transfers, vendor purchase pipeline (the /warehouse page) — split from INVENTORY (Dec 2026 usability audit) so a Branch Manager can be granted branch Inventory without also getting HQ warehouse/vendor-purchase access
  "PURCHASE_INDENT", // raise/approve indents
  "PURCHASE_ORDER", // PO + GRN + 3-way match
  "TASKS_RECURRING", // recurring FMS task definitions
  "TASKS_DELEGATION", // one-time delegation
  "CHECKLISTS", // multi-step checklist templates/runs (opening/closing, audits)
  "POS_CASHIER", // POS billing
  "POS_KITCHEN", // preparation queue only; does not grant billing/collection
  "POS_WAITER", // table order-taking only (Conventional/dine-in branches); no billing, no payment, no settle
  "OFFICIAL_SALES_REPORTS", // unfiltered official VAT/accounting sales exports; not operational visibility
  "CASH_DROP", // blind cash drop entry
  "PETTY_CASH", // petty cash ledger
  "AGGREGATOR_RECON", // Aggregator (Piki/Bolt Food/Selcom Duka/Kukurico) reconciliation
  "MIS_PERFORMANCE", // MIS score leaderboard
  "REPORTS", // reports module
  "HO_STOCK_REVIEW", // HO receipt/shortage/EOD submission review queue
  "WHATSAPP_LOGS", // WhatsApp message log / audit viewer
  "VENDOR_REFUNDS", // read-only vendor return/refund claims; never money receipt or settlement
  "ACCOUNTS_EXPENSES", // branch categorized operating expenses and P&L
  "PAYROLL", // employee compensation and finalized monthly payroll
  "ATTENDANCE", // branch daily attendance marking
  "LEAVE_APPROVAL", // branch leave review (never own leave)
  "LEAVE_SELF", // linked employee self-service applications
  "SHIFT_MANAGEMENT", // configure branch shift windows; end-shift/accept-handover cycle
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];
