"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CentralPurchasePanel } from "../warehouse/central-purchase-panel";
import { ShoppingCart } from "lucide-react";

interface WarehouseRow { id: string; type: "CENTRAL" | "BRANCH" | "BASE_KITCHEN"; name: string; address?: string }
interface MaterialRow { id: string; name: string; unit: string }
type PurchaseWarehouseRow = { id: string; name: string; address?: string; type: "CENTRAL" | "BASE_KITCHEN" };

// Dec 2026 (Owner-requested purchase-flow consolidation): "Central
// Warehouse or Base Kitchen ki purchasing ko bhi sidebar me rakho. Sirf ek
// purchasing rehni chahiye. Purchasing me decide ho sake ki ye item
// Central Warehouse ya Base Kitchen ke liye hai." Before this there were
// TWO separate "Purchase" tabs buried inside Warehouse & Transfers — one
// under the Central Warehouse workspace, one under the Base Kitchen
// workspace, each only ever showing that one type's own warehouses. This
// page is the single replacement: one sidebar entry, one CentralPurchasePanel,
// fed BOTH Central and Base Kitchen warehouses in one combined list — the
// existing warehouse picker inside the panel is how you choose which one
// this particular purchase is for. The old per-type Purchase tabs were
// removed from src/app/warehouse/page-content.tsx so there is exactly one
// purchasing entry point end to end, nothing duplicated.
export default function PurchasingPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "PURCHASE_ORDER");
  const [warehouses, setWarehouses] = React.useState<PurchaseWarehouseRow[]>([]);
  const [materials, setMaterials] = React.useState<MaterialRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [prefillLine, setPrefillLine] = React.useState<{ rawMaterialId: string; qty: string; warehouseId: string } | null>(null);

  React.useEffect(() => {
    if (!allowed) { setLoading(false); return; }
    let active = true;
    (async () => {
      try {
        const [wh, mat] = await Promise.all([
          requestJson<{ warehouses: WarehouseRow[] }>("/api/warehouses"),
          requestJson<{ rawMaterials: MaterialRow[] }>("/api/raw-materials"),
        ]);
        if (!active) return;
        setWarehouses(wh.warehouses.filter((w): w is WarehouseRow & { type: "CENTRAL" | "BASE_KITCHEN" } => w.type === "CENTRAL" || w.type === "BASE_KITCHEN"));
        setMaterials(mat.rawMaterials);
      } catch (err) { if (active) setError(err instanceof Error ? err.message : "Load failed"); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [allowed]);

  return <AppShell activeHref="/purchasing">
    <PageHeader
      title={uiText("Purchasing")}
      description={uiText(
        "One purchasing screen for both Central Warehouse and Base Kitchen — pick the warehouse below to decide which one this purchase is for.",
        "Central Warehouse aur Base Kitchen, dono ke liye ek hi purchasing screen — neeche warehouse chun ke decide karein ye purchase kiske liye hai.",
      )}
    />
    {allowed && <LowStockCard uiText={uiText} onAddToIndent={(rawMaterialId, qty, warehouseId) => setPrefillLine({ rawMaterialId, qty, warehouseId })} />}
    {!allowed ? <EmptyState icon={ShoppingCart} title={uiText("Purchase Order access required.", "Purchase Order access chahiye.")} />
      : loading ? <p role="status">{uiText("Loading…", "Load ho raha hai…")}</p>
      : error ? <p role="alert" className="text-sm text-destructive">{error}</p>
      : <CentralPurchasePanel warehouses={warehouses} materials={materials} warehouseTypeLabel={uiText("Central or Base Kitchen", "Central ya Base Kitchen")} prefillLine={prefillLine} onPrefillConsumed={() => setPrefillLine(null)} />}
    {allowed && <VendorClaimsCard uiText={uiText} isOwner={actor.role === "SUPER_ADMIN"} />}
    {allowed && <BatchTraceCard uiText={uiText} />}
  </AppShell>;
}

interface ClaimRow {
  id: string; poId: string; poNumber: string; vendor: string; materialName: string; unit: string;
  qtyFailed: string; valueTsh: string; reason: string; createdAt: string; resolvedAt: string | null; resolutionNote: string;
  resolutionType: "CREDITED_NEXT_INVOICE" | "WRITTEN_OFF" | "OTHER" | null;
}

// Dec 2026 (Owner-requested improvement: "FAIL/PARTIAL quality → vendor
// refund claim — auto-trigger"). Lists every auto-logged claim so Accounts
// actually sees "vendor owes us for this" instead of it sitting unseen in
// a qtyFailed column. Dec 2026 (Owner-requested gap fix: "Mark resolved"
// had zero financial linkage and could mislead Accounts into thinking
// money was actually recovered") — this is now an honest ACKNOWLEDGEMENT
// that manual follow-up happened, with a required resolutionType record.
const RESOLUTION_TYPE_LABEL: Record<string, string> = { CREDITED_NEXT_INVOICE: "Credited by vendor next invoice", WRITTEN_OFF: "Written off", OTHER: "Other" };
function VendorClaimsCard({ uiText, isOwner }: { uiText: (en: string, hi?: string) => string; isOwner: boolean }) {
  const [rows, setRows] = React.useState<ClaimRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [ackFor, setAckFor] = React.useState<ClaimRow | null>(null);
  const [resolutionType, setResolutionType] = React.useState<"CREDITED_NEXT_INVOICE" | "WRITTEN_OFF" | "OTHER">("CREDITED_NEXT_INVOICE");
  const [resolutionNote, setResolutionNote] = React.useState("");

  const load = React.useCallback(async () => {
    try { const data = await requestJson<{ claims: ClaimRow[] }>("/api/central-purchase/vendor-claims"); setRows(data.claims); } catch { /* best-effort */ } finally { setLoading(false); }
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  function openAck(row: ClaimRow) { setAckFor(row); setResolutionType("CREDITED_NEXT_INVOICE"); setResolutionNote(""); }

  async function submitAck(e: React.FormEvent) {
    e.preventDefault(); if (busy || !ackFor) return;
    if (resolutionType === "OTHER" && !resolutionNote.trim()) return;
    setBusy(true);
    try { await requestJson("/api/central-purchase/vendor-claims", { method: "PATCH", body: JSON.stringify({ claimId: ackFor.id, resolutionType, resolutionNote: resolutionNote.trim() }) }); setAckFor(null); await load(); }
    catch { /* surfaced via row staying unresolved */ }
    finally { setBusy(false); }
  }

  if (loading || !rows.length) return null;
  const open = rows.filter((r) => !r.resolvedAt);
  return <Card className="mb-4">
    <CardHeader><CardTitle>{uiText(`Vendor claims (${open.length} open)`, `Vendor claims (${open.length} khuli)`)}</CardTitle></CardHeader>
    <CardContent>
      <Table><TableHeader><TableRow>
        <TableHead>{uiText("PO #")}</TableHead><TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("Material")}</TableHead>
        <TableHead>{uiText("Qty failed")}</TableHead><TableHead>{uiText("Value (TSh)")}</TableHead><TableHead>{uiText("Reason")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead></TableHead>
      </TableRow></TableHeader><TableBody>
        {rows.map((r) => <TableRow key={r.id}>
          <TableCell>{r.poNumber}</TableCell><TableCell>{r.vendor}</TableCell><TableCell>{r.materialName} ({r.unit})</TableCell>
          <TableCell>{r.qtyFailed}</TableCell><TableCell>{r.valueTsh}</TableCell><TableCell>{r.reason}</TableCell>
          <TableCell>{r.resolvedAt ? `${uiText("Acknowledged")} — ${RESOLUTION_TYPE_LABEL[r.resolutionType ?? ""] ?? r.resolutionType ?? ""}` : uiText("Open")}</TableCell>
          <TableCell>{!r.resolvedAt && isOwner && <Button size="sm" variant="outline" disabled={busy} onClick={() => openAck(r)}>{uiText("Acknowledge (manual follow-up needed)", "Acknowledge (manual follow-up zaroori hai)")}</Button>}</TableCell>
        </TableRow>)}
      </TableBody></Table>
    </CardContent>
    <Dialog open={!!ackFor} onOpenChange={(v) => { if (!busy && !v) setAckFor(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Acknowledge vendor claim")}</DialogTitle><DialogDescription>{uiText("This only records that you've followed up with the vendor — it does NOT post any ledger entry or financial offset yet. Pick what actually happened.", "Ye sirf record karta hai ki aapne vendor se follow-up kiya — abhi koi ledger entry ya financial offset post nahi hota. Jo actually hua wo chunein.")}</DialogDescription></DialogHeader>
      {ackFor && <form onSubmit={submitAck} className="space-y-3">
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Resolution type")}</span>
          <Select required value={resolutionType} onChange={(e) => setResolutionType(e.target.value as typeof resolutionType)}>
            <option value="CREDITED_NEXT_INVOICE">{uiText("Credited by vendor next invoice")}</option>
            <option value="WRITTEN_OFF">{uiText("Written off")}</option>
            <option value="OTHER">{uiText("Other")}</option>
          </Select>
        </label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Note")} {resolutionType === "OTHER" && uiText("(required)")}</span>
          <Input required={resolutionType === "OTHER"} value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} />
        </label>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setAckFor(null)}>{uiText("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? uiText("Saving…") : uiText("Acknowledge")}</Button></DialogFooter>
      </form>}
    </DialogContent></Dialog>
  </Card>;
}

interface LowStockRow {
  warehouseId: string; warehouseName: string; warehouseType: "CENTRAL" | "BASE_KITCHEN";
  rawMaterialId: string; materialName: string; unit: string; qtyOnHand: string; minStockLevel: string; suggestedQty: string;
}

// Dec 2026 (Owner-requested improvement: "Low-stock → auto-suggest Indent —
// jab stock kam ho jaaye, system khud reminder de"). Uses the Min/Max par
// levels Central/Base Kitchen warehouse stock already has — this card just
// turns "below minimum" into an actionable reminder with a one-click "Add
// to Indent" that prefills a line on the panel below (material/qty/
// destination), instead of the Owner having to notice and remember it.
function LowStockCard({ uiText, onAddToIndent }: { uiText: (en: string, hi?: string) => string; onAddToIndent: (rawMaterialId: string, qty: string, warehouseId: string) => void }) {
  const [rows, setRows] = React.useState<LowStockRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    let active = true;
    (async () => { try { const data = await requestJson<{ lowStock: LowStockRow[] }>("/api/central-purchase/low-stock"); if (active) setRows(data.lowStock); } catch { /* best-effort reminder only */ } finally { if (active) setLoading(false); } })();
    return () => { active = false; };
  }, []);
  if (loading || !rows.length) return null;
  return <Card className="mb-4 border-amber-400">
    <CardHeader><CardTitle className="text-amber-700">{uiText(`${rows.length} material(s) below reorder point`, `${rows.length} material reorder level se kam hain`)}</CardTitle></CardHeader>
    <CardContent>
      <Table><TableHeader><TableRow><TableHead>{uiText("Material")}</TableHead><TableHead>{uiText("Location")}</TableHead><TableHead>{uiText("On hand / Min")}</TableHead><TableHead>{uiText("Suggested reorder qty")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
        {rows.map((r) => <TableRow key={`${r.warehouseId}-${r.rawMaterialId}`}>
          <TableCell>{r.materialName} ({r.unit})</TableCell><TableCell>{r.warehouseName}</TableCell>
          <TableCell>{r.qtyOnHand} / {r.minStockLevel}</TableCell><TableCell>{r.suggestedQty}</TableCell>
          <TableCell><Button size="sm" variant="outline" onClick={() => onAddToIndent(r.rawMaterialId, r.suggestedQty, r.warehouseId)}>{uiText("Add to Indent")}</Button></TableCell>
        </TableRow>)}
      </TableBody></Table>
    </CardContent>
  </Card>;
}

interface BatchTraceRow {
  id: string; batchNo: string; materialName: string; unit: string; qtyReceived: string; qtyRemaining: string;
  expiryDate: string | null; expiryStatus: string; receivedAt: string; warehouseName: string | null; branchName: string | null;
  vendor: string | null; poNumber: string | null; grnId: string | null;
}

// Dec 2026 (Owner-requested improvement: "Batch traceability report — ye
// batch kis GRN/vendor se aaya tha"). Simple search-by-batch-number widget;
// the underlying data (sourceType/sourceId on every batch movement) was
// already being captured at receive time, this just surfaces it.
function BatchTraceCard({ uiText }: { uiText: (en: string, hi?: string) => string }) {
  const [query, setQuery] = React.useState("");
  const [rows, setRows] = React.useState<BatchTraceRow[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [searched, setSearched] = React.useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (busy || query.trim().length < 2) return;
    setBusy(true); setError(""); setSearched(true);
    try { const data = await requestJson<{ results: BatchTraceRow[] }>(`/api/central-purchase/batch-trace?batchNo=${encodeURIComponent(query.trim())}`); setRows(data.results); }
    catch (err) { setError(err instanceof Error ? err.message : "Search failed"); setRows([]); }
    finally { setBusy(false); }
  }

  return <Card>
    <CardHeader><CardTitle>{uiText("Batch Traceability", "Batch Traceability")}</CardTitle></CardHeader>
    <CardContent>
      <form onSubmit={search} className="mb-3 flex gap-2">
        <Input placeholder={uiText("Enter part of a batch number…", "Batch number ka hissa daalein…")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" disabled={busy || query.trim().length < 2}>{busy ? uiText("Searching…", "Dhoondh raha hai…") : uiText("Search")}</Button>
      </form>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {searched && !error && <Table><TableHeader><TableRow>
        <TableHead>{uiText("Batch #")}</TableHead><TableHead>{uiText("Material")}</TableHead><TableHead>{uiText("Location")}</TableHead>
        <TableHead>{uiText("Received / remaining")}</TableHead><TableHead>{uiText("Expiry")}</TableHead><TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("PO #")}</TableHead>
      </TableRow></TableHeader><TableBody>
        {rows.map((r) => <TableRow key={r.id}>
          <TableCell>{r.batchNo}</TableCell><TableCell>{r.materialName} ({r.unit})</TableCell>
          <TableCell>{r.warehouseName || r.branchName || "—"}</TableCell>
          <TableCell>{r.qtyReceived} / {r.qtyRemaining}</TableCell>
          <TableCell>{r.expiryDate ?? (r.expiryStatus === "NON_EXPIRING" ? uiText("Non-expiring") : uiText("Unknown"))}</TableCell>
          <TableCell>{r.vendor ?? uiText("Not from a vendor receipt", "Vendor receipt se nahi")}</TableCell>
          <TableCell>{r.poNumber ?? "—"}</TableCell>
        </TableRow>)}
      </TableBody></Table>}
      {searched && !error && !rows.length && <p className="text-sm text-muted-foreground">{uiText("No batch matches that search.", "Is search se koi batch nahi mila.")}</p>}
    </CardContent>
  </Card>;
}
