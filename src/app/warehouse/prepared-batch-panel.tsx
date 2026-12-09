"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { hasCurrentModule, useCurrentUser } from "@/lib/current-user";
import { useUiCopy } from "@/lib/ui-copy";
import { KitchenWriteStatus, useKitchenMutation, useKitchenRead } from "./base-kitchen-production-panel";

type Location = { warehouseId: string; branchId?: never } | { branchId: string; warehouseId?: never };
type LotInput = { batchNo: string; qty: string; expiryDate: string };
type Balance = { baseKitchenMenuItemId: string | null; menuItemId: string | null; name: string; unit: string; qtyOnHand: string; usableQty: string; heldQty: string; unbatchedQty: string };
type Lot = { id: string; batchNo: string; expiryDate: string | null; qtyRemaining: string; disposition: string; baseKitchenMenuItemId: string | null; menuItemId: string | null };
function exactQty(value: string) {
  if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(value)) throw new Error("Use a positive quantity with at most 3 decimals / Positive quantity, adhiktam 3 decimals");
  const [whole, fraction = ""] = value.split(".");
  const scaled = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0"));
  if (!scaled) throw new Error("Positive quantity required / Positive quantity zaroori hai");
  return scaled;
}
export function preparedReconcileRequest(location: Location, itemId: string, difference: string, lots: LotInput[], evidence: string) {
  if (!itemId || evidence.trim().length < 3 || !lots.length || lots.length > 100) throw new Error("Select item and provide physical lot evidence / Item aur physical lot evidence dein");
  const normalized = lots.map(lot => {
    if (!lot.batchNo.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(lot.expiryDate)) throw new Error("Each real lot needs its reference and expiry / Har lot ka asli reference aur expiry dein");
    exactQty(lot.qty); return { ...lot, batchNo: lot.batchNo.trim() };
  });
  if (new Set(normalized.map(lot => lot.batchNo)).size !== normalized.length || normalized.reduce((sum, lot) => sum + exactQty(lot.qty), 0n) !== exactQty(difference)) throw new Error("Lot total must equal the exact unbatched difference; references must be unique / Total exact unbatched difference ke barabar aur references alag hon");
  return { ...location, ...(location.warehouseId ? { baseKitchenMenuItemId: itemId } : { menuItemId: itemId }), evidence: evidence.trim(), lots: normalized };
}
export function PreparedBatchPanel({ location }: { location: Location }) {
  const actor = useCurrentUser();
  const allowed = !actor.error && (hasCurrentModule(actor, "WAREHOUSE_TRANSFER") || hasCurrentModule(actor, "MENU_BOM")) && (actor.role === "SUPER_ADMIN" || (location.warehouseId ? actor.role === "BASE_KITCHEN_MGR" : actor.branchId === location.branchId));
  const scope = JSON.stringify([actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.status, actor.error, actor.moduleAccess, location, allowed]);
  return allowed ? <PreparedBatchWorkspace key={scope} location={location} scope={scope} owner={actor.role === "SUPER_ADMIN"} /> : null;
}
function PreparedBatchWorkspace({ location, scope, owner }: { location: Location; scope: string; owner: boolean }) {
  const t = useUiCopy();
  const query = new URLSearchParams(location.warehouseId ? { warehouseId: location.warehouseId } : { branchId: location.branchId! });
  const records = useKitchenRead<{ batches: Lot[]; reconciliation: Balance[] }>(`/api/prepared-batches?${query}`, scope);
  const action = useKitchenMutation(scope, "prepared-maintenance", "/api/prepared-batches", false, owner);
  // Dec 2026 (Owner-requested): write off a genuinely EXPIRED lot (separate
  // from the owner-only "Verify held lot" flow above, which only resolves
  // UNKNOWN expiry dates). Open to anyone with real access to this
  // location — server-side wasteExpiredPreparedBatch enforces the same
  // Base Kitchen manager / branch membership rule as every other write here.
  const wasteAction = useKitchenMutation(scope, "prepared-waste", "/api/prepared-batches", false, true);
  const [wasteTarget, setWasteTarget] = React.useState<Lot | null>(null);
  const [wasteQty, setWasteQty] = React.useState(""); const [wasteEvidence, setWasteEvidence] = React.useState("");
  const [wasteError, setWasteError] = React.useState("");
  const [target, setTarget] = React.useState("");
  const [verify, setVerify] = React.useState<Lot | null>(null);
  const [evidence, setEvidence] = React.useState(""); const [expiry, setExpiry] = React.useState("");
  const [lots, setLots] = React.useState<LotInput[]>([{ batchNo: "", qty: "", expiryDate: "" }]);
  const [error, setError] = React.useState("");
  const balances = records.data?.reconciliation ?? [];
  const selected = balances.find(row => (row.baseKitchenMenuItemId ?? row.menuItemId) === target);
  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{t("Prepared lots, expiry & reconciliation", "Taiyar lots, expiry aur reconciliation")}</h3>
    <p className="text-xs text-muted-foreground">{t("Only verified unexpired lots can be dispatched or consumed. Unknown or expired stock stays held. Owner must use real labels/count evidence; reconciliation never adds aggregate stock or invents expiry.", "Sirf verified unexpired lots dispatch ya consume honge. Unknown ya expired stock held rahega. Owner asli label/count evidence dein; reconciliation aggregate stock nahi badhata aur expiry invent nahi karta.")}</p>
    {(records.error || error) && <p role="alert" className="text-destructive">{records.error || error}</p>}
    <Button type="button" variant="outline" disabled={action.busy} onClick={records.reload}>{t("Reload lot evidence", "Lot evidence reload karein")}</Button>
    {balances.map(row => <div key={row.baseKitchenMenuItemId ?? row.menuItemId} className="rounded border p-3 text-sm"><p>{row.name} ({row.unit})</p><p>{t("Aggregate / usable / held / unbatched", "Aggregate / usable / held / unbatched")}: {row.qtyOnHand} / {row.usableQty} / {row.heldQty} / {row.unbatchedQty}</p></div>)}
    <div className="max-h-80 space-y-2 overflow-auto">{records.data?.batches.map(lot => <div key={lot.id} className="rounded border p-2 text-xs"><p>{balances.find(row => (row.baseKitchenMenuItemId ?? row.menuItemId) === (lot.baseKitchenMenuItemId ?? lot.menuItemId))?.name} · {lot.batchNo} · {lot.expiryDate ?? t("Unknown expiry", "Unknown expiry")} · {lot.qtyRemaining} · {lot.disposition}</p>{owner && !lot.expiryDate && <Button type="button" variant="outline" disabled={action.blocked} onClick={() => { setVerify(lot); setTarget(""); setEvidence(""); setExpiry(""); }}>{t("Verify held lot from evidence", "Held lot ko evidence se verify karein")}</Button>}{lot.disposition === "HOLD_EXPIRED" && <Button type="button" variant="outline" disabled={wasteAction.blocked} onClick={() => { setWasteTarget(lot); setWasteQty(lot.qtyRemaining); setWasteEvidence(""); setWasteError(""); }}>{t("Mark as waste", "Waste mein darj karein")}</Button>}</div>)}</div>
    {wasteTarget && <form onSubmit={async e => {
      e.preventDefault(); setWasteError("");
      try {
        if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(wasteQty) || Number(wasteQty) <= 0) throw new Error(t("Enter a valid positive quantity", "Sahi positive quantity daalein"));
        if (wasteEvidence.trim().length < 3) throw new Error(t("Evidence is required", "Evidence zaroori hai"));
        await wasteAction.run({ qty: wasteQty, evidence: wasteEvidence.trim() }, records.reload, `/api/prepared-batches/${encodeURIComponent(wasteTarget.id)}/waste`);
        setWasteTarget(null);
      } catch (err) { setWasteError(err instanceof Error ? err.message : "Validation failed"); }
    }} className="space-y-2 rounded border p-3"><fieldset disabled={wasteAction.blocked} className="space-y-2">
      <h4 className="font-medium">{t("Mark expired lot as waste", "Expired lot ko waste mein darj karein")}: {wasteTarget.batchNo} ({wasteTarget.expiryDate})</h4>
      {wasteError && <p role="alert" className="text-destructive">{wasteError}</p>}
      <label className="block">{t("Quantity to write off (max remaining on this lot)", "Likhit-off qty (is lot pe jitna bacha hai, utne tak)")}<Input required type="number" min="0.001" max={wasteTarget.qtyRemaining} step="0.001" value={wasteQty} onChange={e => setWasteQty(e.target.value)} /></label>
      <label className="block">{t("Evidence (reason / photo note)", "Evidence (wajah / photo note)")}<Input required minLength={3} maxLength={2000} value={wasteEvidence} onChange={e => setWasteEvidence(e.target.value)} /></label>
      <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setWasteTarget(null)}>{t("Cancel", "Cancel")}</Button><Button>{t("Confirm waste write-off", "Waste write-off confirm karein")}</Button></div>
    </fieldset></form>}
    <KitchenWriteStatus action={wasteAction} />
    {owner && <form onSubmit={async e => {
      e.preventDefault(); setError("");
      try {
        if (verify) { if (!expiry || evidence.trim().length < 3) throw new Error(t("Real expiry and evidence are required", "Asli expiry aur evidence zaroori hai")); await action.run({ expiryDate: expiry, evidence: evidence.trim() }, records.reload, `/api/prepared-batches/${encodeURIComponent(verify.id)}/verify`); }
        else { if (!selected) throw new Error(t("Choose unbatched stock", "Unbatched stock chunein")); await action.run(preparedReconcileRequest(location, target, selected.unbatchedQty, lots, evidence), records.reload); }
      } catch (err) { setError(err instanceof Error ? err.message : "Validation failed"); }
    }} className="space-y-3"><fieldset disabled={action.blocked} className="space-y-3">
      <h4 className="font-medium">{verify ? `${t("Verify unknown lot", "Unknown lot verify karein")}: ${verify.batchNo}` : t("Owner: reconcile exact unbatched stock", "Owner: exact unbatched stock reconcile karein")}</h4>
      {verify ? <><label>{t("Real expiry date", "Asli expiry date")}<Input required type="date" value={expiry} onChange={e => setExpiry(e.target.value)} /></label><Button type="button" variant="outline" onClick={() => setVerify(null)}>{t("Back to reconciliation", "Reconciliation par wapas")}</Button></> : <>
        <Select aria-label={t("Unbatched prepared item", "Unbatched taiyar item")} required value={target} onChange={e => setTarget(e.target.value)}><option value="">{t("Choose positive unbatched difference", "Positive unbatched difference chunein")}</option>{balances.filter(row => Number(row.unbatchedQty) > 0).map(row => <option key={row.baseKitchenMenuItemId ?? row.menuItemId} value={row.baseKitchenMenuItemId ?? row.menuItemId!}>{row.name}: {row.unbatchedQty} {row.unit}</option>)}</Select>
        {lots.map((lot, i) => <div key={i} className="flex flex-wrap gap-2"><Input aria-label={`Prepared batch reference ${i + 1}`} required placeholder={t("Real batch reference", "Asli batch reference")} value={lot.batchNo} onChange={e => setLots(rows => rows.map((r, n) => n === i ? { ...r, batchNo: e.target.value } : r))} /><Input aria-label={`Prepared lot quantity ${i + 1}`} required type="number" min="0.001" step="0.001" value={lot.qty} onChange={e => setLots(rows => rows.map((r, n) => n === i ? { ...r, qty: e.target.value } : r))} /><Input aria-label={`Prepared lot expiry ${i + 1}`} required type="date" value={lot.expiryDate} onChange={e => setLots(rows => rows.map((r, n) => n === i ? { ...r, expiryDate: e.target.value } : r))} />{lots.length > 1 && <Button type="button" variant="outline" onClick={() => setLots(rows => rows.filter((_, n) => n !== i))}>{t("Remove", "Hataayein")}</Button>}</div>)}
        <Button type="button" variant="outline" disabled={lots.length >= 100} onClick={() => setLots(rows => [...rows, { batchNo: "", qty: "", expiryDate: "" }])}>{t("Add real lot", "Asli lot jodein")}</Button>
      </>}
      <label className="block">{t("Physical label / signed count evidence", "Physical label / signed count evidence")}<Input required minLength={3} maxLength={2000} value={evidence} onChange={e => setEvidence(e.target.value)} /></label>
      <Button>{verify ? t("Verify original lot", "Original lot verify karein") : t("Reconcile exact lots", "Exact lots reconcile karein")}</Button>
    </fieldset></form>}
    <KitchenWriteStatus action={action} />
  </section>;
}
