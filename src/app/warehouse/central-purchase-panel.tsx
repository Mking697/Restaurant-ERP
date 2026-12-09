"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StepIndicator } from "@/components/step-indicator";
import { useConfirm } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast";
import { Users, FileText, PackagePlus, PackageCheck, ShieldCheck } from "lucide-react";

const PIPELINE_STEPS = [
  { label: "Request" }, { label: "Approval" }, { label: "PO" }, { label: "Bill" },
  { label: "Receive" }, { label: "Quality" }, { label: "Invoice" }, { label: "Payment" },
];

interface Vendor { id: string; name: string; phoneE164: string; status: "DRAFT" | "APPROVED" | "SUSPENDED"; scope: "CENTRAL" | "STORE"; contactPerson?: string; address?: string; vrn?: string; currency?: "TZS" | "USD" | "EUR"; paymentTerms?: string; bankDetails?: string; email?: string; tin?: string }
interface Material { id: string; name: string; unit: string }
interface LineInput { rawMaterialId: string; qty: string; rate: string }
interface RequestRow { id: string; warehouseId: string; requestedBy: string; vendor: string; vendorId: string; linesJson: LineInput[]; valueTsh: string; status: string; createdAt: string }
interface PoRow { id: string; poNumber: string; vendorId: string; vendor: string; status: string; billUploadedAt: string | null; materialReceivedAt: string | null; lines: { rawMaterialId: string; qty: string; rate: string }[] }
interface GrnLine { id: string; rawMaterialId: string; name: string; unit: string; qtyOrdered: string; qtyReceived: string; qtyFailed: string }
interface GrnRow { id: string; poId: string; qualityResult: string; receivedBy: string; lines: GrnLine[] }

// GAP: Central Warehouse Purchase Pipeline (Owner-requested, Nov 2026).
// Mirrors the branch Purchase tab's 3-step Buy -> Bill -> Receive flow plus
// an Owner value-threshold request gate, invoice + 3-way match and payment —
// see src/lib/server/central-purchase.ts for the full design note and its
// deliberate v1 simplifications vs the branch pipeline.
export function CentralPurchasePanel({ warehouses, materials, warehouseTypeLabel }: { warehouses: { id: string; name: string }[]; materials: Material[]; warehouseTypeLabel?: string }) {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "PURCHASE_ORDER");
  const isOwner = actor.role === "SUPER_ADMIN";
  const canPay = hasCurrentModule(actor, "ACCOUNTS_EXPENSES");

  const { confirm, ConfirmHost } = useConfirm();
  const { notify, notifyError, ToastHost } = useToast();

  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? "");
  const [vendors, setVendors] = React.useState<Vendor[]>([]);
  const [requests, setRequests] = React.useState<RequestRow[]>([]);
  const [orders, setOrders] = React.useState<PoRow[]>([]);
  const [grns, setGrns] = React.useState<GrnRow[]>([]);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);

  const [vendorId, setVendorId] = React.useState("");
  const [lines, setLines] = React.useState<LineInput[]>([{ rawMaterialId: "", qty: "", rate: "" }]);

  // Dec 2026 UI-audit follow-up: vendor onboarding had NO frontend at all
  // after the Branch's old vendor-management UI was retired — the backend
  // (POST /api/purchase/vendors, restricted to Central/Base Kitchen/Owner)
  // was reachable only via a raw API call. A new vendor still starts as
  // DRAFT and needs a separate Owner approval before it's usable for
  // purchasing (see assertCentralVendorEligible) — both actions live here.
  const [vendorFormOpen, setVendorFormOpen] = React.useState(false);
  const [newVendorName, setNewVendorName] = React.useState("");
  const [newVendorPhone, setNewVendorPhone] = React.useState("");
  const [newVendorContact, setNewVendorContact] = React.useState("");
  const [newVendorAddress, setNewVendorAddress] = React.useState("");
  const [newVendorVrn, setNewVendorVrn] = React.useState("");
  const [newVendorCurrency, setNewVendorCurrency] = React.useState<"TZS" | "USD" | "EUR">("TZS");
  const [newVendorPaymentTerms, setNewVendorPaymentTerms] = React.useState("");
  const [newVendorBankDetails, setNewVendorBankDetails] = React.useState("");
  const [vendorBusy, setVendorBusy] = React.useState(false);
  const [approveBusyId, setApproveBusyId] = React.useState("");
  // Dec 2026 (Owner-requested Vendor Master addition — purchase-flow spec):
  // edit an EXISTING vendor's profile details (contact/address/VRN/
  // currency/payment terms/bank details) via PATCH /api/purchase/vendors/[id].
  const [editVendorId, setEditVendorId] = React.useState("");
  const [editVendorContact, setEditVendorContact] = React.useState("");
  const [editVendorAddress, setEditVendorAddress] = React.useState("");
  const [editVendorVrn, setEditVendorVrn] = React.useState("");
  const [editVendorCurrency, setEditVendorCurrency] = React.useState<"TZS" | "USD" | "EUR">("TZS");
  const [editVendorPaymentTerms, setEditVendorPaymentTerms] = React.useState("");
  const [editVendorBankDetails, setEditVendorBankDetails] = React.useState("");
  const [editVendorBusy, setEditVendorBusy] = React.useState(false);

  React.useEffect(() => { if (!warehouseId && warehouses[0]) setWarehouseId(warehouses[0].id); }, [warehouses, warehouseId]);

  const load = React.useCallback(async () => {
    if (!allowed || !warehouseId) return;
    setLoading(true);
    try {
      const [v, r, o, g] = await Promise.all([
        requestJson<{ vendors: Vendor[] }>("/api/purchase/vendors?scope=CENTRAL"),
        requestJson<{ centralPurchaseRequests: RequestRow[] }>(`/api/central-purchase/requests?warehouseId=${encodeURIComponent(warehouseId)}`),
        requestJson<{ centralPurchaseOrders: PoRow[] }>(`/api/central-purchase/orders?warehouseId=${encodeURIComponent(warehouseId)}`),
        requestJson<{ centralGrns: GrnRow[] }>(`/api/central-purchase/grns?warehouseId=${encodeURIComponent(warehouseId)}`),
      ]);
      setVendors(v.vendors); setRequests(r.centralPurchaseRequests); setOrders(o.centralPurchaseOrders); setGrns(g.centralGrns);
    } catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
    finally { setLoading(false); }
  }, [allowed, warehouseId]);

  React.useEffect(() => { setError(""); void load(); }, [load]);

  const materialLabel = (id: string) => { const m = materials.find((x) => x.id === id); return m ? `${m.name} (${m.unit})` : id; };
  const addLine = () => setLines((prev) => [...prev, { rawMaterialId: "", qty: "", rate: "" }]);
  const updateLine = (i: number, patch: Partial<LineInput>) => setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const removeLine = (i: number) => setLines((prev) => prev.filter((_, idx) => idx !== i));

  async function createVendor(e: React.FormEvent) {
    e.preventDefault(); if (vendorBusy || !newVendorName.trim() || !newVendorPhone.trim()) return;
    setVendorBusy(true); setError("");
    try {
      await requestJson("/api/purchase/vendors", { method: "POST", body: JSON.stringify({ name: newVendorName.trim(), phoneE164: newVendorPhone.trim(), scope: "CENTRAL", contactPerson: newVendorContact.trim(), address: newVendorAddress.trim(), vrn: newVendorVrn.trim(), currency: newVendorCurrency, paymentTerms: newVendorPaymentTerms.trim(), bankDetails: newVendorBankDetails.trim() }) });
      notify(isOwner ? uiText("Vendor added — approve it below before using it.", "Vendor add ho gaya — use karne se pehle neeche approve karein.") : uiText("Vendor added as DRAFT — ask the Owner to approve it before using it.", "Vendor DRAFT me add hua — use karne se pehle Owner se approve karwayein."));
      setNewVendorName(""); setNewVendorPhone(""); setNewVendorContact(""); setNewVendorAddress(""); setNewVendorVrn(""); setNewVendorCurrency("TZS"); setNewVendorPaymentTerms(""); setNewVendorBankDetails(""); setVendorFormOpen(false);
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Could not add vendor"; setError(msg); notifyError(msg); }
    finally { setVendorBusy(false); }
  }

  async function saveVendorDetails(e: React.FormEvent) {
    e.preventDefault(); if (editVendorBusy || !editVendorId) return;
    setEditVendorBusy(true); setError("");
    try {
      await requestJson("/api/purchase/vendors", { method: "PATCH", body: JSON.stringify({ id: editVendorId, contactPerson: editVendorContact.trim(), address: editVendorAddress.trim(), vrn: editVendorVrn.trim(), currency: editVendorCurrency, paymentTerms: editVendorPaymentTerms.trim(), bankDetails: editVendorBankDetails.trim() }) });
      notify(uiText("Vendor details saved.", "Vendor details save ho gaye."));
      setEditVendorId("");
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Could not save vendor details"; setError(msg); notifyError(msg); }
    finally { setEditVendorBusy(false); }
  }

  async function approveVendor(id: string) {
    if (approveBusyId) return;
    setApproveBusyId(id); setError("");
    try {
      await requestJson(`/api/purchase/vendors/${id}/approve`, { method: "POST", body: JSON.stringify({}) });
      notify(uiText("Vendor approved — usable for purchasing now.", "Vendor approve ho gaya — ab purchasing ke liye use ho sakta hai."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Could not approve vendor"; setError(msg); notifyError(msg); }
    finally { setApproveBusyId(""); }
  }

  async function submitRequest(e: React.FormEvent) {
    e.preventDefault(); if (busy || !warehouseId || !vendorId) return;
    const cleanLines = lines.filter((l) => l.rawMaterialId && l.qty && l.rate);
    if (!cleanLines.length) { setError(uiText("Add at least one line")); return; }
    setBusy(true); setError("");
    try {
      const result = await requestJson<{ gated: boolean }>("/api/central-purchase/requests", { method: "POST", body: JSON.stringify({ warehouseId, vendorId, lines: cleanLines }) });
      notify(uiText(result.gated ? "Request sent for Owner approval." : "Request auto-approved (below threshold) — you can now create the Purchase Order."));
      setLines([{ rawMaterialId: "", qty: "", rate: "" }]); setVendorId("");
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Request failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function decideRequest(id: string, action: "approve" | "reject") {
    if (busy) return;
    if (action === "reject") {
      const ok = await confirm({ title: uiText("Reject this Central Purchase request?"), description: uiText("This cannot be undone — the requester will need to submit a fresh request."), confirmLabel: uiText("Reject"), destructive: true });
      if (!ok) return;
    }
    setBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/requests/${id}/${action}`, { method: "POST" });
      notify(action === "approve" ? uiText("Request approved.") : uiText("Request rejected."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Action failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function createOrderFromRequest(req: RequestRow) {
    if (busy) return; setBusy(true); setError("");
    try {
      await requestJson("/api/central-purchase/orders", { method: "POST", body: JSON.stringify({ warehouseId: req.warehouseId, vendorId: req.vendorId, requestId: req.id, lines: req.linesJson }) });
      notify(uiText("Purchase Order created."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Create PO failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function receivePo(id: string) {
    if (busy) return; setBusy(true); setError("");
    try { await requestJson(`/api/central-purchase/orders/${id}/receive`, { method: "POST" }); notify(uiText("Material receive recorded.")); await load(); }
    catch (err) { const msg = err instanceof Error ? err.message : "Receive failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function recordQuality(grnId: string, result: "PASS" | "FAIL" | "PARTIAL") {
    if (busy) return; setBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/grns/${grnId}/quality`, { method: "POST", body: JSON.stringify({ result, note: result === "PASS" ? "" : "Reported by receiver", failedLines: [] }) });
      notify(result === "PASS" ? uiText("Quality passed — stock credited.") : uiText("Quality result recorded."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Quality decision failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function approvePayment(poId: string) {
    if (busy) return; setBusy(true); setError("");
    try { await requestJson(`/api/central-purchase/orders/${poId}/three-way/approve`, { method: "POST" }); notify(uiText("Payment approved.")); await load(); }
    catch (err) { const msg = err instanceof Error ? err.message : "Approve failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  async function markPaid(poId: string, paymentMethod: string) {
    if (busy) return; setBusy(true); setError("");
    try { await requestJson(`/api/central-purchase/orders/${poId}/three-way/paid`, { method: "POST", body: JSON.stringify({ paymentMethod }) }); notify(uiText("Marked paid.")); await load(); }
    catch (err) { const msg = err instanceof Error ? err.message : "Mark paid failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  const STATUS_VARIANT: Record<string, "warning" | "success" | "destructive" | "outline" | "default"> = {
    PENDING_APPROVAL: "warning", APPROVED: "success", REJECTED: "destructive", CONSUMED: "outline",
    CREATED: "default", RECEIVED: "success", CLOSED: "outline", PASS: "success", FAIL: "destructive", PARTIAL: "warning",
  };

  if (!allowed) return <p role="alert">{uiText("Purchase Order permission is required for Central Purchase.")}</p>;
  if (!warehouses.length) return <p>{uiText(`Create a ${warehouseTypeLabel ?? "Central"} warehouse first.`)}</p>;

  const approvedUnconsumed = requests.filter((r) => r.status === "APPROVED");
  const pendingApproval = requests.filter((r) => r.status === "PENDING_APPROVAL");
  const openGrns = grns.filter((g) => g.qualityResult === "PENDING");

  return <section className="space-y-6">
    <ConfirmHost />
    <ToastHost />
    <StepIndicator steps={PIPELINE_STEPS} currentIndex={-1} />
    <label className="block max-w-sm space-y-1 text-xs font-medium"><span>{warehouseTypeLabel ?? uiText("Central warehouse")}</span>
      <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
    </label>
    {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Users className="size-4 text-muted-foreground" />{uiText("0. Vendors")}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <Table><TableHeader><TableRow><TableHead>{uiText("Name")}</TableHead><TableHead>{uiText("Phone")}</TableHead><TableHead>{uiText("Currency")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
          {vendors.map((v) => <TableRow key={v.id}>
            <TableCell>{v.name}</TableCell><TableCell>{v.phoneE164}</TableCell>
            <TableCell>{v.currency ?? "TZS"}</TableCell>
            <TableCell><Badge variant={v.status === "APPROVED" ? "success" : v.status === "SUSPENDED" ? "destructive" : "warning"}>{v.status}</Badge></TableCell>
            <TableCell className="flex flex-wrap gap-1">
              {v.status === "DRAFT" && isOwner && <Button size="sm" disabled={!!approveBusyId} onClick={() => approveVendor(v.id)}>{approveBusyId === v.id ? uiText("Approving…") : uiText("Approve")}</Button>}
              <Button size="sm" variant="outline" onClick={() => { setEditVendorId(v.id); setEditVendorContact(v.contactPerson ?? ""); setEditVendorAddress(v.address ?? ""); setEditVendorVrn(v.vrn ?? ""); setEditVendorCurrency(v.currency ?? "TZS"); setEditVendorPaymentTerms(v.paymentTerms ?? ""); setEditVendorBankDetails(v.bankDetails ?? ""); }}>{uiText("Edit details")}</Button>
            </TableCell>
          </TableRow>)}
        </TableBody></Table>
        {!vendors.length && <EmptyState icon={Users} title={uiText("No vendors yet — add one below.", "Abhi koi vendor nahi — neeche ek add karein.")} />}
        {vendorFormOpen ? <form onSubmit={createVendor}><fieldset disabled={vendorBusy} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Vendor name")}</span><Input required value={newVendorName} onChange={(e) => setNewVendorName(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Phone (e.g. +255XXXXXXXXX)")}</span><Input required value={newVendorPhone} onChange={(e) => setNewVendorPhone(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Contact person")}</span><Input value={newVendorContact} onChange={(e) => setNewVendorContact(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Address")}</span><Input value={newVendorAddress} onChange={(e) => setNewVendorAddress(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("VRN number")}</span><Input value={newVendorVrn} onChange={(e) => setNewVendorVrn(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Currency")}</span><Select value={newVendorCurrency} onChange={(e) => setNewVendorCurrency(e.target.value as "TZS" | "USD" | "EUR")}><option value="TZS">TZS</option><option value="USD">USD</option><option value="EUR">EUR</option></Select></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Payment terms")}</span><Input value={newVendorPaymentTerms} onChange={(e) => setNewVendorPaymentTerms(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Bank details")}</span><Input value={newVendorBankDetails} onChange={(e) => setNewVendorBankDetails(e.target.value)} /></label>
          <Button type="submit" disabled={vendorBusy}>{vendorBusy ? uiText("Adding…") : uiText("Add Vendor")}</Button>
          <Button type="button" variant="outline" onClick={() => setVendorFormOpen(false)}>{uiText("Cancel")}</Button>
        </fieldset></form> : <Button type="button" variant="outline" size="sm" onClick={() => setVendorFormOpen(true)}>{uiText("+ Add Vendor")}</Button>}
      </CardContent>
    </Card>

    <Dialog open={!!editVendorId} onOpenChange={(v) => { if (!editVendorBusy && !v) setEditVendorId(""); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit vendor details")}</DialogTitle><DialogDescription>{uiText(`${vendors.find(v => v.id === editVendorId)?.name ?? ""} — name, phone, email and TIN are not edited here.`)}</DialogDescription></DialogHeader>
      <form onSubmit={saveVendorDetails}><fieldset disabled={editVendorBusy} className="space-y-3">
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Contact person")}</span><Input value={editVendorContact} onChange={(e) => setEditVendorContact(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Address")}</span><Input value={editVendorAddress} onChange={(e) => setEditVendorAddress(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("VRN number")}</span><Input value={editVendorVrn} onChange={(e) => setEditVendorVrn(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Currency")}</span><Select value={editVendorCurrency} onChange={(e) => setEditVendorCurrency(e.target.value as "TZS" | "USD" | "EUR")}><option value="TZS">TZS</option><option value="USD">USD</option><option value="EUR">EUR</option></Select></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Payment terms")}</span><Input value={editVendorPaymentTerms} onChange={(e) => setEditVendorPaymentTerms(e.target.value)} /></label>
        <label className="block space-y-1 text-xs font-medium"><span>{uiText("Bank details")}</span><Input value={editVendorBankDetails} onChange={(e) => setEditVendorBankDetails(e.target.value)} /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setEditVendorId("")}>{uiText("Cancel")}</Button><Button type="submit">{editVendorBusy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
      </fieldset></form>
    </DialogContent></Dialog>

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="size-4 text-muted-foreground" />{uiText(`1. Raise a ${warehouseTypeLabel ?? "Central"} Purchase Request`)}</CardTitle></CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted-foreground">{uiText("Above the Owner's indent value threshold, this needs Owner approval before a Purchase Order can be created. Below threshold, it auto-approves.")}</p>
        <form onSubmit={submitRequest}><fieldset disabled={busy} className="space-y-3">
          <label className="block max-w-sm space-y-1 text-xs font-medium"><span>{uiText("Vendor")}</span>
            <Select required value={vendorId} onChange={(e) => setVendorId(e.target.value)}><option value="">{uiText("Select vendor")}</option>{vendors.filter((v) => v.status === "APPROVED").map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select>
          </label>
          {lines.map((line, i) => <div key={i} className="grid grid-cols-[2fr_1fr_1fr_auto] gap-2">
            <Select required value={line.rawMaterialId} onChange={(e) => updateLine(i, { rawMaterialId: e.target.value })}><option value="">{uiText("Material")}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select>
            <Input required type="number" min="0.001" step="0.001" placeholder={uiText("Qty")} value={line.qty} onChange={(e) => updateLine(i, { qty: e.target.value })} />
            <Input required type="number" min="0.01" step="0.01" placeholder={uiText("Rate (TSh)")} value={line.rate} onChange={(e) => updateLine(i, { rate: e.target.value })} />
            <Button type="button" variant="outline" size="sm" onClick={() => removeLine(i)} disabled={lines.length === 1}>{uiText("✕")}</Button>
          </div>)}
          <Button type="button" variant="outline" size="sm" onClick={addLine}>{uiText("+ Add line")}</Button>
          <div><Button type="submit" disabled={busy}>{busy ? uiText("Submitting…") : uiText("Submit Request")}</Button></div>
        </fieldset></form>
      </CardContent>
    </Card>

    {isOwner && pendingApproval.length > 0 && <Card>
      <CardHeader><CardTitle>{uiText("Owner: requests pending approval")}</CardTitle></CardHeader>
      <CardContent><Table><TableHeader><TableRow><TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("Requested by")}</TableHead><TableHead>{uiText("Value (TSh)")}</TableHead><TableHead>{uiText("Lines")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
        {pendingApproval.map((r) => <TableRow key={r.id}>
          <TableCell>{r.vendor}</TableCell><TableCell>{r.requestedBy}</TableCell><TableCell>{r.valueTsh}</TableCell>
          <TableCell>{r.linesJson.map((l) => materialLabel(l.rawMaterialId)).join(", ")}</TableCell>
          <TableCell className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => decideRequest(r.id, "approve")}>{uiText("Approve")}</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => decideRequest(r.id, "reject")}>{uiText("Reject")}</Button></TableCell>
        </TableRow>)}
      </TableBody></Table></CardContent>
    </Card>}

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><PackagePlus className="size-4 text-muted-foreground" />{uiText("2. Approved requests — create Purchase Order")}</CardTitle></CardHeader>
      <CardContent>
        {!approvedUnconsumed.length ? <EmptyState icon={PackagePlus} title={uiText("No approved, unconsumed requests.")} /> :
          <Table><TableHeader><TableRow><TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("Value (TSh)")}</TableHead><TableHead>{uiText("Lines")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
            {approvedUnconsumed.map((r) => <TableRow key={r.id}>
              <TableCell>{r.vendor}</TableCell><TableCell>{r.valueTsh}</TableCell>
              <TableCell>{r.linesJson.map((l) => materialLabel(l.rawMaterialId)).join(", ")}</TableCell>
              <TableCell><Button size="sm" disabled={busy} onClick={() => createOrderFromRequest(r)}>{uiText("Create PO")}</Button></TableCell>
            </TableRow>)}
          </TableBody></Table>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><PackageCheck className="size-4 text-muted-foreground" />{uiText("3. Purchase Orders")}</CardTitle></CardHeader>
      <CardContent>
        {loading ? <TableSkeleton cols={6} /> : <Table><TableHeader><TableRow><TableHead>{uiText("PO #")}</TableHead><TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead>{uiText("Bill")}</TableHead><TableHead>{uiText("Received")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
          {orders.map((o) => <TableRow key={o.id}>
            <TableCell>{o.poNumber}</TableCell><TableCell>{o.vendor}</TableCell>
            <TableCell><Badge variant={STATUS_VARIANT[o.status] ?? "outline"}>{o.status}</Badge></TableCell>
            <TableCell>{o.billUploadedAt ? <ViewCentralBillButton poId={o.id} /> : <BillUploadInline id={o.id} onDone={load} />}</TableCell>
            <TableCell>{o.materialReceivedAt ? uiText("Yes") : (o.billUploadedAt || true) && <Button size="sm" variant="outline" disabled={busy} onClick={() => receivePo(o.id)}>{uiText("Receive Material")}</Button>}</TableCell>
            <TableCell><InvoiceInline po={o} canPay={canPay} onApprovePayment={approvePayment} onMarkPaid={markPaid} onDone={load} busy={busy} uiText={uiText} /></TableCell>
          </TableRow>)}
        </TableBody></Table>}
        {!loading && !orders.length && <EmptyState icon={PackageCheck} title={uiText("No Central purchase orders yet.")} />}
      </CardContent>
    </Card>

    {openGrns.length > 0 && <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-muted-foreground" />{uiText("4. Quality check — material received, awaiting decision")}</CardTitle></CardHeader>
      <CardContent>
        {openGrns.map((g) => <div key={g.id} className="mb-3 rounded border p-3">
          <p className="mb-2 text-sm font-medium">{uiText("Received by")}: {g.receivedBy}</p>
          <ul className="mb-2 text-sm text-muted-foreground">{g.lines.map((l) => <li key={l.id}>{l.name} ({l.unit}) — {uiText("ordered")} {l.qtyOrdered}, {uiText("received")} {l.qtyReceived}</li>)}</ul>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => recordQuality(g.id, "PASS")}>{uiText("PASS — credit stock")}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => recordQuality(g.id, "FAIL")}>{uiText("FAIL")}</Button>
          </div>
        </div>)}
      </CardContent>
    </Card>}
  </section>;
}

function BillUploadInline({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = React.useState(false);
  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setBusy(true);
    try { const fd = new FormData(); fd.append("bill", file); await fetch(`/api/central-purchase/orders/${id}/bill/upload`, { method: "POST", body: fd, credentials: "include" }); onDone(); }
    finally { setBusy(false); }
  }
  return <label className="text-xs underline cursor-pointer">{busy ? "…" : "Upload bill"}<input type="file" accept="image/*,application/pdf" className="hidden" disabled={busy} onChange={upload} /></label>;
}

function ViewCentralBillButton({ poId }: { poId: string }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  async function view() {
    setBusy(true); setError("");
    try {
      const data = await requestJson<{ url: string }>(`/api/central-purchase/orders/${poId}/bill/upload`);
      window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to load bill"); }
    finally { setBusy(false); }
  }
  return <span className="inline-flex items-center gap-1">
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={view}>{busy ? "…" : "View bill"}</Button>
    {error && <span className="text-xs text-destructive">{error}</span>}
  </span>;
}

function InvoiceInline({ po, canPay, onApprovePayment, onMarkPaid, onDone, busy, uiText }: {
  po: PoRow; canPay: boolean; busy: boolean; uiText: (en: string, hi?: string) => string;
  onApprovePayment: (id: string) => void; onMarkPaid: (id: string, paymentMethod: string) => void; onDone: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [invoiceNumber, setInvoiceNumber] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [match, setMatch] = React.useState<{ paymentStatus: string; matched: boolean } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [paymentMethod, setPaymentMethod] = React.useState("CASH");

  React.useEffect(() => { if (po.materialReceivedAt) void requestJson<{ invoice: unknown; match: { paymentStatus: string; matched: boolean } | null }>(`/api/central-purchase/orders/${po.id}/invoice`).then((d) => setMatch(d.match)).catch(() => {}); }, [po.id, po.materialReceivedAt]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true);
    try { const fd = new FormData(); fd.append("invoiceNumber", invoiceNumber); fd.append("amount", amount); await fetch(`/api/central-purchase/orders/${po.id}/invoice`, { method: "POST", body: fd, credentials: "include" }); setOpen(false); onDone(); }
    finally { setSaving(false); }
  }

  if (!po.materialReceivedAt) return <span className="text-xs text-muted-foreground">{uiText("Receive material first")}</span>;
  if (!match) return open ? <form onSubmit={submit} className="flex gap-1">
    <input required placeholder={uiText("Invoice #")} className="w-20 rounded border px-1 text-xs" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
    <input required type="number" step="0.01" placeholder={uiText("Amount")} className="w-20 rounded border px-1 text-xs" value={amount} onChange={(e) => setAmount(e.target.value)} />
    <Button size="sm" type="submit" disabled={saving}>{uiText("Save")}</Button>
  </form> : <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{uiText("Record invoice")}</Button>;

  if (match.paymentStatus === "THREE_WAY_LOCKED") return <Badge variant="destructive">{uiText("3-way mismatch")}</Badge>;
  if (match.paymentStatus === "PENDING" && canPay) return <Button size="sm" disabled={busy} onClick={() => onApprovePayment(po.id)}>{uiText("Approve payment")}</Button>;
  if (match.paymentStatus === "APPROVED" && canPay) return <span className="inline-flex items-center gap-1">
    <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="h-8 w-28 text-xs">
      <option value="CASH">{uiText("Cash")}</option>
      <option value="BANK_TRANSFER">{uiText("Bank transfer")}</option>
      <option value="CHEQUE">{uiText("Cheque")}</option>
      <option value="MOBILE_MONEY">{uiText("Mobile money")}</option>
    </Select>
    <Button size="sm" disabled={busy} onClick={() => onMarkPaid(po.id, paymentMethod)}>{uiText("Mark paid")}</Button>
  </span>;
  return <Badge variant={match.paymentStatus === "PAID" ? "success" : "outline"}>{match.paymentStatus}</Badge>;
}
