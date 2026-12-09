"use client";
import { useUiCopy } from "@/lib/ui-copy";

import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Button } from "@/components/ui/button";
import { DataCard, StatCard } from "@/components/dashboard/enhanced-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/components/toast";
import { useConfirm } from "@/components/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Plus, Check, X, Trash2, ClipboardList, Clock, CheckCircle2, PackageCheck, ArrowRight } from "lucide-react";
import { requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { useBranches } from "@/lib/current-branch";
import Link from "next/link";

// Owner decision (Dec 2026): "Puri purchasing bhi Central Warehouse karega
// ya Base Kitchen" + "General Request sirf ek maang ban kar rahegi — Branch
// ki tarah Indent/Requisition flow use hoga". This page used to also carry
// a full branch-level vendor PO -> GRN -> 3-way-match -> invoice -> payment
// pipeline, Vendor management, Vendor returns, and a "General Purchase"
// HO-approval queue — all of that is RETIRED (routes refuse with 410, their
// historical rows were deleted; see src/lib/server/permissions.ts's
// assertBranchPurchaseRetired). All real vendor purchasing now happens via
// Central Warehouse / Base Kitchen Purchase (Warehouse & Transfers). A
// branch's only remaining action here is the Indent — its "I need this
// much material" demand — which Central/Base Kitchen dispatches against.

interface RawMaterialOption { id: string; name: string; unit: string; sourceWarehouseType?: "CENTRAL" | "BASE_KITCHEN"; }
interface MenuItemOption { id: string; name: string; outputUnit: string; isSemiFg: boolean; branchId: string; }
interface IndentLineInput { lineType: "RAW" | "PREPARED"; rawMaterialId: string; menuItemId: string; qty: string; }

interface IndentTransferEvent {
  id: string;
  status: "DISPATCHED" | "RECEIVED" | "CANCELLED";
  qtyDispatched: string;
  qtyReceived: string | null;
  dispatchedAt: string;
  receivedAt: string | null;
  dispatchedBy: string;
  receivedBy: string | null;
}

interface IndentRow {
  id: string;
  indentNumber: string;
  branchId: string;
  branch: string;
  raisedById: string;
  raisedBy: string;
  status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | "PO_RAISED" | "FULFILLED";
  spikePercent: string | null;
  lineCount: number;
  createdAt: string;
  lines: { lineType: "RAW" | "PREPARED"; rawMaterialId: string | null; menuItemId: string | null; name: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyReceived: string; qtyInTransit: string; qtyShort: string; events: IndentTransferEvent[] }[] | null;
}

function formatDateTime(iso: string) {
  try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return iso; }
}

// Dec 2026: a lot's batchNo can be a raw system-generated UUID (no human
// label was ever set for it) — showing the full 36 characters overflowed
// the receive dialog and was unreadable. Shorten ONLY the UUID case; a real
// human batch code (e.g. "GRN-2026-00123") is shown as-is, unchanged.
function batchLabel(batchNo: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchNo) ? `Batch #${batchNo.slice(-6).toUpperCase()}` : batchNo;
}

// Dec 2026 (Owner request): "Receive" directly on this page, per indent —
// previously only possible on the Warehouse & Transfers page. Reuses the
// SAME existing, already-tested receive APIs (POST /api/stock-transfers/
// {id}/receive for RAW lines, POST /api/semi-fg-transfers/{id}/receive for
// PREPARED lines) — no new backend logic, just a shortcut UI here so a
// branch doesn't have to leave the Purchase page to confirm receipt. Batch/
// lot allocations (if any) are fetched from the SAME list endpoints the
// Warehouse page already uses (GET /api/stock-transfers, GET
// /api/semi-fg-transfers), keyed by transfer id so they line up with the
// `events` already returned by GET /api/purchase/indents.
interface TransferAllocation { id: string; batchNo: string; expiryDate: string | null; qtyDispatched: string; }
interface ReceiveTarget { transferId: string; lineType: "RAW" | "PREPARED"; unit: string; qtyDispatched: string; allocations: TransferAllocation[]; }

const INDENT_VARIANT: Record<string, "secondary" | "warning" | "success" | "destructive" | "outline"> = {
  DRAFT: "secondary",
  PENDING_APPROVAL: "warning",
  APPROVED: "success",
  REJECTED: "destructive",
  PO_RAISED: "outline",
  FULFILLED: "success",
};

function errMsg(err: unknown, fallback: string) {
  return err instanceof RequestJsonError ? err.message : err instanceof Error ? err.message : fallback;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

export default function PurchasePage() {
  const uiText = useUiCopy();
  const { branches } = useBranches();
  const actor = useCurrentUser();
  const [materials, setMaterials] = React.useState<RawMaterialOption[]>([]);
  const [menuItems, setMenuItems] = React.useState<MenuItemOption[]>([]);
  const [indents, setIndents] = React.useState<IndentRow[]>([]);
  const [expandedIndentIds, setExpandedIndentIds] = React.useState<Set<string>>(new Set());
  const [loadError, setLoadError] = React.useState("");
  const { notify, notifyError, ToastHost } = useToast();
  const { confirm, ConfirmHost } = useConfirm();

  const loadIndents = React.useCallback(() => {
    requestJson<{ indents: IndentRow[] }>("/api/purchase/indents").then((data) => setIndents(data.indents)).catch((err) => setLoadError(errMsg(err, "Could not load indents")));
  }, []);

  // Dec 2026: allocations per transfer, keyed by transfer id (unique across
  // both RAW stock_transfers and PREPARED semi_fg_transfers tables) — see
  // ReceiveTarget's comment above for why this reuses the existing list APIs.
  const [allocationsByTransferId, setAllocationsByTransferId] = React.useState<Record<string, TransferAllocation[]>>({});
  const loadTransferAllocations = React.useCallback(() => {
    Promise.all([
      requestJson<{ stockTransfers: { id: string; allocations: { id: string; batchNo: string; expiryDate: string | null; qtyDispatched: string }[] }[] }>("/api/stock-transfers").catch(() => ({ stockTransfers: [] })),
      requestJson<{ semiFgTransfers: { id: string; allocations: { id: string; batchNo: string; expiryDate: string | null; qtyDispatched: string }[] }[] }>("/api/semi-fg-transfers").catch(() => ({ semiFgTransfers: [] })),
    ]).then(([raw, prepared]) => {
      const map: Record<string, TransferAllocation[]> = {};
      for (const t of raw.stockTransfers) map[t.id] = t.allocations ?? [];
      for (const t of prepared.semiFgTransfers) map[t.id] = t.allocations ?? [];
      setAllocationsByTransferId(map);
    }).catch(() => {});
  }, []);

  React.useEffect(() => {
    requestJson<{ rawMaterials: RawMaterialOption[] }>("/api/raw-materials").then((data) => setMaterials(data.rawMaterials)).catch(() => setMaterials([]));
    loadIndents();
    loadTransferAllocations();
  }, [loadIndents, loadTransferAllocations]);

  // Receive dialog state (per in-transit event) — see ReceiveTarget comment above.
  const [receiveTarget, setReceiveTarget] = React.useState<ReceiveTarget | null>(null);
  const [lotCounts, setLotCounts] = React.useState<Record<string, string>>({});
  const [qtyReceivedSingle, setQtyReceivedSingle] = React.useState("");
  const [receiveBusy, setReceiveBusy] = React.useState(false);
  const [receiveError, setReceiveError] = React.useState("");
  const [receiveResult, setReceiveResult] = React.useState<{ variance: string } | null>(null);

  function openReceive(transferId: string, lineType: "RAW" | "PREPARED", unit: string, qtyDispatched: string) {
    const allocations = allocationsByTransferId[transferId] ?? [];
    setReceiveTarget({ transferId, lineType, unit, qtyDispatched, allocations });
    setLotCounts(Object.fromEntries(allocations.map((a) => [a.id, a.qtyDispatched])));
    setQtyReceivedSingle(qtyDispatched);
    setReceiveError("");
    setReceiveResult(null);
  }

  async function confirmReceive() {
    if (!receiveTarget || receiveBusy) return;
    const { transferId, lineType, allocations, qtyDispatched } = receiveTarget;
    const lineAllocations = allocations.map((lot) => ({ allocationId: lot.id, qtyReceived: lotCounts[lot.id] ?? lot.qtyDispatched }));
    const total = lineAllocations.length ? lineAllocations.reduce((sum, a) => sum + Math.round(Number(a.qtyReceived) * 1000), 0) / 1000 : Number(qtyReceivedSingle);
    const invalid = !Number.isFinite(total) || total < 0 || total > Number(qtyDispatched) ||
      lineAllocations.some((a) => !/^\d+(?:\.\d{1,3})?$/.test(a.qtyReceived) || Number(a.qtyReceived) > Number(allocations.find((l) => l.id === a.allocationId)!.qtyDispatched));
    if (invalid) { setReceiveError(uiText("Enter valid received counts within each dispatched lot quantity.", "Har lot ki dispatch ki hui QTY ke andar valid count daalein.")); return; }
    setReceiveBusy(true); setReceiveError(""); setReceiveResult(null);
    try {
      const endpoint = lineType === "RAW" ? `/api/stock-transfers/${transferId}/receive` : `/api/semi-fg-transfers/${transferId}/receive`;
      const data = await requestJson<{ variance: string }>(endpoint, {
        method: "POST",
        body: JSON.stringify({ qtyReceived: lineAllocations.length ? total.toFixed(3) : qtyReceivedSingle, ...(lineAllocations.length ? { allocations: lineAllocations } : {}) }),
      });
      setReceiveResult({ variance: data.variance });
      notify(uiText("Received — quantity added to branch inventory.", "Receive ho gaya — QTY branch inventory mein add ho gayi."));
      loadIndents();
      loadTransferAllocations();
    } catch (err) {
      setReceiveError(errMsg(err, "Could not receive."));
    } finally {
      setReceiveBusy(false);
    }
  }

  const [raiseOpen, setRaiseOpen] = React.useState(false);
  const [indentBusy, setIndentBusy] = React.useState(false);
  const [rowBusyId, setRowBusyId] = React.useState<string | null>(null);

  const [indentForm, setIndentForm] = React.useState<{ branchId: string; lines: IndentLineInput[] }>({
    branchId: "",
    lines: [{ lineType: "RAW", rawMaterialId: "", menuItemId: "", qty: "" }],
  });

  // Dec 2026 (Requisition -> Indent merge): the Semi-FG item list used to
  // only load inside the retired RequisitionPanel — an Indent's PREPARED
  // line needs the same "this branch's own Semi-FG items" dropdown, so it
  // loads here keyed off the form's own selected branch.
  React.useEffect(() => {
    if (!indentForm.branchId) { setMenuItems([]); return; }
    let active = true;
    requestJson<{ menuItems: { id: string; name: string; outputUnit: string; isSemiFg: boolean; branchId: string }[] }>(`/api/menu-items?branchId=${encodeURIComponent(indentForm.branchId)}`)
      .then((data) => { if (active) setMenuItems(data.menuItems.filter((m) => m.isSemiFg)); })
      .catch(() => { if (active) setMenuItems([]); });
    return () => { active = false; };
  }, [indentForm.branchId]);

  function addIndentLine() {
    setIndentForm((prev) => ({ ...prev, lines: [...prev.lines, { lineType: "RAW", rawMaterialId: "", menuItemId: "", qty: "" }] }));
  }
  function removeIndentLine(index: number) {
    setIndentForm((prev) => ({ ...prev, lines: prev.lines.filter((_, i) => i !== index) }));
  }
  function updateIndentLine(index: number, patch: Partial<IndentLineInput>) {
    setIndentForm((prev) => ({ ...prev, lines: prev.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) }));
  }
  const indentLinesValid = indentForm.lines.length > 0 && indentForm.lines.every((l) => (l.lineType === "PREPARED" ? !!l.menuItemId : !!l.rawMaterialId) && Number(l.qty) > 0);

  async function raiseIndent() {
    if (!indentForm.branchId || !indentLinesValid) return;
    setIndentBusy(true);
    try {
      await requestJson("/api/purchase/indents", {
        method: "POST",
        body: JSON.stringify({ branchId: indentForm.branchId, lines: indentForm.lines.map((l) => l.lineType === "PREPARED" ? { lineType: "PREPARED", menuItemId: l.menuItemId, qty: l.qty } : { lineType: "RAW", rawMaterialId: l.rawMaterialId, qty: l.qty }) }),
      });
      notify(uiText("Indent raised as DRAFT. Submit it for approval next.", "Indent DRAFT ke roop mein bani. Ab approval ke liye submit karo."));
      setIndentForm({ branchId: "", lines: [{ lineType: "RAW", rawMaterialId: "", menuItemId: "", qty: "" }] });
      setRaiseOpen(false);
      loadIndents();
    } catch (err) {
      notify(uiText(errMsg(err, "Could not raise indent.")));
    } finally {
      setIndentBusy(false);
    }
  }

  async function submitIndentForApproval(id: string) {
    setRowBusyId(id);
    try {
      await requestJson(`/api/purchase/indents/${id}/submit`, { method: "POST", body: JSON.stringify({}) });
      notify(uiText("Indent submitted for approval.", "Indent approval ke liye submit hui."));
      loadIndents();
    } catch (err) {
      notify(uiText(errMsg(err, "Could not submit indent.")));
    } finally {
      setRowBusyId(null);
    }
  }
  async function approveIndent(id: string) {
    setRowBusyId(id);
    try {
      await requestJson(`/api/purchase/indents/${id}/approve`, { method: "POST", body: JSON.stringify({}) });
      notify(uiText("Indent approved. Central Warehouse / Base Kitchen can now dispatch against it.", "Indent approve hui. Ab Central Warehouse / Base Kitchen iske against dispatch kar sakta hai."));
      loadIndents();
    } catch (err) {
      notify(uiText(errMsg(err, "Could not approve indent.")));
    } finally {
      setRowBusyId(null);
    }
  }
  async function rejectIndent(id: string) {
    const ok = await confirm({
      title: uiText("Reject this indent?", "Yeh indent reject karein?"),
      description: uiText("This cannot be undone.", "Isse undo nahi kiya ja sakta."),
      confirmLabel: uiText("Reject"),
      destructive: true,
    });
    if (!ok) return;
    setRowBusyId(id);
    try {
      await requestJson(`/api/purchase/indents/${id}/reject`, { method: "POST", body: JSON.stringify({}) });
      notify(uiText("Indent rejected.", "Indent reject hui."));
      loadIndents();
    } catch (err) {
      notifyError(uiText(errMsg(err, "Could not reject indent.")));
    } finally {
      setRowBusyId(null);
    }
  }

  const indentStats = React.useMemo(() => {
    const total = indents.length;
    const pendingApproval = indents.filter((i) => i.status === "PENDING_APPROVAL").length;
    const approved = indents.filter((i) => i.status === "APPROVED").length;
    const fulfilled = indents.filter((i) => i.status === "FULFILLED").length;
    return { total, pendingApproval, approved, fulfilled };
  }, [indents]);

  return (
    <AppShell activeHref="/purchase">
      <PageHeader
        title={uiText("Purchase")}
        description={uiText(
          "Raise an Indent for material you need — Manager Approval — Central Warehouse / Base Kitchen dispatches against it (see Warehouse & Transfers). Vendor purchasing itself now happens only at Central Warehouse / Base Kitchen.",
          "Jo material chahiye uske liye Indent raise karo — Manager Approval — Central Warehouse / Base Kitchen uske against dispatch karega (Warehouse & Transfers dekhein). Vendor se asli purchasing ab sirf Central Warehouse / Base Kitchen karte hain."
        )}
      >
        <Dialog open={raiseOpen} onOpenChange={setRaiseOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus /> {uiText(" Raise Indent ")}</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{uiText("Raise Indent")}</DialogTitle>
              <DialogDescription>{uiText("Draft indent create hota hai — manager approval ke baad hi Central Warehouse / Base Kitchen ko dikhegi.")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              {loadError && <p role="alert" className="text-sm text-destructive">{uiText(loadError)}</p>}
              <Field label={uiText("Branch")}>
                <select
                  className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
                  value={indentForm.branchId}
                  onChange={(e) => setIndentForm({ ...indentForm, branchId: e.target.value })}
                >
                  <option value="">{uiText("Select branch (required)")}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                  ))}
                </select>
              </Field>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-muted-foreground">{uiText("Line items (1–50)")}</label>
                {indentForm.lines.map((line, i) => {
                  const selectedMaterial = materials.find((m) => m.id === line.rawMaterialId);
                  return (
                  <div key={i} className="flex items-center gap-2">
                    <select
                      className="w-24 rounded-md border border-input bg-card px-2 py-1.5 text-sm"
                      value={line.lineType}
                      onChange={(e) => updateIndentLine(i, { lineType: e.target.value as "RAW" | "PREPARED", rawMaterialId: "", menuItemId: "" })}
                    >
                      <option value="RAW">{uiText("Raw", "Raw")}</option>
                      <option value="PREPARED">{uiText("Prepared", "Prepared")}</option>
                    </select>
                    <div className="flex-1 space-y-1">
                      {line.lineType === "PREPARED" ? (
                        <select
                          className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
                          value={line.menuItemId}
                          onChange={(e) => updateIndentLine(i, { menuItemId: e.target.value })}
                        >
                          <option value="">{uiText("Select prepared item", "Prepared item chunein")}</option>
                          {menuItems.map((m) => (
                            <option key={m.id} value={m.id}>{m.name} ({m.outputUnit})</option>
                          ))}
                        </select>
                      ) : (
                        <select
                          className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
                          value={line.rawMaterialId}
                          onChange={(e) => updateIndentLine(i, { rawMaterialId: e.target.value })}
                        >
                          <option value="">{uiText("Select material")}</option>
                          {materials.map((m) => (
                            <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>
                          ))}
                        </select>
                      )}
                      {line.lineType === "RAW" && selectedMaterial && (
                        <Badge variant={selectedMaterial.sourceWarehouseType === "BASE_KITCHEN" ? "default" : "outline"}>
                          {selectedMaterial.sourceWarehouseType === "BASE_KITCHEN"
                            ? uiText("Will come from Base Kitchen", "Base Kitchen se aayega")
                            : uiText("Will come from Central Warehouse", "Central Warehouse se aayega")}
                        </Badge>
                      )}
                      {line.lineType === "PREPARED" && (
                        <Badge variant="default">{uiText("Will come from Base Kitchen — always needs Owner approval", "Base Kitchen se aayega — hamesha Owner approval chahiye")}</Badge>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      className="w-28 rounded-md border border-input bg-card px-3 py-1.5 text-sm"
                      value={line.qty}
                      onChange={(e) => updateIndentLine(i, { qty: e.target.value })}
                      placeholder={uiText("Qty")}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={indentForm.lines.length <= 1}
                      onClick={() => removeIndentLine(i)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                  );
                })}
                <Button type="button" size="sm" variant="outline" onClick={addIndentLine} disabled={indentForm.lines.length >= 50}>
                  <Plus className="size-3.5" /> {uiText(" Add line ")}</Button>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRaiseOpen(false)} disabled={indentBusy}>
                {uiText(" Cancel ")}</Button>
              <Button onClick={raiseIndent} disabled={indentBusy || !indentForm.branchId || !indentLinesValid}>
                {indentBusy ? uiText(" Raising… ") : uiText(" Raise ")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PageHeader>
      <PendingWorkWidget />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={uiText("Total Indents")} value={String(indentStats.total)} icon={ClipboardList} accent="primary" />
        <StatCard label={uiText("Pending Approval")} value={String(indentStats.pendingApproval)} icon={Clock} accent="chart-3" />
        <StatCard label={uiText("Approved")} value={String(indentStats.approved)} icon={CheckCircle2} accent="chart-2" />
        <StatCard label={uiText("Fulfilled")} value={String(indentStats.fulfilled)} icon={PackageCheck} accent="chart-1" />
      </div>

      {indentStats.approved > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-chart-2/30 bg-chart-2/5 px-4 py-2 text-sm">
          <span>{uiText(`${indentStats.approved} approved indent(s) are waiting to be dispatched.`, `${indentStats.approved} approved indent(s) dispatch hone ka wait kar rahe hain.`)}</span>
          <Link href="/warehouse" className="flex items-center gap-1 font-medium text-chart-2 hover:underline">{uiText("Go to Warehouse & Transfers", "Warehouse & Transfers par jao")} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
        </div>
      )}

      <DataCard title={uiText("Indents")}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{uiText("Indent")}</TableHead>
                <TableHead>{uiText("Branch")}</TableHead>
                <TableHead>{uiText("Raised By")}</TableHead>
                <TableHead>{uiText("Lines")}</TableHead>
                <TableHead>{uiText("Spike vs Avg")}</TableHead>
                <TableHead>{uiText("Status")}</TableHead>
                <TableHead>{uiText("Fulfillment", "Fulfillment")}</TableHead>
                <TableHead>{uiText("Manager Action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {indents.map((i) => {
                const fulfillmentLines = i.lines ?? [];
                const linesReceivedCount = fulfillmentLines.filter((l) => Number(l.qtyReceived) >= Number(l.qtyRequested)).length;
                const expanded = expandedIndentIds.has(i.id);
                return (
                <React.Fragment key={i.id}>
                <TableRow className={i.status === "REJECTED" ? "border-l-2 border-l-destructive" : i.status === "PENDING_APPROVAL" ? "border-l-2 border-l-warning" : i.status === "APPROVED" || i.status === "FULFILLED" ? "border-l-2 border-l-success" : undefined}>
                  <TableCell className="font-medium" title={i.id}>#{i.indentNumber || i.id.slice(0, 8)}</TableCell>
                  <TableCell>{i.branch}</TableCell>
                  <TableCell>{i.raisedBy}</TableCell>
                  <TableCell>{i.lineCount}</TableCell>
                  <TableCell>
                    {i.spikePercent != null ? (
                      <Badge variant={Number(i.spikePercent) > 25 ? "destructive" : "outline"}>+{Number(i.spikePercent).toFixed(1)}%</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={INDENT_VARIANT[i.status]}>{i.status.replace(/_/g, " ")}</Badge>
                  </TableCell>
                  <TableCell>
                    {i.status === "FULFILLED" ? (
                      <button type="button" className="text-xs underline text-success hover:text-foreground" onClick={() => setExpandedIndentIds((prev) => { const next = new Set(prev); if (next.has(i.id)) next.delete(i.id); else next.add(i.id); return next; })}>
                        {uiText("Fully received", "Pura mil gaya")} {expanded ? "▲" : "▼"}
                      </button>
                    ) : i.status === "APPROVED" ? (
                      <button type="button" className="text-xs underline text-muted-foreground hover:text-foreground" onClick={() => setExpandedIndentIds((prev) => { const next = new Set(prev); if (next.has(i.id)) next.delete(i.id); else next.add(i.id); return next; })}>
                        {uiText(`${linesReceivedCount}/${fulfillmentLines.length} lines received`, `${linesReceivedCount}/${fulfillmentLines.length} lines mil gayi`)} {expanded ? "▲" : "▼"}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="space-x-1">
                    {i.status === "DRAFT" && (
                      <Button size="sm" variant="outline" disabled={rowBusyId === i.id} onClick={() => submitIndentForApproval(i.id)}>
                        {uiText(" Submit for Approval ")}</Button>
                    )}
                    {i.status === "PENDING_APPROVAL" && actor.role === "SUPER_ADMIN" && (
                      <>
                        <Button size="sm" variant="outline" disabled={rowBusyId === i.id} onClick={() => approveIndent(i.id)}>
                          <Check className="size-3.5 text-success" /> {uiText(" Approve ")}</Button>
                        <Button size="sm" variant="outline" disabled={rowBusyId === i.id} onClick={() => rejectIndent(i.id)}>
                          <X className="size-3.5 text-destructive" /> {uiText(" Reject ")}</Button>
                      </>
                    )}
                    {i.status === "PENDING_APPROVAL" && actor.role !== "SUPER_ADMIN" && (
                      <span className="text-xs text-muted-foreground">{uiText("Awaiting Owner review (mandatory HO approval)", "Owner review ka wait hai")}</span>
                    )}
                    {i.status === "PO_RAISED" && (
                      <span className="text-xs text-muted-foreground">{uiText("Legacy status from before vendor POs were retired — contact Owner.", "Purana status hai (vendor PO flow ab retired hai) — Owner se baat karein.")}</span>
                    )}
                  </TableCell>
                </TableRow>
                {expanded && (i.status === "APPROVED" || i.status === "FULFILLED") && (
                  <TableRow>
                    <TableCell colSpan={8} className="bg-muted/30">
                      <div className="space-y-1 py-2">
                        {fulfillmentLines.map((line, idx) => {
                          const requested = Number(line.qtyRequested), received = Number(line.qtyReceived), inTransit = Number(line.qtyInTransit), short = Number(line.qtyShort);
                          const pct = requested > 0 ? Math.min(100, Math.round((received / requested) * 100)) : 0;
                          return (
                            <div key={line.rawMaterialId ?? line.menuItemId ?? idx} className="space-y-1.5">
                              <div className="flex items-center gap-3 text-xs">
                                <span className="w-40 shrink-0">{line.name}</span>
                                <div className="h-2 flex-1 max-w-48 rounded bg-muted"><div className={`h-2 rounded ${short > 0 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${pct}%` }} /></div>
                                <span className="w-64 shrink-0 text-muted-foreground">
                                  {uiText(`${line.qtyReceived} / ${line.qtyRequested} ${line.unit} received`, `${line.qtyReceived} / ${line.qtyRequested} ${line.unit} mila`)}
                                  {inTransit > 0 && ` (${uiText(`${inTransit.toFixed(3)} ${line.unit} in transit`, `${inTransit.toFixed(3)} ${line.unit} raste me hai`)})`}
                                  {short > 0 && <Badge variant="destructive" className="ml-2">{uiText(`${short.toFixed(3)} ${line.unit} short — cross-check`, `${short.toFixed(3)} ${line.unit} kam mila — cross-check karein`)}</Badge>}
                                </span>
                              </div>
                              {line.events.length > 0 && (
                                <ul className="ml-40 space-y-1.5 border-l pl-3 text-[11px] text-muted-foreground">
                                  {line.events.map((ev) => (
                                    <li key={ev.id} className="flex flex-wrap items-center gap-x-1 gap-y-1">
                                      <span>{uiText(`Dispatched by ${ev.dispatchedBy} on ${formatDateTime(ev.dispatchedAt)} — ${ev.qtyDispatched} ${line.unit}`, `${ev.dispatchedBy} ne ${formatDateTime(ev.dispatchedAt)} ko ${ev.qtyDispatched} ${line.unit} dispatch kiya`)}</span>
                                      {ev.status === "RECEIVED" ? (
                                        <span className="flex flex-wrap items-center gap-1">
                                          <span>{"→ "}{uiText(`Received by ${ev.receivedBy} on ${formatDateTime(ev.receivedAt!)} — ${ev.qtyReceived} ${line.unit}`, `${ev.receivedBy} ne ${formatDateTime(ev.receivedAt!)} ko ${ev.qtyReceived} ${line.unit} receive kiya`)}</span>
                                          {Number(ev.qtyReceived) < Number(ev.qtyDispatched) && (
                                            <Badge variant="destructive">{uiText("Shortage", "Kam mila")}</Badge>
                                          )}
                                        </span>
                                      ) : ev.status === "CANCELLED" ? (
                                        <span>{"→ "}{uiText("Cancelled", "Cancel ho gaya")}</span>
                                      ) : (
                                        <span className="flex flex-wrap items-center gap-2">
                                          <span>{"→ "}{uiText("In transit — not yet received at branch", "Raste mein — branch par abhi receive nahi hua")}</span>
                                          <Button size="sm" variant="outline" className="h-6 shrink-0 px-2 py-0 text-[11px]" onClick={() => openReceive(ev.id, line.lineType, line.unit, ev.qtyDispatched)}>
                                            <PackageCheck className="size-3" /> {uiText("Receive", "Receive karein")}
                                          </Button>
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                        {!fulfillmentLines.length && <p className="text-xs text-muted-foreground">{uiText("No dispatch recorded yet — Central Warehouse / Base Kitchen has not sent any stock transfer against this indent.", "Abhi tak koi dispatch nahi hua — Central Warehouse / Base Kitchen ne is indent ke liye koi stock transfer nahi bheja.")}</p>}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
                </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
          {!indents.length && (
            <EmptyState
              icon={ClipboardList}
              title={uiText("No indents yet — raise one above.", "Abhi koi indent nahi — upar se ek raise karein.")}
              className="mt-3"
            />
          )}
      </DataCard>

      <Dialog open={!!receiveTarget} onOpenChange={(v) => { if (!v) setReceiveTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{uiText("Confirm Receipt", "Receipt Confirm Karein")}</DialogTitle>
            <DialogDescription>{uiText("Enter the actual quantity received — it is verified against what was dispatched, and the accepted quantity is added to this branch's inventory immediately.", "Jitni QTY actual mein mili hai wo daalein — dispatch se verify hogi aur accept hui QTY turant is branch ki inventory mein add ho jayegi.")}</DialogDescription>
          </DialogHeader>
          {receiveError && <p role="alert" className="text-sm text-destructive">{uiText(receiveError)}</p>}
          {receiveTarget && (receiveTarget.allocations.length ? (
            <fieldset disabled={receiveBusy} className="space-y-2">
              <p className="text-xs text-muted-foreground">{uiText("Count each original batch/lot separately. Full dispatched quantities are prefilled; change for a shortfall.", "Har batch/lot ki QTY alag se count karein. Poori dispatch hui QTY pehle se bhari hai; kam mili ho to badal dein.")}</p>
              {receiveTarget.allocations.map((lot) => (
                <label key={lot.id} className="block space-y-1 text-xs">
                  <span className="break-words">{batchLabel(lot.batchNo)}{lot.expiryDate && ` — ${uiText("expiry")}: ${lot.expiryDate.slice(0, 10)}`}; {uiText("Dispatched")}: {lot.qtyDispatched} {receiveTarget.unit}</span>
                  <Input aria-label={`Received quantity for lot ${lot.id}`} type="number" min="0" max={lot.qtyDispatched} step="0.001" value={lotCounts[lot.id] ?? lot.qtyDispatched} onChange={(e) => setLotCounts((prev) => ({ ...prev, [lot.id]: e.target.value }))} />
                </label>
              ))}
            </fieldset>
          ) : (
            <label className="block space-y-1 text-xs font-medium">
              <span>{uiText("Qty received", "Mili hui QTY")} ({receiveTarget.unit})</span>
              <Input type="number" min="0" max={receiveTarget.qtyDispatched} step="0.001" value={qtyReceivedSingle} onChange={(e) => setQtyReceivedSingle(e.target.value)} />
            </label>
          ))}
          {receiveResult && <p className={Number(receiveResult.variance) > 0 ? "text-sm text-destructive" : "text-sm"}>{uiText("Variance:", "Antar:")} {receiveResult.variance}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReceiveTarget(null)}>{uiText("Close", "Band karein")}</Button>
            <Button disabled={receiveBusy} onClick={confirmReceive}>{receiveBusy ? uiText("Confirming…", "Confirm ho raha hai…") : uiText("Confirm Receipt", "Receipt Confirm Karein")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ToastHost />
      <ConfirmHost />
    </AppShell>
  );
}
