// Dec 2026 (UI/UX simplification audit): the sidebar had grown to 20+ flat
// items with no grouping, making it hard to scan. `section` below is
// PRESENTATION-ONLY — every item keeps its exact existing href/module gate;
// NavList (src/components/app-shell.tsx) groups by this field and renders a
// small header between groups, nothing else about routing/permissions changes.
export const NAV_SECTIONS = ["Operations", "Supply Chain", "Reports & Performance", "Admin", "Money & People"] as const;
export type NavSection = (typeof NAV_SECTIONS)[number];

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Owner Dashboard", icon: "LayoutDashboard", module: "DASHBOARD_OWNER", section: "Operations" },
  { href: "/reports", label: "Reports", icon: "FileBarChart", module: "REPORTS", section: "Reports & Performance" },
  { href: "/ho-stock-review", label: "HO Stock Review", icon: "FileBarChart", module: "HO_STOCK_REVIEW", section: "Reports & Performance" },
  { href: "/performance", label: "MIS Leaderboard", icon: "Trophy", module: "MIS_PERFORMANCE", section: "Reports & Performance" },
  { href: "/tasks", label: "Tasks & Checklists", icon: "ListChecks", module: "TASKS_DELEGATION", section: "Operations" },
  { href: "/menu", label: "Menu & BOM", icon: "ChefHat", module: "MENU_BOM", section: "Supply Chain" },
  { href: "/inventory", label: "Inventory", icon: "Boxes", module: "INVENTORY", section: "Operations" },
  { href: "/warehouse", label: "Warehouse & Transfers", icon: "WarehouseIcon", module: "WAREHOUSE_TRANSFER", section: "Supply Chain" },
  { href: "/item-master", label: "All Items (Item Master)", icon: "Boxes", module: "WAREHOUSE_TRANSFER", section: "Supply Chain" },
  { href: "/purchase", label: "Indent (Request Material)", icon: "ShoppingCart", module: "PURCHASE_ORDER", section: "Supply Chain" },
  { href: "/vendor-master", label: "Vendor Master", icon: "Users", module: "PURCHASE_ORDER", section: "Supply Chain" },
  { href: "/purchasing", label: "Purchasing (Buy from Vendor)", icon: "ShoppingCart", module: "PURCHASE_ORDER", section: "Supply Chain" },
  { href: "/pos", label: "POS / Cashier", icon: "CreditCard", module: "POS_CASHIER", section: "Operations" },
  { href: "/customers", label: "Customers & Rewards", icon: "Gift", module: "POS_CASHIER", section: "Money & People" },
  { href: "/kitchen", label: "Kitchen / Bar Queue", icon: "ChefHat", module: "POS_KITCHEN", section: "Operations" },
  { href: "/waiter", label: "Waiter — Take Order", icon: "ClipboardList", module: "POS_WAITER", section: "Operations" },
  { href: "/cash-drop", label: "Blind Cash Drop", icon: "Wallet", module: "CASH_DROP", section: "Operations" },
  { href: "/workforce", label: "Staff, Attendance & Payroll", icon: "Users", module: "PAYROLL", section: "Money & People" },
  { href: "/accounts", label: "Accounts", icon: "Landmark", module: "PETTY_CASH", section: "Money & People" },
  { href: "/admin/settings/shifts", label: "Shifts", icon: "Clock", module: "SHIFT_MANAGEMENT", section: "Admin" },
  { href: "/admin/users", label: "Users & Access", icon: "Users", module: "USER_ADMIN", section: "Admin" },
  { href: "/admin/branches", label: "Branch Setup", icon: "Building2", module: "BRANCH_ADMIN", section: "Admin" },
  { href: "/admin/settings/whatsapp", label: "WhatsApp Settings", icon: "MessageCircle", module: "WHATSAPP_LOGS", section: "Admin" },
  { href: "/admin/settings/business-policy", label: "Business Policy Settings", icon: "SlidersHorizontal", module: "USER_ADMIN", section: "Admin" },
  { href: "/admin/settings/restaurant", label: "Restaurant Settings", icon: "Building2", module: "USER_ADMIN", section: "Admin" },
  { href: "/admin/settings/factory-reset", label: "Factory Reset", icon: "AlertTriangle", module: "USER_ADMIN", section: "Admin" },
  { href: "/admin/audit-log", label: "Audit Log", icon: "ListChecks", module: "USER_ADMIN", section: "Admin" },
  { href: "/admin/staff-escalations", label: "Staff Escalations", icon: "AlertTriangle", module: "USER_ADMIN", section: "Admin" },
] as const;

export const BRANCHES = [
  { id: "all", code: "ALL", name: "All 6 Branches (Compiled)" },
  { id: "b1", code: "B1", name: "Branch 1 — Connaught Place" },
  { id: "b2", code: "B2", name: "Branch 2 — Saket" },
  { id: "b3", code: "B3", name: "Branch 3 — Gurugram" },
  { id: "b4", code: "B4", name: "Branch 4 — Noida" },
  { id: "b5", code: "B5", name: "Branch 5 — Dwarka" },
  { id: "b6", code: "B6", name: "Branch 6 — Rohini" },
] as const;
