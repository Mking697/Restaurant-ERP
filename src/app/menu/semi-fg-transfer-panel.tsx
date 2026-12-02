"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasCurrentModule, useCurrentUser } from "@/lib/current-user";
import { useUiCopy } from "@/lib/ui-copy";
import { KitchenWriteStatus, kitchenQuantity, useKitchenMutation, useKitchenRead } from "../warehouse/base-kitchen-production-panel";
import type { MenuItemRow } from "./menu-ui-helpers";
interface BranchRow { id: string; name: string; }
interface Allocation { id: string; batchNo: string; expiryDate: string | null; qtyDispatched: string; qtyReceived: string | null; }
interface Transfer { id: string; fromWarehouseId: string | null; fromBranchId: string | null; toBranchId: string; sourceMenuItemId: string | null; destMenuItemId: string; outputUnitAtDispatch: string; qtyDispatched: string; qtyReceived: string | null; status: "DISPATCHED" | "RECEIVED"; dispatchedAt: string; allocations: Allocation[]; }
/** Multi-lot receipts never silently distribute a short aggregate count. */
export function preparedReceiptPayload(transfer: Pick<Transfer, "qtyDispatched" | "allocations">, counts: Record<string, string>, aggregate: string) {
  const lots = transfer.allocations ?? [];
  const scaled = (qty: string) => Math.round(Number(qty) * 1000);
  if (lots.length) {
    const allocations = lots.map(lot => {
      const qtyReceived = counts[lot.id] ?? (lots.length === 1 ? aggregate : "");
      if (!kitchenQuantity(qtyReceived, true) || scaled(qtyReceived) > scaled(lot.qtyDispatched)) throw new Error("Enter a valid explicit count for every lot / Har lot ki sahi ginti daalein");
      return { allocationId: lot.id, qtyReceived };
    });
    const total = allocations.reduce((sum, lot) => sum + scaled(lot.qtyReceived), 0);
    if (total > scaled(transfer.qtyDispatched)) throw new Error("Received exceeds dispatched / Receive dispatch se zyada hai");
    return { qtyReceived: String(total / 1000), allocations };
  }
  if (!kitchenQuantity(aggregate, true) || scaled(aggregate) > scaled(transfer.qtyDispatched)) throw new Error("Invalid receipt quantity / Receipt quantity sahi nahi hai");
  return { qtyReceived: aggregate };
}
/** Branch workspace intentionally has no outgoing dispatch or manufacture form. */
export function SemiFgTransferPanel(props: { branchId: string; items: MenuItemRow[]; branches: BranchRow[] }) {
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "MENU_BOM") && !actor.error && (actor.role === "SUPER_ADMIN" || actor.branchId === props.branchId);
  const scope = JSON.stringify([actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.error, actor.moduleAccess, props.branchId, allowed]);
  return allowed ? <ReceiptWorkspace key={scope} {...props} scope={scope} /> : null;
}
function ReceiptWorkspace({ branchId, items, branches, scope }: { branchId: string; items: MenuItemRow[]; branches: BranchRow[]; scope: string }) {
  const t = useUiCopy();
  const records = useKitchenRead<{ semiFgTransfers: Transfer[] }>(`/api/semi-fg-transfers?branchId=${encodeURIComponent(branchId)}`, scope);
  const action = useKitchenMutation(scope, "prepared-receive", "/api/semi-fg-transfers", "receipt");
  const [counts, setCounts] = React.useState<Record<string, string>>({});
  const [aggregate, setAggregate] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState("");
  const incoming = records.data?.semiFgTransfers.filter(row => row.toBranchId === branchId && row.status === "DISPATCHED") ?? [];
  const itemName = (id: string) => items.find(i => i.id === id)?.name ?? id;
  const branchName = (id: string) => branches.find(b => b.id === id)?.name ?? id;
  async function receive(row: Transfer) {
    setError("");
    try {
      const payload = preparedReceiptPayload(row, counts, aggregate[row.id] ?? row.qtyDispatched);
      await action.run(payload, records.reload, `/api/semi-fg-transfers/${encodeURIComponent(row.id)}/receive`);
    } catch (err) { setError(err instanceof Error ? err.message : t("Receipt failed", "Receipt fail hui")); }
  }
  return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
    <h3 className="font-semibold">{t("Incoming prepared stock & transfer history", "Incoming taiyar stock aur transfer history")}</h3>
    <p className="text-xs text-muted-foreground">{t("Only Base Kitchen dispatches approved demand. Count each lot explicitly for multi-lot receipts; one final receipt records any shortage. A replacement needs a new approved Indent.", "Sirf Base Kitchen approved demand dispatch karti hai. Multi-lot receipt mein har lot ginein; ek final receipt kami record karti hai. Replacement ke liye naya approved Indent chahiye.")}</p>
    {(records.error || error) && <p role="alert">{records.error || error}</p>}<KitchenWriteStatus action={action} />
    {action.pending && <Button type="button" disabled={action.busy || !action.ready} onClick={() => action.run({}, records.reload)}>{t("Retry exact saved receipt", "Wahi saved receipt retry karein")}</Button>}
    <Button variant="outline" disabled={action.busy} onClick={records.reload}>{t("Reload incoming & history", "Incoming aur history reload karein")}</Button>
    {!incoming.length && <p>{t("Nothing awaiting receipt.", "Receipt ke liye kuch pending nahi hai.")}</p>}
    {incoming.map(row => <div key={row.id} className="space-y-2 rounded border p-3 text-sm"><p>{itemName(row.destMenuItemId)} · {row.qtyDispatched} {row.outputUnitAtDispatch} · {row.id}</p><fieldset disabled={action.blocked} className="space-y-2">
      {(row.allocations ?? []).map(lot => <label key={lot.id} className="flex flex-wrap items-center gap-2"><span>{lot.batchNo} · {lot.expiryDate ?? t("Unknown expiry", "Expiry unknown")} · {t("sent", "bheja")} {lot.qtyDispatched}</span><Input aria-label={`${t("Received lot count", "Receive lot ginti")} ${lot.batchNo} ${lot.id}`} type="number" min="0" step="0.001" max={lot.qtyDispatched} value={counts[lot.id] ?? ""} onChange={e => setCounts(prev => ({ ...prev, [lot.id]: e.target.value }))} /></label>)}
      {!(row.allocations ?? []).length && <label>{t("Received quantity", "Receive quantity")}<Input type="number" min="0" step="0.001" max={row.qtyDispatched} value={aggregate[row.id] ?? row.qtyDispatched} onChange={e => setAggregate(prev => ({ ...prev, [row.id]: e.target.value }))} /></label>}
      <Button onClick={() => receive(row)}>{t("Confirm final receipt", "Final receipt confirm karein")}</Button>
    </fieldset></div>)}
    <h4 className="font-medium">{t("Transfer history", "Transfer history")}</h4>
    {records.data?.semiFgTransfers.map(row => <div key={row.id} className="rounded border p-2 text-xs"><p>{row.fromBranchId ? branchName(row.fromBranchId) : "Base Kitchen"} → {branchName(row.toBranchId)} · {itemName(row.destMenuItemId)} · {row.qtyDispatched} {row.outputUnitAtDispatch} · {row.status} · {t("received", "receive")} {row.qtyReceived ?? "—"}</p>{(row.allocations ?? []).map(lot => <p key={lot.id}>{lot.batchNo} · {lot.expiryDate ?? "—"} · {lot.qtyDispatched} → {lot.qtyReceived ?? "—"}</p>)}</div>)}
  </section>;
}
