"use client";
import * as React from "react";
import { RestaurantBrand } from "@/components/branding-provider";
import Link from "next/link";
import { PreferencesControls } from "@/components/preferences-controls";
import { WhatsNewBanner } from "@/components/whats-new-banner";
import { RoleQuickStartBanner } from "@/components/role-quick-start-banner";
import { GuideHelpButton } from "@/components/guide-help-button";
import { useTranslation } from "@/lib/i18n";
import { LayoutDashboard, FileBarChart, Trophy, ListChecks, Boxes, ShoppingCart, CreditCard, Wallet, Landmark, Users, Building2, MessageCircle, BookOpenCheck, ChefHat, Warehouse as WarehouseIcon, Menu, Clock, SlidersHorizontal, KeyRound, ClipboardList, Download, Gift, ChevronsLeft, ChevronsRight, AlertTriangle, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, NAV_SECTIONS } from "@/lib/nav";
import { Sheet, SheetContent, SheetCloseButton } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { clearCurrentUser, hasCurrentModule, refreshCurrentUser, requestJson, useCurrentUser, type CurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId, setSelectedBranchId } from "@/lib/current-branch";
import { usePreferences } from "@/lib/preferences";
import { AppCommandPalette } from "@/components/app-command-palette";
import { Search } from "lucide-react";
const ICONS: Record<string, LucideIcon> = { LayoutDashboard, FileBarChart, Trophy, ListChecks, Boxes, ShoppingCart, CreditCard, Wallet, Landmark, Users, Building2, MessageCircle, BookOpenCheck, ChefHat, WarehouseIcon, Clock, SlidersHorizontal, ClipboardList, Download, Gift, AlertTriangle };
export function canNavigate(user: CurrentUser, href: string, module: string) {
  if (!user.ready || !user.authenticated) return false;
  if (href === "/admin/settings/restaurant" || href === "/admin/settings/whatsapp" || href === "/admin/settings/business-policy" || href === "/admin/settings/factory-reset" || href === "/admin/audit-log" || href === "/admin/staff-escalations") return user.role === "SUPER_ADMIN";
  const groups: Record<string, string[]> = {
    "/tasks": ["TASKS_RECURRING", "CHECKLISTS", "TASKS_DELEGATION"],
    "/kitchen": ["POS_KITCHEN", "POS_CASHIER"],
    "/waiter": ["POS_WAITER", "POS_CASHIER"],
    "/purchase": ["PURCHASE_INDENT", "PURCHASE_ORDER"],
    "/accounts": ["PETTY_CASH", "AGGREGATOR_RECON", "ACCOUNTS_EXPENSES", "PAYROLL", "OFFICIAL_SALES_REPORTS", "VENDOR_REFUNDS"],
    "/workforce": ["PAYROLL", "ATTENDANCE", "LEAVE_APPROVAL", "LEAVE_SELF"],
  };
  return hasCurrentModule(user, ...(groups[href] ?? [module]));
}
function Logo() {
  const selected = useSelectedBranchId();
  const { branches } = useBranches();
  const branch = selected !== "all" && selected !== "__no_branch__" ? branches.find(row => row.id === selected) : undefined;
  return <RestaurantBrand name={branch?.brandName || undefined} logoUrl={branch?.brandLogoUrl ?? undefined} />;
}
const NAV_HINGLISH: Record<string, string> = {
  "/dashboard": "Owner ka Dashboard", "/reports": "Reports", "/ho-stock-review": "HO Stock Review", "/performance": "MIS Ranking",
  "/tasks": "Kaam aur Checklists", "/inventory": "Stock", "/purchase": "Indent", "/vendor-master": "Vendor Master", "/purchasing": "Purchasing", "/menu": "Menu aur BOM", "/warehouse": "Warehouse aur Transfer",
  "/workforce": "Staff, Attendance aur Salary", "/pos": "POS / Cashier", "/kitchen": "Kitchen / Bar Queue", "/waiter": "Waiter — Order Lo", "/cash-drop": "Blind Cash Jama", "/accounts": "Hisaab",
  "/admin/settings/restaurant": "Restaurant ki Settings", "/admin/users": "Users aur Permissions", "/admin/branches": "Branch Setup", "/admin/settings/whatsapp": "WhatsApp Settings", "/admin/settings/business-policy": "Business Policy Settings", "/admin/settings/factory-reset": "Factory Reset", "/guide": "Guide Book", "/app-downloads": "App Downloads",
};
// Swahili labels for Tanzania branch floor staff (Dec 2026 — "hinglish" alone
// left Swahili-speaking staff with no real local-language sidebar).
const NAV_SWAHILI: Record<string, string> = {
  "/dashboard": "Dashibodi ya Mmiliki", "/reports": "Ripoti", "/ho-stock-review": "Ukaguzi wa Stock (Ofisi Kuu)", "/performance": "Ubora wa Matawi",
  "/tasks": "Kazi na Orodha za Ukaguzi", "/inventory": "Hesabu ya Bidhaa", "/purchase": "Ombi la Ununuzi", "/vendor-master": "Wasambazaji", "/purchasing": "Ununuzi", "/menu": "Menyu na Mapishi", "/warehouse": "Ghala na Uhamisho",
  "/workforce": "Wafanyakazi, Mahudhurio na Mishahara", "/pos": "POS / Mtunza Fedha", "/kitchen": "Jiko / Foleni ya Bar", "/waiter": "Mhudumu — Chukua Oda", "/cash-drop": "Hesabu ya Fedha ya Zamu", "/accounts": "Hesabu za Fedha",
  "/admin/settings/restaurant": "Mipangilio ya Mkahawa", "/admin/users": "Watumiaji na Ruhusa", "/admin/branches": "Mipangilio ya Tawi", "/admin/settings/whatsapp": "Mipangilio ya WhatsApp", "/admin/settings/business-policy": "Sera za Biashara", "/admin/settings/factory-reset": "Rejesha Mfumo", "/guide": "Kitabu cha Mwongozo", "/app-downloads": "Pakua Programu",
};
const NAV_SECTION_HINGLISH: Record<string, string> = {
  "Operations": "Operations", "Supply Chain": "Supply Chain", "Reports & Performance": "Reports & Performance",
  "Admin": "Admin", "Money & People": "Paisa & Staff",
};
const NAV_SECTION_SWAHILI: Record<string, string> = {
  "Operations": "Uendeshaji", "Supply Chain": "Ugavi", "Reports & Performance": "Ripoti na Utendaji",
  "Admin": "Utawala", "Money & People": "Fedha na Watu",
};
// Dec 2026 (UI/UX simplification audit): group the sidebar's flat 20+-item
// list under small section headers (see NAV_SECTIONS in src/lib/nav.ts) —
// purely presentational, every item keeps its exact filtered href/module
// gate from canNavigate above; grouping only changes how the already-
// filtered list is laid out.
function NavList({ user, activeHref, onNavigate, collapsed }: { user: CurrentUser; activeHref?: string; onNavigate?: () => void; collapsed?: boolean }) {
  const { t } = useTranslation();
  const allowedItems = NAV_ITEMS.filter(item => canNavigate(user, item.href, item.module));
  const extraItems = [{ href: "/app-downloads", label: "App Downloads", icon: "Download" }, { href: "/guide", label: "Guide Book", icon: "BookOpenCheck" }];
  function renderItem(item: { href: string; label: string; icon: string }) {
    const Icon = ICONS[item.icon];
    const active = activeHref === item.href;
    const label = t(item.label, NAV_HINGLISH[item.href], NAV_SWAHILI[item.href]);
    return <Link key={item.href} href={item.href} prefetch={false} onClick={onNavigate} title={collapsed ? label : undefined} className={cn(
      "flex items-center gap-2 rounded-md border-l-4 px-3 py-2.5 text-sm font-medium transition-colors",
      collapsed && "justify-center px-2",
      active ? "border-l-primary bg-sidebar-active text-foreground font-semibold shadow-sm" : "border-l-transparent text-sidebar-foreground/75 hover:border-l-primary/50 hover:bg-sidebar-active/70 hover:text-foreground"
    )}><Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />{collapsed ? <span className="sr-only">{label}</span> : label}</Link>;
  }
  return <nav className="flex-1 space-y-1 overflow-y-auto p-2">
    {NAV_SECTIONS.map(section => {
      const sectionItems = allowedItems.filter(item => item.section === section);
      if (!sectionItems.length) return null;
      return <div key={section} className="space-y-1">
        {!collapsed && <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 first:pt-1">{t(section, NAV_SECTION_HINGLISH[section], NAV_SECTION_SWAHILI[section])}</div>}
        {sectionItems.map(renderItem)}
      </div>;
    })}
    <div className="space-y-1">
      {!collapsed && <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{t("More", "Aur", "Zaidi")}</div>}
      {extraItems.map(renderItem)}
    </div>
  </nav>;
}
export function AppShell({ children, activeHref }: { children: React.ReactNode; activeHref?: string }) {
  const router = useRouter();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const selected = useSelectedBranchId();
  const { branches, loading, error: branchError } = useBranches();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loggingOut, setLoggingOut] = React.useState(false);
  const { sidebarCollapsed, setPreferences } = usePreferences();
  // Dec 2026 (real-use audit): no app-wide connectivity indicator existed --
  // a cashier mid-payment on a flaky connection had no warning before
  // tapping "Payment Received". navigator.onLine plus the online/offline
  // window events is the standard best-effort signal (it can be a false
  // positive on a captive portal, but a false negative — reporting online
  // while truly offline — never happens, so this never blocks a genuinely
  // working connection).
  const [isOnline, setIsOnline] = React.useState(() => typeof navigator === "undefined" || navigator.onLine);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => { window.removeEventListener("online", goOnline); window.removeEventListener("offline", goOffline); };
  }, []);
  React.useEffect(() => {
    // Login handles first-owner setup; do not block on a second setup fetch.
    if (user.ready && !user.authenticated && !user.error) router.replace("/login");
  }, [user.ready, user.authenticated, user.error, router]);
  React.useEffect(() => {
    if (user.role === "SUPER_ADMIN" && !loading && !branchError && selected !== "all" && !branches.some(branch => branch.id === selected)) setSelectedBranchId("all");
  }, [user.role, branches, loading, branchError, selected]);
  async function logout() {
    setLoggingOut(true); setError("");
    try { await requestJson("/api/auth/logout", { method: "POST" }); clearCurrentUser(); router.replace("/login"); router.refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : t("Logout failed", "Logout nahi hua")); }
    finally { setLoggingOut(false); }
  }
  if (!user.ready || !user.authenticated) return <main className="p-6" aria-busy={!user.ready}>
    <p role={user.error || error ? "alert" : "status"}>{user.error || error || (user.ready ? t("Redirecting to login…", "Login par le ja rahe hain…") : t("Verifying session…", "Session verify ho raha hai…"))}</p>
    {(user.error || error) && <Button className="mt-3" onClick={() => { setError(""); void refreshCurrentUser(); }}>{t("Retry", "Dobara koshish karein")}</Button>}
  </main>;
  const owner = user.role === "SUPER_ADMIN";
  return <div className="flex min-h-screen">
    <aside className={cn("hidden flex-col border-r bg-sidebar text-sidebar-foreground transition-[width] duration-150 md:flex", sidebarCollapsed ? "w-16" : "w-64")}>
      <div className="flex h-14 items-center justify-between border-b px-2" style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--header-accent-from), transparent 70%), color-mix(in oklch, var(--header-accent-to), transparent 82%))" }}>
        {!sidebarCollapsed && <div className="min-w-0 pl-2"><Logo /></div>}
        <button
          type="button"
          onClick={() => setPreferences({ sidebarCollapsed: !sidebarCollapsed })}
          aria-label={sidebarCollapsed ? t("Expand sidebar", "Sidebar bada karein") : t("Collapse sidebar", "Sidebar chhota karein")}
          title={sidebarCollapsed ? t("Expand sidebar", "Sidebar bada karein") : t("Collapse sidebar", "Sidebar chhota karein")}
          className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/75 transition-colors hover:bg-sidebar-active/70 hover:text-foreground", sidebarCollapsed && "mx-auto")}
        >{sidebarCollapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}</button>
      </div>
      <NavList user={user} activeHref={activeHref} collapsed={sidebarCollapsed} />
    </aside>
    <Sheet open={mobileOpen} onOpenChange={setMobileOpen}><SheetContent><div className="flex h-14 items-center justify-between border-b px-4"><Logo /><SheetCloseButton /></div><NavList user={user} activeHref={activeHref} onNavigate={() => setMobileOpen(false)} /></SheetContent></Sheet>
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="h-1.5 w-full shrink-0" style={{ background: "linear-gradient(90deg, var(--header-accent-from), var(--header-accent-to))" }} />
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b bg-card px-3 py-2 shadow-sm sm:px-6">
        <div className="flex min-w-0 items-center gap-2"><button type="button" aria-label={t("Open menu", "Menu kholein")} onClick={() => setMobileOpen(true)} className="p-2 md:hidden"><Menu className="size-5" /></button>
          <select aria-label={t("Branch", "Branch")} value={selected} disabled={!owner || loading || !!branchError} onChange={event => setSelectedBranchId(event.target.value)} className="max-w-52 rounded-full border bg-card px-3 py-2 text-sm shadow-sm disabled:opacity-70">
            {owner && <option value="all">{t("All branches (compiled)", "Saari branches (compiled)")}</option>}
            {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}
            {!owner && !branches.length && <option value={selected}>{loading ? t("Loading branch…", "Branch load ho rahi hai…") : user.branchId ? t("Own branch", "Apni branch") : t("No branch assigned", "Branch assign nahi hai")}</option>}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))}
            className="hidden items-center gap-1.5 rounded-full border px-3 py-1.5 text-muted-foreground transition-colors hover:text-primary sm:flex"
            title={t("Quick navigation (Ctrl+K)", "Jaldi navigate (Ctrl+K)")}
          ><Search className="size-3.5" /><span className="hidden lg:inline">{t("Search", "Search")}</span><span className="hidden rounded border px-1 font-mono text-[10px] lg:inline">Ctrl K</span></button>
          <PreferencesControls /><span className="hidden items-center gap-1.5 rounded-full bg-secondary px-3 py-1 font-medium text-secondary-foreground sm:inline-flex">{user.name}</span><Link href="/account/change-password" className="flex items-center gap-1 text-muted-foreground transition-colors hover:text-primary"><KeyRound className="size-4" />{t("Change password", "Password badlein")}</Link><Link href="/guide" className="flex items-center gap-1 text-muted-foreground transition-colors hover:text-primary"><BookOpenCheck className="size-4" />{t("Guide", "Guide")}</Link><Button variant="outline" size="sm" disabled={loggingOut} onClick={logout}>{t("Log out", "Logout karein")}</Button></div>
      </header>
      {(error || branchError) && <p role="alert" className="p-3 text-sm text-destructive">{error || branchError}</p>}
      {!isOnline && <p role="alert" className="flex items-center gap-2 bg-destructive px-3 py-2 text-sm font-medium text-destructive-foreground">{t("No internet connection — wait before taking payment.", "Internet connection nahi hai — payment lene se pehle wait karein.")}</p>}
      <WhatsNewBanner />
      <RoleQuickStartBanner />
      {activeHref && activeHref !== "/guide" && <GuideHelpButton route={activeHref} />}
      <main className="flex-1 overflow-x-hidden bg-background p-3 sm:p-4 md:p-6">{children}</main>
    </div>
    <AppCommandPalette />
  </div>;
}

