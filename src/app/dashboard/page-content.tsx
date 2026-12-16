"use client";
import { useUiCopy } from "@/lib/ui-copy";

import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BranchRevenueBarChart } from "@/components/charts/charts";
import { StatCard, RevenueOverviewCard, SalesByCategoryCard, DataCard } from "@/components/dashboard/enhanced-cards";
import { NeedsAttentionNow } from "@/components/pending-work-widget";
import { EmptyState } from "@/components/ui/empty-state";
import { useSelectedBranchId } from "@/lib/current-branch";
import { hasCurrentModule, requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { formatInr, formatPercent } from "@/lib/utils";
import { TrendingUp, TrendingDown, AlertTriangle, Trophy, Boxes, BookOpenCheck, ArrowRight, Activity, CheckCircle2, Circle, X, ShieldCheck, BarChart3, Building2, ListTree, Sparkles, ArrowUp, ArrowDown, ArrowUpDown, PackageCheck } from "lucide-react";
import { MyPerformanceCard } from "@/components/my-performance-card";

interface BranchKpi {
  branchId: string; branchName: string;
  revenueTodayInr: string; revenueMtdInr: string;
  totalInventoryValueInr: number; ratesMissingForCount: number;
  openTasksOverdue: number;
  misScore: number | null; misScoreNote: string | null;
  cashVarianceInr: number | null; cashVarianceNote: string | null;
  pilferageFlags: number;
  primeCostPercent: number | null; primeCostNote: string | null;
  foodCostPercent: number | null; foodCostExcludedCount: number; foodCostNote: string | null;
}
interface KpisResponse { branches: BranchKpi[]; channelSplit: { channel: string; revenueInr: number }[]; compiled: boolean; asOf: string }
interface TrendResponse { trend: { date: string; label: string; revenueInr: string; orderCount: number }[] }
interface ActivityEvent { type: string; at: string; actorName: string; branchName: string; summary: string }
interface ActivityResponse { events: ActivityEvent[] }
interface IndentStatusTotals { total: number; draft: number; pendingApproval: number; approved: number; rejected: number; fulfilled: number; shortCount: number; inTransitCount: number }
interface IndentStatusResponse { totals: IndentStatusTotals }
interface WarehousePurchaseTotals { purchasedCount: number; purchasedValueTsh: string; receivedCount: number; pendingCount: number; shortReceivedCount: number; shortReceivedQty: string }
interface WarehousePurchaseResponse { totals: WarehousePurchaseTotals }
interface StockTransferRow { id: string; toWarehouseId: string; status: "DISPATCHED" | "RECEIVED" | "CANCELLED" }
interface StockTransfersResponse { stockTransfers: StockTransferRow[] }

function errMsg(err: unknown, fallback: string) {
  return err instanceof RequestJsonError ? err.message : err instanceof Error ? err.message : fallback;
}

export default function DashboardPage() {
  const branch = useSelectedBranchId();
  const user = useCurrentUser();
  return <DashboardContent key={`${branch}:${user.id}:${user.role}:${user.moduleAccess.join(",")}`} />;
}
export function DashboardContent() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const canReadTrend = hasCurrentModule(actor, "REPORTS");
  const canReadIndents = hasCurrentModule(actor, "PURCHASE_INDENT");
  const canReadWarehousePurchase = actor.role === "SUPER_ADMIN" && hasCurrentModule(actor, "PURCHASE_ORDER");
  // Dec 2026 (Owner-requested): "Goods Receive" quick-link gate — anyone
  // granted WAREHOUSE_TRANSFER (typically a Branch Manager) can dispatch or
  // receive stock transfers, so the shortcut should be visible to them too,
  // not just the Owner.
  const canReceiveGoods = hasCurrentModule(actor, "WAREHOUSE_TRANSFER");
  const selectedBranchId = useSelectedBranchId();
  const isSingleBranch = selectedBranchId !== "all" && selectedBranchId !== "__no_branch__";
  const [kpis, setKpis] = React.useState<KpisResponse | null>(null);
  const [trend, setTrend] = React.useState<TrendResponse["trend"]>([]);
  const [activity, setActivity] = React.useState<ActivityEvent[]>([]);
  const [indentStatus, setIndentStatus] = React.useState<IndentStatusTotals | null>(null);
  const [warehousePurchase, setWarehousePurchase] = React.useState<WarehousePurchaseTotals | null>(null);
  const [incomingDeliveryCount, setIncomingDeliveryCount] = React.useState(0);
  const [loadError, setLoadError] = React.useState("");

  React.useEffect(() => {
    if (selectedBranchId === "__no_branch__") return;
    const branchQuery = isSingleBranch ? `?branchId=${encodeURIComponent(selectedBranchId)}` : "";
    const controller = new AbortController();
    let active = true;
    setLoadError("");
    requestJson<KpisResponse>(`/api/dashboard/kpis${branchQuery}`, { signal: controller.signal }).then((data) => { if (active) setKpis(data); }).catch((err) => { if (active) setLoadError(errMsg(err, "Could not load dashboard KPIs")); });
    if (canReadTrend) requestJson<TrendResponse>(`/api/reports/sales-trend${branchQuery}${branchQuery ? "&" : "?"}days=14`, { signal: controller.signal }).then((data) => { if (active) setTrend(data.trend); }).catch((err) => { if (active) setLoadError(errMsg(err, "Revenue trend unavailable")); });
    requestJson<ActivityResponse>(`/api/dashboard/activity${branchQuery}`, { signal: controller.signal }).then((data) => { if (active) setActivity(data.events); }).catch(() => { if (active) setActivity([]); });
    if (canReadIndents) requestJson<IndentStatusResponse>(`/api/reports/indent-status${branchQuery}`, { signal: controller.signal }).then((data) => { if (active) setIndentStatus(data.totals); }).catch(() => { if (active) setIndentStatus(null); });
    if (canReadWarehousePurchase) requestJson<WarehousePurchaseResponse>(`/api/reports/warehouse-purchase-status`, { signal: controller.signal }).then((data) => { if (active) setWarehousePurchase(data.totals); }).catch(() => { if (active) setWarehousePurchase(null); });
    // "Goods Receive" quick-link count — reuses the exact same
    // /api/stock-transfers endpoint (and server-side branch scoping) the
    // Warehouse page's own "Incoming Deliveries" section already uses;
    // nothing new is computed server-side.
    if (canReceiveGoods) requestJson<StockTransfersResponse>(`/api/stock-transfers${branchQuery}`, { signal: controller.signal }).then((data) => { if (active) setIncomingDeliveryCount((data.stockTransfers ?? []).filter((t) => t.status === "DISPATCHED").length); }).catch(() => { if (active) setIncomingDeliveryCount(0); });
    return () => { active = false; controller.abort(); };
  }, [selectedBranchId, isSingleBranch, canReadTrend, canReadIndents, canReadWarehousePurchase, canReceiveGoods]);

  const branches = kpis?.branches ?? [];
  const activeBranch = isSingleBranch ? branches[0] : undefined;

  // Local-to-this-table sort + multi-select filter (independent of the
  // GLOBAL branch switcher above/elsewhere in the app — useSelectedBranchId
  // stays single/all-only; this is purely a client-side view over the
  // already-fetched /api/dashboard/kpis rows).
  type BranchSortKey = "branchName" | "revenueTodayInr" | "totalInventoryValueInr" | "foodCostPercent" | "openTasksOverdue" | "misScore" | "cashVarianceInr";
  const [sortKey, setSortKey] = React.useState<BranchSortKey>("branchName");
  const [sortDir, setSortDir] = React.useState<1 | -1>(1);
  const [pickedBranchIds, setPickedBranchIds] = React.useState<Set<string>>(new Set());
  const toggleSort = (key: BranchSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else { setSortKey(key); setSortDir(1); }
  };
  const toggleBranchPick = (branchId: string) => {
    setPickedBranchIds((prev) => { const next = new Set(prev); if (next.has(branchId)) next.delete(branchId); else next.add(branchId); return next; });
  };
  const sortValue = (b: BranchKpi, key: BranchSortKey): number | string => {
    if (key === "branchName") return b.branchName;
    if (key === "revenueTodayInr") return Number(b.revenueTodayInr);
    if (key === "foodCostPercent" || key === "misScore") return b[key] ?? -Infinity;
    return b[key] ?? -Infinity;
  };
  const filteredBranches = pickedBranchIds.size ? branches.filter((b) => pickedBranchIds.has(b.branchId)) : branches;
  const tableBranches = [...filteredBranches].sort((a, b) => {
    const av = sortValue(a, sortKey), bv = sortValue(b, sortKey);
    const cmp = typeof av === "string" || typeof bv === "string" ? String(av).localeCompare(String(bv)) : (av as number) - (bv as number);
    return cmp * sortDir;
  });
  const sortIcon = (key: BranchSortKey) => sortKey !== key ? <ArrowUpDown className="ml-1 inline size-3 text-muted-foreground/50" /> : sortDir === 1 ? <ArrowUp className="ml-1 inline size-3" /> : <ArrowDown className="ml-1 inline size-3" />;
  const sortableHeadClass = "cursor-pointer select-none hover:text-foreground";

  const totalRevenueToday = branches.reduce((s, b) => s + Number(b.revenueTodayInr), 0);
  const totalRevenueMtd = branches.reduce((s, b) => s + Number(b.revenueMtdInr), 0);
  const foodCostValues = branches.map((b) => b.foodCostPercent).filter((v): v is number => v !== null);
  const avgFoodCost = foodCostValues.length ? foodCostValues.reduce((s, v) => s + v, 0) / foodCostValues.length : null;
  const totalOverdue = branches.reduce((s, b) => s + b.openTasksOverdue, 0);
  const totalInventoryValue = branches.reduce((s, b) => s + b.totalInventoryValueInr, 0);
  const anyRatesMissing = branches.reduce((s, b) => s + b.ratesMissingForCount, 0);
  const misScored = branches.filter((b) => b.misScore !== null);
  const bestBranch = misScored.length ? [...misScored].sort((a, b) => (b.misScore ?? 0) - (a.misScore ?? 0))[0] : undefined;
  const trendForChart = trend.map((t) => ({ date: t.label, revenue: Number(t.revenueInr) }));
  const channelSplitForChart = (kpis?.channelSplit ?? []).filter((c) => c.revenueInr > 0).map((c) => ({ name: c.channel, value: c.revenueInr }));

  return (
    <AppShell activeHref="/dashboard">
      <PageHeader
        title={isSingleBranch ? uiText(`${activeBranch?.branchName ?? ""} — Branch Dashboard`, `${activeBranch?.branchName ?? ""} — Branch Dashboard`) : uiText("Owner Dashboard — All Branches Compiled")}
        description={
          isSingleBranch
            ? uiText(`Real data for ${activeBranch?.branchName ?? "this branch"}.`, `${activeBranch?.branchName ?? "Yeh branch"} ka real data.`)
            : uiText("Real branch sales, inventory valuation, overdue tasks and saved MIS scores. Select a branch to drill down; unavailable costs remain unmeasured.", "Real branch sales, inventory valuation, overdue tasks aur saved MIS scores. Branch chuno aur detail dekho; unavailable costs ko measured nahi maana jata.")
        }
      />

      {loadError && <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2 text-sm text-destructive">{loadError}</p>}

      {/* Dec 2026 (UI/UX simplification audit): merged "Needs your
          attention now" block — a branch gone quiet, a staff escalation, low
          stock, and routine pending approvals, severity-sorted, rendered
          BEFORE the KPI stat cards so it competes with nothing else for
          attention. Replaces the old separate PendingWorkWidget pill row +
          TodayAttentionCard combo on this page only. */}
      <NeedsAttentionNow />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label={isSingleBranch ? uiText("Sales — Today") : uiText("Total Sales — Today (all branches)")}
          value={kpis ? formatInr(totalRevenueToday) : "—"}
          icon={TrendingUp}
          accent="chart-2"
          loading={!kpis}
          hint={kpis ? `MTD: ${formatInr(totalRevenueMtd)}` : undefined}
        />
        <StatCard
          label={isSingleBranch ? uiText("Inventory Value") : uiText("Total Inventory Value")}
          value={kpis ? formatInr(totalInventoryValue) : "—"}
          icon={Boxes}
          accent="primary"
          loading={!kpis}
          hint={anyRatesMissing ? uiText(`${anyRatesMissing} material(s) missing a vendor rate — excluded from this total`) : (isSingleBranch ? activeBranch?.branchName : "Across all branches")}
        />
        <StatCard
          label={uiText("Avg. Food Cost %")}
          value={avgFoodCost === null ? "—" : formatPercent(avgFoodCost)}
          icon={TrendingDown}
          accent={avgFoodCost !== null && avgFoodCost > 35 ? "destructive" : "chart-4"}
          loading={!kpis}
          hint={avgFoodCost === null ? uiText("No positive sales / complete recipe+rate chain yet") : uiText(`${foodCostValues.length}/${branches.length} branches measured; target ≤35%`, `${foodCostValues.length}/${branches.length} branches measured; target ≤35%`)}
        />
        <StatCard
          label={uiText("Overdue Tasks")}
          value={kpis ? String(totalOverdue) : "—"}
          icon={AlertTriangle}
          accent="destructive"
          loading={!kpis}
          hint={isSingleBranch ? activeBranch?.branchName : "Across all branches"}
        />
        <StatCard
          label={isSingleBranch ? uiText("MIS Score") : uiText("Top MIS Branch")}
          value={isSingleBranch ? (activeBranch?.misScore === null || activeBranch?.misScore === undefined ? "—" : formatPercent(activeBranch.misScore)) : (bestBranch?.branchName ?? "—")}
          icon={Trophy}
          accent="chart-5"
          loading={!kpis}
          hint={isSingleBranch ? (activeBranch?.misScoreNote ?? activeBranch?.branchName) : (bestBranch ? `Score ${formatPercent(bestBranch.misScore ?? 0)}` : uiText("No MIS scores computed yet"))}
        />
      </div>

      {/* Dec 2026 (UI/UX simplification audit): secondary/routine chrome —
          moved AFTER the KPI cards so it no longer competes with real
          alerts or the actual numbers for the top-of-page spotlight. */}
      <a
        href="/guide"
        className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm transition-colors hover:bg-primary/10"
      >
        <span className="flex items-center gap-2 font-medium">
          <BookOpenCheck className="size-4 text-primary" />
          {uiText(" Naya ho yahan? Guide Book kholo — har module kya karta hai, kaise use hota hai, example ke saath samjho. ")}</span>
        <ArrowRight className="size-4 shrink-0 text-primary" />
      </a>

      {/* Dec 2026 (Owner-requested): a Branch Manager had no shortcut from
          the Dashboard to receive an incoming stock dispatch — they had to
          manually open Warehouse & Transfers, click "Branch Stores", then
          scroll to "Incoming Deliveries". Deep-links straight there via
          /warehouse?view=branch-stores (see page-content.tsx's useSearchParams
          handling). Gated on WAREHOUSE_TRANSFER module access, and only
          shown when there is at least one real DISPATCHED transfer waiting
          — the count badge comes from the same /api/stock-transfers data
          the Warehouse page itself uses, nothing invented here. */}
      {canReceiveGoods && incomingDeliveryCount > 0 && (
        <a
          href="/warehouse?view=branch-stores"
          className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-chart-2/30 bg-chart-2/5 px-4 py-3 text-sm transition-colors hover:bg-chart-2/10"
        >
          <span className="flex items-center gap-3">
            <PackageCheck className="size-4 shrink-0 text-chart-2" />
            <span className="flex flex-col">
              <span className="flex items-center gap-2 font-medium">
                {uiText("Goods Receive")}
                <Badge variant="warning">{incomingDeliveryCount}</Badge>
              </span>
              <span className="text-xs text-muted-foreground">{uiText("Aane wali delivery confirm karein", "Aane wali delivery confirm karein")}</span>
            </span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-chart-2" />
        </a>
      )}

      {actor.role === "SUPER_ADMIN" && <OnboardingChecklistCard uiText={uiText} />}

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {canReadTrend ? (
            <RevenueOverviewCard
              title={uiText("Revenue trend — last 14 days")}
              description={isSingleBranch ? activeBranch?.branchName : uiText("Compiled across all branches")}
              data={trendForChart.map((t) => ({ label: t.date, value: t.revenue }))}
            />
          ) : (
            <DataCard title={uiText("Revenue trend — last 14 days")} description={isSingleBranch ? activeBranch?.branchName : uiText("Compiled across all branches")}>
              <p className="text-sm text-muted-foreground">{uiText("Revenue trend requires REPORTS access. Dashboard totals remain available.", "Revenue trend ke liye REPORTS access chahiye. Dashboard totals available hain.")}</p>
            </DataCard>
          )}
        </div>
        <SalesByCategoryCard
          title={uiText("Order channel split")}
          description={uiText("Dine-in / Takeaway / Aggregator (Piki, Bolt Food, Selcom Duka, Kukurico) — month to date revenue")}
          data={channelSplitForChart.map((c) => ({ label: c.name, value: c.value }))}
        />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><BarChart3 className="size-4 text-primary" />{isSingleBranch ? uiText("Revenue today") : uiText("Revenue today by branch")}</CardTitle>
          </CardHeader>
          <CardContent>
            <BranchRevenueBarChart data={branches.map((b) => ({ branchName: b.branchName, revenueToday: Number(b.revenueTodayInr) }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-primary" />{uiText("Pilferage watch")}</CardTitle>
            <CardDescription>{uiText("Night variance flags — trailing 30 days")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {branches
              .filter((b) => b.pilferageFlags > 0)
              .map((b) => (
                <div key={b.branchId} className="flex items-center justify-between rounded-lg border border-destructive/20 bg-destructive/5 p-3 transition-colors hover:bg-destructive/10">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{b.branchName}</div>
                    <div className="text-xs text-muted-foreground">{uiText("Cash variance: ")}{b.cashVarianceInr === null ? "—" : formatInr(b.cashVarianceInr)}</div>
                  </div>
                  <Badge variant="destructive" className="shrink-0">{b.pilferageFlags} {uiText(" flag(s)")}</Badge>
                </div>
              ))}
            {branches.length > 0 && branches.every((b) => b.pilferageFlags === 0) && (
              <EmptyState icon={ShieldCheck} title={uiText("No pilferage flags recorded in the trailing 30 days.")} />
            )}
            <a href="/reports/inventory-variance" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">{uiText("Open full report", "Pura report kholein")} <ArrowRight className="size-3" /></a>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Building2 className="size-4 text-primary" />{isSingleBranch ? uiText("Branch detail") : uiText("Branch drill-down")}</CardTitle>
          <CardDescription>
            {isSingleBranch
              ? uiText("Yeh branch sirf apna data dekh rahi hai — doosri branches ki rows yahan bilkul nahi aa rahin.")
              : uiText("Branch selector (top-left) se kisi ek branch par filter karo — sirf uska data dikhega.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!isSingleBranch && branches.length > 1 && (
            <p className="mb-2 text-xs text-muted-foreground">
              {uiText("Tap 2-3 branches below to compare them side-by-side — sort any column by clicking its header.", "Neeche 2-3 branches tap karke side-by-side compare karein — kisi bhi column ko sort karne ke liye uske header par click karein.")}
            </p>
          )}
          {!isSingleBranch && branches.length > 1 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{uiText("Filter branches:")}</span>
              {branches.map((b) => {
                const picked = pickedBranchIds.has(b.branchId);
                return (
                  <button
                    key={b.branchId}
                    type="button"
                    onClick={() => toggleBranchPick(b.branchId)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${picked ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/50"}`}
                  >
                    {b.branchName}
                  </button>
                );
              })}
              {pickedBranchIds.size > 0 && (
                <button type="button" onClick={() => setPickedBranchIds(new Set())} className="ml-1 text-xs text-primary hover:underline">
                  {uiText("Clear filter")}
                </button>
              )}
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("branchName")}>{uiText("Branch")}{sortIcon("branchName")}</TableHead>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("revenueTodayInr")}>{uiText("Revenue Today")}{sortIcon("revenueTodayInr")}</TableHead>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("totalInventoryValueInr")}>{uiText("Inventory Value")}{sortIcon("totalInventoryValueInr")}</TableHead>
                <TableHead>{uiText("Prime Cost %")}</TableHead>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("foodCostPercent")}>{uiText("Food Cost %")}{sortIcon("foodCostPercent")}</TableHead>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("openTasksOverdue")}>{uiText("Overdue Tasks")}{sortIcon("openTasksOverdue")}</TableHead>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("misScore")}>{uiText("MIS Score")}{sortIcon("misScore")}</TableHead>
                <TableHead className={sortableHeadClass} onClick={() => toggleSort("cashVarianceInr")}>{uiText("Cash Variance")}{sortIcon("cashVarianceInr")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tableBranches.map((b) => (
                <TableRow key={b.branchId}>
                  <TableCell className="font-medium">{b.branchName}</TableCell>
                  <TableCell>{formatInr(Number(b.revenueTodayInr))}</TableCell>
                  <TableCell>{formatInr(b.totalInventoryValueInr)}{b.ratesMissingForCount ? <span className="ml-1 text-xs text-muted-foreground">({b.ratesMissingForCount} missing rate)</span> : null}</TableCell>
                  <TableCell><span className="text-muted-foreground" title={b.primeCostNote ?? ""}>—</span></TableCell>
                  <TableCell>
                    {b.foodCostPercent === null ? (
                      <span className="text-muted-foreground" title={b.foodCostNote ?? "No complete recipe+rate chain for sold items this month"}>—</span>
                    ) : (
                      <Badge variant={b.foodCostPercent > 35 ? "destructive" : "success"}>{formatPercent(b.foodCostPercent)}</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {b.openTasksOverdue > 0 ? (
                      <Badge variant="warning">{b.openTasksOverdue}</Badge>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </TableCell>
                  <TableCell>{b.misScore === null ? <span className="text-muted-foreground" title={b.misScoreNote ?? ""}>—</span> : formatPercent(b.misScore)}</TableCell>
                  <TableCell className={b.cashVarianceInr === null ? "text-muted-foreground" : b.cashVarianceInr < 0 ? "text-destructive" : "text-success"}>
                    {b.cashVarianceInr === null ? "—" : formatInr(b.cashVarianceInr)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {(canReadIndents || canReadWarehousePurchase) && <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {canReadIndents && <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ListTree className="size-4 text-primary" />{uiText("Indent Status Overview", "Indent Status Overview")}</CardTitle>
            <CardDescription>{uiText("Total raised vs fulfilled/short/pending — real-time, no date filter. Full breakdown + exact shortage lines: Reports \u2192 Indent Status & Fulfillment.", "Total raised vs fulfilled/short/pending — abhi ka real data. Poora breakdown: Reports \u2192 Indent Status & Fulfillment.")}</CardDescription>
          </CardHeader>
          <CardContent>
            {!indentStatus ? <p className="text-sm text-muted-foreground">{uiText("Loading…")}</p> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Total Raised")}</div><div className="text-xl font-semibold">{indentStatus.total}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Fulfilled")}</div><div className="text-xl font-semibold text-success">{indentStatus.fulfilled}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Short", "Kam mila")}</div><div className="text-xl font-semibold text-destructive">{indentStatus.shortCount}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Pending", "Pending")}</div><div className="text-xl font-semibold text-warning">{indentStatus.draft + indentStatus.pendingApproval}</div></div>
            </div>}
            <a href="/reports/indent-status" className="mt-3 inline-flex items-center gap-1 text-xs text-primary hover:underline">{uiText("Open full report", "Pura report kholein")} <ArrowRight className="size-3" /></a>
          </CardContent>
        </Card>}
        {canReadWarehousePurchase && <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Boxes className="size-4 text-primary" />{uiText("Warehouse / Base Kitchen Purchase Overview", "Warehouse / Base Kitchen Purchase Overview")}</CardTitle>
            <CardDescription>{uiText("What was purchased, received, still pending, and received short at quality check — compiled across Central Warehouse + Base Kitchen.", "Kya purchase hua, receive hua, abhi bhi pending hai, aur quality check mein short aaya — Central Warehouse + Base Kitchen dono compiled.")}</CardDescription>
          </CardHeader>
          <CardContent>
            {!warehousePurchase ? <p className="text-sm text-muted-foreground">{uiText("Loading…")}</p> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Purchased")}</div><div className="text-xl font-semibold">{warehousePurchase.purchasedCount}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Received")}</div><div className="text-xl font-semibold text-success">{warehousePurchase.receivedCount}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Pending", "Pending")}</div><div className="text-xl font-semibold text-warning">{warehousePurchase.pendingCount}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{uiText("Short received", "Kam mila")}</div><div className="text-xl font-semibold text-destructive">{warehousePurchase.shortReceivedCount}</div></div>
            </div>}
            <a href="/reports/warehouse-purchase-status" className="mt-3 inline-flex items-center gap-1 text-xs text-primary hover:underline">{uiText("Open full report", "Pura report kholein")} <ArrowRight className="size-3" /></a>
          </CardContent>
        </Card>}
      </div>}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Activity className="size-4 text-primary" />{uiText("Recent activity — last 7 days")}</CardTitle>
          <CardDescription>{uiText("Every action below comes from its own module's saved record (sale, void, indent, GRN, stock count, shift close, payroll, expense, task, leave) — nothing here is a separate log.", "Neeche har action uske apne module ke saved record se aata hai (sale, void, indent, GRN, stock count, shift close, payroll, expense, task, leave) — yeh koi alag log nahi hai.")}</CardDescription>
        </CardHeader>
        <CardContent>
          {activity.length ? (
            <div className="max-h-[480px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{uiText("When")}</TableHead>
                    <TableHead>{uiText("Who")}</TableHead>
                    <TableHead>{uiText("Branch")}</TableHead>
                    <TableHead>{uiText("What")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activity.map((e, i) => (
                    <TableRow key={`${e.type}:${e.at}:${i}`}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(e.at).toLocaleString("en-TZ", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "short", timeStyle: "short" })}</TableCell>
                      <TableCell className="font-medium">{e.actorName}</TableCell>
                      <TableCell>{e.branchName}</TableCell>
                      <TableCell>{e.summary}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyState icon={ListTree} title={uiText(kpis ? "No activity recorded in the last 7 days." : "Loading real records…")} />
          )}
        </CardContent>
      </Card>

      <MyPerformanceCard />
    </AppShell>
  );
}

interface OnboardingStatus { hasBranch: boolean; hasVendor: boolean; hasMenuItem: boolean; hasStaff: boolean; hasShiftConfig: boolean; hasChartOfAccounts: boolean }
const ONBOARDING_DISMISS_KEY = "restaurant-erp.onboarding-dismissed.v1";

// Nov 2026 (real-use audit, GAP: "no onboarding checklist for first-time
// setup" — the Owner's own example was literally "vendor add karne ka
// option nahi tha", i.e. nothing ever pointed them at Purchase > Vendors).
// Owner-only; computed from REAL data via /api/onboarding/status, never a
// client-side guess — so it is impossible for this to claim "done" on a
// step that was not actually completed. Auto-hides once every real step is
// done; "Hide for now" (localStorage, same pattern as preferences.ts) lets
// an Owner dismiss it earlier without faking completion.
function OnboardingChecklistCard({ uiText }: { uiText: ReturnType<typeof useUiCopy> }) {
  const [status, setStatus] = React.useState<OnboardingStatus | null>(null);
  const [dismissed, setDismissed] = React.useState(true); // default hidden until localStorage is read, to avoid an SSR/hydration flash
  React.useEffect(() => {
    try { setDismissed(window.localStorage.getItem(ONBOARDING_DISMISS_KEY) === "1"); } catch { /* best-effort */ }
    requestJson<OnboardingStatus>("/api/onboarding/status").then(setStatus).catch(() => setStatus(null));
  }, []);
  if (!status || dismissed) return null;
  const steps: { done: boolean; label: string; hrefLabel: string; href: string }[] = [
    { done: status.hasBranch, label: uiText("Add your first branch", "Apni pehli branch add karo"), hrefLabel: uiText("Admin → Branches"), href: "/admin/branches" },
    { done: status.hasMenuItem, label: uiText("Add menu items (dishes, prices)", "Menu items (dishes, prices) add karo"), hrefLabel: uiText("Menu"), href: "/menu" },
    { done: status.hasVendor, label: uiText("Add a vendor to buy from", "Khareedne ke liye vendor add karo"), hrefLabel: uiText("Purchase → Vendors"), href: "/purchase" },
    { done: status.hasStaff, label: uiText("Add staff accounts (cashier, waiter...)", "Staff accounts add karo (cashier, waiter...)"), hrefLabel: uiText("Admin → Users"), href: "/admin/users" },
    { done: status.hasShiftConfig, label: uiText("Configure shift windows", "Shift windows configure karo"), hrefLabel: uiText("Admin → Settings → Shifts"), href: "/admin/settings/shifts" },
    { done: status.hasChartOfAccounts, label: uiText("Seed the chart of accounts", "Chart of accounts seed karo"), hrefLabel: uiText("Accounts"), href: "/accounts" },
  ];
  if (steps.every(s => s.done)) return null;
  const doneCount = steps.filter(s => s.done).length;
  return (
    <Card className="mb-6 overflow-hidden border-primary/30 bg-primary/5">
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary" aria-hidden="true">
            <Sparkles className="size-4" />
          </div>
          <div>
            <CardTitle className="text-base">{uiText(`Getting started (${doneCount}/${steps.length})`, `Shuruwaat karo (${doneCount}/${steps.length})`)}</CardTitle>
            <CardDescription>{uiText("First-time setup — real checks, not a demo tour.", "Pehli baar ka setup — real checks, demo tour nahi.")}</CardDescription>
          </div>
        </div>
        <button
          type="button"
          aria-label={uiText("Hide for now")}
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => { try { window.localStorage.setItem(ONBOARDING_DISMISS_KEY, "1"); } catch { /* best-effort */ } setDismissed(true); }}
        >
          <X className="size-4" />
        </button>
      </CardHeader>
      <div className="h-1 w-full bg-primary/10" aria-hidden="true">
        <div className="h-full bg-primary transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <CardContent className="grid gap-2 pt-4 sm:grid-cols-2">
        {steps.map(step => (
          <a key={step.href} href={step.href} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted">
            {step.done ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <Circle className="size-4 shrink-0 text-muted-foreground" />}
            <span className={step.done ? "text-muted-foreground line-through" : ""}>{step.label}</span>
            {!step.done && <span className="ml-auto shrink-0 text-xs text-primary">{step.hrefLabel} →</span>}
          </a>
        ))}
      </CardContent>
    </Card>
  );
}
