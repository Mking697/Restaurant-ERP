"use client";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { useTranslation } from "@/lib/i18n";
import { downloadCsv } from "@/lib/csv-export";
import { Download } from "lucide-react";
import { ActionState, DataTable, Field, LoadState, money, monthEnd, monthNow, Panel, post, query, today, useAction, useResource } from "../workforce/live-ui";
import { BankReconciliationPanel, ProfitLossTrend } from "./tier2-panels";
import LegacyAccountsDemo from "./legacy-demos";
import { createExpenseAttempt } from "@/lib/expense-attempt";
import { formatCurrency } from "@/lib/utils";
import { VendorReturnsPanel } from "@/components/vendor-returns-panel";
import { useToast } from "@/components/toast";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/dashboard/enhanced-cards";
import { Receipt, TrendingUp, Wallet, FileSpreadsheet, RefreshCw, Undo2, Layers, Landmark } from "lucide-react";

type Category = "RENT" | "UTILITIES" | "MARKETING" | "OTHER";
const categories: Category[] = ["RENT", "UTILITIES", "MARKETING", "OTHER"];
type Expense = { id: string; date: string; category: Category; subcategory: string | null; amount: string; description: string; reference: string | null; status: string; paymentMethod?: string; shiftRunId?: string; voidReason?: string | null };
type Expenses = { expenses: Expense[]; totals: Record<Category, string> };
type ProfitLoss = { expenses: Record<Category, string>; laborCost: string; totalOperatingExpenses: string; revenue: string; cogs: null; grossProfit: null; netProfit: string; salesConnected: true; notes: string[] };
export default function AccountsPage() {
  const actor = useCurrentUser(); const selected = useSelectedBranchId();
  const identity = `${actor.id}:${actor.authenticated}:${actor.role}:${actor.branchId}:${actor.moduleAccess.join(",")}:${selected}`;
  return <AppShell activeHref="/accounts"><AccountsScope key={identity} selected={selected} /></AppShell>;
}
function AccountsScope({ selected }: { selected: string }) {
  const { t } = useTranslation(); const actor = useCurrentUser(); const { branches, error } = useBranches();
  const [choice, setChoice] = React.useState(""); const [month, setMonth] = React.useState(monthNow);
  const branchId = actor.role === "SUPER_ADMIN" ? (selected === "all" ? choice : selected) : actor.branchId ?? "";
  const validBranch = !!branchId && branchId !== "__no_branch__";
  const allowed = hasCurrentModule(actor, "ACCOUNTS_EXPENSES");
  const petty = hasCurrentModule(actor, "PETTY_CASH"); const recon = hasCurrentModule(actor, "AGGREGATOR_RECON");
  const pnl = hasCurrentModule(actor, "ACCOUNTS_EXPENSES", "PAYROLL");
  const vat = hasCurrentModule(actor, "OFFICIAL_SALES_REPORTS");
  const refunds = hasCurrentModule(actor, "VENDOR_REFUNDS");
  const ledger = allowed || petty || recon;
  const bankReconciliation = actor.role === "SUPER_ADMIN" || actor.role === "ACCOUNTANT";
  const any = pnl || petty || recon || vat || refunds || bankReconciliation;
  return <><PageHeader title={t("Accounts", "Accounts")} description={t("Saved expenses, finalized payroll costs and expected refund/credit claims (tracked as real Accounts Receivable, not yet money received).", "Saved expenses, final payroll costs aur expected refund/credit claims (real Accounts Receivable ke roop mein track hota hai, paisa abhi receive nahi hua).")} />
    <PendingWorkWidget />
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!any ? <p role="alert">{t("Accounts permission is required.", "Accounts permission chahiye.")}</p> : <>
      {(pnl || bankReconciliation) && <div className="mb-4 grid max-w-xl gap-3 sm:grid-cols-2"><Field label={t("Branch", "Branch")}><Select value={validBranch ? branchId : ""} disabled={actor.role !== "SUPER_ADMIN" || selected !== "all"} onChange={e => setChoice(e.target.value)}><option value="">{t("Select one branch", "Ek branch chuno")}</option>{branches.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</Select></Field><Field label={t("Month", "Mahina")}><Input type="month" required value={month} onChange={e => setMonth(e.target.value)} /></Field></div>}
      <Tabs defaultValue={allowed ? "expenses" : pnl ? "pnl" : bankReconciliation ? "bank-reconciliation" : vat ? "vat" : refunds ? "vendor-refunds" : "demos"}><TabsList className="h-auto flex-wrap justify-start">{refunds && <TabsTrigger value="vendor-refunds">{t("Vendor refunds", "Vendor refunds")}</TabsTrigger>}{allowed && <TabsTrigger value="expenses" className="gap-1.5"><Receipt className="size-4" />{t("Expenses", "Kharche")}</TabsTrigger>}{pnl && <TabsTrigger value="pnl" className="gap-1.5"><TrendingUp className="size-4" />{t("Profit & Loss", "Profit & Loss")}</TabsTrigger>}{vat && <TabsTrigger value="vat" className="gap-1.5"><FileSpreadsheet className="size-4" />{t("VAT Summary", "VAT Summary")}</TabsTrigger>}{ledger && <TabsTrigger value="ledger" className="gap-1.5"><Wallet className="size-4" />{t("Income & Expense", "Income & Expense")}</TabsTrigger>}{(petty || recon) && <TabsTrigger value="demos" className="gap-1.5"><Layers className="size-4" />{t("Other accounts", "Baaki accounts")}</TabsTrigger>}{bankReconciliation && <TabsTrigger value="bank-reconciliation" className="gap-1.5"><Landmark className="size-4" />{t("Bank reconciliation", "Bank reconciliation")}</TabsTrigger>}{pnl && <TabsTrigger value="pnl-trend" className="gap-1.5"><TrendingUp className="size-4" />{t("Six-month trend", "Chhe mahine ka trend")}</TabsTrigger>}</TabsList>
        {bankReconciliation && <TabsContent value="bank-reconciliation">{validBranch ? <BankReconciliationPanel key={branchId} branchId={branchId}/> : <Panel>{t("Select one branch", "Ek branch chuno")}</Panel>}</TabsContent>}
        {pnl && <TabsContent value="pnl-trend">{validBranch && month ? <ProfitLossTrend key={`${branchId}:${month}`} branchId={branchId} month={month}/> : <Panel>{t("Select a branch and month.", "Branch aur mahina chuno.")}</Panel>}</TabsContent>}
        {allowed && <TabsContent value="expenses">{validBranch && month ? <ExpensePanel key={`${branchId}:${month}`} branchId={branchId} month={month} /> : <Panel>{t("Select a branch and month to view or post real expenses.", "Real expenses dekhne ya save karne ke liye branch aur mahina chuno.")}</Panel>}</TabsContent>}{pnl && <TabsContent value="pnl">{validBranch && month ? <ProfitLossPanel key={`${branchId}:${month}`} branchId={branchId} month={month} /> : <Panel>{t("Select a branch and month.", "Branch aur mahina chuno.")}</Panel>}</TabsContent>}
        {refunds && <TabsContent value="vendor-refunds"><VendorReturnsPanel mode="accounts" /></TabsContent>}
        {vat && <TabsContent value="vat"><VatSummaryPanel selectedBranchId={selected} /></TabsContent>}
        {ledger && <TabsContent value="ledger"><IncomeExpensePanel selectedBranchId={selected} /></TabsContent>}
        {(petty || recon) && <TabsContent value="demos"><LegacyAccountsDemo petty={petty} recon={recon} balance={petty || recon} /></TabsContent>}
      </Tabs>
    </>}
  </>;
}
function ExpensePanel({ branchId, month }: { branchId: string; month: string }) {
  const { t } = useTranslation(); const resource = useResource<Expenses>(`/api/accounts/expenses?${query(branchId, {month})}`); const action = useAction();
  const { notify, notifyError, ToastHost } = useToast();
  const blank = () => ({ date: month === monthNow() ? today() : `${month}-01`, category: "OTHER" as Category, subcategory: "", amount: "", description: "", reference: "", paymentMethod: "" as "" | "CASH" | "NON_CASH" });
  const actor = useCurrentUser();
  const [attempt] = React.useState(() => createExpenseAttempt(() => window.sessionStorage, { actorId: actor.id, branchId, month }));
  const [entry, setEntry] = React.useState(blank);
  const [pendingKey, setPendingKey] = React.useState<string | null>(null); const attempted = pendingKey !== null;
  const [storageError, setStorageError] = React.useState(""); const [ready, setReady] = React.useState(false);
  const [voidId, setVoidId] = React.useState(""); const [reason, setReason] = React.useState("");
  function restoreAttempt() {
    try { const pending = attempt.read(); setPendingKey(pending?.idempotencyKey ?? null); if (pending) setEntry(pending); setStorageError(""); setReady(true); }
    catch { setStorageError(t("Expense recovery storage is unavailable or damaged. Posting is blocked; do not clear browser data while an earlier expense may be unresolved.", "Expense recovery storage unavailable ya damaged hai. Posting blocked hai; unresolved expense ho toh browser data clear mat karo.")); setReady(false); }
  }
  React.useEffect(restoreAttempt, [attempt]);
  function change(field: string, value: string) { if (!attempted) setEntry(old => ({...old, [field]:value})); }
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!ready || storageError) return;
    await action.run(async () => {
      try { await attempt.submit(entry, payload => post("/api/accounts/expenses", payload), pendingKey); setEntry(blank()); }
      finally { restoreAttempt(); }
      await resource.reload();
    }, t("Expense saved and reloaded from database.", "Expense save hua aur database se reload hua."));
  }
  async function voidExpense(e: React.FormEvent) {
    e.preventDefault();
    let failure = "";
    const ok = await action.run(async () => {
      try { await post(`/api/accounts/expenses/${encodeURIComponent(voidId)}/void`, {reason}); await resource.reload(); }
      catch (err) { failure = err instanceof Error ? err.message : t("Could not void expense.", "Expense void nahi hua."); throw err; }
    }, t("Expense voided and reloaded.", "Expense void hua aur reload hua."));
    if (ok) { notify(t("Expense voided and reloaded.", "Expense void hua aur reload hua.")); setVoidId(""); setReason(""); }
    else { notifyError(failure || t("Could not void expense.", "Expense void nahi hua.")); }
  }
  return <div className="space-y-4"><ToastHost /><Panel><h2 className="flex items-center gap-2 font-semibold"><Receipt className="size-4 text-muted-foreground" aria-hidden="true" />{t("Post expense", "Kharcha save karo")}</h2><p className="text-sm text-muted-foreground">{t("Posted entries cannot be edited. Void with a reason to exclude an incorrect entry; the original audit record remains.", "Saved entry edit nahi hoti. Galat entry ko reason ke saath void karo; original audit record rahega.")}</p>
    {storageError && <p role="alert" className="text-destructive">{storageError}</p>}
    <form onSubmit={save}><fieldset disabled={action.busy || !ready || !!storageError} className="grid gap-3 sm:grid-cols-2">
      <Field label={t("Date", "Tareekh")}><Input required type="date" min={`${month}-01`} max={monthEnd(month)} value={entry.date} readOnly={attempted} onChange={e => change("date",e.target.value)} /></Field>
      <Field label={t("Category", "Category")}><Select disabled={attempted} value={entry.category} onChange={e => change("category",e.target.value)}>{categories.map(c => <option key={c} value={c}>{categoryLabel(c,t)}</option>)}</Select></Field>
      <Field label={t("Subcategory", "Subcategory")}><Input maxLength={80} placeholder={t("e.g. generator fuel", "e.g. generator fuel")} readOnly={attempted} value={entry.subcategory} onChange={e => change("subcategory",e.target.value)} /><p className="text-xs text-muted-foreground">{t("Optional — a short free-text label, e.g. \"generator fuel\" or \"AC repair\".", "Optional — chhota free-text label, jaise \"generator fuel\" ya \"AC repair\".")}</p></Field>
      <Field label={t("Amount (TSh)", "Amount (TSh)")}><Input type="number" min="0.01" max="999999999.99" step="0.01" required readOnly={attempted} value={entry.amount} onChange={e => change("amount",e.target.value)} /></Field>
      <Field label={t("Description", "Vivaran")}><Input required minLength={3} maxLength={500} readOnly={attempted} value={entry.description} onChange={e => change("description",e.target.value)} /></Field>
      <Field label={t("Reference", "Reference")}><Input required minLength={2} maxLength={120} placeholder={t("e.g. LUKU token no. / invoice no.", "e.g. LUKU token no. / invoice no.")} readOnly={attempted} value={entry.reference} onChange={e => change("reference",e.target.value)} /><p className="text-xs text-muted-foreground">{t("The receipt, invoice or token number so this expense can be traced later.", "Receipt, invoice ya token number jisse ye expense baad mein trace ho sake.")}</p></Field>
      <Field label={t("Payment method", "Payment ka tareeka")}><Select disabled={attempted} value={entry.paymentMethod} onChange={e => change("paymentMethod",e.target.value)}><option value="">{t("Not specified", "Specify nahi kiya")}</option><option value="CASH">{t("Cash from today's shift drawer", "Aaj ki shift ke drawer se cash")}</option><option value="NON_CASH">{t("Bank / Card / Other (not drawer cash)", "Bank / Card / Other (drawer cash nahi)")}</option></Select></Field>
      {entry.paymentMethod === "CASH" && <p className="text-xs text-muted-foreground sm:col-span-2">{t("This amount will reduce the branch's CURRENT open shift's expected cash at close. Requires an active shift.", "Ye amount branch ki ABHI open shift ke expected cash se shift-close par kam ho jayega. Active shift zaroori hai.")}</p>}
      <Button type="submit">{action.busy ? t("Saving…", "Save ho raha hai…") : attempted ? t("Retry same expense", "Wahi expense retry karo") : t("Save expense", "Expense save karo")}</Button>
      {attempted && <p role="status">{t("Outcome unresolved. The exact expense and retry key are retained in this browser tab's session. Check saved records before retrying; do not clear browser data.", "Outcome unresolved hai. Wahi expense aur retry key is browser tab ke session mein retained hain. Retry se pehle saved records check karo; browser data clear mat karo.")}</p>}
    </fieldset></form><ActionState action={action} /></Panel>
    <Panel><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold"><FileSpreadsheet className="size-4 text-muted-foreground" aria-hidden="true" />{t("Saved expenses", "Saved kharche")}</h2><Button variant="outline" disabled={resource.loading || action.busy} onClick={() => void resource.reload().catch(() => {})}><RefreshCw className="size-4" />{t("Reload", "Reload karo")}</Button></div><LoadState {...resource} empty={!resource.data?.expenses.length} />
      {resource.data && <><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{categories.map(c => <div key={c} className="rounded-lg border border-border/70 bg-muted/30 p-3"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{categoryLabel(c,t)}</p><p className="mt-1 font-mono text-lg font-semibold text-foreground">{money(resource.data!.totals[c])}</p></div>)}</div><DataTable headers={[t("Date", "Tareekh"), t("Category", "Category"), t("Description / reference", "Vivaran / reference"), t("Amount", "Amount"), t("Payment", "Payment"), t("Status", "Status"), t("Action", "Action")]}>{resource.data.expenses.map(row => <tr key={row.id}><td>{row.date}</td><td>{categoryLabel(row.category,t)}<p>{row.subcategory}</p></td><td className="min-w-40">{row.description}<p className="text-muted-foreground">{row.reference}</p></td><td className="whitespace-nowrap">{money(row.amount)}</td><td>{row.paymentMethod === "CASH" ? t("Shift drawer cash", "Shift drawer cash") : row.paymentMethod === "NON_CASH" ? t("Bank/Card/Other", "Bank/Card/Other") : t("Not specified", "Specify nahi")}</td><td><Badge variant={row.status === "POSTED" ? "success" : row.status === "VOID" ? "secondary" : "outline"}>{row.status}</Badge>{row.voidReason && <p className="mt-1 text-xs text-muted-foreground">{row.voidReason}</p>}</td><td>{row.status === "POSTED" && <Button variant="outline" disabled={action.busy} onClick={() => {setVoidId(row.id); setReason("");}}>{t("Void", "Void karo")}</Button>}</td></tr>)}</DataTable></>}
      {voidId && <form className="space-y-3 rounded-md border p-3" onSubmit={voidExpense}><fieldset disabled={action.busy} className="space-y-3"><p>{t("Void retains the original audit record and cannot be undone.", "Void mein original audit record rahega; ise undo nahi kar sakte.")}</p><Field label={t("Void reason", "Void ka reason")}><Input required minLength={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></Field><div className="flex gap-2"><Button type="submit" variant="destructive">{t("Confirm void", "Void confirm karo")}</Button><Button type="button" variant="outline" onClick={() => setVoidId("")}>{t("Cancel", "Cancel karo")}</Button></div></fieldset></form>}
    </Panel></div>;
}
function ProfitLossPanel({ branchId, month }: {branchId:string;month:string}) {
  const { t } = useTranslation(); const resource = useResource<ProfitLoss>(`/api/accounts/profit-loss?${query(branchId,{month})}`);
  return <Panel><h2 className="flex items-center gap-2 font-semibold"><TrendingUp className="size-4 text-muted-foreground" aria-hidden="true" />{t("Operating costs · not a complete P&L", "Operating costs · poora P&L nahi")}</h2><p>{t("Revenue is connected from real completed POS sales. COGS and gross profit remain unavailable — current-recipe/rate food cost is an estimate, never substituted as historical posted COGS. Only posted expenses and FINAL payroll snapshots are included; draft payroll is excluded.", "Revenue real completed POS sales se connected hai. COGS aur gross profit available nahi hain — current-recipe/rate food cost ek estimate hai, historical posted COGS ki jagah kabhi nahi use hota. Sirf posted expenses aur FINAL payroll snapshots shamil hain; draft payroll shamil nahi.")}</p><LoadState {...resource} />{resource.data && <><div className="grid gap-3 sm:grid-cols-3"><StatCard label={t("Revenue", "Revenue")} value={formatCurrency(resource.data.revenue)} icon={TrendingUp} accent="primary" hint={t("Real, completed POS sales", "Real, completed POS sales")} /><StatCard label={t("Total operating expenses", "Kul operating kharche")} value={money(resource.data.totalOperatingExpenses)} icon={Receipt} accent="chart-4" /><StatCard label={t("Net profit (before food cost — not final)", "Net profit (food cost se pehle — final nahi)")} value={formatCurrency(resource.data.netProfit)} icon={Wallet} accent="chart-2" hint={t("Excludes raw material/food cost — do not read this as take-home profit.", "Raw material/food cost shamil nahi — ise asli profit na maano.")} /></div><DataTable headers={[t("Line", "Line"),t("Amount", "Amount")]}>{categories.map(c => <tr key={c}><td>{categoryLabel(c,t)}</td><td>{money(resource.data!.expenses[c])}</td></tr>)}<tr><td>{t("Labor · finalized payroll only", "Labor · sirf final payroll")}</td><td>{money(resource.data.laborCost)}</td></tr><tr className="font-semibold"><td>{t("Total operating expenses", "Kul operating kharche")}</td><td>{money(resource.data.totalOperatingExpenses)}</td></tr><tr><td>{t("Revenue (real, completed POS sales)", "Revenue (real, completed POS sales)")}</td><td>{formatCurrency(resource.data.revenue)}</td></tr><tr><td>{t("Cost of goods sold", "Bikri ki lagat")}</td><td>{t("Unavailable — not historical COGS", "Available nahi — historical COGS nahi")}</td></tr><tr><td>{t("Gross profit", "Gross profit")}</td><td>{t("Unavailable (depends on COGS)", "Available nahi (COGS par depend)")}</td></tr><tr className="font-semibold"><td>{t("Net profit — revenue minus operating expenses (before COGS)", "Net profit — revenue minus operating expenses (COGS se pehle)")}</td><td>{formatCurrency(resource.data.netProfit)}</td></tr></DataTable>{resource.data.notes.map((note,i) => <p key={i} className="text-sm text-muted-foreground">{note}</p>)}</>}</Panel>;
}
function categoryLabel(category: Category, t: (en:string, hi?:string) => string) { return ({RENT:t("Rent", "Kiraya"),UTILITIES:t("Utilities", "Bijli / paani"),MARKETING:t("Marketing", "Marketing"),OTHER:t("Other", "Anya")})[category]; }

interface VatRow { productCode: string; ratePercent: string; totalQty: number; taxableValue: string; vatAmount: string; totalValue: string; }
interface SummaryResponse { rows: VatRow[]; grandTaxableValue: string; grandTotalTax: string; grandTotalValue: string; ordersIncluded: number; }
function vatToday() { return new Date().toISOString().slice(0, 10); }
function vatFirstOfMonth() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; }
function VatSummaryPanel({ selectedBranchId }: { selectedBranchId: string }) {
  const { t } = useTranslation();
  const [from, setFrom] = React.useState(vatFirstOfMonth());
  const [to, setTo] = React.useState(vatToday());
  const [data, setData] = React.useState<SummaryResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");

  async function load() {
    setLoading(true); setError(""); setData(null);
    try {
      const url = `/api/vat/vat-summary?from=${from}&to=${to}` + (selectedBranchId !== "all" ? `&branchId=${encodeURIComponent(selectedBranchId)}` : "");
      const result = await requestJson<SummaryResponse>(url);
      setData(result);
    } catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
    finally { setLoading(false); }
  }
  React.useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  function exportCsv() {
    if (!data?.rows.length) return;
    downloadCsv(`vat-summary-${from}-to-${to}.csv`, data.rows.map((r) => ({
      "Product Code": r.productCode, "Rate %": r.ratePercent, "Total Qty": r.totalQty, "Taxable Value": r.taxableValue, VAT: r.vatAmount, "Total Value": r.totalValue,
    })));
  }

  const inputClassVat = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
  return <div className="space-y-4">
    {data && <div className="grid gap-3 sm:grid-cols-3"><StatCard label={t("Taxable value", "Taxable value")} value={formatCurrency(data.grandTaxableValue)} icon={FileSpreadsheet} accent="primary" /><StatCard label={t("VAT", "VAT")} value={formatCurrency(data.grandTotalTax)} icon={Receipt} accent="chart-4" /><StatCard label={t("Total value", "Total value")} value={formatCurrency(data.grandTotalValue)} icon={Wallet} accent="chart-2" /></div>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{t("This shows the VAT (tax) collected on all eligible completed sales in this date range, including Owner-only orders. This is an unfiltered accounting view, not staff-visible sales. OFFICIAL_SALES_REPORTS permission is required. Tanzania has no GSTR-1/HSN filing format — this is a plain taxable value + VAT amount summary by rate.", "Is date range ki sabhi eligible completed sales par collect hua VAT (tax) yahan dikhta hai, Owner-only orders bhi included hain. Yeh unfiltered accounting view hai, staff-visible sales nahi. OFFICIAL_SALES_REPORTS permission chahiye. Tanzania mein GSTR-1/HSN filing format nahi hai — yeh sirf rate ke hisaab se taxable value + VAT amount summary hai.")}</p>
      <Button size="sm" variant="outline" disabled={!data?.rows.length} onClick={exportCsv}><Download className="size-4" /> {t("Export CSV", "Export CSV")}</Button>
    </div>
    <Card><CardHeader className="pb-0"><CardTitle className="flex items-center gap-2 text-foreground"><FileSpreadsheet className="size-4" aria-hidden="true" />{t("Date range", "Date range")}</CardTitle></CardHeader><CardContent className="flex flex-wrap items-end gap-3 pt-4">
      <label className="block space-y-1 text-xs font-medium"><span>{t("From", "From")}</span><input type="date" className={inputClassVat} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="block space-y-1 text-xs font-medium"><span>{t("To", "To")}</span><input type="date" className={inputClassVat} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <Button size="sm" disabled={loading} onClick={load}>{loading ? t("Loading…", "Load ho raha hai…") : t("Generate", "Generate")}</Button>
    </CardContent></Card>

    {error && <p role="alert" className="text-destructive">{t(error)}</p>}

    {data && <>
      <p className="text-sm text-muted-foreground">{t(`${data.ordersIncluded} order(s) included in this summary.`)}</p>
      <Card><CardContent className="pt-5">
        <Table><TableHeader><TableRow><TableHead>{t("Product Code", "Product Code")}</TableHead><TableHead>{t("Rate %", "Rate %")}</TableHead><TableHead>{t("Qty", "Qty")}</TableHead><TableHead>{t("Taxable Value", "Taxable Value")}</TableHead><TableHead>{t("VAT", "VAT")}</TableHead><TableHead>{t("Total Value", "Total Value")}</TableHead></TableRow></TableHeader><TableBody>
          {data.rows.map((r, i) => <TableRow key={i}>
            <TableCell className="font-medium">{r.productCode}</TableCell>
            <TableCell>{r.ratePercent}%</TableCell>
            <TableCell>{r.totalQty}</TableCell>
            <TableCell>{formatCurrency(r.taxableValue)}</TableCell>
            <TableCell>{formatCurrency(r.vatAmount)}</TableCell>
            <TableCell className="font-medium">{formatCurrency(r.totalValue)}</TableCell>
          </TableRow>)}
          {data.rows.length > 0 && <TableRow className="bg-primary/5 font-semibold"><TableCell colSpan={3}>{t("Grand Total", "Grand Total")}</TableCell><TableCell>{formatCurrency(data.grandTaxableValue)}</TableCell><TableCell>{formatCurrency(data.grandTotalTax)}</TableCell><TableCell>{formatCurrency(data.grandTotalValue)}</TableCell></TableRow>}
        </TableBody></Table>
        {!data.rows.length && <EmptyState icon={FileSpreadsheet} title={t("No orders in this date range/scope.", "Is date range/scope mein koi orders nahi hain.")} />}
          </CardContent></Card>
        </>}
        </div>;
        }

        interface LedgerEntry { id: string; entryDate: string; description: string; amount: string; referenceType: string; branchId: string; branchName: string; debitAccountName: string; creditAccountName: string; incomeAmount: string; expenseAmount: string; }
        interface LedgerResponse { entries: LedgerEntry[]; totals: { incomeInr: string; expenseInr: string; netInr: string }; from: string; to: string; }
        function IncomeExpensePanel({ selectedBranchId }: { selectedBranchId: string }) {
        const { t } = useTranslation();
        const [from, setFrom] = React.useState(vatFirstOfMonth());
        const [to, setTo] = React.useState(vatToday());
        const [data, setData] = React.useState<LedgerResponse | null>(null);
        const [loading, setLoading] = React.useState(false);
        const [error, setError] = React.useState("");

        async function load() {
        setLoading(true); setError(""); setData(null);
        try {
          const url = `/api/accounts/ledger-export?from=${from}&to=${to}` + (selectedBranchId !== "all" ? `&branchId=${encodeURIComponent(selectedBranchId)}` : "");
          setData(await requestJson<LedgerResponse>(url));
        } catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
        finally { setLoading(false); }
        }
        React.useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

        function exportCsv() {
        if (!data?.entries.length) return;
        downloadCsv(`income-expense-${from}-to-${to}.csv`, data.entries.map((r) => ({
          Date: r.entryDate.slice(0, 10), Branch: r.branchName, Description: r.description, "Debit Account": r.debitAccountName, "Credit Account": r.creditAccountName,
          Income: r.incomeAmount, Expense: r.expenseAmount, Reference: r.referenceType,
        })));
        }

        const inputClassLedger = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
        return <div className="space-y-4">
        {data && <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-lg border border-success/25 bg-success/5 p-3"><div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">{t("Total income", "Total income")}</p><TrendingUp className="size-4 text-success" aria-hidden="true" /></div><strong className="font-mono text-lg text-success">{formatCurrency(data.totals.incomeInr)}</strong></div><div className="rounded-lg border border-destructive/25 bg-destructive/5 p-3"><div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">{t("Total expense", "Total expense")}</p><Receipt className="size-4 text-destructive" aria-hidden="true" /></div><strong className="font-mono text-lg text-destructive">{formatCurrency(data.totals.expenseInr)}</strong></div><div className="rounded-lg border border-primary/25 bg-primary/5 p-3"><div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">{t("Net", "Net")}</p><Wallet className="size-4 text-primary" aria-hidden="true" /></div><strong className="font-mono text-lg">{formatCurrency(data.totals.netInr)}</strong></div></div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{t("This lists every real income and expense entry in this date range, taken from the General Ledger", "Is date range ki har real income aur expense entry General Ledger se li gayi hai")} <span className="text-xs text-muted-foreground">{t("(the master record of every debit/credit account movement)", "(har debit/credit account movement ka master record)")}</span> {t("— customer sales, branch expenses, payroll, vendor refunds and aggregator settlements. A voided expense nets to zero across its two entries, never still counted.", "— customer sales, branch expenses, payroll, vendor refunds aur aggregator settlements. Voided expense apni dono entries milke zero ho jaati hai, kabhi count nahi hoti.")}</p>
          <Button size="sm" variant="outline" disabled={!data?.entries.length} onClick={exportCsv}><Download className="size-4" /> {t("Export CSV", "Export CSV")}</Button>
        </div>
        <Card><CardHeader className="pb-0"><CardTitle className="flex items-center gap-2 text-foreground"><Wallet className="size-4" aria-hidden="true" />{t("Date range", "Date range")}</CardTitle></CardHeader><CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <label className="block space-y-1 text-xs font-medium"><span>{t("From", "From")}</span><input type="date" className={inputClassLedger} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{t("To", "To")}</span><input type="date" className={inputClassLedger} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <Button size="sm" disabled={loading} onClick={load}>{loading ? t("Loading…", "Load ho raha hai…") : t("Generate", "Generate")}</Button>
        </CardContent></Card>

        {error && <p role="alert" className="text-destructive">{t(error)}</p>}

        {data && <>
          <Card><CardContent className="pt-5">
            <Table><TableHeader><TableRow><TableHead>{t("Date", "Tareekh")}</TableHead><TableHead>{t("Branch", "Branch")}</TableHead><TableHead>{t("Description", "Vivaran")}</TableHead><TableHead>{t("Income", "Income")}</TableHead><TableHead>{t("Expense", "Expense")}</TableHead></TableRow></TableHeader><TableBody>
              {data.entries.map((r) => <TableRow key={r.id}>
                <TableCell>{r.entryDate.slice(0, 10)}</TableCell>
                <TableCell>{r.branchName}</TableCell>
                <TableCell className="min-w-40">{r.description}<p className="text-muted-foreground">{r.debitAccountName} → {r.creditAccountName}</p></TableCell>
                <TableCell className="whitespace-nowrap">{Number(r.incomeAmount) !== 0 ? formatCurrency(r.incomeAmount) : "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{Number(r.expenseAmount) !== 0 ? formatCurrency(r.expenseAmount) : "—"}</TableCell>
              </TableRow>)}
            </TableBody></Table>
            {!data.entries.length && <EmptyState icon={Wallet} title={t("No income or expense entries in this date range/scope.", "Is date range/scope mein koi income ya expense entry nahi hai.")} />}
          </CardContent></Card>
        </>}
        </div>;
        }
