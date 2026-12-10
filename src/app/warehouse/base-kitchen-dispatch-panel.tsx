"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useUiCopy } from "@/lib/ui-copy";
import { KitchenWriteStatus, kitchenQuantity, useKitchenAccess, useKitchenMutation, useKitchenRead, type KitchenItem } from "./base-kitchen-production-panel";
export interface PreparedDemand { indentId: string; indentLineId: string; branchId: string; branchName: string; menuItemId: string; name: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyRemaining: string; qtyReceived: string; qtyShort: string; }
export function canDispatchPrepared(demand: PreparedDemand | undefined, item: KitchenItem | undefined, qty: string) {
  return !!demand && !!item && item.isActive && item.name === demand.name && item.outputUnit === demand.unit && kitchenQuantity(qty) && Number(qty) <= Number(demand.qtyRemaining);
}
interface PreparedTransfer { id: string; toBranchId: string; sourceBaseKitchenMenuItemId?: string; destMenuItemId: string; qtyDispatched: string; qtyReceived: string | null; status: string; outputUnitAtDispatch: string; allocations: { id: string; batchNo: string; expiryDate: string | null; qtyDispatched: string; qtyReceived: string | null }[]; }
export function BaseKitchenDispatchPanel() {
  const { allowed, scope } = useKitchenAccess();
  return allowed ? <DispatchWorkspace key={scope} scope={scope} /> : null;
}
function DispatchWorkspace({ scope }: { scope: string }) {
  const t = useUiCopy();
  const demands = useKitchenRead<{ demands: PreparedDemand[] }>("/api/base-kitchen/prepared-demands", scope);
  const catalog = useKitchenRead<{ items: KitchenItem[] }>("/api/base-kitchen/menu-items", scope);
  const warehouses = useKitchenRead<{ warehouses: { id: string; name: string; type: string }[] }>("/api/warehouses", scope);
  const transfers = useKitchenRead<{ semiFgTransfers: PreparedTransfer[] }>("/api/semi-fg-transfers", scope);
  const action = useKitchenMutation(scope, "dispatch", "/api/semi-fg-transfers", true);
  const [lineId, setLineId] = React.useState(""); const [itemId, setItemId] = React.useState(""); const [qty, setQty] = React.useState("");
  const [error, setError] = React.useState("");
  const demand = demands.data?.demands.find(d => d.indentLineId === lineId);
  const matches = catalog.data?.items.filter(i => i.isActive && i.name === demand?.name && i.outputUnit === demand?.unit) ?? [];
  const item = matches.find(i => i.id === itemId);
  const kitchens = warehouses.data?.warehouses.filter(w => w.type === "BASE_KITCHEN") ?? [];
  async function refresh() { const results = await Promise.all([demands.reload(), transfers.reload()]); return results.every(Boolean); }
  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{t("Prepared dispatch against approved branch demand", "Approved branch demand par taiyar stock dispatch")}</h3>
    <p className="text-sm text-muted-foreground">{t("Choose approved PREPARED demand first. Source must match exact item name and unit. FEFO lots retain origin and expiry. Short receipts never restore old authorization; raise a new approved Indent.", "Pehle approved PREPARED demand chunein. Source ka exact naam aur unit match hona chahiye. FEFO lots ki origin aur expiry barkarar rahegi. Short receipt par purani authorization wapas nahi aati; naya approved Indent banayein.")}</p>
    {[demands.error, catalog.error, warehouses.error, transfers.error, error].filter(Boolean).map((e,i) => <p role="alert" key={i} className="text-destructive">{e}</p>)}
    {kitchens.length !== 1 && <p role="alert">{t("Exactly one Base Kitchen warehouse is required.", "Sirf ek Base Kitchen warehouse hona zaroori hai.")}</p>}
    <form onSubmit={async e => { e.preventDefault(); if (!action.pending && (!canDispatchPrepared(demand, item, qty) || kitchens.length !== 1)) { setError(t("Select a matching source and quantity within remaining approved demand.", "Matching source aur bachi approved demand ke andar quantity chunein.")); return; } setError(""); await action.run({ fromWarehouseId: kitchens[0]?.id, toBranchId: demand?.branchId, sourceBaseKitchenMenuItemId: itemId, qtyDispatched: qty, indentLineId: lineId }, refresh); }} className="space-y-3">
      <fieldset disabled={action.blocked} className="flex flex-wrap items-end gap-2">
        <label className="min-w-56">{t("Approved PREPARED demand", "Approved PREPARED demand")}<Select required value={lineId} onChange={e => { const d = demands.data?.demands.find(row => row.indentLineId === e.target.value); setLineId(e.target.value); setQty(d?.qtyRemaining ?? ""); const source = catalog.data?.items.filter(i => i.isActive && i.name === d?.name && i.outputUnit === d?.unit) ?? []; setItemId(source.length === 1 ? source[0].id : ""); }}><option value="">{t("Select demand", "Demand chunein")}</option>{demands.data?.demands.filter(d => Number(d.qtyRemaining) > 0).map(d => <option key={d.indentLineId} value={d.indentLineId}>{d.branchName} · {d.name} ({d.unit}) · {t("remaining", "baaki")} {d.qtyRemaining} · #{d.indentId.slice(0,8)}</option>)}</Select></label>
        <label>{t("Exact matching Base Kitchen source", "Exact matching Base Kitchen source")}<Select required value={itemId} onChange={e => setItemId(e.target.value)}><option value="">{t("Select source", "Source chunein")}</option>{matches.map(i => <option key={i.id} value={i.id}>{i.name} ({i.outputUnit})</option>)}</Select></label>
        <label>{t("Dispatch quantity", "Dispatch quantity")}<Input required type="number" min="0.001" step="0.001" max={demand?.qtyRemaining} value={qty} onChange={e => setQty(e.target.value)} /></label>
      </fieldset>
      {demand && <p className="text-xs">{t("Requested / dispatched / remaining / received / short", "Maanga / dispatch / baaki / receive / short")}: {demand.qtyRequested} / {demand.qtyDispatched} / {demand.qtyRemaining} / {demand.qtyReceived} / {demand.qtyShort} {demand.unit}</p>}
      {demand && !matches.length && <p role="alert">{t("No exact catalog match. Owner must resolve name and unit; substitution is not allowed.", "Exact catalog match nahi hai. Owner naam aur unit resolve karein; substitution allowed nahi hai.")}</p>}
      <Button disabled={action.busy || !action.ready || (!action.pending && (kitchens.length !== 1 || !canDispatchPrepared(demand, item, qty)))}>{action.pending ? t("Retry exact dispatch", "Wahi dispatch retry karein") : t("Dispatch approved demand", "Approved demand dispatch karein")}</Button>
    </form><KitchenWriteStatus action={action} />
    <Button type="button" variant="outline" disabled={action.busy} onClick={refresh}>{t("Reload demand & transfers", "Demand aur transfers reload karein")}</Button>
    <h4 className="font-medium">{t("Prepared transfer history & lot allocations", "Taiyar transfer history aur lot allocations")}</h4>
    <div className="max-h-96 space-y-3 overflow-auto">{transfers.data?.semiFgTransfers.map(row => <div key={row.id} className="rounded border p-3 text-sm"><p>{`#${row.id.slice(0, 8)}`} · {row.status} · {row.qtyDispatched} {row.outputUnitAtDispatch} → {demands.data?.demands.find(d => d.branchId === row.toBranchId)?.branchName ?? row.toBranchId} · {t("received", "receive")} {row.qtyReceived ?? "—"}</p>{(row.allocations ?? []).map(lot => <p key={lot.id} className="text-xs">{lot.batchNo} · {t("expiry", "expiry")} {lot.expiryDate ?? t("unknown / unusable", "unknown / usable nahi")} · {lot.qtyDispatched} → {lot.qtyReceived ?? "—"}</p>)}</div>)}</div>
  </section>;
}
