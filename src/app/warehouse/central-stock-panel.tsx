"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { rawExpiryKey, summarizeRawExpiry, type RawExpiryBatch, type RawExpirySummary } from "@/lib/raw-expiry-summary";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { PackageSearch } from "lucide-react";
interface Balance { rawMaterialId: string; qtyOnHand: string; minStockLevel: string; maxStockLevel: string; }
type BatchRow = RawExpiryBatch;
const DEFAULT_UNITS = ["kg", "g", "ltr", "ml", "pcs", "box", "pack"];
// Dec 2026 (Owner-requested purchase-flow spec: "UOM ... Should be able to
// define this in the masters") — kept local to this file (not a shared
// cross-file hook) since tests/warehouse-expiry-ui.test.cjs deep-renders
// CentralStockPanel (defined in this same file) via its own hand-rolled
// harness, whose require() shim silently returns a useless Proxy for any
// unmocked module path; a self-contained fetch sidesteps that risk.
function useUomUnitsLocal(): string[] {
  const [units, setUnits] = React.useState<string[]>(DEFAULT_UNITS);
  React.useEffect(() => {
    let active = true;
    requestJson<{ units: string[] }>("/api/admin/settings/uom").then(data => { if (active && Array.isArray(data.units) && data.units.length) setUnits(data.units); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return units;
}
// Nov 2026 real-use follow-up (Owner-requested "Add Item"): lets this
// warehouse's own manager (or Owner) onboard a brand-new raw material
// straight into this warehouse's stock-in form, instead of having to
// detour through Menu & BOM or the branch Inventory page first just to
// create the catalog row. Reuses POST /api/warehouses/[id]/stock-in's
// name+unit create-or-reuse path (same convention as POST /api/inventory).
// onMaterialCreated lets the parent page refresh its shared materials list
// so the new item shows up everywhere else (Dispatch dialog, Purchase
// lines, etc.) without a full page reload.
//
// Nov 2026 real-use follow-up #2 (Owner-requested): the balance list used
// to be a flat "Name: qty" line per material with no Min/Max, no expiry
// visibility and no way to fix a par level afterwards — exactly the gap
// the branch Inventory page had already been fixed for. Reused the same
// table shape (Qty on hand / Min-Max / Next expiry / Flags / Edit button)
// here too, backed by the new minStockLevel/maxStockLevel columns on
// warehouse_stock and the same /api/inventory/batches?warehouseId= data
// BatchPanel below already loads.
export function CentralStockPanel({ warehouses, materials, label, onMaterialCreated, onMaterialDeleted, onGoToItemMaster }: { warehouses: { id: string; name: string }[]; materials: { id: string; name: string; unit: string; isActive?: boolean }[]; label?: string; onMaterialCreated?: () => void; onMaterialDeleted?: () => void; onGoToItemMaster?: () => void }) {
  const uiText = useUiCopy(), actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "WAREHOUSE_TRANSFER");
  const [warehouseId, setWarehouseId] = React.useState("");
  const [rawMaterialId, setRawMaterialId] = React.useState("");
  const [qty, setQty] = React.useState("");
  const [batchNo, setBatchNo] = React.useState("");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [nonExpiring, setNonExpiring] = React.useState(false);
  const [evidence, setEvidence] = React.useState("");
  const [note, setNote] = React.useState("");
  const [balances, setBalances] = React.useState<Balance[]>([]);
  const [nextExpiry, setNextExpiry] = React.useState<Record<string, RawExpirySummary>>({});
  const [expiryRead, setExpiryRead] = React.useState({ scope: "", error: "" });
  const [editTarget, setEditTarget] = React.useState<Balance | null>(null);
  const [editMin, setEditMin] = React.useState("0");
  const [editMax, setEditMax] = React.useState("0");
  const [editBusy, setEditBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [refresh, setRefresh] = React.useState(0);
  const [loaded, setLoaded] = React.useState("");
  const scope = JSON.stringify([actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.error, actor.moduleAccess, warehouseId]);
  const live = React.useRef(scope); live.current = scope;
  const current = () => live.current === scope && allowed;
  const url = `/api/warehouses/${encodeURIComponent(warehouseId)}/stock-in`;
  React.useEffect(() => {
    let active = true; setError(""); setBalances([]); setBusy(false); busyRef.current = false;
    if (allowed && warehouseId) void requestJson<{ warehouseStock: Balance[] }>(url).then(data => { if (active && current()) { setBalances(data.warehouseStock); setLoaded(scope); } }).catch(err => { if (active && current()) setError(err.message); });
    return () => { active = false; };
  }, [scope, refresh, allowed, url, warehouseId]);
  React.useEffect(() => {
    let active = true;
    setNextExpiry({}); setExpiryRead({ scope: "", error: "" });
    if (!allowed || !warehouseId) return;
    requestJson<{ batches: BatchRow[] }>(`/api/inventory/batches?warehouseId=${encodeURIComponent(warehouseId)}`).then(data => {
      if (!active || !current()) return;
      setNextExpiry(summarizeRawExpiry(data.batches)); setExpiryRead({ scope, error: "" });
    }).catch(err => {
      if (active && current()) { setNextExpiry({}); setExpiryRead({ scope, error: err instanceof Error ? err.message : "Could not load warehouse expiry." }); }
    });
    return () => { active = false; };
  }, [allowed, warehouseId, scope, refresh]);
  const [csvText, setCsvText] = React.useState("");
  const [csvBusy, setCsvBusy] = React.useState(false);
  const [csvResult, setCsvResult] = React.useState("");
  const [csvError, setCsvError] = React.useState("");
  // Dec 2026 (GAP fix: stock-in was single-row-only, a real daily burden for
  // a big delivery or opening stock). Reuses the EXACT same POST
  // /api/warehouses/[id]/stock-in endpoint as the manual form above, once
  // per CSV row — no new bulk API, no duplicated server logic, same
  // normalized name-match-or-create and HELD-until-verified expiry policy.
  // Columns: name,unit,qty,batchNo,expiryDate (header row required; batchNo
  // and expiryDate may be left blank per row — an unbatched/no-expiry
  // receive is still allowed, same as the manual form).
  async function importCsv() {
    if (!current() || csvBusy || !warehouseId) return;
    const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) { setCsvError(uiText("Paste at least a header row and one data row.")); return; }
    const header = lines[0].split(",").map(h => h.trim().toLowerCase());
    const col = (name: string) => header.indexOf(name);
    const nameCol = col("name"), unitCol = col("unit"), qtyCol = col("qty"), batchCol = col("batchno"), expiryCol = col("expirydate");
    if (nameCol < 0 || qtyCol < 0) { setCsvError(uiText("Header row must include at least: name,qty (unit,batchNo,expiryDate are optional).")); return; }
    const rows = lines.slice(1).map(line => line.split(",").map(v => v.trim()));
    setCsvBusy(true); setCsvError(""); setCsvResult("");
    let ok = 0; const failures: string[] = [];
    for (const row of rows) {
      const name = row[nameCol] ?? "";
      const qtyValue = row[qtyCol] ?? "";
      if (!name || !qtyValue) { failures.push(`${name || "(blank)"}: ${uiText("missing name or qty")}`); continue; }
      const unit = (unitCol >= 0 ? row[unitCol] : "") || "kg";
      const batch = batchCol >= 0 ? row[batchCol] : "";
      const expiry = expiryCol >= 0 ? row[expiryCol] : "";
      try {
        await requestJson(url, { method: "POST", body: JSON.stringify({ name, unit, qty: qtyValue, ...(batch ? { batchNo: batch } : {}), ...(expiry ? { expiryDate: expiry } : {}) }) });
        ok++;
      } catch (err) { failures.push(`${name}: ${err instanceof Error ? err.message : uiText("failed")}`); }
    }
    if (current()) {
      const data = await requestJson<{ warehouseStock: Balance[] }>(url).catch(() => null);
      if (data) { setBalances(data.warehouseStock); setLoaded(scope); setRefresh(n => n + 1); }
      setCsvResult(uiText(`${ok} of ${rows.length} rows received.`) + (failures.length ? ` ${uiText("Failed")}: ${failures.join("; ")}` : ""));
      if (ok) setCsvText("");
    }
    setCsvBusy(false);
  }
  function onCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    file.text().then(text => setCsvText(text)).catch(() => setCsvError(uiText("Could not read that file.")));
    e.target.value = "";
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!current() || busyRef.current || !warehouseId || !qty || !rawMaterialId || (nonExpiring && !evidence.trim())) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      await requestJson(url, { method: "POST", body: JSON.stringify({ rawMaterialId, qty, note, ...(batchNo.trim() ? { batchNo: batchNo.trim() } : {}), ...(nonExpiring ? { nonExpiring: true, evidence: evidence.trim() } : expiryDate ? { expiryDate } : {}) }) });
      if (!current()) return;
      const data = await requestJson<{ warehouseStock: Balance[] }>(url);
      if (current()) { setBalances(data.warehouseStock); setLoaded(scope); setQty(""); setBatchNo(""); setExpiryDate(""); setNonExpiring(false); setEvidence(""); setNote(""); setRefresh(n => n + 1); }
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Stock-in unconfirmed; reload and check stock before retrying."); }
    finally { if (current()) { busyRef.current = false; setBusy(false); } }
  }
  async function saveMinMax(e: React.FormEvent) {
    e.preventDefault(); if (!current() || editBusy || !editTarget) return;
    setEditBusy(true); setError("");
    try {
      await requestJson(url, { method: "PATCH", body: JSON.stringify({ rawMaterialId: editTarget.rawMaterialId, minStockLevel: editMin, maxStockLevel: editMax }) });
      if (!current()) return;
      const data = await requestJson<{ warehouseStock: Balance[] }>(url);
      if (current()) { setBalances(data.warehouseStock); setLoaded(scope); setEditTarget(null); }
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Save failed"); }
    finally { if (current()) setEditBusy(false); }
  }
  React.useEffect(() => {
    // Dec 2026 UI-audit follow-up: almost every real deployment has
    // exactly one Central warehouse / one Base Kitchen, so forcing the
    // manager to open a dropdown and pick it every time added a dead
    // click. Auto-select the only warehouse; still a real dropdown if a
    // second one is ever created.
    if (!warehouseId && warehouses.length === 1) setWarehouseId(warehouses[0].id);
  }, [warehouseId, warehouses]);
  return <section aria-label={label ?? uiText("Central stock-in and balances")} className="my-4 space-y-3">
    <h2>{label ?? uiText("Central stock-in and balances")}</h2>
    <label className="block space-y-1 text-xs font-medium max-w-xs"><span>{uiText("Warehouse")}</span><Select aria-label="Central stock warehouse" value={warehouseId} onChange={e => setWarehouseId(e.target.value)}><option value="">{uiText("Select warehouse")}</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></label>
    {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
    {expiryRead.scope === scope && expiryRead.error && <p role="alert" className="text-destructive">{uiText("Expiry unavailable — reload to check lots.", "Expiry load nahi hui — lots check karne ke liye reload karein.")} {uiText(expiryRead.error)}</p>}
    {warehouseId && allowed && <>
      {loaded === scope && !!balances.length && <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Qty on hand")}</TableHead><TableHead>{uiText("Min / Max")}</TableHead><TableHead>{uiText("Next expiry")}</TableHead><TableHead>{uiText("Flags")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
        {balances.map(row => { const material = materials.find(m => m.id === row.rawMaterialId); const expiry = nextExpiry[rawExpiryKey(row.rawMaterialId)]; return <TableRow key={row.rawMaterialId}>
          <TableCell>{material?.name ?? row.rawMaterialId}</TableCell>
          <TableCell>{row.qtyOnHand} {material?.unit}</TableCell>
          <TableCell>{row.minStockLevel} / {row.maxStockLevel} {material?.unit}</TableCell>
          <TableCell>{expiryRead.scope !== scope ? <span className="text-muted-foreground">{uiText("Loading expiry…", "Expiry load ho rahi hai…")}</span> : expiryRead.error ? <span className="text-destructive">{uiText("Expiry unavailable", "Expiry uplabdh nahi hai")}</span> : !expiry ? <span className="text-muted-foreground">{uiText("No batch yet")}</span> : expiry.expired ? <Badge variant="destructive">{uiText("Expired stock", "Expired stock")}</Badge> : expiry.nonExpiring ? <span>{uiText("Verified non-expiring", "Verified non-expiring")}</span> : expiry.held ? <Badge variant="warning">{uiText("Unknown (HELD)")}</Badge> : expiry.date ? expiry.date.slice(0, 10) : <Badge variant="warning">{uiText("Unknown (HELD)")}</Badge>}</TableCell>
          <TableCell className="flex flex-wrap gap-1">{Number(row.qtyOnHand) < Number(row.minStockLevel) && <Badge variant="destructive">{uiText("Low stock")}</Badge>}{Number(row.maxStockLevel) > 0 && Number(row.qtyOnHand) > Number(row.maxStockLevel) && <Badge variant="warning">{uiText("Overstock")}</Badge>}</TableCell>
          <TableCell><Button size="sm" variant="outline" onClick={() => { setEditTarget(row); setEditMin(row.minStockLevel); setEditMax(row.maxStockLevel); setError(""); }}>{uiText("Edit Min/Max")}</Button></TableCell>
        </TableRow>; })}
      </TableBody></Table>}
      {loaded === scope && !balances.length && <EmptyState icon={PackageSearch} title={uiText("No stock yet in this warehouse.")} />}
      <form onSubmit={save}><fieldset disabled={busy} className="max-w-md space-y-3 rounded-lg border p-4">
        <h3 className="text-sm font-semibold">{uiText("Receive stock (manual item receive)", "Stock receive karein (manual item receive)")}</h3>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Raw material")}</span><Select required aria-label="Central stock material" value={rawMaterialId} onChange={e => setRawMaterialId(e.target.value)}><option value="">{uiText("Select material")}</option>{materials.filter(m => m.isActive !== false).map(m => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select></label>
        {/* Dec 2026 (Owner-requested UI-simplification audit): raw material
            creation used to be possible from 3 different screens (here,
            branch Inventory's own Add-Item dialog, and Item Master). Item
            Master is now the single place to add a brand-new material — this
            form only lets you receive stock against an EXISTING one. */}
        <p className="text-xs text-muted-foreground">{uiText("Item not in the list? Add it once in Item Master, then it shows up here.", "Item list mein nahi hai? Ek baar Item Master mein add karein, phir yahan bhi dikhega.")} {onGoToItemMaster && <button type="button" className="underline" onClick={onGoToItemMaster}>{uiText("Go to Item Master", "Item Master mein jayein")}</button>}</p>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Quantity")}</span><Input required aria-label="Central stock quantity" type="number" min="0.001" step="0.001" value={qty} onChange={e => setQty(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Batch reference")}</span><Input aria-label="Central batch reference" value={batchNo} onChange={e => setBatchNo(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Expiry date")}</span><Input aria-label="Central expiry date" type="date" disabled={nonExpiring} value={expiryDate} onChange={e => setExpiryDate(e.target.value)} /></label>
        <p className="text-xs text-muted-foreground">{uiText("Unknown expiry remains HELD. Consumption / FEFO dispatch is blocked until Owner verification.")}</p>
        {actor.role === "SUPER_ADMIN" && <><label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={nonExpiring} onChange={e => setNonExpiring(e.target.checked)} /> {uiText("Owner verified non-expiring")}</label><label className="block space-y-1 text-xs font-medium"><span>{uiText("Verification evidence")}</span><Input required={nonExpiring} aria-label="Central verification evidence" value={evidence} onChange={e => setEvidence(e.target.value)} /></label></>}
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Stock-in note")}</span><Input maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
        <Button type="submit" disabled={busy}>{uiText("Record central stock-in")}</Button>
      </fieldset></form>
      <div className="max-w-md space-y-2 rounded-lg border p-4">
        <h3 className="text-sm font-semibold">{uiText("Bulk import (CSV) — big delivery or opening stock", "Bulk import (CSV) — badi delivery ya opening stock")}</h3>
        <p className="text-xs text-muted-foreground">{uiText("One row per material. Header row required: name,unit,qty,batchNo,expiryDate — unit/batchNo/expiryDate may be left blank (unit defaults to kg; no batch/expiry stays HELD, same as manual entry).", "Har material ki ek row. Header row zaroori: name,unit,qty,batchNo,expiryDate — unit/batchNo/expiryDate khali chhod sakte ho (unit default kg hoga; batch/expiry na ho to HELD rehta hai, manual entry jaisa hi).")}</p>
        <textarea aria-label={uiText("CSV data")} className="min-h-24 w-full rounded-md border border-input bg-card p-2 font-mono text-xs" placeholder={"name,unit,qty,batchNo,expiryDate\nTomato,kg,50,,\nRice,kg,100,B-2612,2027-01-15"} value={csvText} onChange={e => setCsvText(e.target.value)} disabled={csvBusy} />
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept=".csv,text/csv,text/plain" aria-label={uiText("Choose CSV file")} onChange={onCsvFile} disabled={csvBusy} />
          <Button type="button" disabled={csvBusy || !warehouseId || !csvText.trim()} onClick={() => void importCsv()}>{csvBusy ? uiText("Importing…", "Import ho raha hai…") : uiText("Import CSV", "CSV import karo")}</Button>
        </div>
        {csvError && <p role="alert" className="text-destructive text-xs">{csvError}</p>}
        {csvResult && <p role="status" className="text-xs">{csvResult}</p>}
      </div>
      <Dialog open={!!editTarget} onOpenChange={value => { if (!editBusy && !value) setEditTarget(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit Min/Max")}</DialogTitle><DialogDescription>{uiText(`${materials.find(m => m.id === editTarget?.rawMaterialId)?.name ?? ""} — qty on hand is not editable here; that only changes via a real stock movement.`)}</DialogDescription></DialogHeader>
        <form onSubmit={saveMinMax}><fieldset disabled={editBusy} className="space-y-3">
          {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Minimum stock")}</span><Input required type="number" min="0" step="0.001" value={editMin} onChange={e => setEditMin(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Maximum stock (0 = no upper alert)")}</span><Input required type="number" min="0" step="0.001" value={editMax} onChange={e => setEditMax(e.target.value)} /></label>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setEditTarget(null)}>{uiText("Cancel")}</Button><Button type="submit">{editBusy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
        </fieldset></form>
      </DialogContent></Dialog>
    </>}
  </section>;
}

// Dec 2026 (Owner-requested): "isko item Master ke naam se alag tab pr
// dikhao Inventory me hi" — the Owner-only rename/delete catalog section
// used to be a collapsed <details> buried inside the Inventory tab; moved
// out into its own standalone "Item Master" tab (wired in
// warehouse/page-content.tsx) so it's a first-class destination instead of
// something a Branch Manager would never notice. Same real behavior as
// before — in-place rename (PATCH /api/raw-materials) and FK-guarded
// delete (DELETE /api/raw-materials/[id]) — just surfaced differently.
export function RawMaterialItemMasterPanel({ materials, warehouses, onChanged }: { materials: { id: string; name: string; unit: string; description?: string; brand?: string; category?: string; price?: string | null }[]; warehouses?: { id: string; name: string }[]; onChanged?: () => void }) {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  // Dec 2026 (Owner-requested: "isme Min max or Qty in hand bhi dikho") —
  // this catalog table itself has no per-warehouse quantity (raw_materials
  // is a global name+unit table); Min/Max/Qty on hand live on warehouse_stock,
  // the same data the Inventory tab's balances table already reads via
  // GET /api/warehouses/[id]/stock-in. Reusing that same read here, scoped to
  // whichever Central Warehouse(s) this tab is opened under (normally one).
  const stockWarehouses = warehouses ?? [];
  const [stockWarehouseId, setStockWarehouseId] = React.useState("");
  React.useEffect(() => { if (!stockWarehouseId && stockWarehouses.length === 1) setStockWarehouseId(stockWarehouses[0].id); }, [stockWarehouseId, stockWarehouses]);
  const [stockByMaterial, setStockByMaterial] = React.useState<Record<string, { rawMaterialId: string; qtyOnHand: string; minStockLevel: string; maxStockLevel: string }>>({});
  const [stockError, setStockError] = React.useState("");
  const [stockRefresh, setStockRefresh] = React.useState(0);
  React.useEffect(() => {
    let active = true; setStockByMaterial({}); setStockError("");
    if (!stockWarehouseId) return;
    requestJson<{ warehouseStock: { rawMaterialId: string; qtyOnHand: string; minStockLevel: string; maxStockLevel: string }[] }>(`/api/warehouses/${encodeURIComponent(stockWarehouseId)}/stock-in`)
      .then(data => { if (!active) return; const map: Record<string, { rawMaterialId: string; qtyOnHand: string; minStockLevel: string; maxStockLevel: string }> = {}; for (const row of data.warehouseStock) map[row.rawMaterialId] = row; setStockByMaterial(map); })
      .catch(err => { if (active) setStockError(err instanceof Error ? err.message : uiText("Could not load Qty/Min/Max for this warehouse.", "Is warehouse ke liye Qty/Min/Max load nahi hui.")); });
    return () => { active = false; };
  }, [stockWarehouseId, stockRefresh]);
  // Dec 2026 (Owner-requested: "Item Master me hi Min/Max edit ka option
  // rahna chahiye" — don't make them switch to the Inventory tab). Same
  // PATCH /api/warehouses/[id]/stock-in the Inventory tab's own "Edit
  // Min/Max" dialog already calls; only enabled once a stock warehouse is
  // selected above (Min/Max is per-warehouse, this catalog row is not).
  const [editTarget, setEditTarget] = React.useState<{ rawMaterialId: string; minStockLevel: string; maxStockLevel: string } | null>(null);
  const [editMin, setEditMin] = React.useState("0");
  const [editMax, setEditMax] = React.useState("0");
  const [editBusy, setEditBusy] = React.useState(false);
  const [editError, setEditError] = React.useState("");
  async function saveMinMax(e: React.FormEvent) {
    e.preventDefault(); if (editBusy || !editTarget || !stockWarehouseId) return;
    setEditBusy(true); setEditError("");
    try {
      await requestJson(`/api/warehouses/${encodeURIComponent(stockWarehouseId)}/stock-in`, { method: "PATCH", body: JSON.stringify({ rawMaterialId: editTarget.rawMaterialId, minStockLevel: editMin, maxStockLevel: editMax }) });
      setEditTarget(null); setStockRefresh(n => n + 1);
    } catch (err) { setEditError(err instanceof Error ? err.message : uiText("Save failed")); }
    finally { setEditBusy(false); }
  }
  const [deleteBusyId, setDeleteBusyId] = React.useState("");
  const [deleteError, setDeleteError] = React.useState("");
  async function deleteMaterial(materialId: string, name: string) {
    if (deleteBusyId) return;
    if (!window.confirm(uiText(`Delete "${name}" from the raw material catalog? This only works if it is not used anywhere (recipes, stock, purchases...).`, `"${name}" ko raw material catalog se delete karein? Yeh tabhi hoga jab woh kahin use na ho raha ho (recipe, stock, purchase...).`))) return;
    setDeleteBusyId(materialId); setDeleteError("");
    try {
      await requestJson(`/api/raw-materials/${encodeURIComponent(materialId)}`, { method: "DELETE" });
      onChanged?.();
    } catch (err) { setDeleteError(err instanceof Error ? err.message : uiText("Could not delete — it is probably in use somewhere.")); }
    finally { setDeleteBusyId(""); }
  }
  const [renameTargetId, setRenameTargetId] = React.useState("");
  const [renameValue, setRenameValue] = React.useState("");
  const [renameBusy, setRenameBusy] = React.useState(false);
  const [renameError, setRenameError] = React.useState("");
  async function saveRename(materialId: string) {
    if (renameBusy || !renameValue.trim()) return;
    setRenameBusy(true); setRenameError("");
    try {
      await requestJson("/api/raw-materials", { method: "PATCH", body: JSON.stringify({ id: materialId, name: renameValue.trim() }) });
      setRenameTargetId(""); setRenameValue("");
      onChanged?.();
    } catch (err) { setRenameError(err instanceof Error ? err.message : uiText("Rename failed — the name may already be in use.")); }
    finally { setRenameBusy(false); }
  }
  // Dec 2026 (Owner-requested): "item master me hi new item add krne ka
  // option do" — a pure catalog-create form, right here in Item Master,
  // instead of making the Owner detour through Inventory's "Receive stock"
  // form just to onboard a new raw material name. Reuses the new
  // catalog-only POST /api/raw-materials (no stock quantity involved).
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newUnit, setNewUnit] = React.useState("kg");
  const uomUnits = useUomUnitsLocal();
  const [newDescription, setNewDescription] = React.useState("");
  const [newBrand, setNewBrand] = React.useState("Generic");
  const [newCategory, setNewCategory] = React.useState("");
  const [newPrice, setNewPrice] = React.useState("");
  const [createBusy, setCreateBusy] = React.useState(false);
  const [createError, setCreateError] = React.useState("");
  async function createMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (createBusy || !newName.trim()) return;
    setCreateBusy(true); setCreateError("");
    try {
      await requestJson("/api/raw-materials", { method: "POST", body: JSON.stringify({ name: newName.trim(), unit: newUnit, description: newDescription.trim(), brand: newBrand.trim() || "Generic", category: newCategory.trim(), ...(newPrice.trim() ? { price: newPrice.trim() } : {}) }) });
      setNewName(""); setNewUnit("kg"); setNewDescription(""); setNewBrand("Generic"); setNewCategory(""); setNewPrice(""); setCreateOpen(false);
      onChanged?.();
    } catch (err) { setCreateError(err instanceof Error ? err.message : uiText("Could not add item — the name may already be in use.")); }
    finally { setCreateBusy(false); }
  }
  // Dec 2026 (Owner-requested Item Master addition — purchase-flow spec):
  // Description/Brand/Price are catalog DETAILS, edited separately from
  // the plain Rename action above (which only ever touched the name).
  const [detailTargetId, setDetailTargetId] = React.useState("");
  const [detailDescription, setDetailDescription] = React.useState("");
  const [detailBrand, setDetailBrand] = React.useState("Generic");
  const [detailCategory, setDetailCategory] = React.useState("");
  const [detailPrice, setDetailPrice] = React.useState("");
  const [detailBusy, setDetailBusy] = React.useState(false);
  const [detailError, setDetailError] = React.useState("");
  async function saveDetails(e: React.FormEvent) {
    e.preventDefault(); if (detailBusy || !detailTargetId) return;
    setDetailBusy(true); setDetailError("");
    try {
      await requestJson("/api/raw-materials", { method: "PATCH", body: JSON.stringify({ id: detailTargetId, description: detailDescription.trim(), brand: detailBrand.trim() || "Generic", category: detailCategory.trim(), price: detailPrice.trim() || null }) });
      setDetailTargetId("");
      onChanged?.();
    } catch (err) { setDetailError(err instanceof Error ? err.message : uiText("Save failed")); }
    finally { setDetailBusy(false); }
  }
  return <section className="space-y-3">
    {actor.role !== "SUPER_ADMIN" ? <p role="alert">{uiText("Owner access required.", "Owner access chahiye.")}</p> : <>
    <h2>{uiText("Item Master — Raw materials (Owner)", "Item Master — Raw materials (Owner)")}</h2>
    <p className="text-xs text-muted-foreground">{uiText("Rename only changes the display name (same record everywhere). Delete only works if this material is not referenced anywhere at all — any stock (even zero), recipe, purchase or transfer history blocks it.", "Rename sirf naam badalta hai (har jagah wahi record rehta hai). Delete tabhi hoga jab yeh material kahin bhi reference na ho — koi bhi stock (zero bhi), recipe, purchase ya transfer history isse block kar degi.")}</p>
    {!createOpen
      ? <Button size="sm" onClick={() => { setCreateOpen(true); setCreateError(""); }}>{uiText("+ Add New Item", "+ Naya Item Jodein")}</Button>
      : <form onSubmit={createMaterial}><fieldset disabled={createBusy} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("New item name", "Naye item ka naam")}</span><Input autoFocus required aria-label={uiText("New item name")} value={newName} onChange={e => setNewName(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Unit")}</span><Select aria-label={uiText("New item unit")} value={newUnit} onChange={e => setNewUnit(e.target.value)}>{uomUnits.map(u => <option key={u} value={u}>{u}</option>)}</Select></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Description")}</span><Input aria-label={uiText("New item description")} value={newDescription} onChange={e => setNewDescription(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Brand")}</span><Input aria-label={uiText("New item brand")} value={newBrand} onChange={e => setNewBrand(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Category")}</span><Input aria-label={uiText("New item category")} value={newCategory} onChange={e => setNewCategory(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Price (reference only)", "Price (sirf reference ke liye)")}</span><Input aria-label={uiText("New item price")} type="number" min="0" step="0.01" value={newPrice} onChange={e => setNewPrice(e.target.value)} /></label>
          <Button type="submit" size="sm" disabled={createBusy || !newName.trim()}>{createBusy ? uiText("Adding…", "Jod rahe hain…") : uiText("Add item")}</Button>
          <Button type="button" size="sm" variant="outline" disabled={createBusy} onClick={() => { setCreateOpen(false); setNewName(""); setCreateError(""); }}>{uiText("Cancel")}</Button>
        </fieldset></form>}
    {createError && <p role="alert" className="text-destructive">{uiText(createError)}</p>}
    {deleteError && <p role="alert" className="text-destructive">{uiText(deleteError)}</p>}
    {renameError && <p role="alert" className="text-destructive">{uiText(renameError)}</p>}
    {stockWarehouses.length > 1 && <label className="block space-y-1 text-xs font-medium max-w-xs"><span>{uiText("Show Qty/Min/Max for warehouse")}</span><Select aria-label="Item Master stock warehouse" value={stockWarehouseId} onChange={e => setStockWarehouseId(e.target.value)}><option value="">{uiText("Select warehouse")}</option>{stockWarehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></label>}
    {stockError && <p role="alert" className="text-destructive">{uiText(stockError)}</p>}
    <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Unit")}</TableHead><TableHead>{uiText("Brand")}</TableHead><TableHead>{uiText("Price")}</TableHead><TableHead>{uiText("Qty on hand")}</TableHead><TableHead>{uiText("Min / Max")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
      {materials.map(m => { const stock = stockByMaterial[m.id]; return <TableRow key={m.id}><TableCell>
          {renameTargetId === m.id
            ? <Input autoFocus aria-label={uiText("New name")} value={renameValue} onChange={e => setRenameValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void saveRename(m.id); if (e.key === "Escape") setRenameTargetId(""); }} />
            : m.name}
        </TableCell><TableCell>{m.unit}</TableCell>
        <TableCell>{m.brand || "Generic"}</TableCell>
        <TableCell>{m.price != null && m.price !== "" ? m.price : "—"}</TableCell>
        <TableCell>{!stockWarehouseId ? <span className="text-muted-foreground">{uiText("Select warehouse")}</span> : stock ? `${stock.qtyOnHand} ${m.unit}` : <span className="text-muted-foreground">{uiText("No stock yet")}</span>}</TableCell>
        <TableCell>{!stockWarehouseId ? "—" : stock ? `${stock.minStockLevel} / ${stock.maxStockLevel} ${m.unit}` : "—"}</TableCell>
        <TableCell className="flex flex-wrap gap-1">
          {stockWarehouseId && <Button size="sm" variant="outline" onClick={() => { setEditTarget({ rawMaterialId: m.id, minStockLevel: stock?.minStockLevel ?? "0", maxStockLevel: stock?.maxStockLevel ?? "0" }); setEditMin(stock?.minStockLevel ?? "0"); setEditMax(stock?.maxStockLevel ?? "0"); setEditError(""); }}>{uiText("Edit Min/Max")}</Button>}
          <Button size="sm" variant="outline" onClick={() => { setDetailTargetId(m.id); setDetailDescription(m.description ?? ""); setDetailBrand(m.brand || "Generic"); setDetailCategory(m.category ?? ""); setDetailPrice(m.price ?? ""); setDetailError(""); }}>{uiText("Edit details")}</Button>
          {renameTargetId === m.id
            ? <>
                <Button size="sm" disabled={renameBusy || !renameValue.trim()} onClick={() => saveRename(m.id)}>{renameBusy ? uiText("Saving…") : uiText("Save")}</Button>
                <Button size="sm" variant="outline" disabled={renameBusy} onClick={() => { setRenameTargetId(""); setRenameValue(""); }}>{uiText("Cancel")}</Button>
              </>
            : <>
                <Button size="sm" variant="outline" onClick={() => { setRenameTargetId(m.id); setRenameValue(m.name); setRenameError(""); }}>{uiText("Rename")}</Button>
                <Button size="sm" variant="outline" disabled={deleteBusyId === m.id} onClick={() => deleteMaterial(m.id, m.name)}>{deleteBusyId === m.id ? uiText("Deleting…") : uiText("Delete item")}</Button>
              </>}
        </TableCell>
      </TableRow>; })}
    </TableBody></Table>
    {!materials.length && <EmptyState icon={PackageSearch} title={uiText("No raw materials in the catalog yet.", "Catalog mein abhi koi raw material nahi hai.")} />}
    <Dialog open={!!detailTargetId} onOpenChange={value => { if (!detailBusy && !value) setDetailTargetId(""); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit item details")}</DialogTitle><DialogDescription>{uiText(`${materials.find(x => x.id === detailTargetId)?.name ?? ""} — Price here is a reference only; real purchase price always comes from the vendor rate at the time of buying.`, `${materials.find(x => x.id === detailTargetId)?.name ?? ""} — Price yahan sirf reference ke liye hai; asli kharid price hamesha purchase ke waqt vendor rate se aata hai.`)}</DialogDescription></DialogHeader>
      <form onSubmit={saveDetails}><fieldset disabled={detailBusy} className="space-y-3">
        {detailError && <p role="alert" className="text-destructive">{uiText(detailError)}</p>}
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Description")}</span><Input value={detailDescription} onChange={e => setDetailDescription(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Brand")}</span><Input value={detailBrand} onChange={e => setDetailBrand(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Category")}</span><Input value={detailCategory} onChange={e => setDetailCategory(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Price (reference only)", "Price (sirf reference ke liye)")}</span><Input type="number" min="0" step="0.01" value={detailPrice} onChange={e => setDetailPrice(e.target.value)} /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setDetailTargetId("")}>{uiText("Cancel")}</Button><Button type="submit">{detailBusy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
      </fieldset></form>
    </DialogContent></Dialog>
    <Dialog open={!!editTarget} onOpenChange={value => { if (!editBusy && !value) setEditTarget(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit Min/Max")}</DialogTitle><DialogDescription>{uiText(`${materials.find(x => x.id === editTarget?.rawMaterialId)?.name ?? ""} — qty on hand is not editable here; that only changes via a real stock movement.`)}</DialogDescription></DialogHeader>
      <form onSubmit={saveMinMax}><fieldset disabled={editBusy} className="space-y-3">
        {editError && <p role="alert" className="text-destructive">{uiText(editError)}</p>}
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Minimum stock")}</span><Input required type="number" min="0" step="0.001" value={editMin} onChange={e => setEditMin(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Maximum stock (0 = no upper alert)")}</span><Input required type="number" min="0" step="0.001" value={editMax} onChange={e => setEditMax(e.target.value)} /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setEditTarget(null)}>{uiText("Cancel")}</Button><Button type="submit">{editBusy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
      </fieldset></form>
    </DialogContent></Dialog>
    </>}
  </section>;
}
