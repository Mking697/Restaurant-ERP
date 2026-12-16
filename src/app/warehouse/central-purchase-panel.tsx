"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { hasCurrentModule, RequestJsonError, requestJson, useCurrentUser } from "@/lib/current-user";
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
  { label: "Indent" }, { label: "Approval" }, { label: "PO" }, { label: "Bill" },
  { label: "Receive" }, { label: "Quality" }, { label: "Invoice" }, { label: "Payment" },
];

interface Vendor { id: string; name: string; phoneE164: string; status: "DRAFT" | "APPROVED" | "SUSPENDED"; scope: "CENTRAL" | "STORE"; contactPerson?: string; address?: string; vrn?: string; currency?: "TZS" | "USD" | "EUR"; paymentTerms?: string; bankDetails?: string; email?: string; tin?: string }
interface Material { id: string; name: string; unit: string }
interface LineInput { rawMaterialId: string; qty: string; rate: string; warehouseId?: string }
interface RequestRow { id: string; warehouseId: string; requestedBy: string; linesJson: LineInput[]; status: string; createdAt: string }
interface PoRow { id: string; poNumber: string; vendorId: string; vendor: string; status: string; valueTsh: string; billUploadedAt: string | null; materialReceivedAt: string | null; qualityPending?: boolean; warehouseAddress?: string; lines: { id: string; rawMaterialId: string; qty: string; rate: string; vatPercent?: string; warehouseId?: string; receivedQty?: string; acceptedQty?: string; remainingQty?: string }[] }
interface GrnLine { id: string; rawMaterialId: string; name: string; unit: string; qtyOrdered: string; qtyReceived: string; qtyFailed: string; batchNo?: string; note?: string; warehouseId?: string }
interface GrnRow { id: string; poId: string; qualityResult: string; receivedBy: string; lines: GrnLine[] }

// GAP: Central Warehouse Purchase Pipeline (Owner-requested, Nov 2026).
// Mirrors the branch Purchase tab's 3-step Buy -> Bill -> Receive flow plus
// an Owner value-threshold request gate, invoice + 3-way match and payment —
// see src/lib/server/central-purchase.ts for the full design note and its
// deliberate v1 simplifications vs the branch pipeline.
// Dec 2026 (Owner-requested): this used to be rendered once per warehouse
// TYPE (Central Warehouse's own Purchase tab, Base Kitchen's own separate
// Purchase tab) — the Owner asked for exactly ONE Purchasing screen where
// the warehouse picker itself decides Central vs Base Kitchen ("Purchasing
// me decide ho sake ki ye item Central Warehouse ya Base Kitchen ke liye
// hai"). warehouses can now mix both types in one list; when it does, each
// dropdown option is suffixed with its type so the choice stays
// unambiguous even if two warehouses share a similar name.
export function CentralPurchasePanel({ warehouses, materials, warehouseTypeLabel, prefillLine, onPrefillConsumed }: { warehouses: { id: string; name: string; address?: string; type?: "CENTRAL" | "BASE_KITCHEN" }[]; materials: Material[]; warehouseTypeLabel?: string; prefillLine?: { rawMaterialId: string; qty: string; warehouseId: string } | null; onPrefillConsumed?: () => void }) {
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
  const [lines, setLines] = React.useState<LineInput[]>([{ rawMaterialId: "", qty: "", rate: "", warehouseId: "" }]);
  // Dec 2026 (Owner-requested purchase-flow spec: "Before we input quantity
  // here, the system should display the current quantity for all
  // locations"). Fetched on demand per selected material, cached by
  // rawMaterialId so re-selecting the same item doesn't re-fetch.
  const [locationsCache, setLocationsCache] = React.useState<Record<string, { warehouses: { warehouseName: string; qtyOnHand: string }[]; branches: { branchCode: string; qtyOnHand: string }[] } | "loading" | "error">>({});
  async function loadLocations(rawMaterialId: string) {
    if (!rawMaterialId || locationsCache[rawMaterialId]) return;
    setLocationsCache((prev) => ({ ...prev, [rawMaterialId]: "loading" }));
    try {
      const data = await requestJson<{ warehouses: { warehouseName: string; qtyOnHand: string }[]; branches: { branchCode: string; qtyOnHand: string }[] }>(`/api/raw-materials/${rawMaterialId}/locations`);
      setLocationsCache((prev) => ({ ...prev, [rawMaterialId]: data }));
    } catch { setLocationsCache((prev) => ({ ...prev, [rawMaterialId]: "error" })); }
  }
  // Dec 2026 (Owner-requested improvement: "Vendor rate history — pichhli
  // baar jo rate tha wo auto-suggest ho"). Dec 2026 restructure: vendor+rate
  // are now both chosen at PO-creation time (not Indent), so this now keys
  // off the PO dialog's own vendor select; prefills the line's rate ONLY if
  // that field is still empty — never overwrites a rate someone already typed.
  // Dec 2026 (UI-simplification audit): the Purchaser used to see a number
  // silently appear with no indication of where it came from — now also
  // cache the last-paid rate + date per line so a visible caption under the
  // Rate input can show it ("Last paid: TSh 4,500 on 12 Nov"), even once the
  // field is autofilled or later edited by hand.
  const [lastRateHint, setLastRateHint] = React.useState<Record<number, { rate: string; boughtAt: string | null }>>({});
  async function suggestLastRateForPoDialog(i: number, rawMaterialId: string) {
    if (!rawMaterialId || !poDialogVendorId) { setLastRateHint((prev) => { const next = { ...prev }; delete next[i]; return next; }); return; }
    try {
      const data = await requestJson<{ lastRate: string | null; lastBoughtAt?: string | null }>(`/api/central-purchase/vendor-rates?vendorId=${encodeURIComponent(poDialogVendorId)}&rawMaterialId=${encodeURIComponent(rawMaterialId)}`);
      if (data.lastRate) {
        setLastRateHint((prev) => ({ ...prev, [i]: { rate: data.lastRate!, boughtAt: data.lastBoughtAt ?? null } }));
        setPoDialogLines((prev) => prev.map((l, idx) => (idx === i && !l.rate ? { ...l, rate: data.lastRate! } : l)));
      } else setLastRateHint((prev) => { const next = { ...prev }; delete next[i]; return next; });
    } catch { /* best-effort suggestion only — never block the form */ }
  }
  function lastRateCaption(i: number): string | undefined {
    const hint = lastRateHint[i];
    if (!hint) return undefined;
    const dateStr = hint.boughtAt ? new Date(hint.boughtAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
    return dateStr ? uiText(`Last paid: TSh ${hint.rate} on ${dateStr}`, `Pichli baar: TSh ${hint.rate}, ${dateStr} ko`) : uiText(`Last paid: TSh ${hint.rate}`, `Pichli baar: TSh ${hint.rate}`);
  }
  function locationsSummary(rawMaterialId: string, uiText: (en: string, hi?: string) => string): string {
    const entry = locationsCache[rawMaterialId];
    if (!rawMaterialId) return "";
    if (!entry) return "";
    if (entry === "loading") return uiText("Loading current stock…", "Current stock load ho raha hai…");
    if (entry === "error") return uiText("Could not load current stock across locations.", "Current stock load nahi hua.");
    const parts = [...entry.warehouses.map((w) => `${w.warehouseName}: ${w.qtyOnHand}`), ...entry.branches.map((b) => `${b.branchCode}: ${b.qtyOnHand}`)];
    return parts.length ? uiText(`Current stock — ${parts.join(", ")}`, `Abhi current stock — ${parts.join(", ")}`) : uiText("No current stock recorded anywhere for this item.", "Is item ka abhi kahin bhi stock record nahi hai.");
  }
  // Dec 2026 (Owner-requested restructure): a single Create PO dialog now
  // covers BOTH flows — "Create PO from N selected Indents" (requestIds
  // non-empty, lines pre-filled from those Indents) and "Create PO directly"
  // (requestIds empty, lines start blank) — vendor + real rate + VAT% are
  // always chosen HERE, never at the Indent. batchNoHint removed entirely
  // per the Owner's explicit ask (batch only belongs at GRN).
  const [poDialogOpen, setPoDialogOpen] = React.useState(false);
  const [poDialogSourceRequestIds, setPoDialogSourceRequestIds] = React.useState<string[]>([]);
  const [poDialogVendorId, setPoDialogVendorId] = React.useState("");
  const [poDialogLines, setPoDialogLines] = React.useState<(LineInput & { vatPercent: string })[]>([]);
  const [poDialogBusy, setPoDialogBusy] = React.useState(false);
  // Dec 2026 (Owner-requested gap fix #2): explicit confirmation required
  // before creating a PO whose qty exceeds the summed Indent qty for any
  // material — soft block only, reset whenever the dialog (re)opens.
  const [overQtyConfirmed, setOverQtyConfirmed] = React.useState(false);
  const [selectedIndentIds, setSelectedIndentIds] = React.useState<Set<string>>(new Set());
  const [expandedPoId, setExpandedPoId] = React.useState("");
  // Dec 2026 (Owner-requested UX fix): a dedicated filter toggle for POs
  // stuck waiting on Owner approval — visible to every user, not just Owner.
  const [ownerApprovalFilter, setOwnerApprovalFilter] = React.useState(false);
  // Dec 2026 (Owner-requested purchase-flow spec: "GRN ... Batch number
  // entry mandatory here. Will also need an additional text field here
  // against each line item for notes."). Pre-fills each line's batch field
  // from the PO stage's own batchNoHint placeholder (if one was set) —
  // still fully editable/required here since this is the real, binding
  // batch number.
  const [receiveFor, setReceiveFor] = React.useState<PoRow | null>(null);
  // Dec 2026 (Owner-requested: remove the extra Verify-lot step for every
  // fresh GRN). expiryDate/nonExpiring are both OPTIONAL here — leaving both
  // blank keeps the exact old behavior (batch born HELD until a separate
  // Owner Verify Lot). Mutually exclusive, mirrored client-side like the
  // existing Expiry & Batches verify form.
  type ReceiptLine = { poLineId: string; rawMaterialId: string; qtyReceived: string; batchNo: string; note: string; expiryDate: string; nonExpiring: boolean };
  const receiptLock = React.useRef(false);
  const receiptIntent = React.useRef<{ url: string; body: string; unknown: boolean } | null>(null);
  const [receiveLines, setReceiveLines] = React.useState<ReceiptLine[]>([]);
  const [qualityFor, setQualityFor] = React.useState<GrnRow | null>(null);
  const [qualityFailedQty, setQualityFailedQty] = React.useState<Record<string, string>>({});
  // Dec 2026 (Owner-requested purchase-flow spec: "GRN ... Option to select
  // multiple POs" — one vendor delivery trip can cover several POs). Each
  // selected PO still becomes its own real GRN underneath (see
  // receiveCentralPosBatch) — this state just drives the combined UI.
  const [selectedReceiveIds, setSelectedReceiveIds] = React.useState<Set<string>>(new Set());
  const [multiReceiveFor, setMultiReceiveFor] = React.useState<PoRow[] | null>(null);
  const [multiReceiveLines, setMultiReceiveLines] = React.useState<Record<string, ReceiptLine[]>>({});
  // Dec 2026 (Owner-requested purchase-flow spec: "In the PO, should
  // reflect the detailed address of the specified location for the vendor
  // to understand"). Owner-only edit of this warehouse's own address.
  const [editAddressOpen, setEditAddressOpen] = React.useState(false);
  const [editAddressValue, setEditAddressValue] = React.useState("");
  const [editAddressBusy, setEditAddressBusy] = React.useState(false);
  async function saveWarehouseAddress(e: React.FormEvent) {
    e.preventDefault(); if (editAddressBusy || !warehouseId) return;
    setEditAddressBusy(true); setError("");
    try {
      await requestJson("/api/warehouses", { method: "PATCH", body: JSON.stringify({ id: warehouseId, address: editAddressValue.trim() }) });
      notify(uiText("Address saved.", "Address save ho gaya."));
      setEditAddressOpen(false);
      window.location.reload();
    } catch (err) { const msg = err instanceof Error ? err.message : "Could not save address"; setError(msg); notifyError(msg); }
    finally { setEditAddressBusy(false); }
  }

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

  // Dec 2026 (Owner-requested gap fix: "no way to edit a PO/Indent once
  // created, even before any bill/GRN exists — only cancel+recreate").
  // Edits an existing Indent's own lines in place via PATCH
  // /api/central-purchase/requests/[id] — gated identically to Cancel
  // (PENDING_APPROVAL or APPROVED, not yet CONSUMED/REJECTED/CANCELLED).
  const [editRequestFor, setEditRequestFor] = React.useState<RequestRow | null>(null);
  const [editRequestLines, setEditRequestLines] = React.useState<LineInput[]>([]);
  const [editRequestBusy, setEditRequestBusy] = React.useState(false);

  React.useEffect(() => { if (!warehouseId && warehouses[0]) setWarehouseId(warehouses[0].id); }, [warehouses, warehouseId]);

  // Dec 2026 (Owner-requested improvement: "Low-stock → auto-suggest
  // Indent"). When the parent (Purchasing page's low-stock reminder) asks
  // to prefill a line, append one with that material/qty/destination
  // instead of forcing the Owner to re-type it, then tell the parent it's
  // been consumed so the same reminder doesn't keep re-adding itself.
  React.useEffect(() => {
    if (!prefillLine) return;
    setLines((prev) => {
      const blankIdx = prev.findIndex((l) => !l.rawMaterialId);
      const line = { rawMaterialId: prefillLine.rawMaterialId, qty: prefillLine.qty, rate: "", warehouseId: prefillLine.warehouseId };
      if (blankIdx >= 0) return prev.map((l, i) => (i === blankIdx ? line : l));
      return [...prev, line];
    });
    onPrefillConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillLine]);

  const load = React.useCallback(async () => {
    if (!allowed || !warehouseId) return;
    setLoading(true);
    try {
      // Dec 2026 (mixed-destination PO follow-up): Owner sees every request/
      // PO/GRN regardless of which single warehouse is top-picked (the
      // picker still decides a new Indent's header + default line
      // destination, but no longer hides already-existing mixed-destination
      // documents from the Owner's view). A non-Owner single-type manager
      // still only ever sees their own warehouse's own documents, unchanged.
      const whParam = isOwner ? "" : `?warehouseId=${encodeURIComponent(warehouseId)}`;
      const [v, r, o, g] = await Promise.all([
        requestJson<{ vendors: Vendor[] }>("/api/purchase/vendors?scope=CENTRAL"),
        requestJson<{ centralPurchaseRequests: RequestRow[] }>(`/api/central-purchase/requests${whParam}`),
        requestJson<{ centralPurchaseOrders: PoRow[] }>(`/api/central-purchase/orders${whParam}`),
        requestJson<{ centralGrns: GrnRow[] }>(`/api/central-purchase/grns${whParam}`),
      ]);
      setVendors(v.vendors); setRequests(r.centralPurchaseRequests); setOrders(o.centralPurchaseOrders); setGrns(g.centralGrns);
    } catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
    finally { setLoading(false); }
  }, [allowed, warehouseId, isOwner]);

  React.useEffect(() => { setError(""); void load(); }, [load]);

  const materialLabel = (id: string) => { const m = materials.find((x) => x.id === id); return m ? `${m.name} (${m.unit})` : id; };
  const warehouseLabel = (id?: string) => { if (!id) return ""; const w = warehouses.find((x) => x.id === id); return w ? `${w.name}${w.type ? ` (${w.type === "CENTRAL" ? uiText("Central Warehouse") : uiText("Base Kitchen")})` : ""}` : id; };
  const addLine = () => setLines((prev) => [...prev, { rawMaterialId: "", qty: "", rate: "", warehouseId }]);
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
    e.preventDefault(); if (busy || !warehouseId) return;
    const cleanLines = lines.filter((l) => l.rawMaterialId && l.qty);
    if (!cleanLines.length) { setError(uiText("Add at least one line")); return; }
    setBusy(true); setError("");
    try {
      await requestJson("/api/central-purchase/requests", { method: "POST", body: JSON.stringify({ warehouseId, lines: cleanLines.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qty, warehouseId: l.warehouseId })) }) });
      notify(uiText("Indent submitted — pick a vendor below to create its Purchase Order.", "Indent submit ho gaya — PO banane ke liye neeche vendor chunein."));
      setLines([{ rawMaterialId: "", qty: "", rate: "", warehouseId: "" }]);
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

  // Dec 2026 (Owner-requested gap fix: "no way to edit or cancel a PO/Indent
  // once created, even before any bill/GRN exists"). An Indent with no PO
  // yet (PENDING_APPROVAL or APPROVED) can be withdrawn; the row stays for
  // audit as CANCELLED, never deleted.
  async function cancelRequest(id: string) {
    if (busy) return;
    const ok = await confirm({ title: uiText("Cancel this Indent?"), description: uiText("This cannot be undone — raise a fresh Indent if the material is still needed.", "Ye undo nahi ho sakta — material abhi bhi chahiye to naya Indent raise karein."), confirmLabel: uiText("Cancel Indent"), destructive: true });
    if (!ok) return;
    setBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/requests/${id}/cancel`, { method: "POST" });
      notify(uiText("Indent cancelled."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Cancel failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  // Dec 2026 (Owner-requested gap fix): edit an Indent in place instead of
  // forcing cancel + resubmit — gated identically to cancelRequest above.
  function openEditRequest(r: RequestRow) {
    setEditRequestFor(r);
    setEditRequestLines(r.linesJson.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qty, rate: "", warehouseId: l.warehouseId })));
  }
  const updateEditRequestLine = (i: number, patch: Partial<LineInput>) => setEditRequestLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const addEditRequestLine = () => setEditRequestLines((prev) => [...prev, { rawMaterialId: "", qty: "", rate: "", warehouseId: editRequestFor?.warehouseId ?? warehouseId }]);
  const removeEditRequestLine = (i: number) => setEditRequestLines((prev) => prev.filter((_, idx) => idx !== i));

  async function submitEditRequest(e: React.FormEvent) {
    e.preventDefault(); if (editRequestBusy || !editRequestFor) return;
    const cleanLines = editRequestLines.filter((l) => l.rawMaterialId && l.qty);
    if (!cleanLines.length) { notifyError(uiText("Add at least one line")); return; }
    setEditRequestBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/requests/${editRequestFor.id}`, { method: "PATCH", body: JSON.stringify({ lines: cleanLines.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qty, warehouseId: l.warehouseId })) }) });
      notify(uiText("Indent updated.", "Indent update ho gaya."));
      setEditRequestFor(null);
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Update failed"; setError(msg); notifyError(msg); }
    finally { setEditRequestBusy(false); }
  }

  // Dec 2026 (Owner-requested gap fix): a PO can be cancelled only while no
  // bill is uploaded and no material has been received yet — see
  // cancelCentralPurchaseOrder's own gate.
  async function cancelPo(id: string) {
    if (busy) return;
    const ok = await confirm({ title: uiText("Cancel this Purchase Order?"), description: uiText("This cannot be undone — raise a fresh PO if the order is still needed.", "Ye undo nahi ho sakta — order abhi bhi chahiye to naya PO banayein."), confirmLabel: uiText("Cancel PO"), destructive: true });
    if (!ok) return;
    setBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/orders/${id}/cancel`, { method: "POST" });
      notify(uiText("Purchase Order cancelled."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Cancel failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }


  // Dec 2026 (Owner-requested restructure): one PO can combine MULTIPLE
  // selected Indents — their lines are simply concatenated (each stays its
  // own editable line here, so splitting rate/destination per original
  // Indent is still possible even if two Indents asked for the same
  // material).
  function openPoDialogFromIndents(selected: RequestRow[]) {
    setPoDialogSourceRequestIds(selected.map((r) => r.id));
    setPoDialogVendorId("");
    setPoDialogLines(selected.flatMap((r) => r.linesJson.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qty, rate: "", warehouseId: l.warehouseId || r.warehouseId, vatPercent: "18" }))));
    setOverQtyConfirmed(false);
    setLastRateHint({});
    setPoCsvText(""); setPoCsvError(""); setPoCsvResult("");
    setPoDialogOpen(true);
  }
  function openDirectPoDialog() {
    setPoDialogSourceRequestIds([]);
    setPoDialogVendorId("");
    setPoDialogLines([{ rawMaterialId: "", qty: "", rate: "", warehouseId, vatPercent: "18" }]);
    setOverQtyConfirmed(false);
    setLastRateHint({});
    setPoCsvText(""); setPoCsvError(""); setPoCsvResult("");
    setPoDialogOpen(true);
  }
  function updatePoDialogLine(i: number, patch: Partial<LineInput & { vatPercent: string }>) {
    setPoDialogLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  // Dec 2026 (Owner-requested UI-simplification audit): bulk-add PO lines
  // from a CSV instead of typing each one manually. Reuses the exact same
  // client-side line shape the manual rows already use (material matched by
  // name, qty, rate, VAT%, destination warehouse matched by name) — the
  // submit path (submitPoDialog -> POST /api/central-purchase/orders) and
  // its validation are completely unchanged; this only appends parsed rows
  // to poDialogLines, same as typing them in by hand.
  const [poCsvText, setPoCsvText] = React.useState("");
  const [poCsvError, setPoCsvError] = React.useState("");
  const [poCsvResult, setPoCsvResult] = React.useState("");
  function importPoLinesCsv() {
    setPoCsvError(""); setPoCsvResult("");
    const lines = poCsvText.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) { setPoCsvError(uiText("Paste at least a header row and one data row.")); return; }
    const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const col = (name: string) => header.indexOf(name);
    const materialCol = col("material"), qtyCol = col("qty"), rateCol = col("rate"), vatCol = col("vat"), destCol = col("destination");
    if (materialCol < 0 || qtyCol < 0 || rateCol < 0) { setPoCsvError(uiText("Header row must include at least: material,qty,rate (vat,destination are optional).")); return; }
    const rows = lines.slice(1).map((line) => line.split(",").map((v) => v.trim()));
    const newLines: (LineInput & { vatPercent: string })[] = [];
    const failures: string[] = [];
    for (const row of rows) {
      const name = row[materialCol] ?? "";
      const material = materials.find((m) => m.name.toLowerCase() === name.toLowerCase());
      if (!material) { failures.push(`${name || "(blank)"}: ${uiText("material not found")}`); continue; }
      const qty = row[qtyCol] ?? "", rate = row[rateCol] ?? "";
      if (!qty || !rate) { failures.push(`${name}: ${uiText("missing qty or rate")}`); continue; }
      const destName = destCol >= 0 ? (row[destCol] ?? "") : "";
      const dest = destName ? warehouses.find((w) => w.name.toLowerCase() === destName.toLowerCase()) : undefined;
      newLines.push({ rawMaterialId: material.id, qty, rate, warehouseId: dest?.id || warehouseId, vatPercent: (vatCol >= 0 ? row[vatCol] : "") || "18" });
    }
    if (newLines.length) setPoDialogLines((prev) => [...prev.filter((l) => l.rawMaterialId || l.qty), ...newLines]);
    setPoCsvResult(uiText(`${newLines.length} of ${rows.length} rows added.`) + (failures.length ? ` ${uiText("Failed")}: ${failures.join("; ")}` : ""));
    if (newLines.length && !failures.length) setPoCsvText("");
  }
  // Dec 2026 (Owner-requested UI-simplification audit): VAT% and
  // Destination used to render a live dropdown on EVERY line even though
  // almost every line just wants the PO-level default (18% VAT, header
  // warehouse) — demote both to collapsed/secondary text unless a line
  // explicitly differs, with a small toggle to reveal the real control for
  // that one exceptional line. Per-dialog-open only (keys are line index).
  const [poLineDestOverride, setPoLineDestOverride] = React.useState<Set<number>>(new Set());
  const [poLineVatOverride, setPoLineVatOverride] = React.useState<Set<number>>(new Set());
  function toggleDestOverride(i: number) { setPoLineDestOverride((prev) => { const next = new Set(prev); if (next.has(i)) next.delete(i); else next.add(i); return next; }); }
  function toggleVatOverride(i: number) { setPoLineVatOverride((prev) => { const next = new Set(prev); if (next.has(i)) next.delete(i); else next.add(i); return next; }); }
  // Dec 2026: whenever a vendor is picked/changed in the PO dialog, try to
  // suggest that vendor's last rate for every line already in the dialog
  // (covers the Indent-sourced flow, where material is fixed and only
  // vendor+rate are chosen here) — never overwrites a rate already typed.
  React.useEffect(() => {
    if (!poDialogOpen || !poDialogVendorId) return;
    poDialogLines.forEach((l, i) => { if (l.rawMaterialId && !l.rate) void suggestLastRateForPoDialog(i, l.rawMaterialId); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poDialogVendorId, poDialogOpen]);

  async function submitPoDialog() {
    if (poDialogBusy || !poDialogVendorId) return;
    const cleanLines = poDialogLines.filter((l) => l.rawMaterialId && l.qty && l.rate);
    if (!cleanLines.length) { notifyError(uiText("Add at least one line with qty and rate")); return; }
    // Dec 2026 (Owner-requested gap fix: "a PO can silently order far more
    // than any selected Indent asked for"). Soft block only — explicit
    // confirmation required, never a hard server-side reject (legitimate
    // over-ordering is allowed, e.g. a better bulk vendor rate).
    if (poOverQtyMaterials.length && !overQtyConfirmed) { notifyError(uiText("Confirm ordering more than requested before creating this PO.", "PO banane se pehle requested se zyada order karne ki confirm karein.")); return; }
    setPoDialogBusy(true); setError("");
    try {
      const body = {
        warehouseId, vendorId: poDialogVendorId, requestIds: poDialogSourceRequestIds,
        lines: cleanLines.map((l) => ({ rawMaterialId: l.rawMaterialId, qty: l.qty, rate: l.rate, warehouseId: l.warehouseId })),
        lineExtras: cleanLines.map((l) => ({ rawMaterialId: l.rawMaterialId, vatPercent: l.vatPercent || "18" })),
      };
      const result = await requestJson<{ purchaseOrder: { status: string } }>("/api/central-purchase/orders", { method: "POST", body: JSON.stringify(body) });
      notify(result.purchaseOrder.status === "PENDING_OWNER_APPROVAL"
        ? uiText("Purchase Order created — above the Owner's value threshold, so it needs Owner approval before it can proceed.", "Purchase Order ban gaya — Owner ke value threshold se zyada hai, isliye aage badhne se pehle Owner approval chahiye.")
        : uiText("Purchase Order created."));
      setPoDialogOpen(false); setSelectedIndentIds(new Set()); setOverQtyConfirmed(false);
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Create PO failed"; setError(msg); notifyError(msg); }
    finally { setPoDialogBusy(false); }
  }

  async function approvePo(id: string) {
    if (busy) return; setBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/orders/${id}/approve`, { method: "POST" });
      notify(uiText("Purchase Order approved."));
      await load();
    } catch (err) { const msg = err instanceof Error ? err.message : "Approve failed"; setError(msg); notifyError(msg); }
    finally { setBusy(false); }
  }

  // Outstanding quantities come from the authoritative PO read model, not
  // the capped GRN history list. Line IDs distinguish split destinations/rates.
  function deliveryLines(po: PoRow) {
    return po.lines.map((l) => ({ poLineId: l.id, rawMaterialId: l.rawMaterialId, qtyReceived: l.remainingQty ?? l.qty, batchNo: "", note: "", expiryDate: "", nonExpiring: false }));
  }
  function openReceiveDialog(po: PoRow) {
    if (receiptIntent.current) return;
    setReceiveFor(po);
    setReceiveLines(deliveryLines(po));
    setGrnApplyBatch(""); setGrnApplyExpiry(""); setGrnCsvText(""); setGrnCsvError(""); setGrnCsvResult("");
  }
  // Dec 2026 (Owner-requested UI-simplification audit): "Apply to all lines"
  // quick-fill for Batch number and Expiry date — fills every line's own
  // field at once, still editable per-line afterward for an exception (a
  // mixed delivery with two different batches, say).
  const [grnApplyBatch, setGrnApplyBatch] = React.useState("");
  const [grnApplyExpiry, setGrnApplyExpiry] = React.useState("");
  function applyBatchToAllLines() {
    if (!grnApplyBatch.trim()) return;
    setReceiveLines((prev) => prev.map((x) => ({ ...x, batchNo: grnApplyBatch.trim() })));
  }
  function applyExpiryToAllLines() {
    if (!grnApplyExpiry) return;
    setReceiveLines((prev) => prev.map((x) => ({ ...x, expiryDate: grnApplyExpiry, nonExpiring: false })));
  }
  // Dec 2026 (Owner-requested UI-simplification audit): bulk-fill received
  // qty/batch/expiry per line from a CSV, same parse-row-then-apply-to-the-
  // existing-line pattern as central-stock-panel.tsx's stock-in CSV — this
  // never calls a new endpoint, it only fills receiveLines which the
  // existing "Confirm Receive" button still submits exactly as before.
  const [grnCsvText, setGrnCsvText] = React.useState("");
  const [grnCsvError, setGrnCsvError] = React.useState("");
  const [grnCsvResult, setGrnCsvResult] = React.useState("");
  function importGrnCsv() {
    setGrnCsvError(""); setGrnCsvResult("");
    if (!receiveFor) return;
    const lines = grnCsvText.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) { setGrnCsvError(uiText("Paste at least a header row and one data row.")); return; }
    const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const col = (name: string) => header.indexOf(name);
    const materialCol = col("material"), qtyCol = col("qtyreceived"), batchCol = col("batchno"), expiryCol = col("expirydate"), noteCol = col("note");
    if (materialCol < 0 || qtyCol < 0) { setGrnCsvError(uiText("Header row must include at least: material,qtyReceived (batchNo,expiryDate,note are optional).")); return; }
    const rows = lines.slice(1).map((line) => line.split(",").map((v) => v.trim()));
    let ok = 0; const failures: string[] = [];
    setReceiveLines((prev) => {
      let next = [...prev];
      for (const row of rows) {
        const name = row[materialCol] ?? "";
        const idx = receiveFor.lines.findIndex((l) => materialLabel(l.rawMaterialId).toLowerCase().startsWith(name.toLowerCase()));
        if (idx < 0) { failures.push(`${name || "(blank)"}: ${uiText("line not found on this PO")}`); continue; }
        const qty = row[qtyCol] ?? "";
        if (!qty) { failures.push(`${name}: ${uiText("missing qtyReceived")}`); continue; }
        const batch = batchCol >= 0 ? row[batchCol] : "", expiry = expiryCol >= 0 ? row[expiryCol] : "", note = noteCol >= 0 ? row[noteCol] : "";
        next = next.map((x, i) => (i === idx ? { ...x, qtyReceived: qty, ...(batch ? { batchNo: batch } : {}), ...(expiry ? { expiryDate: expiry, nonExpiring: false } : {}), ...(note ? { note } : {}) } : x));
        ok++;
      }
      return next;
    });
    setGrnCsvResult(uiText(`${ok} of ${rows.length} rows filled.`) + (failures.length ? ` ${uiText("Failed")}: ${failures.join("; ")}` : ""));
    if (ok && !failures.length) setGrnCsvText("");
  }

  async function sendReceipt(url: string, body: unknown) {
    if (receiptLock.current) return;
    receiptLock.current = true;
    if (!receiptIntent.current) receiptIntent.current = { url, body: JSON.stringify(body), unknown: false };
    setBusy(true); setError("");
    try {
      const intent = receiptIntent.current;
      await requestJson(intent.url, { method: "POST", body: intent.body });
      receiptIntent.current = null;
      notify(uiText("Material receive recorded."));
      setReceiveFor(null); setMultiReceiveFor(null); setSelectedReceiveIds(new Set());
      await load();
    } catch (err) {
      // A later rejection cannot disprove an earlier lost acknowledgement.
      if (receiptIntent.current) {
        if (err instanceof RequestJsonError && err.outcome === "rejected" && !receiptIntent.current.unknown) receiptIntent.current = null;
        else receiptIntent.current.unknown = true;
      }
      const msg = err instanceof Error ? err.message : "Receive outcome unknown";
      setError(msg); notifyError(msg);
    } finally { receiptLock.current = false; setBusy(false); }
  }
  async function receivePo(po: PoRow, lines: ReceiptLine[]) {
    await sendReceipt(`/api/central-purchase/orders/${po.id}/receive`, { receiptId: crypto.randomUUID(), lines });
  }

  function openMultiReceiveDialog() {
    if (receiptIntent.current) return;
    const pos = orders.filter((o) => selectedReceiveIds.has(o.id) && (o.status === "CREATED" || o.status === "PARTIALLY_RECEIVED"));
    if (pos.length < 2) return;
    const vendorIds = new Set(pos.map((p) => p.vendorId));
    if (vendorIds.size > 1) { notifyError(uiText("Selected POs must all be from the same vendor")); return; }
    setMultiReceiveFor(pos);
    setMultiReceiveLines(Object.fromEntries(pos.map((po) => [po.id, deliveryLines(po)])));
  }

  async function submitMultiReceive() {
    if (!multiReceiveFor) return;
    await sendReceipt("/api/central-purchase/orders/receive-batch", { pos: multiReceiveFor.map((po) => ({ poId: po.id, receiptId: crypto.randomUUID(), lines: multiReceiveLines[po.id] ?? [] })) });
  }

  function openQualityDialog(g: GrnRow) {
    setQualityFor(g);
    setQualityFailedQty(Object.fromEntries(g.lines.map((l) => [l.id, "0"])));
  }

  async function submitQuality(g: GrnRow, failedQty: Record<string, string>) {
    if (busy) return;
    const failedLines = g.lines.filter((l) => Number(failedQty[l.id] || 0) > 0).map((l) => ({ lineId: l.id, qtyFailed: failedQty[l.id] }));
    const result: "PASS" | "FAIL" | "PARTIAL" = failedLines.length === 0 ? "PASS" : g.lines.every((l) => Number(failedQty[l.id] || 0) >= Number(l.qtyReceived)) ? "FAIL" : "PARTIAL";
    setBusy(true); setError("");
    try {
      await requestJson(`/api/central-purchase/grns/${g.id}/quality`, { method: "POST", body: JSON.stringify({ result, note: result === "PASS" ? "" : "Reported by receiver", failedLines }) });
      notify(result === "PASS" ? uiText("Quality passed — stock credited.") : uiText("Quality result recorded — accepted qty credited to stock."));
      setQualityFor(null);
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

  // Dec 2026 (Owner-requested UI-simplification audit): same plain-language
  // rewrite as warehouse/page-content.tsx's DispatchBlockError for the
  // identical raw stock-batches.ts HELD/unverified-expiry block message —
  // kept as its own local helper here (not a shared file) per the audit's
  // explicit instruction. See isUnverifiedExpiryBlock there for the pattern.
  function isUnverifiedExpiryBlock(message: string): boolean {
    return /NON-EXPIRED verified batch stock/i.test(message) || /requires Owner reconciliation/i.test(message);
  }
  function renderBlockError(message: string) {
    if (!isUnverifiedExpiryBlock(message)) return <p role="alert" className="text-destructive">{uiText(message)}</p>;
    return <div role="alert" className="text-destructive">
      <p>{uiText(
        "Is material ka kuch stock abhi verified nahi hai, isliye bheja/becha nahi ja sakta. Owner se Expiry & Batches me jaake verify karne ko kahen.",
        "Is material ka kuch stock abhi verified nahi hai, isliye bheja/becha nahi ja sakta. Owner se Expiry & Batches me jaake verify karne ko kahen."
      )}</p>
      <p>{uiText(
        "Some of this material's stock has no verified expiry yet, so it can't be dispatched. Ask the Owner to verify it in Warehouse & Transfers > Expiry & Batches.",
        "Kuch stock ki expiry verify nahi hui, isliye dispatch nahi ho sakta. Owner se Warehouse & Transfers > Expiry & Batches me verify karwayein."
      )}</p>
      <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">{uiText("Technical details", "Technical details")}</summary>{message}</details>
    </div>;
  }

const STATUS_VARIANT: Record<string, "warning" | "success" | "destructive" | "outline" | "default"> = {
    PENDING_APPROVAL: "warning", APPROVED: "success", REJECTED: "destructive", CONSUMED: "outline", CANCELLED: "outline",
    CREATED: "default", PENDING_OWNER_APPROVAL: "warning", PARTIALLY_RECEIVED: "warning", RECEIVED: "success", CLOSED: "outline", PASS: "success", FAIL: "destructive", PARTIAL: "warning",
  };

  if (!allowed) return <p role="alert">{uiText("Purchase Order permission is required for Central Purchase.")}</p>;
  if (!warehouses.length) return <p>{uiText(`Create a ${warehouseTypeLabel ?? "Central"} warehouse first.`)}</p>;

  const approvedUnconsumed = requests.filter((r) => r.status === "APPROVED");
  const pendingApproval = requests.filter((r) => r.status === "PENDING_APPROVAL");
  const openGrns = grns.filter((g) => g.qualityResult === "PENDING");
  // Dec 2026 (Owner-requested UX fix: "a PO stuck in PENDING_OWNER_APPROVAL
  // gives its creator zero visible signal it's stuck"). Visible to EVERY
  // user (not just Owner) — anyone who raised a PO can see it's waiting.
  const pendingOwnerApprovalPos = orders.filter((o) => o.status === "PENDING_OWNER_APPROVAL");
  const visibleOrders = ownerApprovalFilter ? pendingOwnerApprovalPos : orders;

  // Dec 2026 (Owner-requested UX fix #4): "ek hi PO me dono location ke
  // liye purchasing" gives no explicit reassurance when it actually
  // happens — surface it as a one-line banner whenever the dialog's
  // resolved lines genuinely span more than one destination.
  const poDialogCleanLines = poDialogLines.filter((l) => l.rawMaterialId && l.qty);
  const poDialogDestinations = new Set(poDialogCleanLines.map((l) => l.warehouseId || warehouseId));

  // Dec 2026 (Owner-requested gap fix #2): assertRequestsConsumable only
  // checks a lower bound (covered >= requested); compute the matching
  // upper-bound comparison here so the UI can warn before a PO silently
  // orders far more than any selected Indent asked for. Only meaningful
  // when this PO is actually sourced from Indents (requestIds non-empty).
  const requiredQtyByMaterial = new Map<string, number>();
  if (poDialogSourceRequestIds.length) {
    for (const r of requests) {
      if (!poDialogSourceRequestIds.includes(r.id)) continue;
      for (const l of r.linesJson) requiredQtyByMaterial.set(l.rawMaterialId, (requiredQtyByMaterial.get(l.rawMaterialId) ?? 0) + Number(l.qty || 0));
    }
  }
  const poQtyByMaterial = new Map<string, number>();
  for (const l of poDialogCleanLines) poQtyByMaterial.set(l.rawMaterialId, (poQtyByMaterial.get(l.rawMaterialId) ?? 0) + Number(l.qty || 0));
  const poOverQtyMaterials = poDialogSourceRequestIds.length
    ? [...poQtyByMaterial.entries()].filter(([id, qty]) => (requiredQtyByMaterial.get(id) ?? 0) > 0 && qty > (requiredQtyByMaterial.get(id) ?? 0)).map(([rawMaterialId, qty]) => ({ rawMaterialId, qty, requested: requiredQtyByMaterial.get(rawMaterialId) ?? 0 }))
    : [];

  return <section className="space-y-6">
    <ConfirmHost />
    <ToastHost />
    <StepIndicator steps={PIPELINE_STEPS} currentIndex={-1} />
    {pendingOwnerApprovalPos.length > 0 && <button type="button" onClick={() => setOwnerApprovalFilter((v) => !v)} className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-400 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100">
      <Badge variant="warning">{pendingOwnerApprovalPos.length}</Badge> {uiText(`PO${pendingOwnerApprovalPos.length === 1 ? "" : "s"} waiting on Owner approval`, `${pendingOwnerApprovalPos.length} PO Owner approval ka intezaar kar rahe hain`)} — {ownerApprovalFilter ? uiText("showing only these — click to show all", "sirf ye dikh rahe hain — sab dekhne ke liye click karein") : uiText("click to filter the list below", "neeche list filter karne ke liye click karein")}
    </button>}
    <label className="block max-w-sm space-y-1 text-xs font-medium"><span>{warehouseTypeLabel ?? uiText("Central warehouse")}</span>
      <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.type ? ` (${w.type === "CENTRAL" ? uiText("Central Warehouse") : uiText("Base Kitchen")})` : ""}</option>)}</Select>
    </label>
    <p className="text-xs text-muted-foreground">
      {uiText("Delivery address for the vendor", "Vendor ke liye delivery address")}: {warehouses.find((w) => w.id === warehouseId)?.address || uiText("not set", "set nahi hai")}
      {isOwner && <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => { setEditAddressValue(warehouses.find((w) => w.id === warehouseId)?.address ?? ""); setEditAddressOpen(true); }}>{uiText("Edit address")}</Button>}
    </p>
    <Dialog open={editAddressOpen} onOpenChange={(v) => { if (!editAddressBusy && !v) setEditAddressOpen(false); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit delivery address")}</DialogTitle><DialogDescription>{uiText("Shown on every Purchase Order for this warehouse so the vendor knows exactly where to deliver.", "Is warehouse ke har Purchase Order par dikhega, taaki vendor ko pata ho kahan deliver karna hai.")}</DialogDescription></DialogHeader>
      <form onSubmit={saveWarehouseAddress}><fieldset disabled={editAddressBusy} className="space-y-3">
        <Input autoFocus value={editAddressValue} onChange={(e) => setEditAddressValue(e.target.value)} />
        <DialogFooter><Button type="button" variant="outline" onClick={() => setEditAddressOpen(false)}>{uiText("Cancel")}</Button><Button type="submit">{editAddressBusy ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
      </fieldset></form>
    </DialogContent></Dialog>
    {error && renderBlockError(error)}
    {receiptIntent.current && <div role="status" className="rounded border p-3 text-sm"><p>{uiText("Delivery acknowledgement not confirmed. Retry the exact saved receipt; do not enter this delivery again.")}</p><Button disabled={busy} onClick={() => sendReceipt(receiptIntent.current!.url, JSON.parse(receiptIntent.current!.body))}>{uiText("Retry saved receipt")}</Button></div>}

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
      <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="size-4 text-muted-foreground" />{uiText(`1. Raise a ${warehouseTypeLabel ?? "Central"} Indent`)}</CardTitle></CardHeader>
      <CardContent>
        <p className="mb-3 text-sm text-muted-foreground">{uiText("An Indent is just a request — material and qty for this location. No vendor, no price: those are decided when a Purchase Order is actually created from it.", "Indent sirf ek request hai — is location ke liye material aur qty. Koi vendor nahi, koi price nahi: wo tab decide hote hain jab usse real Purchase Order banta hai.")}</p>
        <form onSubmit={submitRequest}><fieldset disabled={busy} className="space-y-3">
          {lines.map((line, i) => <div key={i} className="space-y-1">
            <div className="grid grid-cols-[2fr_1fr_1.4fr_auto] gap-2">
              <Select required value={line.rawMaterialId} onChange={(e) => { updateLine(i, { rawMaterialId: e.target.value }); void loadLocations(e.target.value); }}><option value="">{uiText("Material")}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select>
              <Input required type="number" min="0.001" step="0.001" placeholder={uiText("Qty")} value={line.qty} onChange={(e) => updateLine(i, { qty: e.target.value })} />
              <Select aria-label={uiText("Destination — Central Warehouse or Base Kitchen", "Destination — Central Warehouse ya Base Kitchen")} value={line.warehouseId || warehouseId} onChange={(e) => updateLine(i, { warehouseId: e.target.value })}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.type ? ` (${w.type === "CENTRAL" ? uiText("Central Warehouse") : uiText("Base Kitchen")})` : ""}</option>)}
              </Select>
              <Button type="button" variant="outline" size="sm" onClick={() => removeLine(i)} disabled={lines.length === 1}>{uiText("✕")}</Button>
            </div>
            {line.rawMaterialId && <p className="text-xs text-muted-foreground">{locationsSummary(line.rawMaterialId, uiText)}</p>}
          </div>)}
          <Button type="button" variant="outline" size="sm" onClick={addLine}>{uiText("+ Add line")}</Button>
          <p className="text-xs text-muted-foreground">{uiText("Each line's own Destination decides whether that item is for Central Warehouse or Base Kitchen — one Indent/PO can mix both.", "Har line ki apni Destination decide karti hai ki wo item Central Warehouse ke liye hai ya Base Kitchen ke liye — ek Indent/PO me dono mix ho sakte hain.")}</p>
          <div><Button type="submit" disabled={busy}>{busy ? uiText("Submitting…") : uiText("Submit Indent")}</Button></div>
        </fieldset></form>
      </CardContent>
    </Card>

    {isOwner && pendingApproval.length > 0 && <Card>
      <CardHeader><CardTitle>{uiText("Owner: Indents pending approval")}</CardTitle></CardHeader>
      <CardContent><Table><TableHeader><TableRow><TableHead>{uiText("Requested by")}</TableHead><TableHead>{uiText("Lines")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
        {pendingApproval.map((r) => <TableRow key={r.id}>
          <TableCell>{r.requestedBy}</TableCell>
          <TableCell>{r.linesJson.map((l) => `${materialLabel(l.rawMaterialId)} → ${warehouseLabel(l.warehouseId) || warehouseLabel(r.warehouseId)}`).join(", ")}</TableCell>
          <TableCell className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => decideRequest(r.id, "approve")}>{uiText("Approve")}</Button><Button size="sm" variant="destructive" disabled={busy} onClick={() => decideRequest(r.id, "reject")}>{uiText("Reject")}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => openEditRequest(r)}>{uiText("Edit")}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => cancelRequest(r.id)}>{uiText("Cancel")}</Button></TableCell>
        </TableRow>)}
      </TableBody></Table></CardContent>
    </Card>}

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><PackagePlus className="size-4 text-muted-foreground" />{uiText("2. Approved Indents — create Purchase Order")}</CardTitle></CardHeader>
      <CardContent>
        <div className="mb-2 flex flex-wrap gap-2">
          <Button size="sm" disabled={!selectedIndentIds.size} onClick={() => openPoDialogFromIndents(approvedUnconsumed.filter((r) => selectedIndentIds.has(r.id)))}>{uiText(`Create PO from ${selectedIndentIds.size} selected`, `${selectedIndentIds.size} chuni hui se PO banayein`)}</Button>
          <Button size="sm" variant="outline" onClick={openDirectPoDialog}>{uiText("Create PO directly (no Indent)", "Seedha PO banayein (bina Indent ke)")}</Button>
        </div>
        {!approvedUnconsumed.length ? <EmptyState icon={PackagePlus} title={uiText("No approved, unconsumed Indents.", "Koi approved, unconsumed Indent nahi hai.")} /> :
          <Table><TableHeader><TableRow><TableHead></TableHead><TableHead>{uiText("Requested by")}</TableHead><TableHead>{uiText("Lines")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
            {approvedUnconsumed.map((r) => <TableRow key={r.id}>
              <TableCell><input type="checkbox" aria-label={uiText("Select this Indent")} checked={selectedIndentIds.has(r.id)} onChange={(e) => setSelectedIndentIds((prev) => { const next = new Set(prev); if (e.target.checked) next.add(r.id); else next.delete(r.id); return next; })} /></TableCell>
              <TableCell>{r.requestedBy}</TableCell>
              <TableCell>{r.linesJson.map((l) => `${materialLabel(l.rawMaterialId)} (${l.qty}) → ${warehouseLabel(l.warehouseId) || warehouseLabel(r.warehouseId)}`).join(", ")}</TableCell>
              <TableCell><Button size="sm" variant="outline" disabled={busy} onClick={() => openEditRequest(r)}>{uiText("Edit")}</Button> <Button size="sm" variant="outline" disabled={busy} onClick={() => cancelRequest(r.id)}>{uiText("Cancel")}</Button></TableCell>
            </TableRow>)}
          </TableBody></Table>}
      </CardContent>
    </Card>

    <Dialog open={!!editRequestFor} onOpenChange={(v) => { if (!editRequestBusy && !v) setEditRequestFor(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Edit Indent")}</DialogTitle><DialogDescription>{uiText("Change material/qty/destination lines in place instead of cancelling and raising a fresh Indent. Only possible while this Indent is not yet consumed by a Purchase Order.", "Cancel karke naya Indent raise karne ke bajaye material/qty/destination lines yahan hi badal sakte ho. Ye tabhi possible hai jab tak is Indent se abhi koi Purchase Order nahi bana.")}</DialogDescription></DialogHeader>
      {editRequestFor && <form onSubmit={submitEditRequest}><fieldset disabled={editRequestBusy} className="space-y-3">
        {editRequestLines.map((line, i) => <div key={i} className="grid grid-cols-[2fr_1fr_1.4fr_auto] gap-2">
          <Select required value={line.rawMaterialId} onChange={(e) => updateEditRequestLine(i, { rawMaterialId: e.target.value })}><option value="">{uiText("Material")}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select>
          <Input required type="number" min="0.001" step="0.001" placeholder={uiText("Qty")} value={line.qty} onChange={(e) => updateEditRequestLine(i, { qty: e.target.value })} />
          <Select aria-label={uiText("Destination — Central Warehouse or Base Kitchen", "Destination — Central Warehouse ya Base Kitchen")} value={line.warehouseId || editRequestFor.warehouseId} onChange={(e) => updateEditRequestLine(i, { warehouseId: e.target.value })}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.type ? ` (${w.type === "CENTRAL" ? uiText("Central Warehouse") : uiText("Base Kitchen")})` : ""}</option>)}
          </Select>
          <Button type="button" variant="outline" size="sm" onClick={() => removeEditRequestLine(i)} disabled={editRequestLines.length === 1}>{uiText("✕")}</Button>
        </div>)}
        <Button type="button" variant="outline" size="sm" onClick={addEditRequestLine}>{uiText("+ Add line")}</Button>
        <DialogFooter><Button type="button" variant="outline" disabled={editRequestBusy} onClick={() => setEditRequestFor(null)}>{uiText("Cancel")}</Button><Button type="submit" disabled={editRequestBusy}>{editRequestBusy ? uiText("Saving…") : uiText("Save changes")}</Button></DialogFooter>
      </fieldset></form>}
    </DialogContent></Dialog>

    <Dialog open={poDialogOpen} onOpenChange={(v) => { if (!poDialogBusy && !v) setPoDialogOpen(false); }}><DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{uiText("Create Purchase Order")}</DialogTitle><DialogDescription>{uiText("Pick the vendor and enter the real rate + VAT for each line. VAT defaults to 18% (Tanzania standard) — change to 0 for a zero-rated/exempt item. Batch number is only entered later, at GRN (Receive Material).", "Vendor chunein aur har line ke liye real rate + VAT dalein. VAT default 18% hai (Tanzania ka standard rate) — zero-rated/exempt item ke liye 0 kar do. Batch number sirf baad me, GRN (Receive Material) par dala jaata hai.")}</DialogDescription></DialogHeader>
      <div className="space-y-3">
        {poDialogDestinations.size > 1 && <p role="status" className="rounded border border-blue-300 bg-blue-50 p-2 text-xs text-blue-800">{uiText("This Purchase Order mixes items for more than one destination (Central Warehouse + Base Kitchen) — this is intentional and fully supported; each line's own Destination decides where it is credited at Receive Material.", "Ye Purchase Order ek se zyada destination ke items mix kar raha hai (Central Warehouse + Base Kitchen) — ye intentional hai aur fully supported hai; har line ki apni Destination decide karti hai ki Receive Material par kahan credit hoga.")}</p>}
        <label className="block max-w-sm space-y-1 text-xs font-medium"><span>{uiText("Vendor")}</span>
          <Select required value={poDialogVendorId} onChange={(e) => setPoDialogVendorId(e.target.value)}><option value="">{uiText("Select vendor")}</option>{vendors.filter((v) => v.status === "APPROVED").map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select>
        </label>
        <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Qty")}</TableHead>{!!poDialogSourceRequestIds.length && <TableHead>{uiText("Indent requested")}</TableHead>}<TableHead>{uiText("Rate (excl. VAT)")}</TableHead><TableHead className="w-24">{uiText("VAT %")}</TableHead><TableHead>{uiText("Destination")}</TableHead>{!poDialogSourceRequestIds.length && <TableHead></TableHead>}</TableRow></TableHeader><TableBody>
          {poDialogLines.map((l, i) => <TableRow key={i}>
            {poDialogSourceRequestIds.length
              ? <><TableCell>{materialLabel(l.rawMaterialId)}</TableCell><TableCell>{l.qty}</TableCell></>
              : <>
                  <TableCell><Select aria-label={uiText("Material")} value={l.rawMaterialId} onChange={(e) => { updatePoDialogLine(i, { rawMaterialId: e.target.value }); void suggestLastRateForPoDialog(i, e.target.value); }}><option value="">{uiText("Material")}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select></TableCell>
                  <TableCell><Input type="number" min="0.001" step="0.001" placeholder={uiText("Qty")} value={l.qty} onChange={(e) => updatePoDialogLine(i, { qty: e.target.value })} /></TableCell>
                </>}
            {!!poDialogSourceRequestIds.length && <TableCell className="text-xs text-muted-foreground">{requiredQtyByMaterial.get(l.rawMaterialId) ?? "—"}</TableCell>}
            <TableCell><Input type="number" min="0.01" step="0.01" placeholder={uiText("Rate (TSh)")} value={l.rate} onChange={(e) => updatePoDialogLine(i, { rate: e.target.value })} />{lastRateCaption(i) && <p className="mt-0.5 text-[11px] text-muted-foreground">{lastRateCaption(i)}</p>}</TableCell>
            <TableCell className="w-24">
              {/* Dec 2026 (UI-simplification audit): collapsed to plain text
                  at the PO-level default (18%) — a toggle reveals the real
                  Select only for the rare line that needs a different VAT. */}
              {l.vatPercent === "18" && !poLineVatOverride.has(i)
                ? <span className="flex items-center gap-1 text-xs"><span>18%</span><button type="button" className="text-[11px] underline text-muted-foreground" onClick={() => toggleVatOverride(i)}>{uiText("different VAT", "alag VAT")}</button></span>
                : <span className="flex items-center gap-1"><Select aria-label={uiText("VAT percent")} className="min-w-20" value={l.vatPercent} onChange={(e) => updatePoDialogLine(i, { vatPercent: e.target.value })}><option value="18">18%</option><option value="0">0%</option></Select>{l.vatPercent === "18" && <button type="button" className="text-[11px] underline text-muted-foreground" onClick={() => toggleVatOverride(i)}>{uiText("hide")}</button>}</span>}
            </TableCell>
            <TableCell>
              {/* Dec 2026 (UI-simplification audit): same collapse — most
                  lines just use the PO header's own warehouse. */}
              {(l.warehouseId || warehouseId) === warehouseId && !poLineDestOverride.has(i)
                ? <span className="flex items-center gap-1 text-xs"><span>{warehouseLabel(warehouseId)}</span><button type="button" className="text-[11px] underline text-muted-foreground" onClick={() => toggleDestOverride(i)}>{uiText("different destination for this line", "is line ke liye alag destination")}</button></span>
                : <span className="flex items-center gap-1"><Select aria-label={uiText("Destination")} value={l.warehouseId || warehouseId} onChange={(e) => updatePoDialogLine(i, { warehouseId: e.target.value })}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}{w.type ? ` (${w.type === "CENTRAL" ? uiText("Central Warehouse") : uiText("Base Kitchen")})` : ""}</option>)}</Select>{(l.warehouseId || warehouseId) === warehouseId && <button type="button" className="text-[11px] underline text-muted-foreground" onClick={() => toggleDestOverride(i)}>{uiText("hide")}</button>}</span>}
            </TableCell>
            {!poDialogSourceRequestIds.length && <TableCell><Button type="button" variant="outline" size="sm" onClick={() => setPoDialogLines((prev) => prev.filter((_, idx) => idx !== i))} disabled={poDialogLines.length === 1}>{uiText("✕")}</Button></TableCell>}
          </TableRow>)}
        </TableBody></Table>
        {!poDialogSourceRequestIds.length && <>
          <Button type="button" variant="outline" size="sm" onClick={() => setPoDialogLines((prev) => [...prev, { rawMaterialId: "", qty: "", rate: "", warehouseId, vatPercent: "18" }])}>{uiText("+ Add line")}</Button>
          {/* Dec 2026 (Owner-requested UI-simplification audit): bulk-add PO
              lines from a CSV, same convention as central-stock-panel.tsx's
              stock-in CSV import — paste/upload once instead of typing each
              line. Only available for a direct PO (no Indent lines to merge
              against). */}
          <div className="max-w-md space-y-2 rounded-lg border p-3">
            <p className="text-xs font-semibold">{uiText("Bulk-add lines (CSV)", "Lines bulk-add karein (CSV)")}</p>
            <p className="text-xs text-muted-foreground">{uiText("Header row required: material,qty,rate,vat,destination — vat/destination may be left blank (vat defaults to 18%, destination defaults to the header warehouse above). Material and destination are matched by exact name.", "Header row zaroori: material,qty,rate,vat,destination — vat/destination khali chhod sakte ho (vat default 18%, destination header warehouse). Material aur destination exact naam se match hote hain.")}</p>
            <textarea aria-label={uiText("PO lines CSV data")} className="min-h-20 w-full rounded-md border border-input bg-card p-2 font-mono text-xs" placeholder={"material,qty,rate,vat,destination"} value={poCsvText} onChange={(e) => setPoCsvText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <input type="file" accept=".csv,text/csv,text/plain" aria-label={uiText("Choose CSV file")} onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; file.text().then((text) => setPoCsvText(text)).catch(() => setPoCsvError(uiText("Could not read that file."))); e.target.value = ""; }} />
              <Button type="button" size="sm" disabled={!poCsvText.trim()} onClick={importPoLinesCsv}>{uiText("Add lines from CSV", "CSV se lines add karein")}</Button>
            </div>
            {poCsvError && <p role="alert" className="text-destructive text-xs">{poCsvError}</p>}
            {poCsvResult && <p role="status" className="text-xs">{poCsvResult}</p>}
          </div>
        </>}
        <p className="text-sm font-medium">{uiText("Total (excl. VAT)", "Total (VAT ke bina)")}: TSh {poDialogLines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0).toFixed(2)}</p>
        {poOverQtyMaterials.length > 0 && <div role="alert" className="space-y-2 rounded border border-amber-400 bg-amber-50 p-2 text-xs text-amber-800">
          <p>{uiText("This PO orders more than the selected Indent(s) asked for:", "Ye PO chuni hui Indent(s) se zyada order kar raha hai:")} {poOverQtyMaterials.map((m) => `${materialLabel(m.rawMaterialId)} (${uiText("ordering")} ${m.qty}, ${uiText("requested")} ${m.requested})`).join(", ")}.</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={overQtyConfirmed} onChange={(e) => setOverQtyConfirmed(e.target.checked)} /> {uiText("Yes, order more than requested", "Haan, requested se zyada order karein")}</label>
        </div>}
        <DialogFooter><Button type="button" variant="outline" disabled={poDialogBusy} onClick={() => setPoDialogOpen(false)}>{uiText("Cancel")}</Button><Button type="button" disabled={poDialogBusy || !poDialogVendorId || (poOverQtyMaterials.length > 0 && !overQtyConfirmed)} onClick={submitPoDialog}>{poDialogBusy ? uiText("Creating…") : uiText("Create PO")}</Button></DialogFooter>
      </div>
    </DialogContent></Dialog>

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><PackageCheck className="size-4 text-muted-foreground" />{uiText("3. Purchase Orders")}</CardTitle></CardHeader>
      <CardContent>
        {selectedReceiveIds.size > 1 && <div className="mb-2"><Button size="sm" disabled={busy} onClick={openMultiReceiveDialog}>{uiText(`Receive ${selectedReceiveIds.size} selected POs together`, `${selectedReceiveIds.size} chuni hui POs ek saath receive karein`)}</Button></div>}
        {loading ? <TableSkeleton cols={7} /> : <Table><TableHeader><TableRow><TableHead></TableHead><TableHead>{uiText("PO #")}</TableHead><TableHead>{uiText("Vendor")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead>{uiText("Total (excl. VAT)")}</TableHead><TableHead>{uiText("Bill")}</TableHead><TableHead>{uiText("Received")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
          {visibleOrders.map((o) => <React.Fragment key={o.id}><TableRow>
            <TableCell>{(o.status === "CREATED" || o.status === "PARTIALLY_RECEIVED") && <input type="checkbox" aria-label={uiText("Select for multi-PO receive")} checked={selectedReceiveIds.has(o.id)} disabled={busy || !!receiptIntent.current} onChange={(e) => setSelectedReceiveIds((prev) => { const next = new Set(prev); if (e.target.checked) next.add(o.id); else next.delete(o.id); return next; })} />}</TableCell>
            <TableCell>{o.poNumber} <Button type="button" size="sm" variant="outline" className="ml-1" onClick={() => setExpandedPoId((cur) => (cur === o.id ? "" : o.id))}>{expandedPoId === o.id ? uiText("Hide lines") : uiText("View lines")}</Button> <Button asChild type="button" size="sm" variant="outline" className="ml-1"><a href={`/purchasing/po/${o.id}/print`} target="_blank" rel="noreferrer">{uiText("Print / Share", "Print / Share")}</a></Button></TableCell><TableCell>{o.vendor}</TableCell>
            <TableCell><Badge variant={STATUS_VARIANT[o.status] ?? "outline"}>{o.status}</Badge>{o.status === "PENDING_OWNER_APPROVAL" && isOwner && <Button size="sm" className="ml-2" disabled={busy} onClick={() => approvePo(o.id)}>{uiText("Approve")}</Button>}{(o.status === "CREATED" || o.status === "PENDING_OWNER_APPROVAL") && !o.billUploadedAt && !o.materialReceivedAt && <Button size="sm" variant="outline" className="ml-2" disabled={busy} onClick={() => cancelPo(o.id)}>{uiText("Cancel")}</Button>}</TableCell>
            <TableCell>TSh {o.valueTsh}</TableCell>
            <TableCell>{o.billUploadedAt ? <ViewCentralBillButton poId={o.id} /> : <BillUploadInline id={o.id} onDone={load} />}</TableCell>
            <TableCell>{o.materialReceivedAt ? uiText("Yes") : (o.status === "CREATED" || o.status === "PARTIALLY_RECEIVED") ? <span className="flex flex-col items-start gap-1">{o.status === "PARTIALLY_RECEIVED" && <Badge variant="warning">{uiText("Partially received")}</Badge>}<Button size="sm" variant="outline" disabled={busy || !!receiptIntent.current} onClick={() => openReceiveDialog(o)}>{o.status === "PARTIALLY_RECEIVED" ? uiText("Receive remaining", "Baki receive karein") : uiText("Receive Material")}</Button></span> : uiText("Not receivable")}</TableCell>
            <TableCell><InvoiceInline po={o} vendorDetails={vendors.find((v) => v.id === o.vendorId)} canPay={canPay} onApprovePayment={approvePayment} onMarkPaid={markPaid} onDone={load} busy={busy} uiText={uiText} /></TableCell>
          </TableRow>
          {expandedPoId === o.id && <TableRow><TableCell colSpan={8}>
            <p className="mb-1 text-xs text-muted-foreground">{uiText("Delivery address")}: {o.warehouseAddress || uiText("not set", "set nahi hai")}</p>
            <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Qty")}</TableHead><TableHead>{uiText("Received / Accepted / Remaining")}</TableHead><TableHead>{uiText("Rate (excl. VAT)")}</TableHead><TableHead>{uiText("VAT %")}</TableHead><TableHead>{uiText("Destination")}</TableHead></TableRow></TableHeader><TableBody>
              {o.lines.map((l, i) => <TableRow key={l.id ?? i}><TableCell>{materialLabel(l.rawMaterialId)}</TableCell><TableCell>{l.qty}</TableCell><TableCell>{l.receivedQty ?? "0"} / {l.acceptedQty ?? "0"} / {l.remainingQty ?? l.qty}</TableCell><TableCell>{l.rate}</TableCell><TableCell>{l.vatPercent ?? "18"}%</TableCell><TableCell>{warehouseLabel(l.warehouseId)}</TableCell></TableRow>)}
            </TableBody></Table>
          </TableCell></TableRow>}
          </React.Fragment>)}
        </TableBody></Table>}
        {!loading && !visibleOrders.length && <EmptyState icon={PackageCheck} title={ownerApprovalFilter ? uiText("No purchase orders waiting on Owner approval.", "Koi PO Owner approval ka intezaar nahi kar raha.") : uiText("No Central purchase orders yet.")} />}
      </CardContent>
    </Card>

    <Dialog open={!!receiveFor} onOpenChange={(v) => { if (!busy && !v) setReceiveFor(null); }}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>{uiText("Receive Material — verify actual qty")}</DialogTitle><DialogDescription>{uiText("Enter what actually arrived for each line, not just what was ordered. A real batch number is mandatory for any line with a received qty above zero. Notes, Expiry date and Non-expiring are all optional — leave Expiry blank to verify it later from Warehouse & Transfers > Expiry & Batches.", "Har line ke liye jo asal me aaya hai wo likho, sirf order ki hui qty nahi. Jis line me kuch bhi received qty ho (zero se zyada) usme asli batch number dena zaroori hai. Notes, Expiry date aur Non-expiring sab optional hain — Expiry khali chhodo to baad me Warehouse & Transfers > Expiry & Batches se verify kar sakte ho.")}</DialogDescription></DialogHeader>
      {receiveFor && <div className="space-y-3">
        {/* Dec 2026 (Owner-requested UI-simplification audit): "Apply to
            all lines" quick-fill for Batch number and Expiry date — see
            applyBatchToAllLines/applyExpiryToAllLines. */}
        <div className="flex flex-wrap items-end gap-2 rounded-lg border p-2">
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Apply this Batch number to all lines", "Ye Batch number sab lines par apply karein")}</span><Input aria-label={uiText("Apply batch to all lines")} disabled={busy || !!receiptIntent.current} value={grnApplyBatch} onChange={(e) => setGrnApplyBatch(e.target.value)} /></label>
          <Button type="button" size="sm" variant="outline" disabled={busy || !!receiptIntent.current || !grnApplyBatch.trim()} onClick={applyBatchToAllLines}>{uiText("Apply", "Apply karein")}</Button>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Apply this Expiry date to all lines", "Ye Expiry date sab lines par apply karein")}</span><Input type="date" aria-label={uiText("Apply expiry to all lines")} disabled={busy || !!receiptIntent.current} value={grnApplyExpiry} onChange={(e) => setGrnApplyExpiry(e.target.value)} /></label>
          <Button type="button" size="sm" variant="outline" disabled={busy || !!receiptIntent.current || !grnApplyExpiry} onClick={applyExpiryToAllLines}>{uiText("Apply", "Apply karein")}</Button>
        </div>
        <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Destination")}</TableHead><TableHead>{uiText("Ordered qty")}</TableHead><TableHead>{uiText("Actually received qty")}</TableHead><TableHead>{uiText("Batch number")}</TableHead><TableHead>{uiText("Expiry date (optional)", "Expiry date (optional)")}</TableHead><TableHead>{uiText("Non-expiring", "Non-expiring")}</TableHead><TableHead>{uiText("Notes")}</TableHead></TableRow></TableHeader><TableBody>
          {receiveFor.lines.map((l, i) => <TableRow key={l.id}>
            <TableCell>{materialLabel(l.rawMaterialId)}</TableCell><TableCell>{warehouseLabel(l.warehouseId)}</TableCell><TableCell>{l.remainingQty ?? l.qty}</TableCell>
            <TableCell><Input required aria-label={uiText("Actually received qty")} disabled={busy || !!receiptIntent.current} value={receiveLines[i]?.qtyReceived ?? ""} onChange={(e) => setReceiveLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, qtyReceived: e.target.value } : x)))} /></TableCell>
            <TableCell><Input required={Number(receiveLines[i]?.qtyReceived || 0) > 0} aria-label={uiText("Batch number")} disabled={busy || !!receiptIntent.current} value={receiveLines[i]?.batchNo ?? ""} onChange={(e) => setReceiveLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, batchNo: e.target.value } : x)))} /></TableCell>
            <TableCell><Input type="date" aria-label={uiText("Expiry date (optional)", "Expiry date (optional)")} disabled={busy || !!receiptIntent.current || !!receiveLines[i]?.nonExpiring} value={receiveLines[i]?.expiryDate ?? ""} onChange={(e) => setReceiveLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, expiryDate: e.target.value, nonExpiring: e.target.value ? false : x.nonExpiring } : x)))} /></TableCell>
            <TableCell><label className="flex items-center gap-1 text-xs"><input type="checkbox" aria-label={uiText("Non-expiring", "Non-expiring")} disabled={busy || !!receiptIntent.current} checked={receiveLines[i]?.nonExpiring ?? false} onChange={(e) => setReceiveLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, nonExpiring: e.target.checked, expiryDate: e.target.checked ? "" : x.expiryDate } : x)))} /> {uiText("Verified", "Verified")}</label></TableCell>
            <TableCell><Input aria-label={uiText("Notes")} disabled={busy || !!receiptIntent.current} placeholder={uiText("Optional")} value={receiveLines[i]?.note ?? ""} onChange={(e) => setReceiveLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, note: e.target.value } : x)))} /></TableCell>
          </TableRow>)}
        </TableBody></Table>
        {/* Dec 2026 (Owner-requested UI-simplification audit): bulk-fill
            received qty/batch/expiry from a CSV instead of typing each
            line by hand — see importGrnCsv. */}
        <div className="max-w-md space-y-2 rounded-lg border p-3">
          <p className="text-xs font-semibold">{uiText("Bulk-fill lines (CSV)", "Lines bulk-fill karein (CSV)")}</p>
          <p className="text-xs text-muted-foreground">{uiText("Header row required: material,qtyReceived,batchNo,expiryDate,note — batchNo/expiryDate/note may be left blank. Material is matched against this PO's own lines by name.", "Header row zaroori: material,qtyReceived,batchNo,expiryDate,note — batchNo/expiryDate/note khali chhod sakte ho.")}</p>
          <textarea aria-label={uiText("GRN lines CSV data")} className="min-h-20 w-full rounded-md border border-input bg-card p-2 font-mono text-xs" placeholder="material,qtyReceived,batchNo,expiryDate,note" value={grnCsvText} onChange={(e) => setGrnCsvText(e.target.value)} disabled={busy || !!receiptIntent.current} />
          <div className="flex flex-wrap items-center gap-2">
            <input type="file" accept=".csv,text/csv,text/plain" aria-label={uiText("Choose CSV file")} disabled={busy || !!receiptIntent.current} onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; file.text().then((text) => setGrnCsvText(text)).catch(() => setGrnCsvError(uiText("Could not read that file."))); e.target.value = ""; }} />
            <Button type="button" size="sm" disabled={busy || !!receiptIntent.current || !grnCsvText.trim()} onClick={importGrnCsv}>{uiText("Fill from CSV", "CSV se fill karein")}</Button>
          </div>
          {grnCsvError && <p role="alert" className="text-destructive text-xs">{grnCsvError}</p>}
          {grnCsvResult && <p role="status" className="text-xs">{grnCsvResult}</p>}
        </div>
        <p className="text-xs text-muted-foreground">{uiText("Pre-filled with the remaining outstanding qty.")}</p>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setReceiveFor(null)}>{uiText("Cancel")}</Button><Button type="button" disabled={busy || receiveLines.some((l) => !/^\d{1,9}(\.\d{1,3})?$/.test(l.qtyReceived) || (Number(l.qtyReceived) > 0 && !l.batchNo.trim()))} onClick={() => receivePo(receiveFor, receiveLines)}>{busy ? uiText("Recording…") : uiText("Confirm Receive")}</Button></DialogFooter>
      </div>}
    </DialogContent></Dialog>

    <Dialog open={!!multiReceiveFor} onOpenChange={(v) => { if (!busy && !v) setMultiReceiveFor(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{uiText("Receive multiple POs together")}</DialogTitle><DialogDescription>{uiText("One vendor's single delivery trip covering several purchase orders — each PO still gets its own real GRN underneath, but you fill everything in one screen.", "Ek vendor ki ek hi delivery trip jisme multiple purchase orders aaye hain — har PO ka apna real GRN banta hai, bas sab kuchh ek hi screen me bhar sakte ho.")}</DialogDescription></DialogHeader>
      {multiReceiveFor && <div className="space-y-4">
        {multiReceiveFor.map((po) => <div key={po.id} className="rounded border p-3">
          <p className="mb-2 text-sm font-medium">{po.poNumber} — {po.vendor}</p>
          <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Ordered qty")}</TableHead><TableHead>{uiText("Actually received qty")}</TableHead><TableHead>{uiText("Batch number")}</TableHead><TableHead>{uiText("Expiry date (optional)", "Expiry date (optional)")}</TableHead><TableHead>{uiText("Non-expiring", "Non-expiring")}</TableHead><TableHead>{uiText("Notes")}</TableHead></TableRow></TableHeader><TableBody>
            {(multiReceiveLines[po.id] ?? []).map((l, i) => <TableRow key={l.poLineId}>
              <TableCell>{materialLabel(l.rawMaterialId)}</TableCell><TableCell>{po.lines.find((x) => x.id === l.poLineId)?.remainingQty ?? po.lines.find((x) => x.id === l.poLineId)?.qty}</TableCell>
              <TableCell><Input required aria-label={uiText("Actually received qty")} disabled={busy || !!receiptIntent.current} value={l.qtyReceived} onChange={(e) => setMultiReceiveLines((prev) => ({ ...prev, [po.id]: prev[po.id].map((x, idx) => (idx === i ? { ...x, qtyReceived: e.target.value } : x)) }))} /></TableCell>
              <TableCell><Input required={Number(l.qtyReceived || 0) > 0} aria-label={uiText("Batch number")} disabled={busy || !!receiptIntent.current} value={l.batchNo} onChange={(e) => setMultiReceiveLines((prev) => ({ ...prev, [po.id]: prev[po.id].map((x, idx) => (idx === i ? { ...x, batchNo: e.target.value } : x)) }))} /></TableCell>
              <TableCell><Input type="date" aria-label={uiText("Expiry date (optional)", "Expiry date (optional)")} disabled={busy || !!receiptIntent.current || !!l.nonExpiring} value={l.expiryDate} onChange={(e) => setMultiReceiveLines((prev) => ({ ...prev, [po.id]: prev[po.id].map((x, idx) => (idx === i ? { ...x, expiryDate: e.target.value, nonExpiring: e.target.value ? false : x.nonExpiring } : x)) }))} /></TableCell>
              <TableCell><label className="flex items-center gap-1 text-xs"><input type="checkbox" aria-label={uiText("Non-expiring", "Non-expiring")} disabled={busy || !!receiptIntent.current} checked={l.nonExpiring} onChange={(e) => setMultiReceiveLines((prev) => ({ ...prev, [po.id]: prev[po.id].map((x, idx) => (idx === i ? { ...x, nonExpiring: e.target.checked, expiryDate: e.target.checked ? "" : x.expiryDate } : x)) }))} /> {uiText("Verified", "Verified")}</label></TableCell>
              <TableCell><Input aria-label={uiText("Notes")} disabled={busy || !!receiptIntent.current} placeholder={uiText("Optional")} value={l.note} onChange={(e) => setMultiReceiveLines((prev) => ({ ...prev, [po.id]: prev[po.id].map((x, idx) => (idx === i ? { ...x, note: e.target.value } : x)) }))} /></TableCell>
            </TableRow>)}
          </TableBody></Table>
        </div>)}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setMultiReceiveFor(null)}>{uiText("Cancel")}</Button><Button type="button" disabled={busy || Object.values(multiReceiveLines).some((lines) => lines.some((l) => !/^\d{1,9}(\.\d{1,3})?$/.test(l.qtyReceived) || (Number(l.qtyReceived) > 0 && !l.batchNo.trim())))} onClick={submitMultiReceive}>{busy ? uiText("Recording…") : uiText("Confirm Receive All")}</Button></DialogFooter>
      </div>}
    </DialogContent></Dialog>

    {openGrns.length > 0 && <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-muted-foreground" />{uiText("4. Quality check — material received, awaiting decision")}</CardTitle></CardHeader>
      <CardContent>
        {openGrns.map((g) => <div key={g.id} className="mb-3 rounded border p-3">
          <p className="mb-2 text-sm font-medium">{uiText("Received by")}: {g.receivedBy}</p>
          <ul className="mb-2 text-sm text-muted-foreground">{g.lines.map((l) => <li key={l.id}>{l.name} ({l.unit}) → {warehouseLabel(l.warehouseId)} — {uiText("ordered")} {l.qtyOrdered}, {uiText("received")} {l.qtyReceived}{l.batchNo ? ` — ${uiText("batch")} ${l.batchNo}` : ""}{l.note ? ` — ${uiText("note")}: ${l.note}` : ""}</li>)}</ul>
          <Button size="sm" disabled={busy} onClick={() => openQualityDialog(g)}>{uiText("Record quality decision")}</Button>
        </div>)}
      </CardContent>
    </Card>}

    <Dialog open={!!qualityFor} onOpenChange={(v) => { if (!busy && !v) setQualityFor(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Quality check — qty failed per line")}</DialogTitle><DialogDescription>{uiText("Leave 0 for a line that fully passed. Enter how much of the received qty failed for any line with a problem — only the accepted (received minus failed) qty is credited to stock.", "Jo line poori tarah theek hai usme 0 rehne do. Jis line me problem ho usme received qty me se kitni fail hui wo likho — sirf accepted (received minus failed) qty hi stock me judti hai.")}</DialogDescription></DialogHeader>
      {qualityFor && <div className="space-y-3">
        <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Received")}</TableHead><TableHead>{uiText("Qty failed")}</TableHead></TableRow></TableHeader><TableBody>
          {qualityFor.lines.map((l) => <TableRow key={l.id}>
            <TableCell>{l.name} ({l.unit})</TableCell><TableCell>{l.qtyReceived}</TableCell>
            <TableCell><Input aria-label={uiText("Qty failed")} value={qualityFailedQty[l.id] ?? "0"} onChange={(e) => setQualityFailedQty((prev) => ({ ...prev, [l.id]: e.target.value }))} /></TableCell>
          </TableRow>)}
        </TableBody></Table>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setQualityFor(null)}>{uiText("Cancel")}</Button><Button type="button" disabled={busy} onClick={() => submitQuality(qualityFor, qualityFailedQty)}>{busy ? uiText("Saving…") : uiText("Confirm & credit stock")}</Button></DialogFooter>
      </div>}
    </DialogContent></Dialog>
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

function InvoiceInline({ po, vendorDetails, canPay, onApprovePayment, onMarkPaid, onDone, busy, uiText }: {
  po: PoRow; vendorDetails?: Vendor; canPay: boolean; busy: boolean; uiText: (en: string, hi?: string) => string;
  onApprovePayment: (id: string) => void; onMarkPaid: (id: string, paymentMethod: string) => void; onDone: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [invoiceNumber, setInvoiceNumber] = React.useState("");
  const [invoiceError, setInvoiceError] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [match, setMatch] = React.useState<{ paymentStatus: string; matched: boolean } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [paymentMethod, setPaymentMethod] = React.useState("CASH");
  // Dec 2026 (Owner-requested gap fix #6): the real recovery path out of a
  // THREE_WAY_LOCKED PO — re-record the invoice amount and re-run the
  // 3-way comparison, instead of a permanent dead end.
  const [resubmitOpen, setResubmitOpen] = React.useState(false);
  const [resubmitNumber, setResubmitNumber] = React.useState("");
  const [resubmitAmount, setResubmitAmount] = React.useState("");
  const [resubmitBusy, setResubmitBusy] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    if (po.materialReceivedAt) void requestJson<{ invoice: unknown; match: { paymentStatus: string; matched: boolean } | null }>(`/api/central-purchase/orders/${po.id}/invoice`).then((d) => { if (live) setMatch(d.match); }).catch((err) => { if (live) setInvoiceError(err instanceof Error ? err.message : "Could not load invoice"); });
    return () => { live = false; };
  }, [po]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (saving) return; setSaving(true); setInvoiceError("");
    try {
      const fd = new FormData(); fd.append("invoiceNumber", invoiceNumber); fd.append("amount", amount);
      const response = await fetch(`/api/central-purchase/orders/${po.id}/invoice`, { method: "POST", body: fd, credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Invoice was not recorded");
      setMatch(data.match); setOpen(false); onDone();
    } catch (err) { setInvoiceError(err instanceof Error ? err.message : "Invoice outcome not confirmed; reload before retrying"); }
    finally { setSaving(false); }
  }

  async function resubmit(e: React.FormEvent) {
    e.preventDefault(); if (resubmitBusy) return; setResubmitBusy(true);
    try {
      const result = await requestJson<{ match: { paymentStatus: string; matched: boolean } }>(`/api/central-purchase/orders/${po.id}/invoice/resubmit`, { method: "POST", body: JSON.stringify({ invoiceNumber: resubmitNumber, amount: resubmitAmount }) });
      setMatch(result.match); setInvoiceError(""); setResubmitOpen(false); onDone();
    } catch (err) { setInvoiceError(err instanceof Error ? err.message : "Invoice correction failed"); }
    finally { setResubmitBusy(false); }
  }

  if (po.qualityPending) return <span className="text-xs text-muted-foreground">{uiText("Complete quality for every delivery first")}</span>;
  if (invoiceError && !open && !match) return <span role="alert" className="text-xs text-destructive">{invoiceError}</span>;
  if (!po.materialReceivedAt) return <span className="text-xs text-muted-foreground">{uiText("Receive material first")}</span>;
  if (!match) return open ? <form onSubmit={submit} className="flex flex-wrap gap-1">
    {invoiceError && <span role="alert" className="w-full text-xs text-destructive">{invoiceError}</span>}
    <input required placeholder={uiText("Invoice #")} className="w-20 rounded border px-1 text-xs" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
    <input required type="number" step="0.01" placeholder={uiText("Amount")} className="w-20 rounded border px-1 text-xs" value={amount} onChange={(e) => setAmount(e.target.value)} />
    <Button size="sm" type="submit" disabled={saving}>{uiText("Save")}</Button>
  </form> : <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{uiText("Record invoice")}</Button>;

  // Dec 2026 (Owner-requested gap fix: "vendor bank details exist in Vendor
  // Master but are never shown where Accounts actually keys in the
  // payment"). Read-only — surfaced right where Approve payment/Mark paid
  // is triggered, so Accounts never has to flip back to Vendor Master mid-
  // payment to look up where the money actually goes.
  const bankDetailsBox = canPay
    ? <div className="mb-1 max-w-xs rounded border border-slate-300 bg-slate-50 p-1.5 text-xs text-slate-700">
        <p className="font-medium">{vendorDetails?.name ?? po.vendor}</p>
        <p><span className="font-medium">{uiText("Bank details")}: </span>{vendorDetails?.bankDetails || uiText("Not recorded — verify with the vendor before paying")}</p>
        {vendorDetails?.currency && <p>{uiText("Vendor currency")}: {vendorDetails.currency}</p>}
        {vendorDetails?.paymentTerms && <p><span className="font-medium">{uiText("Payment terms")}: </span>{vendorDetails.paymentTerms}</p>}
        {vendorDetails?.vrn && <p><span className="font-medium">{uiText("VRN")}: </span>{vendorDetails.vrn}</p>}
      </div>
    : null;

  // Dec 2026 (Owner-requested gap fix #6): a LOCKED PO is no longer a
  // permanent dead end — "Correct invoice" re-runs the 3-way match. Also
  // names the real worked-example cause (a PO line left with rate 0) so
  // the user isn't left guessing which side was actually wrong.
  if (match.paymentStatus === "THREE_WAY_LOCKED") return <span className="inline-flex flex-col items-start gap-1">
    {invoiceError && <span role="alert" className="text-xs text-destructive">{invoiceError}</span>}
    <Badge variant="destructive">{uiText("3-way mismatch")}</Badge>
    {!resubmitOpen
      ? <Button size="sm" variant="outline" onClick={() => setResubmitOpen(true)}>{uiText("Correct invoice")}</Button>
      : <form onSubmit={resubmit} className="space-y-1 rounded border p-2">
          <p className="max-w-xs text-xs text-muted-foreground">{uiText("Re-enter the real vendor invoice number/amount and the 3-way match will be re-checked. If the mismatch is actually because this PO's own rate was wrong (e.g. left as 0), the invoice amount should be re-recorded to match the real GRN-accepted value instead — this does not edit the PO's own locked rate.", "Vendor ka real invoice number/amount dobara daalein, 3-way match phir se check hoga. Agar mismatch is PO ke apne rate ki galti se hai (jaise 0 rah gaya), to invoice amount ko real GRN-accepted value ke barabar dobara record karein — isse PO ka locked rate edit nahi hota.")}</p>
          <input required placeholder={uiText("Invoice #")} className="w-20 rounded border px-1 text-xs" value={resubmitNumber} onChange={(e) => setResubmitNumber(e.target.value)} />
          <input required type="number" step="0.01" placeholder={uiText("Amount")} className="w-20 rounded border px-1 text-xs" value={resubmitAmount} onChange={(e) => setResubmitAmount(e.target.value)} />
          <span className="flex gap-1"><Button size="sm" type="submit" disabled={resubmitBusy}>{resubmitBusy ? uiText("Saving…") : uiText("Re-check match")}</Button><Button size="sm" type="button" variant="outline" onClick={() => setResubmitOpen(false)}>{uiText("Cancel")}</Button></span>
        </form>}
  </span>;
  if (match.paymentStatus === "PENDING" && canPay) return <span className="inline-flex flex-col items-start gap-1">{bankDetailsBox}<Button size="sm" disabled={busy} onClick={() => onApprovePayment(po.id)}>{uiText("Approve payment")}</Button></span>;
  if (match.paymentStatus === "APPROVED" && canPay) return <span className="inline-flex flex-col items-start gap-1">
    {bankDetailsBox}
    <span className="inline-flex items-center gap-1">
    <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="h-8 w-28 text-xs">
      <option value="CASH">{uiText("Cash")}</option>
      <option value="BANK_TRANSFER">{uiText("Bank transfer")}</option>
      <option value="CHEQUE">{uiText("Cheque")}</option>
      <option value="MOBILE_MONEY">{uiText("Mobile money")}</option>
      <option value="CC">{uiText("Credit/Debit Card")}</option>
    </Select>
    <Button size="sm" disabled={busy} onClick={() => onMarkPaid(po.id, paymentMethod)}>{uiText("Mark paid")}</Button>
    </span>
  </span>;
  // Dec 2026 (Owner-requested purchase-flow spec: clearer "Pay Later" label).
  // PENDING here just means no payment method has been recorded yet — the
  // vendor is effectively being paid later, so show that in plain words
  // instead of the bare enum value for anyone without ACCOUNTS_EXPENSES.
  const STATUS_LABEL: Record<string, string> = { PENDING: uiText("Pending (Pay Later)", "Pending (Baad me Pay)"), THREE_WAY_LOCKED: uiText("3-way mismatch"), APPROVED: uiText("Approved — awaiting payment", "Approved — payment baaki"), PAID: uiText("Paid") };
  return <Badge variant={match.paymentStatus === "PAID" ? "success" : "outline"}>{STATUS_LABEL[match.paymentStatus] ?? match.paymentStatus}</Badge>;
}
