"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { requestJson } from "@/lib/current-user";
import { useUiCopy } from "@/lib/ui-copy";
import { Field, inputClass } from "./recipe-builder";
import type { MenuItemRow } from "./menu-ui-helpers";

interface BranchRow { id: string; name: string; }
interface Transfer { id: string; fromWarehouseId: string | null; fromBranchId: string | null; toBranchId: string; sourceMenuItemId: string | null; destMenuItemId: string; outputUnitAtDispatch: string; qtyDispatched: string; qtyReceived: string | null; status: "DISPATCHED" | "RECEIVED"; dispatchedAt: string; }
interface WarehouseRow { id: string; type: "CENTRAL" | "BRANCH" | "BASE_KITCHEN"; name: string; }
interface BaseKitchenItem { id: string; name: string; outputUnit: string; isActive: boolean; }
interface ApprovedIndentLine { id: string; lineType: "RAW" | "PREPARED"; menuItemId: string | null; qty: string; name: string; unit: string; }
interface ApprovedIndent { id: string; branchId: string; lines: ApprovedIndentLine[]; }

// GAP-013, extended Nov 2026 / Dec 2026. Owner decision (Nov 30, 2026):
// branches may no longer INITIATE a Semi-FG dispatch — the only path is
// Base Kitchen -> branch, against that branch's own approved PREPARED
// demand line (Indent, post Dec-2026 merge; Requisition for any
// already-existing historical line). This panel was still wired to the
// OLDER branch-to-branch contract (fromBranchId/sourceMenuItemId) until
// this rewrite — it never actually worked against the real backend
// (src/lib/server/semi-fg-transfers.ts's dispatchFromBaseKitchen), a
// pre-existing bug fixed here while wiring in the Indent merge.
export function SemiFgTransferPanel({ branchId, items, branches }: { branchId: string; items: MenuItemRow[]; branches: BranchRow[] }) {
  const uiText = useUiCopy();
  const [transfers, setTransfers] = React.useState<Transfer[]>([]);
  const [warehouses, setWarehouses] = React.useState<WarehouseRow[]>([]);
  const [baseKitchenItems, setBaseKitchenItems] = React.useState<BaseKitchenItem[]>([]);
  const [approvedIndents, setApprovedIndents] = React.useState<ApprovedIndent[]>([]);
  const [fromWarehouseId, setFromWarehouseId] = React.useState("");
  const [toBranchId, setToBranchId] = React.useState("");
  const [sourceBaseKitchenMenuItemId, setSourceBaseKitchenMenuItemId] = React.useState("");
  const [indentLineId, setIndentLineId] = React.useState("");
  const [qty, setQty] = React.useState("");
  const [receiveQty, setReceiveQty] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");

  const baseKitchenWarehouses = warehouses.filter((w) => w.type === "BASE_KITCHEN");

  async function load() {
    const result = await requestJson<{ semiFgTransfers: Transfer[] }>(`/api/semi-fg-transfers?branchId=${encodeURIComponent(branchId)}`);
    setTransfers(result.semiFgTransfers);
  }
  React.useEffect(() => { void load().catch(() => {}); }, [branchId]);
  React.useEffect(() => {
    requestJson<{ warehouses: WarehouseRow[] }>("/api/warehouses").then((d) => setWarehouses(d.warehouses)).catch(() => setWarehouses([]));
    requestJson<{ items: BaseKitchenItem[] }>("/api/base-kitchen/menu-items").then((d) => setBaseKitchenItems(d.items)).catch(() => setBaseKitchenItems([]));
  }, []);
  // Approved PREPARED demand lines for whichever branch is picked as the
  // dispatch destination — same per-branch approved-indents lookup the
  // warehouse dispatch dialog uses for RAW lines, filtered to PREPARED.
  React.useEffect(() => {
    if (!toBranchId) { setApprovedIndents([]); return; }
    let active = true;
    requestJson<{ indents: ApprovedIndent[] }>(`/api/purchase/orders/approved-indents?branchId=${encodeURIComponent(toBranchId)}`)
      .then((d) => { if (active) setApprovedIndents(d.indents); })
      .catch(() => { if (active) setApprovedIndents([]); });
    return () => { active = false; };
  }, [toBranchId]);
  const preparedLineChoices = approvedIndents.flatMap((ind) => ind.lines.filter((l) => l.lineType === "PREPARED").map((l) => ({ ...l, indentShort: ind.id.slice(0, 8) })));

  async function dispatch(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await requestJson("/api/semi-fg-transfers", { method: "POST", body: JSON.stringify({ fromWarehouseId, toBranchId, sourceBaseKitchenMenuItemId, qtyDispatched: qty, indentLineId }) });
      setMessage(uiText("Dispatched.", "Dispatch ho gaya."));
      setFromWarehouseId(""); setToBranchId(""); setSourceBaseKitchenMenuItemId(""); setIndentLineId(""); setQty("");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not dispatch."); }
    finally { setBusy(false); }
  }

  async function receive(transfer: Transfer) {
    const qtyReceived = receiveQty[transfer.id] ?? transfer.qtyDispatched;
    setBusy(true); setError("");
    try {
      await requestJson(`/api/semi-fg-transfers/${transfer.id}/receive`, { method: "POST", body: JSON.stringify({ qtyReceived }) });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not receive."); }
    finally { setBusy(false); }
  }

  const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? baseKitchenItems.find((i) => i.id === id)?.name ?? id;
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? id;
  const incoming = transfers.filter((t) => t.toBranchId === branchId && t.status === "DISPATCHED");

  return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
    <div><h3 className="font-semibold">{uiText("Prepared Semi-FG transfer (Base Kitchen → branch)", "Prepared Semi-FG transfer (Base Kitchen → branch)")}</h3>
      <p className="mt-1 text-xs text-muted-foreground">{uiText("Destination item is matched by exact name + unit. Must be linked to this branch's own approved PREPARED Indent line. Real cost is not carried across this transfer yet.", "Destination item exact naam + unit se match hota hai. Is branch ki apni approved PREPARED Indent line se link hona chahiye. Real cost abhi transfer ke saath carry nahi hota.")}</p></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}

    <form onSubmit={dispatch}><fieldset disabled={busy} className="flex flex-wrap items-end gap-2">
      <div className="min-w-[160px]"><Field label={uiText("From Base Kitchen", "Base Kitchen se")}><Select required value={fromWarehouseId} onChange={(e) => setFromWarehouseId(e.target.value)}><option value="">{uiText("Select", "Chunein")}</option>{baseKitchenWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field></div>
      <div className="min-w-[180px]"><Field label={uiText("Base Kitchen item", "Base Kitchen item")}><Select required value={sourceBaseKitchenMenuItemId} onChange={(e) => setSourceBaseKitchenMenuItemId(e.target.value)}><option value="">{uiText("Select", "Chunein")}</option>{baseKitchenItems.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field></div>
      <div className="min-w-[180px]"><Field label={uiText("To branch", "Kis branch ko")}><Select required value={toBranchId} onChange={(e) => { setToBranchId(e.target.value); setIndentLineId(""); }}><option value="">{uiText("Select", "Chunein")}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field></div>
      <div className="min-w-[220px]"><Field label={uiText("Approved Indent line (required)", "Approved Indent line (zaroori)")}><Select required value={indentLineId} onChange={(e) => setIndentLineId(e.target.value)} disabled={!toBranchId}><option value="">{uiText("Select", "Chunein")}</option>{preparedLineChoices.map((l) => <option key={l.id} value={l.id}>#{l.indentShort}: {l.name} — {l.qty} {l.unit}</option>)}</Select></Field></div>
      <div className="w-32"><Field label={uiText("Qty", "Qty")}><Input required type="number" min="0.001" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} /></Field></div>
      <Button type="submit" disabled={busy}>{uiText("Dispatch", "Dispatch karein")}</Button>
    </fieldset></form>
    <p className="text-xs text-muted-foreground">{uiText("Dispatch only works for Base Kitchen managers/Owner — other roles only receive below.", "Dispatch sirf Base Kitchen manager/Owner ke liye kaam karta hai — baaki roles sirf neeche receive kar sakte hain.")}</p>

    <div className="space-y-2"><h4 className="text-sm font-medium">{uiText("Incoming — awaiting receipt", "Incoming — receipt ka intezaar")}</h4>
      {!incoming.length && <p className="text-xs text-muted-foreground">{uiText("Nothing awaiting receipt.", "Kuch receipt ke liye pending nahi hai.")}</p>}
      {incoming.map((t) => <div key={t.id} className="flex flex-wrap items-center gap-2 rounded border p-2 text-xs">
        <span>{uiText("From", "Se")} {t.fromBranchId ? branchName(t.fromBranchId) : uiText("Base Kitchen", "Base Kitchen")}: {itemName(t.destMenuItemId)} — {t.qtyDispatched} {t.outputUnitAtDispatch}</span>
        <input aria-label={`Qty received for ${t.id}`} className={`${inputClass} w-24`} placeholder={t.qtyDispatched} value={receiveQty[t.id] ?? ""} onChange={(e) => setReceiveQty((prev) => ({ ...prev, [t.id]: e.target.value }))} />
        <Button type="button" disabled={busy} onClick={() => receive(t)}>{uiText("Receive", "Receive karein")}</Button>
      </div>)}
    </div>

    <div className="space-y-1"><h4 className="text-sm font-medium">{uiText("History", "History")}</h4>
      {transfers.map((t) => <p key={t.id} className="text-xs text-muted-foreground">{t.fromBranchId ? branchName(t.fromBranchId) : uiText("Base Kitchen", "Base Kitchen")} → {branchName(t.toBranchId)}: {itemName(t.sourceMenuItemId ?? t.destMenuItemId)} {t.qtyDispatched} {t.outputUnitAtDispatch} — {t.status}{t.qtyReceived !== null ? ` (${uiText("received", "received")} ${t.qtyReceived})` : ""}</p>)}
      {!transfers.length && <p className="text-xs text-muted-foreground">{uiText("No transfers yet.", "Abhi koi transfer nahi hai.")}</p>}
    </div>
  </section>;
}
