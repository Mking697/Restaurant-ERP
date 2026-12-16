"use client";
import { useUiCopy } from "@/lib/ui-copy";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { CentralStockPanel, RawMaterialItemMasterPanel } from "./central-stock-panel";
import { PreparedBatchPanel } from "./prepared-batch-panel";
import { BaseKitchenProductionPanel, BaseKitchenItemMasterPanel } from "./base-kitchen-production-panel";
import { BaseKitchenDispatchPanel } from "./base-kitchen-dispatch-panel";
import { BaseKitchenMaterialRequestsPanel } from "./base-kitchen-material-requests-panel";
import { BatchPanel } from "../inventory/batch-panel";
import { computeReceivePayload } from "@/lib/receive-transfer";
import { TableSkeleton } from "@/components/ui/skeleton";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatCard } from "@/components/dashboard/enhanced-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useConfirm } from "@/components/confirm-dialog";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { Truck, Warehouse as WarehouseIcon, PackageCheck, Trash2, Pencil, Store, ClipboardList, Boxes } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { ExportButton } from "@/components/export-button";

interface WarehouseRow { id: string; type: "CENTRAL" | "BRANCH" | "BASE_KITCHEN"; branchId: string | null; name: string; address?: string; createdAt: string; }
interface Allocation { id: string; batchNo: string; expiryDate: string | null; expiryStatus: string; qtyDispatched: string; qtyReceived: string | null; }
interface TransferRow { allocations: Allocation[]; id: string; fromWarehouseId: string; toWarehouseId: string; rawMaterialId: string; qtyDispatched: string; qtyReceived: string | null; status: "DISPATCHED" | "RECEIVED" | "CANCELLED"; dispatchedAt: string; receivedAt: string | null; }
interface RawMaterialRow { id: string; name: string; unit: string; sourceWarehouseType?: "CENTRAL" | "BASE_KITCHEN"; description?: string; brand?: string; category?: string; price?: string | null; isActive?: boolean; }
interface PendingRequirementRow { kind: "INDENT" | "REQUISITION"; lineId: string; branchId: string; branchName: string; rawMaterialId: string; materialName: string; unit: string; qtyRequested: string; qtyIssued: string; qtyRemaining: string; raisedAt: string; }

const STATUS_VARIANT: Record<string, "warning" | "success" | "destructive"> = { DISPATCHED: "warning", RECEIVED: "success", CANCELLED: "destructive" };

// Dec 2026 (Owner-requested UI-simplification audit): the raw HELD/
// unverified-expiry dispatch-block error from allocateLocatedConsume
// ("Insufficient NON-EXPIRED verified batch stock...") is correct but
// unreadable for a dispatcher — rewrite it to plain language here, in the
// component that actually displays it, while keeping the exact original
// text available behind a collapsed "Technical details" toggle (both for
// debugging and so nothing that greps for the raw string breaks).
function isUnverifiedExpiryBlock(message: string): boolean {
  return /NON-EXPIRED verified batch stock/i.test(message) || /requires Owner reconciliation/i.test(message);
}
function DispatchBlockError({ message, uiText }: { message: string; uiText: (en: string, hi?: string) => string }) {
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

export default function WarehousePage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const { branches } = useBranches();
  const allowed = hasCurrentModule(actor, "WAREHOUSE_TRANSFER");
  const isOwner = actor.role === "SUPER_ADMIN";

  const [baseKitchenTab, setBaseKitchenTab] = React.useState("inventory");
  const [centralTab, setCentralTab] = React.useState("inventory");
  const [outerTab, setOuterTab] = React.useState("central-warehouse");
  // Dec 2026 (Owner-requested deep link): a Dashboard quick-link ("Goods
  // Receive") navigates to /warehouse?view=branch-stores so a Branch
  // Manager lands directly on the Branch Stores tab (and its Incoming
  // Deliveries section) instead of the default Central Warehouse tab.
  const searchParams = useSearchParams();
  React.useEffect(() => {
    if (searchParams.get("view") === "branch-stores") setOuterTab("branch-stores");
  }, [searchParams]);
  const [storedWarehouses, setWarehouses] = React.useState<WarehouseRow[]>([]);
  const [storedTransfers, setTransfers] = React.useState<TransferRow[]>([]);
  const [storedMaterials, setMaterials] = React.useState<RawMaterialRow[]>([]);
  const [storedCentralRequirements, setCentralRequirements] = React.useState<PendingRequirementRow[]>([]);
  const [storedBaseKitchenRequirements, setBaseKitchenRequirements] = React.useState<PendingRequirementRow[]>([]);
  const [valuation, setValuation] = React.useState<{ central: { itemCount: number; totalValue: number; ratesMissingForCount: number; atRiskValue: number; valueUnknownForCount: number; nearExpiryValue: number; lowStockCount: number; topItems: { name: string; value: number }[]; staleCount: number; staleValue: number; allItems: { name: string; qty: number; value: number }[]; dayOverDayPercent: number | null; weekOverWeekPercent: number | null }; baseKitchen: { itemCount: number; totalValue: number; ratesMissingForCount: number; atRiskValue: number; valueUnknownForCount: number; nearExpiryValue: number; lowStockCount: number; topItems: { name: string; value: number }[]; staleCount: number; staleValue: number; allItems: { name: string; qty: number; value: number }[]; dayOverDayPercent: number | null; weekOverWeekPercent: number | null }; branchStores: { itemCount: number; totalValue: number; ratesMissingForCount: number; lowStockCount: number }; nearExpiryWarningConfigured: boolean } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");

  const [whOpen, setWhOpen] = React.useState(false);
  const [whType, setWhType] = React.useState<"CENTRAL" | "BRANCH" | "BASE_KITCHEN">("CENTRAL");
  const [whName, setWhName] = React.useState("");
  const [whBranchId, setWhBranchId] = React.useState("");
  const [whBusy, setWhBusy] = React.useState(false);

  const [dispatchOpen, setDispatchOpen] = React.useState(false);
  const [fromWarehouseId, setFromWarehouseId] = React.useState("");
  const [toWarehouseId, setToWarehouseId] = React.useState("");
  const [rawMaterialId, setRawMaterialId] = React.useState("");
  const [qtyDispatched, setQtyDispatched] = React.useState("1");
  const [dispatchBusy, setDispatchBusy] = React.useState(false);
  const [approvedIndents, setApprovedIndents] = React.useState<{ id: string; branchId: string; indentNumber: string; lines: { id: string; rawMaterialId: string; qty: string; name: string; unit: string }[] }[]>([]);
  const [indentLineId, setIndentLineId] = React.useState("");
  const [requisitionLineId, setRequisitionLineId] = React.useState("");
  // Nov 2026 (real-use audit, GAP: ad-hoc dispatch with no requisition/
  // indent had no guard). A dispatch not linked to an indent line now
  // needs an APPROVED ad-hoc request from the destination branch's own
  // Branch Manager — this panel lists them for the selected destination
  // branch, and a "Request ad-hoc approval" action creates a new one when
  // none exists yet.
  interface AdHocRequestRow { id: string; branchId: string; rawMaterialId: string; qty: string; status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "CONSUMED"; reasonNote: string; createdAt: string; }
  const [adHocRequests, setAdHocRequests] = React.useState<AdHocRequestRow[]>([]);
  const [adHocRequestId, setAdHocRequestId] = React.useState("");
  const [adHocBusy, setAdHocBusy] = React.useState(false);
  const [decideBusyId, setDecideBusyId] = React.useState("");
  const loadAdHocRequests = React.useCallback(() => {
    requestJson<{ requests: AdHocRequestRow[] }>("/api/stock-transfers/ad-hoc-requests" + (selected !== "all" ? `?branchId=${encodeURIComponent(selected)}` : "")).then((data) => setAdHocRequests(data.requests ?? [])).catch(() => setAdHocRequests([]));
  }, [selected]);

  const [receiveId, setReceiveId] = React.useState("");
  const [qtyReceived, setQtyReceived] = React.useState("");
  const [lotCounts, setLotCounts] = React.useState<Record<string, string>>({});
  const [receiveBusy, setReceiveBusy] = React.useState(false);
  const [receiveResult, setReceiveResult] = React.useState<{ variance: string } | null>(null);
  const [deleteBusyId, setDeleteBusyId] = React.useState("");
  const [renameTarget, setRenameTarget] = React.useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [renameBusyId, setRenameBusyId] = React.useState("");
  const { confirm, ConfirmHost } = useConfirm();

  const transfersUrl = "/api/stock-transfers" + (selected !== "all" ? `?branchId=${encodeURIComponent(selected)}` : "");
  const scopeKey = JSON.stringify([actor.id, actor.ready, actor.authenticated, actor.error, actor.role, actor.branchId, actor.moduleAccess, selected]);
  const live = React.useRef(scopeKey); live.current = scopeKey;
  const current = () => live.current === scopeKey && allowed;
  const [loadedScope, setLoadedScope] = React.useState("");
  const readVersion = React.useRef(0);
  const warehouses = loadedScope === scopeKey && allowed ? storedWarehouses : [];
  const transfers = loadedScope === scopeKey && allowed ? storedTransfers : [];
  const centralRequirements = loadedScope === scopeKey && allowed ? storedCentralRequirements : [];
  const baseKitchenRequirements = loadedScope === scopeKey && allowed ? storedBaseKitchenRequirements : [];
  const materials = loadedScope === scopeKey && allowed ? storedMaterials : [];

  const loadAll = React.useCallback(async () => {
    const token = ++readVersion.current;
    if (!current()) return;
    setLoading(true); setError("");
    try {
      const [wh, tr, mat, centralReq, bkReq, val] = await Promise.all([
        requestJson<{ warehouses: WarehouseRow[] }>("/api/warehouses"),
        requestJson<{ stockTransfers: TransferRow[] }>(transfersUrl),
        requestJson<{ rawMaterials: RawMaterialRow[] }>("/api/raw-materials"),
        requestJson<{ requirements: PendingRequirementRow[] }>("/api/warehouses/pending-requirements?type=CENTRAL"),
        requestJson<{ requirements: PendingRequirementRow[] }>("/api/warehouses/pending-requirements?type=BASE_KITCHEN"),
        requestJson<{ central: { itemCount: number; totalValue: number; ratesMissingForCount: number; atRiskValue: number; valueUnknownForCount: number; nearExpiryValue: number; lowStockCount: number; topItems: { name: string; value: number }[]; staleCount: number; staleValue: number; allItems: { name: string; qty: number; value: number }[]; dayOverDayPercent: number | null; weekOverWeekPercent: number | null }; baseKitchen: { itemCount: number; totalValue: number; ratesMissingForCount: number; atRiskValue: number; valueUnknownForCount: number; nearExpiryValue: number; lowStockCount: number; topItems: { name: string; value: number }[]; staleCount: number; staleValue: number; allItems: { name: string; qty: number; value: number }[]; dayOverDayPercent: number | null; weekOverWeekPercent: number | null }; branchStores: { itemCount: number; totalValue: number; ratesMissingForCount: number; lowStockCount: number }; nearExpiryWarningConfigured: boolean }>("/api/warehouses/valuation"),
      ]);
      if (!current() || token !== readVersion.current) return;
      setLoadedScope(scopeKey); setWarehouses(wh.warehouses); setTransfers(tr.stockTransfers); setMaterials(mat.rawMaterials);
      setCentralRequirements(centralReq.requirements ?? []); setBaseKitchenRequirements(bkReq.requirements ?? []); setValuation(val);
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Load failed"); }
    finally { if (current()) setLoading(false); }
  }, [transfersUrl, scopeKey, allowed]);

  React.useEffect(() => { setWhOpen(false); setDispatchOpen(false); setReceiveId(""); setMessage(""); setError(""); setWhBusy(false); setDispatchBusy(false); setReceiveBusy(false); if (allowed) { void loadAll(); loadAdHocRequests(); } return () => { readVersion.current++; }; }, [allowed, scopeKey, loadAll, loadAdHocRequests]);

  const centralWarehouses = warehouses.filter((w) => w.type === "CENTRAL");
  const baseKitchenWarehouses = warehouses.filter((w) => w.type === "BASE_KITCHEN");
  const branchWarehouses = warehouses.filter((w) => w.type === "BRANCH");
  const myBranchWarehouse = branchWarehouses.find((w) => w.branchId === (isOwner ? selected : actor.branchId));
  const warehouseLabel = (id: string) => warehouses.find((w) => w.id === id)?.name ?? id;
  const materialLabel = (id: string) => { const m = materials.find((x) => x.id === id); return m ? `${m.name} (${m.unit})` : id; };
  const branchLabel = (branchId: string | null) => branches.find((b) => b.id === branchId)?.name ?? (branchId ? branchId : "—");

  async function createWarehouse(e: React.FormEvent) {
    e.preventDefault(); if (!current() || whBusy) return; setWhBusy(true); setError(""); setMessage("");
    try {
      await requestJson("/api/warehouses", { method: "POST", body: JSON.stringify(whType === "BRANCH" ? { type: "BRANCH", name: whName, branchId: whBranchId } : { type: whType, name: whName }) });
      if (!current()) return;
      setWhOpen(false); setWhName(""); setWhBranchId(""); setMessage(uiText("Warehouse created."));
      await loadAll();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Save failed"); }
    finally { if (current()) setWhBusy(false); }
  }

  async function dispatchTransfer(e: React.FormEvent) {
    e.preventDefault(); if (!current() || dispatchBusy) return; setDispatchBusy(true); setError("");
    try {
      await requestJson("/api/stock-transfers", { method: "POST", body: JSON.stringify({ fromWarehouseId, toWarehouseId, rawMaterialId, qtyDispatched, ...(indentLineId ? { indentLineId } : requisitionLineId ? { requisitionLineId } : { adHocRequestId }) }) });
      if (!current()) return;
      setDispatchOpen(false); setQtyDispatched("1"); setRawMaterialId(""); setIndentLineId(""); setRequisitionLineId(""); setAdHocRequestId(""); setMessage(uiText("Transfer dispatched.", "Transfer dispatch ho gaya."));
      await loadAll(); loadAdHocRequests();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Dispatch failed"); }
    finally { if (current()) setDispatchBusy(false); }
  }

  // Quick-dispatch from a Pending Requirement row — prefills the same
  // Dispatch Transfer dialog instead of making the dispatcher re-find the
  // material/branch/qty/link manually.
  //
  // Nov 2026 fix: this used to leave fromWarehouseId to the separate
  // "auto-suggest From on material change" effect below, whose dependency
  // array only re-runs on a dispatchOpen FALSE->TRUE transition — if the
  // dialog was already open (or the effect simply hadn't re-run yet before
  // paint), the Select's value matched no real <option>, showing the
  // placeholder "No matching warehouse yet" even though a real warehouse
  // existed. Set it directly here instead of depending on that effect.
  function dispatchRequirement(req: PendingRequirementRow, sourceWarehouses: WarehouseRow[]) {
    if (!current()) return;
    setError(""); setRawMaterialId(req.rawMaterialId); setQtyDispatched(req.qtyRemaining);
    setFromWarehouseId(sourceWarehouses[0]?.id ?? "");
    const branchWh = warehouses.find((w) => w.type === "BRANCH" && w.branchId === req.branchId);
    setToWarehouseId(branchWh?.id ?? "");
    setIndentLineId(req.kind === "INDENT" ? req.lineId : "");
    setRequisitionLineId(req.kind === "REQUISITION" ? req.lineId : "");
    setAdHocRequestId("");
    setDispatchOpen(true);
  }

  // Dec 2026 real-use follow-up (Owner-requested 2-tab restructure): the
  // Dispatch Transfer dialog is shared between the Central Warehouse and
  // Base Kitchen "Stock Transfer" sub-tabs — each has its own trigger
  // button (not a single global one in the header anymore), and opening
  // it from either tab pre-selects a sensible default material/source
  // for that warehouse type instead of leaving a cross-type default.
  function openDispatchFor(type: "CENTRAL" | "BASE_KITCHEN") {
    if (!current()) return;
    setError("");
    const sourceList = type === "CENTRAL" ? centralWarehouses : baseKitchenWarehouses;
    const matchingMaterial = materials.find((m) => (m.isActive !== false && (m.sourceWarehouseType ?? "CENTRAL") === type));
    setRawMaterialId(matchingMaterial?.id ?? "");
    setFromWarehouseId(sourceList[0]?.id ?? "");
    setToWarehouseId(myBranchWarehouse?.id ?? "");
    setQtyDispatched("1"); setIndentLineId(""); setRequisitionLineId(""); setAdHocRequestId("");
    setDispatchOpen(true);
  }

  // Nov 2026: optional fulfillment of an approved branch Indent — a raw
  // material Indent no longer becomes a vendor PO (see Purchase & GRN); this
  // lists APPROVED indents for the selected destination branch so the
  // dispatch can be linked to one, letting the indent auto-close once fully
  // received (src/lib/server/purchase.ts's maybeCloseFulfilledIndent).
  const destinationBranchId = branchWarehouses.find((w) => w.id === toWarehouseId)?.branchId ?? "";
  React.useEffect(() => {
    if (!dispatchOpen || !destinationBranchId) { setApprovedIndents([]); return; }
    let active = true;
    requestJson<{ indents: typeof approvedIndents }>(`/api/purchase/orders/approved-indents?branchId=${encodeURIComponent(destinationBranchId)}`)
      .then((data) => { if (active) setApprovedIndents(data.indents); })
      .catch(() => { if (active) setApprovedIndents([]); });
    return () => { active = false; };
  }, [dispatchOpen, destinationBranchId]);
  const indentLineChoices = approvedIndents.flatMap((ind) => ind.lines.filter((line) => (line as { lineType?: string }).lineType !== "PREPARED").map((line) => ({ ...line, indentShort: ind.indentNumber ? `#${ind.indentNumber}` : ind.id.slice(0, 8) })));

  // Owner's 8-point real-use-audit spec, point #1 (Nov 2026): auto-suggest
  // the correct "From" warehouse the moment a material is picked — a
  // BASE_KITCHEN-tagged material can only actually dispatch from the Base
  // Kitchen, a CENTRAL-tagged one only from a CENTRAL warehouse (enforced
  // server-side too; this is just keeping the form from offering a choice
  // that will be rejected).
  const selectedMaterialSource = materials.find((m) => m.id === rawMaterialId)?.sourceWarehouseType ?? "CENTRAL";
  const fromOptions = selectedMaterialSource === "BASE_KITCHEN" ? baseKitchenWarehouses : centralWarehouses;
  React.useEffect(() => {
    if (!dispatchOpen) return;
    setFromWarehouseId(fromOptions[0]?.id ?? "");
  }, [dispatchOpen, selectedMaterialSource, fromOptions.length]);

  // Nov 2026 (real-use audit): the ad-hoc approvals actually usable for
  // THIS dispatch right now — APPROVED, for the exact destination branch
  // and raw material currently selected in the dialog.
  const usableAdHocRequests = adHocRequests.filter((r) => r.status === "APPROVED" && r.branchId === destinationBranchId && r.rawMaterialId === rawMaterialId);
  const pendingAdHocRequests = adHocRequests.filter((r) => r.status === "PENDING_APPROVAL");
  const canDecideAdHoc = (r: AdHocRequestRow) => isOwner || actor.branchId === r.branchId;
  React.useEffect(() => {
    if (indentLineId) { setAdHocRequestId(""); return; }
    setAdHocRequestId(usableAdHocRequests[0]?.id ?? "");
  }, [indentLineId, destinationBranchId, rawMaterialId, adHocRequests]);

  async function requestAdHocApproval() {
    if (!current() || adHocBusy || !destinationBranchId || !rawMaterialId) return;
    setAdHocBusy(true); setError("");
    try {
      await requestJson("/api/stock-transfers/ad-hoc-requests", { method: "POST", body: JSON.stringify({ branchId: destinationBranchId, rawMaterialId, qty: qtyDispatched }) });
      if (!current()) return;
      setMessage(uiText("Ad-hoc approval request sent to the branch.", "Branch ko ad-hoc approval request bhej di gayi."));
      loadAdHocRequests();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Request failed"); }
    finally { if (current()) setAdHocBusy(false); }
  }

  async function decideAdHoc(id: string, approve: boolean) {
    if (!current() || decideBusyId) return;
    setDecideBusyId(id); setError("");
    try {
      await requestJson(`/api/stock-transfers/ad-hoc-requests/${id}/decide`, { method: "POST", body: JSON.stringify({ decision: approve ? "APPROVE" : "REJECT" }) });
      if (!current()) return;
      loadAdHocRequests();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Decision failed"); }
    finally { if (current()) setDecideBusyId(""); }
  }

  async function receiveTransfer() {
    if (!receiveId || !current() || receiveBusy) return;
    const transfer = transfers.find(t => t.id === receiveId);
    if (!transfer) return;
    const result = computeReceivePayload(transfer.allocations ?? [], lotCounts, qtyReceived, transfer.qtyDispatched);
    if (!result.ok) { setError("Enter valid received counts within each dispatched lot quantity."); return; }
    setReceiveBusy(true); setError(""); setReceiveResult(null);
    try {
      const data = await requestJson<{ stockTransfer: TransferRow; variance: string }>(`/api/stock-transfers/${receiveId}/receive`, { method: "POST", body: JSON.stringify(result.body) });
      if (!current()) return;
      setReceiveResult({ variance: data.variance });
      await loadAll();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Receive failed"); }
    finally { if (current()) setReceiveBusy(false); }
  }

  // Dec 2026 (Owner-requested, extracted shared row renderer): same exact
  // "Receive"/"Confirm Receipt" row used by both the Central/Base Kitchen
  // "Stock Transfer" sub-tab AND the new "Incoming Deliveries" section on
  // the "Branch Stores" tab below — one definition, so both locations can
  // never drift apart.
  function transferRow(t: TransferRow) {
    return <TableRow key={t.id} className={t.status === "DISPATCHED" ? "border-l-2 border-l-warning" : t.status === "CANCELLED" ? "border-l-2 border-l-destructive" : "border-l-2 border-l-success"}>
      <TableCell>{materialLabel(t.rawMaterialId)}</TableCell>
      <TableCell>{warehouseLabel(t.fromWarehouseId)}</TableCell>
      <TableCell>{warehouseLabel(t.toWarehouseId)}</TableCell>
      <TableCell>{t.qtyDispatched}</TableCell>
      <TableCell>{t.qtyReceived ?? "—"}{t.qtyReceived && Number(t.qtyReceived) < Number(t.qtyDispatched) && <Badge variant="destructive" className="ml-2">{uiText("shortfall")}</Badge>}</TableCell>
      <TableCell><Badge variant={STATUS_VARIANT[t.status]}>{t.status}</Badge></TableCell>
      <TableCell>{t.status === "DISPATCHED" && <Dialog open={receiveId === t.id} onOpenChange={(v) => { setReceiveId(v ? t.id : ""); setQtyReceived(v ? t.qtyDispatched : ""); setLotCounts(Object.fromEntries((t.allocations ?? []).map(l => [l.id, l.qtyDispatched]))); setReceiveResult(null); setError(""); }}>
        <DialogTrigger asChild><Button size="sm" variant="outline"><PackageCheck className="size-4" /> {uiText("Receive")}</Button></DialogTrigger>
        <DialogContent><DialogHeader><DialogTitle>{uiText("Confirm Receipt")}</DialogTitle><DialogDescription>{uiText("Enter the actual quantity received — any shortfall vs dispatched is recorded as transit variance.")}</DialogDescription></DialogHeader>
          {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
          {(t.allocations ?? []).length ? <fieldset disabled={receiveBusy} className="space-y-2"><p>{uiText("Count each original lot separately. Full dispatched quantities are prefilled; change exact lots for a shortfall.")}</p>{t.allocations.map(lot => <label key={lot.id} className="block space-y-1 text-xs"><span>{lot.batchNo} — {uiText("Original expiry")}: {lot.expiryDate?.slice(0, 10) ?? lot.expiryStatus}; {uiText("Dispatched")}: {lot.qtyDispatched}</span><Input aria-label={`Received quantity for lot ${lot.id}`} type="number" min="0" max={lot.qtyDispatched} step="0.001" value={lotCounts[lot.id] ?? lot.qtyDispatched} onChange={e => setLotCounts(prev => ({ ...prev, [lot.id]: e.target.value }))} /></label>)}</fieldset> : <label className="block space-y-1 text-xs font-medium"><span>{uiText("Qty received")}</span><Input type="number" min="0" max={t.qtyDispatched} step="0.001" value={qtyReceived} onChange={(e) => setQtyReceived(e.target.value)} /></label>}
          {receiveResult && <p className={Number(receiveResult.variance) > 0 ? "text-destructive text-sm" : "text-sm"}>{uiText("Variance:")} {receiveResult.variance}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setReceiveId("")}>{uiText("Close")}</Button><Button disabled={receiveBusy} onClick={receiveTransfer}>{receiveBusy ? uiText("Confirming…") : uiText("Confirm Receipt")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>}</TableCell>
    </TableRow>;
  }

  async function deleteWarehouse(w: WarehouseRow) {
    if (!current() || deleteBusyId) return;
    setDeleteBusyId(w.id); setError(""); setMessage("");
    try {
      const check = await requestJson<{ canDelete: boolean; dependencies: { group: string; count: number }[] }>(`/api/warehouses/${encodeURIComponent(w.id)}/deletion-check`);
      if (!current()) return;
      if (!check.canDelete) {
        setError(uiText("Cannot delete: ") + check.dependencies.map(d => `${d.group} (${d.count})`).join(", ") + uiText(" still reference this warehouse. Move or clear those first.", " ab bhi is warehouse se jude hain. Pehle unhe move ya clear karo."));
        return;
      }
      const ok = await confirm({
        title: uiText(`Delete warehouse "${w.name}"?`),
        description: uiText("This cannot be undone. No linked records were found, so this delete is safe.", "Ise undo nahi kar sakte. Koi linked records nahi mile, isliye yeh delete safe hai."),
        confirmLabel: uiText("Delete"),
        destructive: true,
      });
      if (!ok || !current()) return;
      await requestJson(`/api/warehouses/${encodeURIComponent(w.id)}`, { method: "DELETE" });
      if (!current()) return;
      setMessage(uiText("Warehouse deleted."));
      await loadAll();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Delete failed"); }
    finally { if (current()) setDeleteBusyId(""); }
  }

  async function saveRename() {
    if (!current() || !renameTarget || renameBusyId) return;
    const name = renameValue.trim();
    if (!name) { setError(uiText("Name cannot be blank", "Name khaali nahi ho sakta")); return; }
    setRenameBusyId(renameTarget.id); setError(""); setMessage("");
    try {
      await requestJson(`/api/warehouses/${encodeURIComponent(renameTarget.id)}`, { method: "PATCH", body: JSON.stringify({ name }) });
      if (!current()) return;
      setMessage(uiText("Warehouse renamed.", "Warehouse ka naam badal diya."));
      setRenameTarget(null);
      await loadAll();
    } catch (err) { if (current()) setError(err instanceof Error ? err.message : "Rename failed"); }
    finally { if (current()) setRenameBusyId(""); }
  }

  // Dec 2026 Owner-requested restructure: the page used to be organised by
  // FUNCTION first (Stock Transfers / Warehouses / Central Purchase / Base
  // Kitchen Purchase) with Central vs Base Kitchen buried as a sub-tab only
  // inside "Warehouses". Flipped to organise by LOCATION first — Central
  // Warehouse and Base Kitchen are now the only two top-level tabs, and
  // each gets the identical 4-way split (Inventory / Stock Transfer /
  // Purchase / Pending Request) so both supply points look and work the
  // same way.
  function renderStockTransferTab(type: "CENTRAL" | "BASE_KITCHEN", list: TransferRow[]) {
    return <>
      <div className="mb-4">
        <Button size="sm" onClick={() => openDispatchFor(type)}><Truck className="size-4" /> {uiText("Dispatch Transfer")}</Button>
      </div>
      <Card><CardContent className="pt-5">
        {loading ? <TableSkeleton cols={7} /> : <Table><TableHeader><TableRow><TableHead>{uiText("Material")}</TableHead><TableHead>{uiText("From")}</TableHead><TableHead>{uiText("To")}</TableHead><TableHead>{uiText("Dispatched")}</TableHead><TableHead>{uiText("Received")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
          {list.map(transferRow)}
        </TableBody></Table>}
        {!loading && !list.length && <EmptyState icon={Truck} title={uiText("No stock transfers in this scope.")} />}
      </CardContent></Card>
      {pendingAdHocRequests.filter(canDecideAdHoc).length > 0 && <Card className="mt-4"><CardContent className="pt-5 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><ClipboardList className="size-4 text-muted-foreground" />{uiText("Ad-hoc Dispatch Approvals Pending", "Pending Ad-hoc Dispatch Approvals")}</h3>
        <p className="text-xs text-muted-foreground">{uiText("Central Warehouse wants to send your branch stock it did not request — approve only if you actually want it.", "Central Warehouse aapki branch ko aisa stock bhejna chahta hai jo request nahi kiya gaya — tabhi approve karein jab aapko wo chahiye ho.")}</p>
        <Table><TableHeader><TableRow><TableHead>{uiText("Branch")}</TableHead><TableHead>{uiText("Material")}</TableHead><TableHead>{uiText("Qty")}</TableHead><TableHead>{uiText("Reason")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
          {pendingAdHocRequests.filter(canDecideAdHoc).map((r) => <TableRow key={r.id}>
            <TableCell>{branchLabel(r.branchId)}</TableCell>
            <TableCell>{materialLabel(r.rawMaterialId)}</TableCell>
            <TableCell>{r.qty}</TableCell>
            <TableCell>{r.reasonNote || "—"}</TableCell>
            <TableCell className="flex gap-2">
              <Button size="sm" disabled={decideBusyId === r.id} onClick={() => decideAdHoc(r.id, true)}>{uiText("Approve")}</Button>
              <Button size="sm" variant="outline" disabled={decideBusyId === r.id} onClick={() => decideAdHoc(r.id, false)}>{uiText("Reject")}</Button>
            </TableCell>
          </TableRow>)}
        </TableBody></Table>
      </CardContent></Card>}
    </>;
  }

  function renderWarehouseTypeWorkspace(type: "CENTRAL" | "BASE_KITCHEN") {
    const typeWarehouses = type === "CENTRAL" ? centralWarehouses : baseKitchenWarehouses;
    const typeTransfers = transfers.filter((t) => typeWarehouses.some((w) => w.id === t.fromWarehouseId));
    const requirements = type === "CENTRAL" ? centralRequirements : baseKitchenRequirements;
    const label = type === "CENTRAL" ? uiText("Central Warehouse") : uiText("Base Kitchen");
    const noWarehouseMsg = type === "CENTRAL" ? uiText("No Central Warehouse yet — create one.", "Abhi tak koi Central Warehouse nahi — ek banao.") : uiText("No Base Kitchen warehouse yet — only one is ever needed; create it once.", "Abhi tak koi Base Kitchen warehouse nahi — sirf ek hi chahiye; ek baar banao.");
    return <Tabs defaultValue="inventory" value={type === "BASE_KITCHEN" ? baseKitchenTab : centralTab} onValueChange={type === "BASE_KITCHEN" ? setBaseKitchenTab : setCentralTab}>
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="inventory">{uiText("Inventory")}</TabsTrigger>
        <TabsTrigger value="item-master" title={uiText("Raw material catalog", "Raw material catalog")}>{uiText("Item Master")}</TabsTrigger>
        <TabsTrigger value="warehouses">{uiText("Warehouses")}</TabsTrigger>
        <TabsTrigger value="expiry">{uiText("Expiry & Batches", "Expiry aur Batches")}</TabsTrigger>
        <TabsTrigger value="transfer">{uiText("Stock Transfer")}</TabsTrigger>
        <TabsTrigger value="pending" title={uiText("Requests from branches for you to send stock", "Branches se stock bhejne ki requests")}>{uiText("Branches waiting on dispatch", "Dispatch ka intezaar kar rahi branches")}</TabsTrigger>
        {type === "BASE_KITCHEN" && <TabsTrigger value="production">{uiText("Catalog & Production", "Catalog aur production")}</TabsTrigger>}
        {type === "BASE_KITCHEN" && <TabsTrigger value="prepared-dispatch">{uiText("Prepared Dispatch", "Taiyar stock dispatch")}</TabsTrigger>}
        {type === "BASE_KITCHEN" && <TabsTrigger value="prepared-lots">{uiText("Prepared Lots & Expiry", "Taiyar lots aur expiry")}</TabsTrigger>}
        <TabsTrigger value="material-requests">{type === "BASE_KITCHEN" ? uiText("Request RAW from Central", "Central se RAW maangein") : uiText("Base Kitchen's RAW Requests", "Base Kitchen ke RAW requests")}</TabsTrigger>
      </TabsList>
      {type === "BASE_KITCHEN" && <TabsContent value="production"><BaseKitchenProductionPanel onPurchase={() => { if (typeof window !== "undefined") window.location.href = "/purchasing"; }} /></TabsContent>}
      {type === "BASE_KITCHEN" && <TabsContent value="prepared-dispatch"><BaseKitchenDispatchPanel /></TabsContent>}
      {type === "BASE_KITCHEN" && <TabsContent value="prepared-lots">{typeWarehouses.map(w => <PreparedBatchPanel key={w.id} location={{ warehouseId: w.id }} />)}</TabsContent>}
      <TabsContent value="material-requests"><BaseKitchenMaterialRequestsPanel mode={type} /></TabsContent>
      <TabsContent value="inventory">
        <CentralStockPanel key={scopeKey + "-" + type} warehouses={typeWarehouses} materials={materials} label={uiText(`${label} stock-in and balances`)} onMaterialCreated={loadAll} onMaterialDeleted={loadAll} onGoToItemMaster={() => { setOuterTab("central-warehouse"); setCentralTab("item-master"); }} />
      </TabsContent>
      <TabsContent value="item-master">
        {type === "BASE_KITCHEN" ? <BaseKitchenItemMasterPanel /> : <RawMaterialItemMasterPanel materials={materials} warehouses={typeWarehouses} onChanged={loadAll} />}
      </TabsContent>
      <TabsContent value="warehouses">
        <Card className="mt-4"><CardContent className="pt-5">
          <Table><TableHeader><TableRow><TableHead>{uiText("Name")}</TableHead><TableHead>{uiText("Branch")}</TableHead>{isOwner && <TableHead>{uiText("Action")}</TableHead>}</TableRow></TableHeader><TableBody>
            {typeWarehouses.map((w) => <TableRow key={w.id}><TableCell>{w.name}</TableCell><TableCell>{branchLabel(w.branchId)}</TableCell>{isOwner && <TableCell className="space-x-1"><Button size="sm" variant="ghost" disabled={!!renameBusyId} onClick={() => { setRenameTarget({ id: w.id, name: w.name }); setRenameValue(w.name); }}><Pencil className="size-4" /> {uiText("Rename")}</Button><Button size="sm" variant="ghost" disabled={!!deleteBusyId} onClick={() => deleteWarehouse(w)}><Trash2 className="size-4" /> {deleteBusyId === w.id ? uiText("Deleting…") : uiText("Delete")}</Button></TableCell>}</TableRow>)}
          </TableBody></Table>
          {!loading && !typeWarehouses.length && <EmptyState icon={WarehouseIcon} title={noWarehouseMsg} />}
        </CardContent></Card>
      </TabsContent>
      <TabsContent value="expiry">
        <p className="mb-3 text-sm text-muted-foreground">{uiText(
          "Har batch/lot ki expiry yahan dikhti hai. HELD/unknown-expiry stock tab tak dispatch nahi ho sakta jab tak Owner use \u2018Verify lot\u2019 karke real expiry na de. Unbatched/HELD quantity ko \u2018Reconcile exact lots\u2019 se asli batch records mein todna hota hai.",
          "Har batch/lot ki expiry yahan dikhti hai. HELD/unknown-expiry stock tab tak dispatch nahi ho sakta jab tak Owner use \u2018Verify lot\u2019 karke real expiry na de. Unbatched/HELD quantity ko \u2018Reconcile exact lots\u2019 se asli batch records mein todna hota hai."
        )}</p>
        {typeWarehouses.map(w => <BatchPanel key={w.id} warehouseId={w.id} />)}
        {!typeWarehouses.length && <EmptyState icon={WarehouseIcon} title={noWarehouseMsg} />}
      </TabsContent>
      <TabsContent value="transfer">{renderStockTransferTab(type, typeTransfers)}</TabsContent>
      <TabsContent value="pending"><PendingRequirementsPanel requirements={requirements} label={uiText(`Pending requirements from branches (${label})`)} onDispatch={(req) => dispatchRequirement(req, typeWarehouses)} /></TabsContent>
    </Tabs>;
  }

  return <AppShell activeHref="/warehouse">
    <ConfirmHost />
    <Dialog open={!!renameTarget} onOpenChange={(v) => { if (!v) setRenameTarget(null); }}>
      <DialogContent><DialogHeader><DialogTitle>{uiText("Rename warehouse")}</DialogTitle><DialogDescription>{uiText("Changes only the display name — type, branch and linked stock/transfers are unaffected.", "Sirf display name badalta hai — type, branch aur linked stock/transfers pe koi asar nahi.")}</DialogDescription></DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); saveRename(); }}><fieldset disabled={!!renameBusyId} className="space-y-3">
          {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Name")}</span><Input required autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} /></label>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>{uiText("Cancel")}</Button><Button type="submit">{renameBusyId ? uiText("Saving…") : uiText("Save")}</Button></DialogFooter>
        </fieldset></form>
      </DialogContent>
    </Dialog>
    <PageHeader title={uiText("Warehouse & Stock Transfers")} description={uiText("2-level stock: Central warehouse dispatches raw material, branch confirms receipt — central stock is reserved on FEFO dispatch; branch stock moves on receive.", "2-level stock: Central warehouse se raw material dispatch hota hai, branch receive confirm karti hai — central stock FEFO dispatch par reserve hota hai, branch stock receive par move hota hai.")}>
      <div className="flex gap-2">
        {isOwner && <Dialog open={whOpen && loadedScope === scopeKey} onOpenChange={(v) => { setWhOpen(v); if (v) { setError(""); setWhType("CENTRAL"); setWhName(""); setWhBranchId(""); } }}>
          <DialogTrigger asChild><Button size="sm" variant="outline"><WarehouseIcon className="size-4" /> {uiText("New Warehouse")}</Button></DialogTrigger>
          <DialogContent><DialogHeader><DialogTitle>{uiText("New Warehouse")}</DialogTitle><DialogDescription>{uiText("A CENTRAL warehouse is HQ-level bulk stock; a BRANCH warehouse belongs to one branch's local store.")}</DialogDescription></DialogHeader>
            <form onSubmit={createWarehouse}><fieldset disabled={whBusy} className="space-y-3">
              {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
              <label className="block space-y-1 text-xs font-medium"><span>{uiText("Type")}</span><Select value={whType} onChange={(e) => setWhType(e.target.value as "CENTRAL" | "BRANCH" | "BASE_KITCHEN")}><option value="CENTRAL">{uiText("Central")}</option><option value="BRANCH">{uiText("Branch")}</option><option value="BASE_KITCHEN">{uiText("Base Kitchen")}</option></Select></label>
              <label className="block space-y-1 text-xs font-medium"><span>{uiText("Name")}</span><Input required value={whName} onChange={(e) => setWhName(e.target.value)} /></label>
              {whType === "BRANCH" && <label className="block space-y-1 text-xs font-medium"><span>{uiText("Branch")}</span><Select required value={whBranchId} onChange={(e) => setWhBranchId(e.target.value)}><option value="">{uiText("Select")}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</Select></label>}
              <DialogFooter><Button type="button" variant="outline" onClick={() => setWhOpen(false)}>{uiText("Cancel")}</Button><Button type="submit">{whBusy ? uiText("Saving…") : uiText("Create")}</Button></DialogFooter>
            </fieldset></form>
          </DialogContent>
        </Dialog>}
      </div>
    </PageHeader>
    {/* Dec 2026: Dispatch Transfer dialog is now opened from a button inside
        each warehouse type's "Stock Transfer" sub-tab (via openDispatchFor),
        not a single global header button — rendered standalone here. */}
    {allowed && <Dialog open={dispatchOpen && loadedScope === scopeKey} onOpenChange={(v) => { setDispatchOpen(v); if (v) { setError(""); } }}>
      <DialogContent><DialogHeader><DialogTitle>{uiText("Dispatch Stock Transfer")}</DialogTitle><DialogDescription>{uiText("Central or Base Kitchen → Branch only. FEFO selects eligible lots and preserves original expiry. Expired / HELD / unknown-expiry stock is blocked. Branch inventory updates on receipt.", "Central ya Base Kitchen → Branch hi. Branch inventory sirf receive confirm hone par update hoti hai.")}</DialogDescription></DialogHeader>
        {(!centralWarehouses.length && !baseKitchenWarehouses.length) || !branchWarehouses.length ? <p role="alert" className="text-destructive">{uiText("Create a CENTRAL or BASE_KITCHEN warehouse and a BRANCH warehouse first.")}</p> : <form onSubmit={dispatchTransfer}><fieldset disabled={dispatchBusy} className="space-y-3">
          {error && <DispatchBlockError message={error} uiText={uiText} />}
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Raw material")}</span><Select required value={rawMaterialId} onChange={(e) => setRawMaterialId(e.target.value)}><option value="">{uiText("Select")}</option>{materials.filter(m => m.isActive !== false).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit}) {m.sourceWarehouseType === "BASE_KITCHEN" ? `(${uiText("Base Kitchen")})` : `(${uiText("Central Warehouse")})`}</option>)}</Select></label>
          <label className="block space-y-1 text-xs font-medium"><span>{selectedMaterialSource === "BASE_KITCHEN" ? uiText("From (Base Kitchen)", "From (Base Kitchen)") : uiText("From (Central)")}</span><Select required value={fromWarehouseId} onChange={(e) => setFromWarehouseId(e.target.value)}>{!fromOptions.length && <option value="">{uiText("No matching warehouse yet")}</option>}{fromOptions.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("To (Branch)")}</span><Select required disabled={!isOwner} value={toWarehouseId} onChange={(e) => setToWarehouseId(e.target.value)}><option value="">{uiText("Select")}</option>{branchWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name} — {branchLabel(w.branchId)}</option>)}</Select></label>
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Qty dispatched")}</span><Input required type="number" min="0.001" step="0.001" value={qtyDispatched} onChange={(e) => setQtyDispatched(e.target.value)} /></label>
          {indentLineChoices.length > 0 && <label className="block space-y-1 text-xs font-medium"><span>{uiText("Fulfill approved indent line (optional)", "Approved indent line fulfill karein (optional)")}</span><Select value={indentLineId} onChange={(e) => { const id = e.target.value; setIndentLineId(id); const picked = indentLineChoices.find((l) => l.id === id); if (picked) setQtyDispatched(picked.qty); }}><option value="">{uiText("Not linked to an indent", "Kisi indent se linked nahi")}</option>{indentLineChoices.map((line) => <option key={line.id} value={line.id}>{line.indentShort} — {line.name} ({line.qty} {line.unit})</option>)}</Select></label>}
          {!indentLineId && (
            usableAdHocRequests.length > 0 ? (
              <p className="text-xs text-success">{uiText(`Ad-hoc dispatch approved by the branch (up to ${usableAdHocRequests[0].qty}).`, `Branch ne ad-hoc dispatch approve kar diya hai (max ${usableAdHocRequests[0].qty}).`)}</p>
            ) : (
              <div className="rounded-md border border-amber-400 bg-amber-50 p-2 text-xs space-y-1">
                <p>{uiText("No indent linked — this branch has not asked for this material. Sending it needs that Branch Manager's approval first.", "Koi indent linked nahi — is branch ne yeh material request nahi kiya hai. Bhejne ke liye pehle us Branch Manager ka approval chahiye.")}</p>
                {destinationBranchId && pendingAdHocRequests.some((r) => r.branchId === destinationBranchId && r.rawMaterialId === rawMaterialId) ? (
                  <p className="text-amber-700">{uiText("Approval already requested — waiting for the branch.", "Approval request already bhej di gayi hai — branch ka jawab wait kar rahe hain.")}</p>
                ) : (
                  <Button type="button" size="sm" variant="outline" disabled={adHocBusy || !destinationBranchId} onClick={requestAdHocApproval}>{adHocBusy ? uiText("Requesting…") : uiText("Request ad-hoc approval from branch", "Branch se ad-hoc approval maango")}</Button>
                )}
              </div>
            )
          )}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setDispatchOpen(false)}>{uiText("Cancel")}</Button><Button type="submit" disabled={!toWarehouseId || !rawMaterialId || (!indentLineId && !requisitionLineId && !usableAdHocRequests.length)}>{dispatchBusy ? uiText("Dispatching…") : uiText("Dispatch")}</Button></DialogFooter>
        </fieldset></form>}
      </DialogContent>
    </Dialog>}
    <PendingWorkWidget />

    {!allowed ? <p role="alert">{uiText("Inventory permission is required.")}</p> : <>
      {error && <DispatchBlockError message={error} uiText={uiText} />}{message && <p role="status" className="mb-4">{uiText(message)}</p>}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={uiText("Warehouses")} value={String(warehouses.length)} icon={WarehouseIcon} accent="primary" hint={uiText("Central + Base Kitchen + Branch")} loading={loading} />
        <StatCard label={uiText("Branch Stores")} value={String(branchWarehouses.length)} icon={Store} accent="chart-2" loading={loading} />
        <StatCard label={uiText("Stock Transfers")} value={String(transfers.length)} icon={Truck} accent="chart-1" hint={uiText("in current scope")} loading={loading} />
        <StatCard label={uiText("Pending Requests")} value={String(centralRequirements.length + baseKitchenRequirements.length)} icon={ClipboardList} accent="chart-4" loading={loading} />
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <StatCard
          label={uiText("Central Warehouse Stock")}
          value={valuation ? formatCurrency(valuation.central.totalValue) : "—"}
          icon={Boxes}
          accent="primary"
          loading={loading}
          onClick={() => { setOuterTab("central-warehouse"); setCentralTab("inventory"); }}
          delta={valuation?.central.weekOverWeekPercent ?? undefined}
          hint={valuation ? `${valuation.central.itemCount} ${uiText("items")}${valuation.central.dayOverDayPercent !== null ? ` · ${valuation.central.dayOverDayPercent >= 0 ? "+" : ""}${valuation.central.dayOverDayPercent}% ${uiText("vs yesterday")}` : ""}${valuation.central.lowStockCount ? ` · ${valuation.central.lowStockCount} ${uiText("below min")}` : ""}${valuation.central.staleCount ? ` · ${valuation.central.staleCount} ${uiText("not moved in 30d")}` : ""}${valuation.central.ratesMissingForCount ? ` — ${valuation.central.ratesMissingForCount} ${uiText("missing a vendor rate, excluded from value")}` : ""}${valuation.central.atRiskValue > 0 ? ` · ${uiText("At risk (HELD/unbatched)")}: ${formatCurrency(valuation.central.atRiskValue)}` : ""}${valuation.central.nearExpiryValue > 0 ? ` · ${uiText("Expiring soon")}: ${formatCurrency(valuation.central.nearExpiryValue)}` : ""}` : undefined}
        />
        <StatCard
          label={uiText("Base Kitchen Stock")}
          value={valuation ? formatCurrency(valuation.baseKitchen.totalValue) : "—"}
          icon={Boxes}
          accent="chart-2"
          loading={loading}
          onClick={() => { setOuterTab("base-kitchen"); setBaseKitchenTab("inventory"); }}
          delta={valuation?.baseKitchen.weekOverWeekPercent ?? undefined}
          hint={valuation ? `${valuation.baseKitchen.itemCount} ${uiText("items")}${valuation.baseKitchen.dayOverDayPercent !== null ? ` · ${valuation.baseKitchen.dayOverDayPercent >= 0 ? "+" : ""}${valuation.baseKitchen.dayOverDayPercent}% ${uiText("vs yesterday")}` : ""}${valuation.baseKitchen.lowStockCount ? ` · ${valuation.baseKitchen.lowStockCount} ${uiText("below min")}` : ""}${valuation.baseKitchen.staleCount ? ` · ${valuation.baseKitchen.staleCount} ${uiText("not moved in 30d")}` : ""}${valuation.baseKitchen.ratesMissingForCount ? ` — ${valuation.baseKitchen.ratesMissingForCount} ${uiText("missing a vendor rate, excluded from value")}` : ""}${valuation.baseKitchen.atRiskValue > 0 ? ` · ${uiText("At risk (HELD/unbatched)")}: ${formatCurrency(valuation.baseKitchen.atRiskValue)}` : ""}${valuation.baseKitchen.nearExpiryValue > 0 ? ` · ${uiText("Expiring soon")}: ${formatCurrency(valuation.baseKitchen.nearExpiryValue)}` : ""}` : undefined}
        />
      </div>
      {valuation && (valuation.central.topItems.length > 0 || valuation.baseKitchen.topItems.length > 0) && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          {valuation.central.topItems.length > 0 && (
            <details className="rounded-xl border border-border/80 bg-card p-4 text-sm">
              <summary className="flex cursor-pointer items-center justify-between gap-3 font-semibold">
                <span>{uiText("Top 5 by value — Central Warehouse", "Top 5 value ke hisaab se — Central Warehouse")}</span>
                <span onClick={(e) => e.stopPropagation()}><ExportButton filename="central-warehouse-stock-valuation" rows={valuation.central.allItems.map((it) => ({ Item: it.name, Qty: it.qty, "Value (TSh)": it.value }))} /></span>
              </summary>
              <ul className="mt-2 space-y-1">
                {valuation.central.topItems.map((it) => <li key={it.name} className="flex justify-between gap-3"><span className="truncate text-muted-foreground">{it.name}</span><span className="tabular-nums">{formatCurrency(it.value)}</span></li>)}
              </ul>
            </details>
          )}
          {valuation.baseKitchen.topItems.length > 0 && (
            <details className="rounded-xl border border-border/80 bg-card p-4 text-sm">
              <summary className="flex cursor-pointer items-center justify-between gap-3 font-semibold">
                <span>{uiText("Top 5 by value — Base Kitchen", "Top 5 value ke hisaab se — Base Kitchen")}</span>
                <span onClick={(e) => e.stopPropagation()}><ExportButton filename="base-kitchen-stock-valuation" rows={valuation.baseKitchen.allItems.map((it) => ({ Item: it.name, Qty: it.qty, "Value (TSh)": it.value }))} /></span>
              </summary>
              <ul className="mt-2 space-y-1">
                {valuation.baseKitchen.topItems.map((it) => <li key={it.name} className="flex justify-between gap-3"><span className="truncate text-muted-foreground">{it.name}</span><span className="tabular-nums">{formatCurrency(it.value)}</span></li>)}
              </ul>
            </details>
          )}
        </div>
      )}
      {valuation && !valuation.nearExpiryWarningConfigured && (
        <p className="mb-6 -mt-3 text-xs text-muted-foreground">
          {uiText(
            "Near-expiry warning is not configured — enable it in Business Policy settings to also see an \"Expiring soon\" value above.",
            "Near-expiry warning configure nahi hai — Business Policy settings mein ise on karein taaki upar \"Expiring soon\" value bhi dikhe."
          )}
        </p>
      )}
      <Tabs value={outerTab} onValueChange={setOuterTab}>
        <TabsList><TabsTrigger value="central-warehouse" className="gap-1.5"><WarehouseIcon className="size-4" />{uiText("Central Warehouse")}</TabsTrigger><TabsTrigger value="base-kitchen" className="gap-1.5"><Store className="size-4" />{uiText("Base Kitchen")}</TabsTrigger><TabsTrigger value="branch-stores" className="gap-1.5">{/* Dec 2026 (UI-simplification audit): same tab value/logic — only the
            visible label changes. A branch-scoped user (not Owner) only ever
            sees their OWN branch's store here, so "Branch Stores" (plural,
            implying every branch) reads oddly; "My Branch / Receiving" is
            the branch-scoped framing. Owner still sees every branch, so
            keeps the original plural label. */}<Store className="size-4" />{isOwner ? uiText("Branch Stores") : uiText("My Branch / Receiving", "Meri Branch / Receiving")}</TabsTrigger></TabsList>
        <TabsContent value="central-warehouse">{renderWarehouseTypeWorkspace("CENTRAL")}</TabsContent>
        <TabsContent value="base-kitchen">{renderWarehouseTypeWorkspace("BASE_KITCHEN")}</TabsContent>
        <TabsContent value="branch-stores">
          {/* Dec 2026: branch Stores (each branch's own stock location) don't
              belong to either Central Warehouse or Base Kitchen — moved into
              their own top-level tab so they stop cluttering those tabs'
              Inventory pages. */}
          <div className="mb-4 grid gap-4 sm:grid-cols-1">
            <StatCard
              label={uiText("Branch Stores Stock")}
              value={valuation ? formatCurrency(valuation.branchStores.totalValue) : "—"}
              icon={Boxes}
              accent="chart-1"
              loading={loading}
              hint={valuation ? `${valuation.branchStores.itemCount} ${uiText("items across all branches")}${valuation.branchStores.lowStockCount ? ` · ${valuation.branchStores.lowStockCount} ${uiText("below min")}` : ""}${valuation.branchStores.ratesMissingForCount ? ` — ${valuation.branchStores.ratesMissingForCount} ${uiText("missing a vendor rate, excluded from value")}` : ""}` : undefined}
            />
          </div>
          {/* Dec 2026 (Owner-requested): a Branch Manager used to have to go
              into the "Central Warehouse" or "Base Kitchen" tab's own "Stock
              Transfer" sub-tab to find and receive a delivery addressed to
              their OWN branch — confusing, since that location sounds like
              it belongs to Central/Base Kitchen, not to the branch. The same
              transfers (same transferRow, same Receive → Confirm Receipt
              dialog, same QC/qty-verification and variance logic — nothing
              duplicated or re-implemented) now also surface right here, under
              the branch's own tab, so "my incoming delivery" is where a
              branch user would naturally look first. */}
          <Card className="mt-4"><CardContent className="pt-5 space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Truck className="size-4 text-muted-foreground" />{uiText("Incoming Deliveries", "Incoming Deliveries")}</h3>
            <p className="text-xs text-muted-foreground">{uiText(
              "Dispatches from Central Warehouse or Base Kitchen to a branch. Click Receive to QC and verify the actual quantity — any shortfall vs dispatched is recorded as transit variance.",
              "Central Warehouse ya Base Kitchen se branch ko dispatch. Receive click karke asli quantity QC/verify karein — dispatched se kam aane par shortfall transit variance ke roop mein record hota hai."
            )}</p>
            {loading ? <TableSkeleton cols={7} /> : <Table><TableHeader><TableRow><TableHead>{uiText("Material")}</TableHead><TableHead>{uiText("From")}</TableHead><TableHead>{uiText("To (Branch)")}</TableHead><TableHead>{uiText("Dispatched")}</TableHead><TableHead>{uiText("Received")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
              {transfers.filter((t) => branchWarehouses.some((w) => w.id === t.toWarehouseId)).map(transferRow)}
            </TableBody></Table>}
            {!loading && !transfers.filter((t) => branchWarehouses.some((w) => w.id === t.toWarehouseId)).length && <EmptyState icon={Truck} title={uiText("No incoming deliveries in this scope.", "Is scope mein koi incoming delivery nahi hai.")} />}
          </CardContent></Card>
          <Card className="mt-4"><CardContent className="pt-5 space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Store className="size-4 text-muted-foreground" />{uiText("Branch Stores")} ({branchWarehouses.length})</h3>
            <Table><TableHeader><TableRow><TableHead>{uiText("Name")}</TableHead><TableHead>{uiText("Branch")}</TableHead>{isOwner && <TableHead>{uiText("Action")}</TableHead>}</TableRow></TableHeader><TableBody>
              {branchWarehouses.map((w) => <TableRow key={w.id}><TableCell>{w.name}</TableCell><TableCell>{branchLabel(w.branchId)}</TableCell>{isOwner && <TableCell className="space-x-1"><Button size="sm" variant="ghost" disabled={!!renameBusyId} onClick={() => { setRenameTarget({ id: w.id, name: w.name }); setRenameValue(w.name); }}><Pencil className="size-4" /> {uiText("Rename")}</Button><Button size="sm" variant="ghost" disabled={!!deleteBusyId} onClick={() => deleteWarehouse(w)}><Trash2 className="size-4" /> {deleteBusyId === w.id ? uiText("Deleting…") : uiText("Delete")}</Button></TableCell>}</TableRow>)}
            </TableBody></Table>
            {!loading && !branchWarehouses.length && <EmptyState icon={Store} title={uiText("No branch stores yet — create a BRANCH warehouse per branch.", "Abhi tak koi branch store nahi — har branch ke liye BRANCH warehouse banao.")} />}
          </CardContent></Card>
        </TabsContent>
      </Tabs>
    </>}
  </AppShell>;
}

// Nov 2026 follow-up: surfaces APPROVED branch Indents / internal
// Requisitions still waiting on a real dispatch from this warehouse type,
// so the dispatcher doesn't have to go hunting through Purchase & GRN's
// Indents tab to find out what a branch is still owed. "Dispatch" just
// prefills the existing Dispatch Transfer dialog — it does not bypass that
// dialog's own fulfillability check.
function PendingRequirementsPanel({ requirements, label, onDispatch }: { requirements: PendingRequirementRow[]; label: string; onDispatch: (req: PendingRequirementRow) => void; }) {
  const uiText = useUiCopy();
  return <Card className="mb-4"><CardContent className="pt-5 space-y-3">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><ClipboardList className="size-4 text-muted-foreground" />{label}</h3>
    {!requirements.length ? <EmptyState icon={ClipboardList} title={uiText("No pending requests from branches right now.", "Abhi branches se koi pending request nahi hai.")} /> : <Table><TableHeader><TableRow><TableHead>{uiText("Branch")}</TableHead><TableHead>{uiText("Material")}</TableHead><TableHead>{uiText("Requested")}</TableHead><TableHead>{uiText("Issued so far")}</TableHead><TableHead>{uiText("Remaining")}</TableHead><TableHead>{uiText("Source")}</TableHead><TableHead></TableHead></TableRow></TableHeader><TableBody>
      {requirements.map((r) => <TableRow key={`${r.kind}-${r.lineId}`}>
        <TableCell>{r.branchName}</TableCell>
        <TableCell>{r.materialName} <span className="text-muted-foreground text-xs">({r.unit})</span></TableCell>
        <TableCell>{r.qtyRequested}</TableCell>
        <TableCell>{r.qtyIssued}</TableCell>
        <TableCell className="font-medium">{r.qtyRemaining}</TableCell>
        <TableCell><Badge variant="outline">{r.kind === "INDENT" ? uiText("Indent") : uiText("Requisition")}</Badge></TableCell>
        <TableCell><Button size="sm" onClick={() => onDispatch(r)}>{uiText("Dispatch")}</Button></TableCell>
      </TableRow>)}
    </TableBody></Table>}
  </CardContent></Card>;
}
