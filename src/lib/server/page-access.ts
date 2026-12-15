import type { Identity } from "./permissions";
import type { ModuleKey } from "../moduleAccess";

const RULES: Array<[string, ModuleKey[]]> = [
 ["/admin/settings/whatsapp", ["WHATSAPP_LOGS"]],
 ["/admin/branches", ["BRANCH_ADMIN"]], ["/admin/users", ["USER_ADMIN"]],
 ["/dashboard", ["DASHBOARD_OWNER"]], ["/reports", ["REPORTS"]],
 ["/ho-stock-review", ["HO_STOCK_REVIEW"]],
 ["/performance", ["MIS_PERFORMANCE"]],
 ["/tasks", ["TASKS_RECURRING", "CHECKLISTS", "TASKS_DELEGATION"]],
 ["/menu", ["MENU_BOM"]],
 ["/purchase", ["PURCHASE_INDENT", "PURCHASE_ORDER"]],
 ["/inventory", ["INVENTORY"]], ["/pos", ["POS_CASHIER"]],
 ["/customers", ["POS_CASHIER"]],
 ["/kitchen", ["POS_KITCHEN", "POS_CASHIER"]],
 ["/waiter", ["POS_WAITER", "POS_CASHIER"]],
 ["/warehouse", ["WAREHOUSE_TRANSFER"]],
 ["/item-master", ["WAREHOUSE_TRANSFER"]],
 ["/vendor-master", ["PURCHASE_ORDER"]],
 ["/purchasing", ["PURCHASE_ORDER"]],
 ["/cash-drop", ["CASH_DROP"]], ["/accounts", ["PETTY_CASH", "AGGREGATOR_RECON", "ACCOUNTS_EXPENSES", "PAYROLL", "OFFICIAL_SALES_REPORTS", "VENDOR_REFUNDS"]],
 ["/admin/settings/shifts", ["SHIFT_MANAGEMENT"]],
 ["/workforce", ["PAYROLL", "ATTENDANCE", "LEAVE_APPROVAL", "LEAVE_SELF"]],
];
export function canOpenPath(user: Identity, path: string) {
 if (path === "/guide" || path === "/" || path === "/app-downloads") return true;
 if (path === "/admin/settings/restaurant" || path.startsWith("/admin/settings/restaurant/")) return user.role === "SUPER_ADMIN";
 if (path === "/admin/settings/whatsapp") return user.role === "SUPER_ADMIN";
 if (path === "/admin/settings/business-policy") return user.role === "SUPER_ADMIN";
 if (path === "/admin/settings/factory-reset") return user.role === "SUPER_ADMIN";
 if (path === "/admin/audit-log") return user.role === "SUPER_ADMIN";
 if (path === "/admin/staff-escalations") return user.role === "SUPER_ADMIN";
 const rule = RULES.find(([prefix]) => path === prefix || path.startsWith(prefix + "/"));
 return !!rule && (user.role === "SUPER_ADMIN" || rule[1].some(key => user.moduleAccess.includes(key)));
}
// No mock business records are exposed as if persisted and branch-isolated.
// Enable each remaining route only after its DB-backed acceptance is complete.
export function isPersistedPath(path: string) {
 const persisted = ["/", "/guide", "/dashboard", "/reports", "/ho-stock-review", "/performance", "/tasks", "/purchase", "/vendor-master", "/purchasing", "/accounts", "/workforce", "/admin/users", "/admin/branches", "/inventory", "/menu", "/pos", "/customers", "/kitchen", "/waiter", "/app-downloads", "/warehouse", "/item-master", "/admin/settings/whatsapp", "/admin/settings/restaurant", "/admin/settings/shifts", "/admin/settings/business-policy", "/admin/settings/factory-reset", "/admin/audit-log", "/admin/staff-escalations", "/cash-drop"];
 // Report details share the real-data implementation; do not classify other
 // arbitrary nested routes as persisted. Purchase labels its remaining
 // quality-result/return/refund limitations beside those specific actions.
 return persisted.includes(path) || path.startsWith("/reports/") || path.startsWith("/purchasing/");
}
