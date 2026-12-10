"use client";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { ExportButton } from "@/components/export-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { AlertTriangle, CalendarRange, FileSearch, Info, Loader2, PackageSearch } from "lucide-react";

import { REPORT_DEFS, reportReadModule, type ReportSlug } from "@/lib/reports";
import { misCalendarWindow } from "@/lib/mis-period";
import { RevenueTrendChart, MisLeaderboardChart } from "@/components/charts/charts";
import { useSelectedBranchId } from "@/lib/current-branch";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { useUiCopy } from "@/lib/ui-copy";

type Cell = string | number | boolean | null;
type Row = Record<string, Cell>;
interface FoodBranch {
  branchId: string; branchName: string; revenueInr: string; cogsInr: string | null; foodCostPercent: number | null; actualCogsInr: string | null; actualFoodCostPercent: string | null; actualReason: string | null; reason: string | null; notes: string[];
  items: { name: string; qtySold: number; revenueInr: string; bomCostPerUnit: number | null; lineCogsInr: string | null; foodCostPercent: number | null; exclusionReason?: string }[];
  excludedOrders: { orderId: string; reason: string }[];
}
interface Score { branchId: string; branchName: string; periodStart: string; periodEnd: string; rank: number; totalScore: string; onTimeCount: number; delayCount: number; notDoneCount: number; componentsUsed: string[] }
const istDate = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(date); // GAP-008 (Oct 31 2026): Tanzania EAT, was India IST
const latestCompletedEodDate = () => istDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
const RevenueChart = RevenueTrendChart as React.ComponentType<{ data: { date: string; revenue: number }[] }>;

export default function ReportDetailContent({ slug }: { slug: ReportSlug }) {
  const branch = useSelectedBranchId();
  const user = useCurrentUser();
  const t = useUiCopy();
  const required = reportReadModule(slug);
  if (!hasCurrentModule(user, required))
    return (
      <AppShell activeHref="/reports">
        <div role="alert">
          <EmptyState
            icon={AlertTriangle}
            title={t(`Requires ${required} access. Ask an administrator to grant it.`, `${required} access chahiye. Administrator se grant maango.`)}
          />
        </div>
      </AppShell>
    );
  // Remount synchronously on identity/scope/grant changes: stale results and
  // CSV exports cannot survive a branch switch before effect cleanup runs.
  return <ReportView key={`${slug}:${branch}:${user.id}:${user.role}:${user.moduleAccess.join(",")}`} slug={slug} branch={branch} />;
}
function ReportView({ slug, branch }: { slug: ReportSlug; branch: string }) {
  const t = useUiCopy();
  const def = REPORT_DEFS.find((r) => r.slug === slug)!;
  const [month, setMonth] = React.useState(() => istDate(new Date()).slice(0, 7));
  const [days, setDays] = React.useState("14");
  const [from, setFrom] = React.useState(() => slug === "eod-stock" ? latestCompletedEodDate() : istDate(new Date(Date.now() - 30 * 86400000)));
  const [to, setTo] = React.useState(() => istDate(new Date()));
  const period = ["food-cost", "aggregator-recon", "best-sellers"].includes(slug) ? month : slug === "sales-trend" ? days : slug === "eod-stock" ? from : `${from}:${to}`;
  const fieldClass = "mt-1 block rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const labelClass = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";
  return <AppShell activeHref="/reports">
    <PageHeader title={t(def.title)} description={t("Real database rows. Unavailable metrics show — with a reason; recipe costs use current vendor rates, not historical posted COGS.")} />
    <Card className="mb-4">
      <CardContent className="flex flex-wrap items-end gap-4 pt-5">
        <div className="flex shrink-0 items-center gap-2 self-center text-muted-foreground" aria-hidden="true">
          <CalendarRange className="h-4 w-4" />
          <span className="text-xs font-semibold uppercase tracking-wide">{t("Filters")}</span>
        </div>
        {["food-cost", "aggregator-recon", "best-sellers"].includes(slug) ? <label className={labelClass}>{t("Month (EAT)")}<input className={fieldClass} aria-label="Month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        : slug === "sales-trend" ? <label className={labelClass}>{t("Days (1–90)")}<input className={fieldClass} aria-label="Days" type="number" min="1" max="90" value={days} onChange={(e) => setDays(e.target.value)} /></label>
        : slug === "eod-stock" ? <label className={labelClass}>{t("Report date (EAT)")}<input className={fieldClass} aria-label="Report date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        : <><label className={labelClass}>{t("From (EAT)")}<input className={fieldClass} aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className={labelClass}>{t("To (EAT, inclusive)")}<input className={fieldClass} aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></>}
      </CardContent>
    </Card>
    {slug === "eod-stock" ? <EodStockReportBlock key={`${branch}:${from}`} branch={branch} reportDate={from} /> : slug === "indent-status" ? <IndentStatusReportBlock key={`${branch}:${from}:${to}`} branch={branch} from={from} to={to} /> : <LoadedReport key={period} {...{ slug, branch, month, days, from, to }} />}
  </AppShell>;
}
function LoadedReport({ slug, branch, month, days, from, to }: { slug: ReportSlug; branch: string; month: string; days: string; from: string; to: string }) {
  const t = useUiCopy();
  const [rows, setRows] = React.useState<Row[]>([]);
  const [notes, setNotes] = React.useState<string[]>([]);
  const [summary, setSummary] = React.useState<Row[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (branch === "__no_branch__") return;
    const controller = new AbortController();
    let active = true;
    const run = async () => {
      const params = new URLSearchParams(branch === "all" ? {} : { branchId: branch });
      let next: Row[] = [], summaries: Row[] = [], messages: string[] = [];
      const get = <T,>(path: string) => requestJson<T>(`${path}?${params}`, { signal: controller.signal });
      if (slug === "sales-trend") {
        params.set("days", days);
        const data = await get<{ trend: { date: string; revenueInr: string; orderCount: number }[] }>("/api/reports/sales-trend");
        next = data.trend.map((r) => ({ Date: r.date, RevenueTSh: Number(r.revenueInr), Orders: r.orderCount }));
        messages = ["Daily prime cost trend unavailable: period-allocated labor cost is not connected."];
      } else if (slug === "food-cost") {
        params.set("month", month);
        const data = await get<{ branches: FoodBranch[] }>("/api/reports/food-cost");
        summaries = data.branches.map((b) => ({ Branch: b.branchName, RevenueTSh: b.revenueInr, EstimatedCogsTSh: b.cogsInr, EstimatedFoodCostPercent: b.foodCostPercent, ActualPostedCogsTSh: b.actualCogsInr, ActualPostedFoodCostPercent: b.actualFoodCostPercent, EstimateReason: b.reason, ActualReason: b.actualReason }));
        next = data.branches.flatMap((b) => b.items.map((r) => ({ Branch: b.branchName, MenuItem: r.name, QtySold: r.qtySold, RevenueTSh: r.revenueInr, BomCostPerUnit: r.bomCostPerUnit, CogsTSh: r.lineCogsInr, FoodCostPercent: r.foodCostPercent, Reason: r.exclusionReason ?? null })));
        messages = [...new Set(data.branches.flatMap((b) => [...b.notes, ...b.excludedOrders.map((o) => `${b.branchName}: order ${o.orderId}: ${o.reason}`)]))];
      } else if (slug === "mis-scorecard") {
        const window = misCalendarWindow(from, to);
        params.set("periodStart", window.periodStart); params.set("periodEnd", window.periodEnd);
        const data = await get<{ scores: Score[] }>("/api/mis/scores");
        next = data.scores.map((r) => ({ Branch: r.branchName, PeriodStart: r.periodStart, PeriodEnd: r.periodEnd, Rank: r.rank, OnTime: r.onTimeCount, Delay: r.delayCount, NotDone: r.notDoneCount, Score: Number(r.totalScore), ComponentsUsed: r.componentsUsed.join(", ") }));
        messages = ["Historical branch snapshots within the selected EAT dates; multiple periods may appear. Rank compares snapshots, not distinct branches. ComponentsUsed lists measured components; weights are re-normalized."];
      } else if (slug === "cash-reconciliation") {
        params.set("from", from); params.set("to", to);
        const data = await get<{ rows: { branchName: string; cashierName: string; shiftDate: string; closedAt: string; expectedCashInr: string; countedCashInr: string; shortageExcessInr: string }[] }>("/api/reports/cash-reconciliation");
        next = data.rows.map((r) => ({ Branch: r.branchName, Cashier: r.cashierName, ShiftStart: r.shiftDate, ClosedAt: r.closedAt, ExpectedTSh: r.expectedCashInr, CountedTSh: r.countedCashInr, VarianceTSh: r.shortageExcessInr }));
        messages = ["Actual stored closing variance includes all physical cash, including Owner-only sales. Filter is the shift closing date (EAT)."];
      } else if (slug === "aggregator-recon") {
        params.set("month", month);
        const data = await get<{ orders: { branchId: string; branchName: string; orderDate: string; channel: string; orderValue: string; commissionAmount: string; adsAmount: string; refundPenalty: string; netPayout: string }[]; totals: { orderValue: string; commissionAmount: string; adsAmount: string; refundPenalty: string; netPayout: string } }>("/api/accounts/aggregator-orders");
        next = data.orders.map((r) => ({ Branch: r.branchName, Date: r.orderDate, Channel: r.channel, OrderValueTSh: r.orderValue, CommissionTSh: r.commissionAmount, AdsTSh: r.adsAmount, RefundPenaltyTSh: r.refundPenalty, NetPayoutTSh: r.netPayout }));
        summaries = data.orders.length ? [{ OrderValueTSh: data.totals.orderValue, CommissionTSh: data.totals.commissionAmount, AdsTSh: data.totals.adsAmount, RefundPenaltyTSh: data.totals.refundPenalty, NetPayoutTSh: data.totals.netPayout }] : [];
        messages = ["Totals row below sums every order shown for this month/scope — the net payout you should expect from the aggregator."];
      } else if (slug === "warehouse-purchase-status") {
        params.set("from", from); params.set("to", to);
        const data = await get<{ warehouses: { warehouseId: string; warehouseName: string; warehouseType: string; purchasedCount: number; purchasedValueTsh: string; receivedCount: number; pendingCount: number; shortReceivedCount: number; shortReceivedQty: string }[]; totals: { purchasedCount: number; purchasedValueTsh: string; receivedCount: number; pendingCount: number; shortReceivedCount: number; shortReceivedQty: string }; shortageLines: { poNumber: string; warehouseName: string; material: string; qtyOrdered: string; qtyReceived: string; qtyShort: string; qualityResult: string }[] }>("/api/reports/warehouse-purchase-status");
        summaries = [{ Warehouse: "ALL (compiled)", Type: "—", PurchasedCount: data.totals.purchasedCount, PurchasedValueTSh: data.totals.purchasedValueTsh, Received: data.totals.receivedCount, Pending: data.totals.pendingCount, ShortReceivedCount: data.totals.shortReceivedCount, ShortReceivedQty: data.totals.shortReceivedQty }, ...data.warehouses.map((w) => ({ Warehouse: w.warehouseName, Type: w.warehouseType, PurchasedCount: w.purchasedCount, PurchasedValueTSh: w.purchasedValueTsh, Received: w.receivedCount, Pending: w.pendingCount, ShortReceivedCount: w.shortReceivedCount, ShortReceivedQty: w.shortReceivedQty }))];
        next = data.shortageLines.map((l) => ({ PO: l.poNumber, Warehouse: l.warehouseName, Material: l.material, Ordered: l.qtyOrdered, Received: l.qtyReceived, Short: l.qtyShort, QualityResult: l.qualityResult }));
        messages = ["Pending = purchase order bought but material not yet marked received. Short received = GRN quality check found less than ordered actually arrived (a real, counted deficit, not an estimate)."];
      } else if (slug === "best-sellers") {
        params.set("month", month);
        const data = await get<{ items: { menuItemId: string; name: string; qtySold: number; revenueInr: string; rank: number }[]; notes: string[] }>("/api/reports/best-sellers");
        next = data.items.map((r) => ({ Rank: r.rank, MenuItem: r.name, QtySold: r.qtySold, RevenueTSh: Number(r.revenueInr) }));
        messages = data.notes;
      } else {
        params.set("from", from); params.set("to", to);
        const data = await get<{ entries: { branchId: string; branchName: string; rawMaterialName: string; shiftDate: string; theoreticalQty: string; physicalQty: string; varianceValueInr: string; flaggedPilferage: boolean }[]; wastage: { branchName: string; rawMaterialName: string; unit: string; qty: string; reason: string; loggedByName: string; loggedAt: string }[]; summary: { totalVarianceValueInr: string; pilferageFlagCount: number; wastageCount: number; wastageValueReason: string } }>("/api/inventory/variance");
        next = data.entries.map((r) => ({ Branch: r.branchName, Material: r.rawMaterialName, Date: r.shiftDate, TheoreticalQty: r.theoreticalQty, PhysicalQty: r.physicalQty, VarianceTSh: r.varianceValueInr, PilferageFlag: r.flaggedPilferage }));
        summaries = data.entries.length ? [{ TotalVarianceTSh: data.summary.totalVarianceValueInr, PilferageFlagCount: data.summary.pilferageFlagCount, WastageLogCount: data.summary.wastageCount }] : [];
        messages = [data.summary.wastageValueReason, ...data.wastage.map((w) => `${w.branchName}: ${w.qty} ${w.unit} ${w.rawMaterialName} wasted (${w.reason}) — logged by ${w.loggedByName}`)];
      }
      if (active) { setRows(next); setSummary(summaries); setNotes(messages); setLoading(false); }
    };
    void run().catch((e: unknown) => { if (active) { setRows([]); setSummary([]); setError(e instanceof Error ? e.message : "Report unavailable"); setLoading(false); } });
    return () => { active = false; controller.abort(); };
  }, [slug, branch, month, days, from, to]);
  return <>
    <div className="mb-4 flex gap-3"><ExportButton filename={slug} rows={error || loading ? [] : rows} />{summary.length > 0 && <ExportButton filename={`${slug}-branch-summary`} rows={summary} />}</div>
    {loading && <Card><CardContent className="pt-5"><p role="status" className="mb-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Loading real records…")}</p><TableSkeleton rows={5} cols={4} /></CardContent></Card>}
    {error && <p role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
    {notes.length > 0 && (
      <div className="mb-4 space-y-1.5 rounded-lg border border-info/20 bg-info/5 px-4 py-3">
        {notes.map((note) => <p key={note} className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />{t(note)}</p>)}
      </div>
    )}
    {summary.length > 0 && <Card className="mb-4"><CardHeader><CardTitle>{t(slug === "aggregator-recon" ? "Month totals" : slug === "inventory-variance" ? "Variance & wastage summary" : slug === "indent-status" ? "Per-branch indent summary" : slug === "warehouse-purchase-status" ? "Per-warehouse purchase summary" : "Per-branch food cost summary")}</CardTitle></CardHeader><CardContent><RowsTable rows={summary} /></CardContent></Card>}
    {!error && !loading && <Card><CardContent className="pt-5">
      {slug === "sales-trend" && <RevenueChart data={rows.map((r) => ({ date: String(r.Date), revenue: Number(r.RevenueTSh) }))} />}
      {slug === "mis-scorecard" && rows.length > 0 && <MisLeaderboardChart data={rows.map((r) => ({ name: `${r.Branch} (${r.PeriodStart} – ${r.PeriodEnd})`, totalScore: Number(r.Score) }))} />}
      {rows.length ? <RowsTable rows={rows} /> : <EmptyState icon={FileSearch} title={t("No real rows in this scope/period. No values have been invented.")} />}
    </CardContent></Card>}
  </>;
}
function RowsTable({ rows }: { rows: Row[] }) {
  const t = useUiCopy();
  const columns = Object.keys(rows[0] ?? {});
  return <Table><TableHeader><TableRow>{columns.map((key) => <TableHead key={key}>{t(key.replace(/([a-z])([A-Z])/g, "$1 $2"))}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.map((row, i) => <TableRow key={i}>{columns.map((key) => <TableCell key={key}>{row[key] === null || row[key] === undefined ? "—" : String(row[key])}</TableCell>)}</TableRow>)}</TableBody></Table>;
}

interface IndentEvent { id: string; status: string; qtyDispatched: string; qtyReceived: string | null; dispatchedAt: string; receivedAt: string | null; dispatchedBy: string; receivedBy: string | null; }
interface IndentLineDetail { lineType: "RAW" | "PREPARED"; material: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyReceived: string; qtyInTransit: string; qtyShort: string; events: IndentEvent[]; }
interface IndentDetailRow { id: string; indentNumber: string; branchName: string; status: string; createdAt: string; lineCount: number; lines: IndentLineDetail[] | null; }
interface IndentBranchSummary { branchId: string; branchName: string; total: number; draft: number; pendingApproval: number; approved: number; rejected: number; fulfilled: number; shortCount: number; inTransitCount: number }
interface IndentStatusData {
  branches: IndentBranchSummary[];
  totals: { total: number; draft: number; pendingApproval: number; approved: number; rejected: number; fulfilled: number; shortCount: number; inTransitCount: number };
  shortageLines: { indentId: string; indentNumber: string; branchName: string; status: string; material: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyReceived: string; qtyShort: string }[];
  indents: IndentDetailRow[];
}
const eatDateTime = (value: string) => new Date(value).toLocaleString("en-TZ", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "short", timeStyle: "short" });

// Dec 2026 (Owner-requested): "Indent pr click karte hi uski puri
// transaction history bhi dikhni chahiye" — a dedicated block (not the
// generic LoadedReport flat-table path) so each indent row can expand in
// place to the full per-material dispatch/receive timeline, reusing the
// exact same visual pattern as the Purchase & GRN page's own fulfillment
// timeline (purchase/page-content.tsx) — same progress bar, same event
// list shape — just surfaced as a dedicated compiled report here.
function IndentStatusReportBlock({ branch, from, to }: { branch: string; from: string; to: string }) {
  const t = useUiCopy();
  const [data, setData] = React.useState<IndentStatusData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    if (branch === "__no_branch__") return;
    const controller = new AbortController();
    let active = true;
    setLoading(true); setError("");
    const params = new URLSearchParams({ ...(branch !== "all" ? { branchId: branch } : {}), from, to });
    requestJson<IndentStatusData>(`/api/reports/indent-status?${params}`, { signal: controller.signal })
      .then((d) => { if (active) { setData(d); setLoading(false); } })
      .catch((e: unknown) => { if (active) { setError(e instanceof Error ? e.message : "Report unavailable"); setLoading(false); } });
    return () => { active = false; controller.abort(); };
  }, [branch, from, to]);

  const summaryRows: Row[] = data ? [
    { Branch: "ALL (compiled)", TotalRaised: data.totals.total, Draft: data.totals.draft, PendingApproval: data.totals.pendingApproval, Approved: data.totals.approved, Rejected: data.totals.rejected, Fulfilled: data.totals.fulfilled, Short: data.totals.shortCount, InTransit: data.totals.inTransitCount },
    ...data.branches.map((b) => ({ Branch: b.branchName, TotalRaised: b.total, Draft: b.draft, PendingApproval: b.pendingApproval, Approved: b.approved, Rejected: b.rejected, Fulfilled: b.fulfilled, Short: b.shortCount, InTransit: b.inTransitCount })),
  ] : [];
  const shortageRows: Row[] = data ? data.shortageLines.map((l) => ({ Indent: `#${l.indentNumber}`, Branch: l.branchName, Status: l.status, Material: l.material, Requested: l.qtyRequested, Dispatched: l.qtyDispatched, Received: l.qtyReceived, Short: `${l.qtyShort} ${l.unit}` })) : [];

  return <>
    <div className="mb-4 flex flex-wrap gap-3">
      {summaryRows.length > 0 && <ExportButton filename="indent-status-summary" rows={summaryRows} />}
      {shortageRows.length > 0 && <ExportButton filename="indent-status-shortages" rows={shortageRows} />}
    </div>
    {loading && <Card><CardContent className="pt-5"><p role="status" className="mb-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Loading real records…")}</p><TableSkeleton rows={5} cols={4} /></CardContent></Card>}
    {error && <p role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
    {!error && !loading && data && <>
      <div className="mb-4 space-y-1.5 rounded-lg border border-info/20 bg-info/5 px-4 py-3">
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />{t("\"Short\" = at least one line was RECEIVED for real but less than what was dispatched (a confirmed, permanent deficit) — different from \"In transit\" (dispatched, branch has not yet confirmed receipt).", "\"Short\" = kam se kam ek line RECEIVED hui par dispatch se kam (pakka deficit) — \"In transit\" se alag (dispatch hua, branch ne abhi receive confirm nahi kiya).")}</p>
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />{t("Click any indent row below to open its full dispatch/receive transaction history — exact quantity, who, and when.", "Neeche kisi bhi indent row par click karke uski puri dispatch/receive transaction history kholein — exact quantity, kaun, aur kab.")}</p>
      </div>
      <Card className="mb-4"><CardHeader><CardTitle>{t("Per-branch indent summary")}</CardTitle></CardHeader><CardContent><RowsTable rows={summaryRows} /></CardContent></Card>
      {shortageRows.length > 0 && <Card className="mb-4"><CardHeader><CardTitle className="text-destructive">{t("Open shortage lines — needs cross-check", "Open shortage lines — cross-check zaroori")}</CardTitle></CardHeader><CardContent><RowsTable rows={shortageRows} /></CardContent></Card>}
      <Card><CardHeader><CardTitle>{t("Indents — click to see full transaction history", "Indents — poori transaction history ke liye click karein")}</CardTitle></CardHeader><CardContent>
        {data.indents.length ? <Table><TableHeader><TableRow><TableHead>{t("Indent")}</TableHead><TableHead>{t("Branch")}</TableHead><TableHead>{t("Status")}</TableHead><TableHead>{t("Lines")}</TableHead><TableHead>{t("Raised")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
          {data.indents.map((ind) => {
            const isOpen = expanded.has(ind.id);
            return <React.Fragment key={ind.id}>
              <TableRow className="cursor-pointer hover:bg-muted/40" onClick={() => setExpanded((prev) => { const next = new Set(prev); if (next.has(ind.id)) next.delete(ind.id); else next.add(ind.id); return next; })}>
                <TableCell className="font-medium">#{ind.indentNumber}</TableCell>
                <TableCell>{ind.branchName}</TableCell>
                <TableCell><Badge variant={ind.status === "REJECTED" ? "destructive" : ind.status === "FULFILLED" ? "success" : ind.status === "PENDING_APPROVAL" ? "warning" : "outline"}>{ind.status.replace(/_/g, " ")}</Badge></TableCell>
                <TableCell>{ind.lineCount}</TableCell>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{eatDateTime(ind.createdAt)}</TableCell>
                <TableCell className="text-xs text-primary">{isOpen ? "▲" : "▼"}</TableCell>
              </TableRow>
              {isOpen && <TableRow><TableCell colSpan={6} className="bg-muted/30">
                {!ind.lines
                  ? <p className="py-2 text-xs text-muted-foreground">{t("No dispatch recorded yet — this indent is still Draft/Pending Approval/Rejected, nothing has been dispatched against it.", "Abhi tak koi dispatch nahi hua — yeh indent abhi Draft/Pending Approval/Rejected hai.")}</p>
                  : !ind.lines.length
                  ? <p className="py-2 text-xs text-muted-foreground">{t("No dispatch recorded yet — Central Warehouse / Base Kitchen has not sent any stock transfer against this indent.", "Abhi tak koi dispatch nahi hua — Central Warehouse / Base Kitchen ne is indent ke liye koi stock transfer nahi bheja.")}</p>
                  : <div className="space-y-3 py-2">
                    {ind.lines.map((line, idx) => {
                      const requested = Number(line.qtyRequested), received = Number(line.qtyReceived), inTransit = Number(line.qtyInTransit), short = Number(line.qtyShort);
                      const pct = requested > 0 ? Math.min(100, Math.round((received / requested) * 100)) : 0;
                      return <div key={idx} className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="w-40 shrink-0 font-medium">{line.material}</span>
                          <div className="h-2 flex-1 max-w-48 rounded bg-muted"><div className={`h-2 rounded ${short > 0 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${pct}%` }} /></div>
                          <span className="text-muted-foreground">{t(`${line.qtyReceived} / ${line.qtyRequested} ${line.unit} received`, `${line.qtyReceived} / ${line.qtyRequested} ${line.unit} mila`)}{inTransit > 0 && ` (${t(`${inTransit.toFixed(3)} ${line.unit} in transit`, `${inTransit.toFixed(3)} ${line.unit} raste me hai`)})`}</span>
                          {short > 0 && <Badge variant="destructive">{short.toFixed(3)} {line.unit} {t("short", "kam")}</Badge>}
                        </div>
                        {line.events.length > 0 && <ul className="ml-0 sm:ml-40 space-y-1.5 border-l pl-3 text-[11px] text-muted-foreground">
                          {line.events.map((ev) => <li key={ev.id} className="flex flex-wrap items-center gap-x-1 gap-y-1">
                            <span>{t(`Dispatched by ${ev.dispatchedBy} on ${eatDateTime(ev.dispatchedAt)} — ${ev.qtyDispatched} ${line.unit}`, `${ev.dispatchedBy} ne ${eatDateTime(ev.dispatchedAt)} ko ${ev.qtyDispatched} ${line.unit} dispatch kiya`)}</span>
                            {ev.status === "RECEIVED" ? <span className="flex flex-wrap items-center gap-1">
                              <span>{"→ "}{t(`Received by ${ev.receivedBy} on ${eatDateTime(ev.receivedAt!)} — ${ev.qtyReceived} ${line.unit}`, `${ev.receivedBy} ne ${eatDateTime(ev.receivedAt!)} ko ${ev.qtyReceived} ${line.unit} receive kiya`)}</span>
                              {Number(ev.qtyReceived) < Number(ev.qtyDispatched) && <Badge variant="destructive">{t("Shortage", "Kam mila")}</Badge>}
                            </span>
                            : ev.status === "CANCELLED" ? <span>{"→ "}{t("Cancelled", "Cancel ho gaya")}</span>
                            : <span>{"→ "}{t("In transit — not yet received at branch", "Raste mein — branch par abhi receive nahi hua")}</span>}
                          </li>)}
                        </ul>}
                      </div>;
                    })}
                  </div>}
              </TableCell></TableRow>}
            </React.Fragment>;
          })}
        </TableBody></Table> : <EmptyState icon={FileSearch} title={t("No indents in this scope/period.", "Is scope/period mein koi indent nahi hai.")} />}
      </CardContent></Card>
    </>}
  </>;
}

interface EodRawRow { rawMaterialId: string; name: string; unit: string; openingQty: string | null; receiptsQty: string; issuedQty: string; wastageQty: string; adjustQty: string; closingQty: string | null; currentQtyOnHand: string; reconciled: boolean; balanceUnavailableReason: string | null; minStockLevel: string; maxStockLevel: string; stockStatus: string; approvedRequisitionOutstandingQty: string; transferInTransitQty: string; externalPoOutstandingQty: string; qualityPendingQty: string; totalInboundQty: string; reorderStatus: string; }
interface EodPreparedRow { menuItemId: string; name: string; unit: string; closingQty: string | null; minStockLevel: string; maxStockLevel: string; status: string; unavailableReason: string | null; }
interface EodSnapshot { branchId: string; reportDate: string; cutoffAt: string; capturedAt: string; inboundCapturedAt: string; rawMaterials: EodRawRow[]; preparedRows: EodPreparedRow[]; preparedLowStockCount: number; preparedHighStockCount: number; preparedUnconfiguredCount: number; preparedUnavailableCount: number; expiredBatchCount: number; expiringSoonBatchCount: number; unknownExpiryBatchCount: number; thresholdHistoryLimitation: string; }
interface EodReportRow { id: string; snapshotJson: EodSnapshot; generatedAt: string; regeneratedAt: string | null; revision: number; generationSource: string; capturedAt: string; }

// GAP-020. Single (branch, reportDate) end-of-day RAW stock report —
// ledger-cutoff reconstruction, Prepared/expiry count-only, latest-wins
// versioning (regenerating overwrites; the superseded snapshot is kept in
// auditLog, not shown here).
function EodStockReportBlock({ branch, reportDate }: { branch: string; reportDate: string }) {
  const t = useUiCopy();
  const [report, setReport] = React.useState<EodReportRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [submittingHo, setSubmittingHo] = React.useState(false);
  const [hoMessage, setHoMessage] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const requestKey = React.useRef<string | null>(null);

  const load = React.useCallback(async () => {
    if (branch === "all" || branch === "__no_branch__") { setReport(null); return; }
    setLoading(true);
    try { const res = await requestJson<{ report: EodReportRow | null }>(`/api/reports/eod-stock?branchId=${encodeURIComponent(branch)}&reportDate=${encodeURIComponent(reportDate)}`); setReport(res.report); }
    finally { setLoading(false); }
  }, [branch, reportDate]);
  React.useEffect(() => { void load().catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load report")); }, [load]);

  async function generate(regenerate: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    try { await requestJson(`/api/reports/eod-stock`, { method: "POST", body: JSON.stringify({ branchId: branch, reportDate, requestKey: requestKey.current, regenerate }) }); await load(); requestKey.current = null; }
    catch (err) { setError(err instanceof Error ? err.message : "Could not generate report."); }
    finally { setBusy(false); }
  }

  async function submitToHo() {
    if (!report || submittingHo) return;
    setSubmittingHo(true); setError(""); setHoMessage("");
    try {
      const result = await requestJson<{ subject: { sourceRevision: number }; replayed: boolean }>(`/api/reports/eod-stock/${encodeURIComponent(report.id)}/submit-ho`, { method: "POST", body: JSON.stringify({ revision: report.revision }) });
      setHoMessage(result.replayed ? t("This exact revision was already submitted to HO.") : t("This exact revision was submitted to HO."));
    } catch (err) { setError(err instanceof Error ? err.message : "Could not confirm HO submission."); }
    finally { setSubmittingHo(false); }
  }

  if (branch === "all" || branch === "__no_branch__") return <EmptyState icon={PackageSearch} title={t("Select one branch to generate its end-of-day report.", "Ek branch chunein EOD report banane ke liye.")} />;

  const snapshot = report?.snapshotJson ?? null;
  const summaryExport: Row = { ReportDate: snapshot?.reportDate ?? null, Revision: report?.revision ?? null, Source: report?.generationSource ?? null, CutoffAtEAT: snapshot?.cutoffAt ?? null, CapturedAtEAT: snapshot?.capturedAt ?? null, InboundCapturedAtEAT: snapshot?.inboundCapturedAt ?? null, PreparedLow: snapshot?.preparedLowStockCount ?? null, PreparedHigh: snapshot?.preparedHighStockCount ?? null, PreparedUnconfigured: snapshot?.preparedUnconfiguredCount ?? null, PreparedUnavailable: snapshot?.preparedUnavailableCount ?? null, ExpiredBatches: snapshot?.expiredBatchCount ?? null, ExpiringSoonBatches: snapshot?.expiringSoonBatchCount ?? null, UnknownExpiryBatches: snapshot?.unknownExpiryBatchCount ?? null };
  const rawExportRows: Row[] = (snapshot?.rawMaterials ?? []).map((r) => ({ ...summaryExport, SummaryOnly: false, Material: r.name, Unit: r.unit, Opening: r.openingQty, Receipts: r.receiptsQty, Issued: r.issuedQty, Wastage: r.wastageQty, Adjust: r.adjustQty, Closing: r.closingQty, CurrentQtyOnHand: r.currentQtyOnHand, Reconciled: r.reconciled, BalanceUnavailableReason: r.balanceUnavailableReason, Min: r.minStockLevel, Max: r.maxStockLevel, StockStatus: r.stockStatus, ApprovedRequisitionOutstanding: r.approvedRequisitionOutstandingQty, TransferInTransit: r.transferInTransitQty, ExternalPoOutstanding: r.externalPoOutstandingQty, QualityPending: r.qualityPendingQty, TotalInbound: r.totalInboundQty, ReorderStatus: r.reorderStatus }));
  const exportRows: Row[] = snapshot ? (rawExportRows.length ? rawExportRows : [{ ...summaryExport, SummaryOnly: true }]) : [];

  return <>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      {!report && <Button type="button" disabled={busy || loading || submittingHo} onClick={() => generate(false)}>{t("Generate report", "Report generate karein")}</Button>}
      {report && <Button type="button" disabled={busy || loading || submittingHo} onClick={() => generate(true)}>{t("Regenerate report", "Report regenerate karein")}</Button>}
      {report && <Button type="button" disabled={submittingHo || busy || loading} variant="outline" onClick={submitToHo}>{submittingHo ? t("Submitting to HO…") : t("Submit this revision to HO")}</Button>}
      {exportRows.length > 0 && <ExportButton filename={`eod-stock-${branch}-${reportDate}-r${report?.revision ?? 1}`} rows={exportRows} />}
      {report && <Badge variant="outline" className="font-mono">r{report.revision} · {report.generationSource} · captured {new Date(report.capturedAt).toLocaleString("en-TZ", { timeZone: "Africa/Dar_es_Salaam" })}</Badge>}
    </div>
    {error && <p role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
    {hoMessage && <p role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">{hoMessage}</p>}
    {loading && <p role="status" className="mb-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Loading report…")}</p>}
    {!loading && !report && !error && <EmptyState icon={FileSearch} title={t("No report generated yet for this branch/date.", "Is branch/date ke liye abhi koi report nahi bani.")} />}
    {snapshot && <>
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Badge variant="secondary">{t("Prepared low-stock:", "Prepared low-stock:")} <strong className={cn("ml-1", snapshot.preparedLowStockCount ? "text-warning" : undefined)}>{snapshot.preparedLowStockCount ?? "—"}</strong></Badge>
        <Badge variant="secondary">{t("Prepared high-stock:", "Prepared high-stock:")} <strong className="ml-1">{snapshot.preparedHighStockCount ?? "—"}</strong></Badge>
        <Badge variant={snapshot.expiredBatchCount ? "destructive" : "secondary"}>{t("Expired batches:", "Expired batches:")} <strong className="ml-1">{snapshot.expiredBatchCount ?? "—"}</strong></Badge>
        <Badge variant={snapshot.expiringSoonBatchCount ? "warning" : "secondary"}>{t("Expiring within 7 days:", "Agle 7 din mein expiry:")} <strong className="ml-1">{snapshot.expiringSoonBatchCount ?? "—"}</strong></Badge>
        <Badge variant={snapshot.unknownExpiryBatchCount ? "warning" : "secondary"}>{t("Unknown expiry (held):", "Expiry maloom nahi (held):")} <strong className="ml-1">{snapshot.unknownExpiryBatchCount ?? "—"}</strong></Badge>
        <Badge variant="secondary">{t("Prepared unconfigured:")} <strong className="ml-1">{snapshot.preparedUnconfiguredCount}</strong></Badge>
        <Badge variant="secondary">{t("Prepared unavailable:")} <strong className="ml-1">{snapshot.preparedUnavailableCount}</strong></Badge>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">Cutoff: {new Date(snapshot.cutoffAt).toLocaleString("en-TZ", { timeZone: "Africa/Dar_es_Salaam" })}. Inbound captured: {new Date(snapshot.inboundCapturedAt).toLocaleString("en-TZ", { timeZone: "Africa/Dar_es_Salaam" })}. {snapshot.thresholdHistoryLimitation}</p>
      {snapshot.rawMaterials.some((r) => !r.reconciled) && <p role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t("Reconciliation required: one or more materials did not tie out — see Reconciled=false rows.", "Reconciliation required: kuch materials tie out nahi hue \u2014 Reconciled=false rows dekhein.")}</p>}
      {snapshot.rawMaterials.length ? <Card><CardContent className="pt-5"><RowsTable rows={exportRows} /></CardContent></Card> : <EmptyState icon={PackageSearch} title={t("No raw-material stock rows for this branch.", "Is branch ke liye koi raw-material stock row nahi hai.")} />}
      <Card className="mt-4"><CardHeader><CardTitle>{t("Prepared stock at cutoff")}</CardTitle></CardHeader><CardContent>{snapshot.preparedRows.length ? <RowsTable rows={snapshot.preparedRows.map((r) => ({ Item: r.name, Unit: r.unit, Closing: r.closingQty, Min: r.minStockLevel, Max: r.maxStockLevel, Status: r.status, UnavailableReason: r.unavailableReason }))} /> : <EmptyState icon={PackageSearch} title="No prepared rows." />}</CardContent></Card>
    </>}
  </>;
}
