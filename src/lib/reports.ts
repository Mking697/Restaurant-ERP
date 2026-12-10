export const REPORT_DEFS = [
  { slug: "sales-trend", title: "Sales Trend", description: "Real daily completed-sale revenue, compiled or per branch." },
  { slug: "mis-scorecard", title: "MIS Scorecard", description: "Saved branch scores, recurring-task counts and measured component coverage." },
  { slug: "food-cost", title: "Food Cost & Menu Margin", description: "Sold-item recipe cost estimates using current rates; missing costs stay unavailable." },
  { slug: "inventory-variance", title: "Inventory Variance", description: "Night variance (theoretical vs physical), pilferage flags." },
  { slug: "cash-reconciliation", title: "Cash Reconciliation", description: "Blind cash drop shortage/excess by cashier and branch." },
  { slug: "aggregator-recon", title: "Aggregator Reconciliation", description: "Piki/Bolt Food/Selcom Duka/Kukurico — order value vs net payout, commission & ads spend." },
  { slug: "eod-stock", title: "End-of-Day Stock & Reorder", description: "Historical RAW movement, Prepared/expiry counts, and captured inbound/reorder status by branch and EAT business date." },
  { slug: "indent-status", title: "Indent Status & Fulfillment", description: "Total indents raised vs fulfilled/short/pending, per branch, with the exact shortage lines." },
  { slug: "warehouse-purchase-status", title: "Warehouse / Base Kitchen Purchase Status", description: "What Central Warehouse / Base Kitchen purchased, received, still pending, and received short at GRN quality check." },
  { slug: "best-sellers", title: "Top-Selling Items", description: "Menu items ranked by quantity sold and revenue, from real completed POS order lines." },
] as const;

export type ReportSlug = (typeof REPORT_DEFS)[number]["slug"];
// Reports never implicitly grants underlying operational module reads.
export function reportReadModule(slug: ReportSlug) {
  if (slug === "mis-scorecard") return "MIS_PERFORMANCE" as const;
  if (slug === "inventory-variance" || slug === "eod-stock") return "INVENTORY" as const;
  if (slug === "aggregator-recon") return "AGGREGATOR_RECON" as const;
  if (slug === "indent-status") return "PURCHASE_INDENT" as const;
  if (slug === "warehouse-purchase-status") return "PURCHASE_ORDER" as const;
  return "REPORTS" as const;
}
