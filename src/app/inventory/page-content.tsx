"use client";
import { useUiCopy } from "@/lib/ui-copy";
import { rawExpiryKey, summarizeRawExpiry, type RawExpiryBatch, type RawExpirySummary } from "@/lib/raw-expiry-summary";
import * as React from "react";
import Link from "next/link";
import { BatchPanel } from "./batch-panel";
import { StockCountPanel } from "./stock-count-panel";
import { ReorderSuggestionsPanel } from "./reorder-suggestions-panel";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { StatCard, DataCard } from "@/components/dashboard/enhanced-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, SortableTableHead } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Package, AlertTriangle, PackagePlus, PackageSearch, Clock, ClipboardCheck, TrendingUp } from "lucide-react";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { useToast } from "@/components/toast";
interface StockRow { id: string; branchId: string; rawMaterialId: string; name: string; unit: string; qtyOnHand: string; minStockLevel: string; maxStockLevel: string; isHighValue: boolean; }
type BatchRow = RawExpiryBatch;
const UNITS = ["kg", "g", "ltr", "ml", "pcs", "box", "pack"];
const blank = { name: "", branchId: "", unit: "kg", qtyOnHand: "0", minStockLevel: "0", maxStockLevel: "0", batchNo: "", expiryDate: "", nonExpiring: false, evidence: "" };
export default function InventoryPage() {
  const uiText = useUiCopy();
  const { notify, ToastHost } = useToast();
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const { branches, error: branchError } = useBranches();
  const allowed = hasCurrentModule(actor, "INVENTORY");
  const [rows, setRows] = React.useState<StockRow[]>([]);
  const [nextExpiry, setNextExpiry] = React.useState<Record<string, RawExpirySummary>>({});
  const [expiryRead, setExpiryRead] = React.useState({ scope: "", error: "" });
  const [loadedScope, setLoadedScope] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState(false);
  const [item, setItem] = React.useState(blank);
  // Dec 2026 (Owner-requested purchase-flow spec: "UOM ... Should be able to
  // define this in the masters") — kept local/self-contained (not the
  // shared src/lib/uom-units.ts hook) since this exact component is
  // deep-rendered by tests/warehouse-expiry-ui.test.cjs's hand-rolled
  // harness, whose require() shim returns a useless Proxy for any
  // unmocked import; falls back to the historical hardcoded UNITS list.
  const [uomUnits, setUomUnits] = React.useState<string[]>(UNITS);
  React.useEffect(() => {
    let active = true;
    requestJson<{ units: string[] }>("/api/admin/settings/uom").then(data => { if (active && Array.isArray(data.units) && data.units.length) setUomUnits(data.units); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [editTarget, setEditTarget] = React.useState<StockRow | null>(null);
  const [editMin, setEditMin] = React.useState("0");
  const [editMax, setEditMax] = React.useState("0");
  const [editBusy, setEditBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const scopeKey = JSON.stringify([actor.id, actor.ready, actor.authenticated, actor.error, actor.role, actor.branchId, actor.moduleAccess, selected]);
  const live = React.useRef(scopeKey); live.current = scopeKey;
  const current = () => live.current === scopeKey;
  const [batchRefresh, setBatchRefresh] = React.useState(0);
  const url = "/api/inventory" + (selected !== "all" ? `?branchId=${encodeURIComponent(selected)}` : "");
  const batchesUrl = "/api/inventory/batches" + (selected !== "all" ? `?branchId=${encodeURIComponent(selected)}` : "");
  // Keep expiry reads scoped independently of balance reads: loading/failure
  // is not an empty lot list, and compiled rows must not mix branch lots.
  React.useEffect(() => {
    let active = true;
    setNextExpiry({}); setExpiryRead({ scope: "", error: "" });
    if (!allowed) return;
    requestJson<{ batches: BatchRow[] }>(batchesUrl).then(data => {
      if (!active || !current()) return;
      setNextExpiry(summarizeRawExpiry(data.batches, true));
      setExpiryRead({ scope: scopeKey, error: "" });
    }).catch(err => {
      if (active && current()) { setNextExpiry({}); setExpiryRead({ scope: scopeKey, error: err instanceof Error ? err.message : "Could not load branch expiry." }); }
    });
    return () => { active = false; };
  }, [allowed, batchesUrl, scopeKey, batchRefresh]);
  React.useEffect(() => {
    setRows([]); setOpen(false);
    if (!allowed) return;
    let active = true; setLoading(true); setError("");
    requestJson<{ inventory: StockRow[] }>(url).then(data => { if (active && current()) { setRows(data.inventory); setLoadedScope(scopeKey); } }).catch(err => { if (active && current()) setError(err.message); }).finally(() => { if (active && current()) setLoading(false); });
    return () => { active = false; };
  }, [allowed, url, scopeKey]);
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!allowed || !current() || busy) return;
    setBusy(true); setError("");
    try {
      await requestJson("/api/inventory", { method: "POST", body: JSON.stringify({ ...item, expiryDate: item.expiryDate || undefined, nonExpiring: item.nonExpiring || undefined, evidence: item.evidence || undefined, branchId: actor.role === "SUPER_ADMIN" ? item.branchId : actor.branchId }) });
      if (!current()) return;
      const data = await requestJson<{ inventory: StockRow[] }>(url);
      if (!current()) return;
      setBatchRefresh(v => v + 1);
      setRows(data.inventory); setLoadedScope(scopeKey); setOpen(false); setItem(blank); notify(uiText("Inventory item saved and reloaded from database.", "Inventory item save aur reload ho gaya."));
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Save failed"); }
    finally { if (current()) setBusy(false); }
  }
  async function saveMinMax(event: React.FormEvent) {
    event.preventDefault(); if (!allowed || !current() || editBusy || !editTarget) return;
    setEditBusy(true); setError("");
    try {
      await requestJson("/api/inventory", { method: "PATCH", body: JSON.stringify({ id: editTarget.id, minStockLevel: editMin, maxStockLevel: editMax }) });
      if (!current()) return;
      const data = await requestJson<{ inventory: StockRow[] }>(url);
      if (!current()) return;
      setRows(data.inventory); setLoadedScope(scopeKey); setEditTarget(null); notify(uiText("Min/Max updated.", "Min/Max update ho gaya."));
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Save failed"); }
    finally { if (current()) setEditBusy(false); }
  }
  const visibleRows = loadedScope === scopeKey && allowed ? rows : [];
  const low = visibleRows.filter(row => Number(row.qtyOnHand) < Number(row.minStockLevel)).length;
  const over = visibleRows.filter(row => Number(row.maxStockLevel) > 0 && Number(row.qtyOnHand) > Number(row.maxStockLevel)).length;
  // Dec 2026: client-side sort only, on the exact rows the server already
  // returned for this branch scope -- never a re-fetch, never a re-order of
  // what the server decided belongs in scope. Implemented inline (plain
  // React.useState/useMemo) rather than via a shared hook import, so this
  // keeps working even where a test harness proxies unmocked module
  // functions generically instead of providing a real implementation.
  const [sortKey, setSortKey] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const sortedRows = (() => {
    if (!sortKey) return visibleRows;
    const copy = [...visibleRows].sort((a, b) => sortKey === "qty" ? Number(a.qtyOnHand) - Number(b.qtyOnHand) : a.name.localeCompare(b.name));
    return sortDir === "asc" ? copy : copy.reverse();
  })();
  function toggleSort(key: string) { setSortDir(d => (sortKey === key ? (d === "asc" ? "desc" : "asc") : "asc")); setSortKey(key); }
  return <AppShell activeHref="/inventory">
    <PageHeader title={uiText("Inventory")} description={uiText(`Persisted branch stock and min/max levels. ${low} low-stock, ${over} overstock alerts. Expiry exceptions and held lots appear below.`, `Saved branch stock aur min/max levels. ${low} low-stock, ${over} overstock alerts. Expiry exceptions aur held lots neeche hain.`)}>
      {allowed && <Button size="sm" onClick={() => { setError(""); setItem({ ...blank, branchId: selected === "all" ? "" : selected }); setOpen(true); }}>{uiText("Add Item")}</Button>}
    </PageHeader>
    <PendingWorkWidget />
    {!allowed ? <p role="alert">{uiText("Inventory permission is required.")}</p> : <>
      {(error || branchError) && <p role="alert" className="mb-4 text-destructive">{uiText(error || branchError)}</p>}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label={uiText("Total items")} value={String(visibleRows.length)} icon={Package} loading={loading} />
        <StatCard label={uiText("Low stock")} value={String(low)} icon={AlertTriangle} accent={low > 0 ? "destructive" : "chart-2"} loading={loading} />
        <StatCard label={uiText("Overstock")} value={String(over)} icon={PackagePlus} accent={over > 0 ? "chart-3" : "chart-2"} loading={loading} />
      </div>
      {/* Dec 2026 (Owner-requested): separated into tabs so "Expiry &
          Batches" and "Stock Count" are not just more scrolling below the
          main stock table -- each is its own clearly labelled destination,
          same split already used on the Warehouse page. */}
      <Tabs defaultValue="stock" className="mt-4">
        <TabsList>
          <TabsTrigger value="stock" className="gap-1.5"><Package className="size-3.5" />{uiText("Stock Levels")}</TabsTrigger>
          <TabsTrigger value="expiry" className="gap-1.5"><Clock className="size-3.5" />{uiText("Expiry & Batches")}</TabsTrigger>
          <TabsTrigger value="count" className="gap-1.5"><ClipboardCheck className="size-3.5" />{uiText("Stock Count")}</TabsTrigger>
          {selected !== "all" && <TabsTrigger value="reorder" className="gap-1.5"><TrendingUp className="size-3.5" />{uiText("Reorder Suggestions")}</TabsTrigger>}
        </TabsList>
        <TabsContent value="stock">
          <DataCard title={uiText("Stock levels")} description={uiText("Persisted branch stock, min/max thresholds and expiry status.")}>{loading ? <TableSkeleton cols={6} /> : <Table><TableHeader><TableRow><SortableTableHead label={uiText("Item")} sortKey="name" active={sortKey === "name"} direction={sortDir} onSort={toggleSort} /><TableHead>{uiText("Branch")}</TableHead><SortableTableHead label={uiText("Qty on hand")} sortKey="qty" active={sortKey === "qty"} direction={sortDir} onSort={toggleSort} /><TableHead>{uiText("Min / Max")}</TableHead><TableHead>{uiText("Next expiry")}</TableHead><TableHead>{uiText("Flags")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
            {sortedRows.map(row => { const expiry = nextExpiry[rawExpiryKey(row.rawMaterialId, row.branchId)]; const lowStock = Number(row.qtyOnHand) < Number(row.minStockLevel); const overStock = Number(row.maxStockLevel) > 0 && Number(row.qtyOnHand) > Number(row.maxStockLevel); return <TableRow key={row.id} className={lowStock ? "border-l-2 border-l-destructive" : overStock ? "border-l-2 border-l-warning" : undefined}><TableCell>{row.name}</TableCell><TableCell>{branches.find(branch => branch.id === row.branchId)?.name ?? uiText("Own branch")}</TableCell><TableCell>{row.qtyOnHand} {row.unit}</TableCell><TableCell>{row.minStockLevel} / {row.maxStockLevel} {row.unit}</TableCell><TableCell>{expiryRead.scope !== scopeKey ? <span className="text-muted-foreground">{uiText("Loading expiry…", "Expiry load ho rahi hai…")}</span> : expiryRead.error ? <span className="text-destructive">{uiText("Expiry unavailable", "Expiry uplabdh nahi hai")}</span> : !expiry ? <span className="text-muted-foreground">{uiText("No batch yet")}</span> : expiry.expired ? <Badge variant="destructive">{uiText("Expired stock", "Expired stock")}</Badge> : expiry.nonExpiring ? <span>{uiText("Verified non-expiring", "Verified non-expiring")}</span> : expiry.held ? <Badge variant="warning">{uiText("Unknown (HELD)", "Unknown (HELD)")}</Badge> : expiry.date ? expiry.date.slice(0, 10) : <Badge variant="warning">{uiText("Unknown (HELD)", "Unknown (HELD)")}</Badge>}</TableCell><TableCell className="flex flex-wrap gap-1">{lowStock && <Badge variant="destructive">{uiText("Low stock")}</Badge>}{overStock && <Badge variant="warning">{uiText("Overstock")}</Badge>}{row.isHighValue && <Badge variant="outline">{uiText("High value")}</Badge>}</TableCell><TableCell><Button size="sm" variant="outline" onClick={() => { setEditTarget(row); setEditMin(row.minStockLevel); setEditMax(row.maxStockLevel); setError(""); }}>{uiText("Edit Min/Max")}</Button></TableCell></TableRow>; })}
          </TableBody></Table>}{!loading && !error && !visibleRows.length && <EmptyState icon={PackageSearch} title={uiText("No inventory in this scope.")} description={uiText("Add an item or switch branch to see stock here.")} />}</DataCard>
        </TabsContent>
        <TabsContent value="expiry"><BatchPanel branchId={selected} refreshToken={batchRefresh} /></TabsContent>
        <TabsContent value="count"><StockCountPanel branchId={selected} refreshToken={batchRefresh} /></TabsContent>
        {selected !== "all" && <TabsContent value="reorder"><ReorderSuggestionsPanel key={selected} branchId={selected} /></TabsContent>}
      </Tabs>
      <Dialog open={open && current() && loadedScope === scopeKey} onOpenChange={value => { if (!busy) setOpen(value); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Add Inventory Item")}</DialogTitle><DialogDescription>{uiText("Creates stock for one branch. Existing catalog names reuse the same material and unit; this does not create a purchase indent.")}</DialogDescription></DialogHeader>
        <form onSubmit={save}><fieldset disabled={busy} className="space-y-3">
          {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
          <Field label={uiText("Item name")}><Input required value={item.name} onChange={event => setItem({ ...item, name: event.target.value })} /></Field>
          <p className="text-xs text-muted-foreground">{uiText("Type the exact existing name to reuse that item's catalog entry, or a new name to create one. For a one-time clean add (no opening stock needed yet), use", "Existing item reuse karne ke liye uska exact naam type karein, ya naya naam likh ke naya item bana lein. Bina opening stock ke sirf naya item add karna ho to use karein:")} <Link href="/warehouse" className="underline">{uiText("Warehouse > Item Master", "Warehouse > Item Master")}</Link>.</p>
          <Field label={uiText("Branch")}><Select required disabled={actor.role !== "SUPER_ADMIN"} value={actor.role === "SUPER_ADMIN" ? item.branchId : actor.branchId ?? ""} onChange={event => setItem({ ...item, branchId: event.target.value })}><option value="">{uiText("Select branch (required)")}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}</Select></Field>
          <Field label={uiText("Unit")}><Select value={item.unit} onChange={event => setItem({ ...item, unit: event.target.value })}>{uomUnits.map(unit => <option key={unit}>{unit}</option>)}</Select></Field>
          {([ ["qtyOnHand", "Opening quantity"], ["minStockLevel", "Minimum stock"], ["maxStockLevel", "Maximum stock (0 = no upper alert)"] ] as const).map(([key, label]) => <Field key={key} label={uiText(label)}><Input required type="number" min="0" step="0.001" value={item[key]} onChange={event => setItem({ ...item, [key]: event.target.value })} /></Field>)}
          <Field label={uiText("Batch reference (supplier label)")}><Input aria-label="Opening batch reference" value={item.batchNo} onChange={e => setItem({ ...item, batchNo: e.target.value })} /></Field>
          <Field label={uiText("Expiry date")}><Input type="date" disabled={item.nonExpiring} aria-label="Opening expiry date" value={item.expiryDate} onChange={e => setItem({ ...item, expiryDate: e.target.value })} /></Field>
          <p className="text-xs">{uiText("No expiry: opening stock remains HELD until Owner verification; never infinite shelf life.")}</p>
          {actor.role === "SUPER_ADMIN" && <><label><input type="checkbox" checked={item.nonExpiring} onChange={e => setItem({ ...item, nonExpiring: e.target.checked })} /> {uiText("Owner verified non-expiring")}</label><Field label={uiText("Verification evidence")}><Input required={item.nonExpiring} value={item.evidence} onChange={e => setItem({ ...item, evidence: e.target.value })} /></Field></>}
          <div className="flex gap-2"><Button type="submit" disabled={actor.role === "SUPER_ADMIN" && !item.branchId}>{busy ? uiText("Saving…") : uiText("Add Item")}</Button><Button type="button" variant="outline" onClick={() => setOpen(false)}>{uiText("Cancel")}</Button></div>
        </fieldset></form>
      </DialogContent></Dialog>
      <Dialog open={!!editTarget} onOpenChange={value => { if (!editBusy && !value) setEditTarget(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit Min/Max")}</DialogTitle><DialogDescription>{uiText(`${editTarget?.name ?? ""} — qty on hand is not editable here; that only changes via a real stock movement.`)}</DialogDescription></DialogHeader>
        <form onSubmit={saveMinMax}><fieldset disabled={editBusy} className="space-y-3">
          {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
          <Field label={uiText("Minimum stock")}><Input required type="number" min="0" step="0.001" value={editMin} onChange={e => setEditMin(e.target.value)} /></Field>
          <Field label={uiText("Maximum stock (0 = no upper alert)")}><Input required type="number" min="0" step="0.001" value={editMax} onChange={e => setEditMax(e.target.value)} /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setEditTarget(null)}>{uiText("Cancel")}</Button><Button type="submit">{editBusy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
        </fieldset></form>
      </DialogContent></Dialog>
    </>}
    <ToastHost />
  </AppShell>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block space-y-1 text-xs font-medium"><span>{label}</span>{children}</label>; }
