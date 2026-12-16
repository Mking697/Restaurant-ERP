"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast";
import { Users, History } from "lucide-react";

interface Vendor {
  id: string; name: string; phoneE164: string; status: "DRAFT" | "APPROVED" | "SUSPENDED"; scope: "CENTRAL" | "STORE";
  email?: string; tin?: string; contactPerson?: string; address?: string; vrn?: string; currency?: "TZS" | "USD" | "EUR"; paymentTerms?: string; bankDetails?: string;
}
interface RawMaterialOption { id: string; name: string; unit: string }
interface VendorRateHistoryRow { id: string; rate: string; isActive: boolean; lockedAt: string; lockedByUserId: string }
const BLANK_EDIT = { name: "", phoneE164: "", email: "", tin: "", contactPerson: "", address: "", vrn: "" as string, currency: "TZS" as "TZS" | "USD" | "EUR", paymentTerms: "", bankDetails: "" };

// Dec 2026 (Owner-requested): a standalone Vendor Master page reachable
// straight from the sidebar — before this, vendors could only be added/
// edited buried inside Warehouse & Transfers > Central Warehouse > Purchase.
// This lists EVERY vendor (both CENTRAL and STORE scope, no filter) and
// lets an Owner (or any Central/Base-Kitchen warehouse manager, same gate
// the API already enforces) edit every single field, including
// name/phone/TIN which used to be fixed after creation — "sab kuchh"
// (everything) editable, per the Owner's explicit ask.
export default function PageContent() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "PURCHASE_ORDER");
  const isOwner = actor.role === "SUPER_ADMIN";
  const { confirm, ConfirmHost } = useConfirm();
  const { notify, notifyError, ToastHost } = useToast();

  const [vendors, setVendors] = React.useState<Vendor[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const [addOpen, setAddOpen] = React.useState(false);
  const [addForm, setAddForm] = React.useState(BLANK_EDIT);

  const [editId, setEditId] = React.useState("");
  const [editForm, setEditForm] = React.useState(BLANK_EDIT);

  // Dec 2026 (Owner-requested trust/accountability fix): per-vendor
  // read-only Rate History — see src/lib/server/vendor-rates.ts.
  const [rateHistoryVendor, setRateHistoryVendor] = React.useState<Vendor | null>(null);
  const [materials, setMaterials] = React.useState<RawMaterialOption[]>([]);
  // Dec 2026 (Owner-requested UI-simplification audit): filter the material
  // picker to only materials this vendor has actually had a rate locked
  // for — GET /api/vendors/[id]/rated-materials, read-only, best-effort
  // (falls back to showing every material if the lookup fails so the
  // dialog never silently becomes unusable).
  const [ratedMaterialIds, setRatedMaterialIds] = React.useState<string[] | null>(null);
  const [rateHistoryMaterialId, setRateHistoryMaterialId] = React.useState("");
  const [rateHistory, setRateHistory] = React.useState<VendorRateHistoryRow[]>([]);
  const [rateHistoryLoading, setRateHistoryLoading] = React.useState(false);
  const [rateHistoryError, setRateHistoryError] = React.useState("");

  React.useEffect(() => {
    if (!rateHistoryVendor || materials.length) return;
    requestJson<{ rawMaterials: RawMaterialOption[] }>("/api/raw-materials").then((data) => setMaterials(data.rawMaterials)).catch(() => { /* best-effort */ });
  }, [rateHistoryVendor, materials.length]);

  const loadRateHistory = React.useCallback(async (vendorId: string, rawMaterialId: string) => {
    if (!rawMaterialId) { setRateHistory([]); return; }
    setRateHistoryLoading(true); setRateHistoryError("");
    try {
      const data = await requestJson<{ history: VendorRateHistoryRow[] }>(`/api/vendors/${vendorId}/rate-history?rawMaterialId=${encodeURIComponent(rawMaterialId)}`);
      setRateHistory(data.history);
    } catch (err) { setRateHistoryError(err instanceof Error ? err.message : "Failed to load rate history"); setRateHistory([]); }
    finally { setRateHistoryLoading(false); }
  }, []);

  function openRateHistory(v: Vendor) {
    setRateHistoryVendor(v);
    setRateHistoryMaterialId("");
    setRateHistory([]);
    setRateHistoryError("");
    setRatedMaterialIds(null);
    requestJson<{ rawMaterialIds: string[] }>(`/api/vendors/${v.id}/rated-materials`).then((data) => setRatedMaterialIds(data.rawMaterialIds)).catch(() => setRatedMaterialIds(null));
  }

  const load = React.useCallback(async () => {
    setLoading(true); setError("");
    try { const data = await requestJson<{ vendors: Vendor[] }>("/api/purchase/vendors"); setVendors(data.vendors); }
    catch (err) { setError(err instanceof Error ? err.message : "Failed to load vendors"); }
    finally { setLoading(false); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

  async function createVendor(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !addForm.name.trim() || !addForm.phoneE164.trim()) return;
    setBusy(true); setError("");
    try {
      await requestJson("/api/purchase/vendors", { method: "POST", body: JSON.stringify({ ...addForm, name: addForm.name.trim(), phoneE164: addForm.phoneE164.trim(), scope: "CENTRAL" }) });
      notify(isOwner ? uiText("Vendor added — approve it below before using it.", "Vendor add ho gaya — use karne se pehle neeche approve karein.") : uiText("Vendor added as DRAFT — ask the Owner to approve it.", "Vendor DRAFT me add hua — Owner se approve karwayein."));
      setAddForm(BLANK_EDIT); setAddOpen(false);
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Add vendor failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  function openEdit(v: Vendor) {
    setEditId(v.id);
    setEditForm({ name: v.name, phoneE164: v.phoneE164, email: v.email ?? "", tin: v.tin ?? "", contactPerson: v.contactPerson ?? "", address: v.address ?? "", vrn: v.vrn ?? "", currency: v.currency ?? "TZS", paymentTerms: v.paymentTerms ?? "", bankDetails: v.bankDetails ?? "" });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !editId || !editForm.name.trim() || !editForm.phoneE164.trim()) return;
    setBusy(true); setError("");
    try {
      await requestJson("/api/purchase/vendors", { method: "PATCH", body: JSON.stringify({ id: editId, ...editForm, name: editForm.name.trim(), phoneE164: editForm.phoneE164.trim() }) });
      notify(uiText("Vendor details saved.", "Vendor details save ho gaye."));
      setEditId("");
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Save failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function approveVendor(id: string) {
    if (busy) return; setBusy(true); setError("");
    try { await requestJson(`/api/purchase/vendors/${id}/approve`, { method: "POST", body: JSON.stringify({}) }); notify(uiText("Vendor approved.")); await load(); }
    catch (err) { const msg = err instanceof Error ? err.message : "Approve failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function deleteVendor(v: Vendor) {
    const ok = await confirm({ title: uiText(`Delete vendor "${v.name}"?`), description: uiText("Only possible if this vendor has no purchase/invoice/payment history anywhere.", "Ye sirf tab possible hai jab is vendor ki kahin bhi koi purchase/invoice/payment history na ho."), confirmLabel: uiText("Delete"), destructive: true });
    if (!ok) return;
    if (busy) return; setBusy(true); setError("");
    try { await requestJson(`/api/purchase/vendors/${v.id}`, { method: "DELETE" }); notify(uiText("Vendor deleted.")); await load(); }
    catch (err) { const msg = err instanceof Error ? err.message : "Delete failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  if (!allowed) return <AppShell activeHref="/vendor-master"><EmptyState icon={Users} title={uiText("You don't have access to Vendor Master.", "Aapke paas Vendor Master ki access nahi hai.")} /></AppShell>;

  return <AppShell activeHref="/vendor-master"><div className="space-y-4">
    <ConfirmHost /><ToastHost />
    <PageHeader title={uiText("Vendor Master")} description={uiText("Every vendor (Central + Store), fully editable.", "Har vendor (Central + Store), poori tarah editable.")} />
    {error && <p className="text-sm text-destructive">{error}</p>}

    <VendorScorecardCard uiText={uiText} />

    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{uiText("All Vendors")}</CardTitle>
        <Button size="sm" onClick={() => setAddOpen(true)}>{uiText("+ Add Vendor")}</Button>
      </CardHeader>
      <CardContent>
        {loading ? <TableSkeleton /> : <Table><TableHeader><TableRow>
          <TableHead>{uiText("Name")}</TableHead><TableHead>{uiText("Phone")}</TableHead><TableHead>{uiText("Scope")}</TableHead>
          <TableHead>{uiText("Currency")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead></TableHead>
        </TableRow></TableHeader><TableBody>
          {vendors.map((v) => <TableRow key={v.id}>
            <TableCell>{v.name}</TableCell><TableCell>{v.phoneE164}</TableCell><TableCell>{v.scope}</TableCell>
            <TableCell>{v.currency ?? "TZS"}</TableCell>
            <TableCell><Badge variant={v.status === "APPROVED" ? "success" : v.status === "SUSPENDED" ? "destructive" : "warning"}>{v.status}</Badge></TableCell>
            <TableCell className="flex flex-wrap gap-1">
              {v.status === "DRAFT" && isOwner && <Button size="sm" disabled={busy} onClick={() => approveVendor(v.id)}>{uiText("Approve")}</Button>}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => openEdit(v)}>{uiText("Edit")}</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => openRateHistory(v)}><History className="h-3.5 w-3.5" />{uiText("Rate history")}</Button>
              {isOwner && <Button size="sm" variant="outline" disabled={busy} onClick={() => deleteVendor(v)}>{uiText("Delete")}</Button>}
            </TableCell>
          </TableRow>)}
        </TableBody></Table>}
        {!loading && !vendors.length && <EmptyState icon={Users} title={uiText("No vendors yet — add one above.", "Abhi koi vendor nahi — upar ek add karein.")} />}
      </CardContent>
    </Card>

    <Dialog open={addOpen} onOpenChange={(v) => { if (!busy && !v) setAddOpen(false); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Add Vendor")}</DialogTitle></DialogHeader>
      <form onSubmit={createVendor} className="space-y-2">
        <VendorFields form={addForm} setForm={setAddForm} uiText={uiText} collapseOptional />
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setAddOpen(false)}>{uiText("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? uiText("Saving…") : uiText("Add Vendor")}</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>

    <Dialog open={!!editId} onOpenChange={(v) => { if (!busy && !v) setEditId(""); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit Vendor")}</DialogTitle><DialogDescription>{uiText("Every field here is editable, including name/phone/TIN.", "Yahan har field editable hai, name/phone/TIN bhi.")}</DialogDescription></DialogHeader>
      <form onSubmit={saveEdit} className="space-y-2">
        <VendorFields form={editForm} setForm={setEditForm} uiText={uiText} />
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setEditId("")}>{uiText("Cancel")}</Button><Button type="submit" disabled={busy}>{busy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>

    <Dialog open={!!rateHistoryVendor} onOpenChange={(v) => { if (!v) setRateHistoryVendor(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText(`Rate history — ${rateHistoryVendor?.name ?? ""}`)}</DialogTitle><DialogDescription>{uiText("Append-only: every rate ever locked for a material from this vendor. The current rate is the latest, active row; earlier rows are kept for the trend, never overwritten.", "Append-only: is vendor se jo bhi rate kabhi lock hua, sab yahan hai. Current rate hamesha sabse naya/active row hai; purane rows kabhi overwrite nahi hote.")}</DialogDescription></DialogHeader>
      <div className="space-y-3">
        <label className="block space-y-1 text-xs font-medium">
          <span>{uiText("Raw material")}</span>
          <Select value={rateHistoryMaterialId} onChange={(e) => { setRateHistoryMaterialId(e.target.value); if (rateHistoryVendor) loadRateHistory(rateHistoryVendor.id, e.target.value); }}>
            <option value="">{uiText("Select a material…")}</option>
            {(ratedMaterialIds !== null ? materials.filter((m) => ratedMaterialIds.includes(m.id)) : materials).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
          </Select>
        </label>
        {ratedMaterialIds !== null && !ratedMaterialIds.length && <p className="text-xs text-muted-foreground">{uiText("This vendor has no rate history yet — nothing to show.", "Is vendor ki abhi koi rate history nahi — dikhane ko kuch nahi hai.")}</p>}
        {rateHistoryError && <p className="text-sm text-destructive">{rateHistoryError}</p>}
        {rateHistoryLoading && <p className="text-xs text-muted-foreground">{uiText("Loading…")}</p>}
        {!rateHistoryLoading && rateHistoryMaterialId && !rateHistory.length && !rateHistoryError && <p className="text-xs text-muted-foreground">{uiText("No rate has ever been locked for this vendor/material yet.", "Is vendor/material ke liye abhi tak koi rate lock nahi hua.")}</p>}
        {!!rateHistory.length && <Table><TableHeader><TableRow>
          <TableHead>{uiText("Rate")}</TableHead><TableHead>{uiText("Locked at")}</TableHead><TableHead>{uiText("Current")}</TableHead>
        </TableRow></TableHeader><TableBody>
          {rateHistory.map((row, i) => {
            const prev = rateHistory[i - 1];
            const increased = i > 0 && Number(row.rate) > Number(prev.rate);
            return <TableRow key={row.id}>
              <TableCell className={increased ? "font-medium text-amber-600" : undefined}>{row.rate}{increased && <span className="ml-1 text-xs">{uiText("▲ increased")}</span>}</TableCell>
              <TableCell>{new Date(row.lockedAt).toLocaleString()}</TableCell>
              <TableCell>{row.isActive ? <Badge variant="success">{uiText("Current")}</Badge> : ""}</TableCell>
            </TableRow>;
          })}
        </TableBody></Table>}
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={() => setRateHistoryVendor(null)}>{uiText("Close")}</Button></DialogFooter>
    </DialogContent></Dialog>
  </div></AppShell>;
}

// Dec 2026 (Owner-requested UI-simplification audit): the Add Vendor form's
// optional fields (email, TIN, VRN, address, payment terms, bank details)
// used to all render open by default even though server-side validation
// only ever required name+phone — collapse them behind a "More details
// (optional)" expander by default on Add; Edit Vendor keeps everything
// visible since it's reviewing/fixing an existing full record.
function VendorFields({ form, setForm, uiText, collapseOptional }: { form: typeof BLANK_EDIT; setForm: React.Dispatch<React.SetStateAction<typeof BLANK_EDIT>>; uiText: (en: string, hi?: string) => string; collapseOptional?: boolean }) {
  const set = (patch: Partial<typeof BLANK_EDIT>) => setForm((prev) => ({ ...prev, ...patch }));
  const optionalFields = <div className="grid grid-cols-2 gap-2">
    <label className="block space-y-1 text-xs font-medium"><span>{uiText("Email")}</span><Input value={form.email} onChange={(e) => set({ email: e.target.value })} /></label>
    <label className="block space-y-1 text-xs font-medium"><span>{uiText("TIN")}</span><Input value={form.tin} onChange={(e) => set({ tin: e.target.value })} /></label>
    <label className="block space-y-1 text-xs font-medium"><span>{uiText("Contact person")}</span><Input value={form.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} /></label>
    <label className="block space-y-1 text-xs font-medium"><span>{uiText("VRN")}</span><Input value={form.vrn} onChange={(e) => set({ vrn: e.target.value })} /></label>
    <label className="col-span-2 block space-y-1 text-xs font-medium"><span>{uiText("Address")}</span><Input value={form.address} onChange={(e) => set({ address: e.target.value })} /></label>
    <label className="block space-y-1 text-xs font-medium"><span>{uiText("Payment terms")}</span><Input value={form.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} /></label>
    <label className="col-span-2 block space-y-1 text-xs font-medium"><span>{uiText("Bank details")}</span><Input value={form.bankDetails} onChange={(e) => set({ bankDetails: e.target.value })} /></label>
  </div>;
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2">
      <label className="block space-y-1 text-xs font-medium"><span>{uiText("Vendor name")}</span><Input required value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label className="block space-y-1 text-xs font-medium"><span>{uiText("Phone (e.g. +255XXXXXXXXX)")}</span><Input required value={form.phoneE164} onChange={(e) => set({ phoneE164: e.target.value })} /></label>
      <label className="block space-y-1 text-xs font-medium"><span>{uiText("Currency")}</span>
        <Select value={form.currency} onChange={(e) => set({ currency: e.target.value as "TZS" | "USD" | "EUR" })}>
          <option value="TZS">TZS</option><option value="USD">USD</option><option value="EUR">EUR</option>
        </Select>
      </label>
    </div>
    {collapseOptional
      ? <details className="rounded-md border p-2"><summary className="cursor-pointer text-xs font-medium">{uiText("More details (optional)", "Aur details (optional)")}</summary><div className="mt-2">{optionalFields}</div></details>
      : optionalFields}
  </div>;
}

interface ScorecardRow { vendorId: string; vendorName: string; totalPos: number; receivedPos: number; qualityPassRate: string; avgReceiveDays: string; openClaims: number }

// Dec 2026 (Owner-requested improvement: "Vendor performance scorecard —
// kaun sa vendor time pe deliver karta hai, kiska quality-pass rate accha
// hai"). Read-only aggregation card; lives here (not Purchasing) because
// it is fundamentally a per-vendor report, same home as the vendor list.
function VendorScorecardCard({ uiText }: { uiText: (en: string, hi?: string) => string }) {
  const [rows, setRows] = React.useState<ScorecardRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    let active = true;
    (async () => { try { const data = await requestJson<{ scorecard: ScorecardRow[] }>("/api/central-purchase/vendor-scorecard"); if (active) setRows(data.scorecard); } catch { /* best-effort report only */ } finally { if (active) setLoading(false); } })();
    return () => { active = false; };
  }, []);
  if (loading || !rows.length) return null;
  return <Card>
    <CardHeader><CardTitle>{uiText("Vendor Performance", "Vendor Performance")}</CardTitle></CardHeader>
    <CardContent>
      <Table><TableHeader><TableRow>
        <TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("POs (received)")}</TableHead>
        <TableHead>{uiText("Quality pass rate")}</TableHead><TableHead>{uiText("Avg. days to receive")}</TableHead><TableHead>{uiText("Open claims")}</TableHead>
      </TableRow></TableHeader><TableBody>
        {rows.map((r) => <TableRow key={r.vendorId}>
          <TableCell>{r.vendorName}</TableCell><TableCell>{r.totalPos} ({r.receivedPos})</TableCell>
          <TableCell>{r.qualityPassRate}</TableCell><TableCell>{r.avgReceiveDays}</TableCell>
          <TableCell>{r.openClaims > 0 ? <Badge variant="destructive">{r.openClaims}</Badge> : "0"}</TableCell>
        </TableRow>)}
      </TableBody></Table>
    </CardContent>
  </Card>;
}
