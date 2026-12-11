"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useUiCopy } from "@/lib/ui-copy";
import { KitchenWriteStatus, kitchenQuantity, useKitchenAccess, useKitchenMutation, useKitchenRead, type KitchenMaterial } from "./base-kitchen-production-panel";
interface MaterialRequest { id: string; rawMaterialId: string; qty: string; reasonNote: string; decisionNote: string; status: string; createdAt: string; }
export function materialRequestActions(mode: "BASE_KITCHEN" | "CENTRAL", status: string) {
  return mode !== "CENTRAL" ? [] : status === "PENDING_APPROVAL" ? ["APPROVE", "REJECT"] : status === "APPROVED" ? ["FULFILL"] : [];
}
export function BaseKitchenMaterialRequestsPanel({ mode = "BASE_KITCHEN" }: { mode?: "BASE_KITCHEN" | "CENTRAL" }) {
  const { allowed, scope } = useKitchenAccess(mode);
  return allowed ? <MaterialRequestsWorkspace key={scope} mode={mode} scope={scope} /> : null;
}
function MaterialRequestsWorkspace({ mode, scope }: { mode: "BASE_KITCHEN" | "CENTRAL"; scope: string }) {
  const t = useUiCopy();
  const records = useKitchenRead<{ requests: MaterialRequest[] }>("/api/base-kitchen/material-requests", scope);
  const materials = useKitchenRead<{ rawMaterials: KitchenMaterial[] }>("/api/raw-materials", scope);
  const warehouses = useKitchenRead<{ warehouses: { id: string; name: string; type: string }[] }>(mode === "CENTRAL" ? "/api/warehouses" : null, scope);
  const action = useKitchenMutation(scope, "material-requests", "/api/base-kitchen/material-requests", false);
  const [rawMaterialId, setRawMaterialId] = React.useState(""); const [qty, setQty] = React.useState("1"); const [reasonNote, setReasonNote] = React.useState("");
  const [fromWarehouseId, setFromWarehouseId] = React.useState(""); const [decisionNote, setDecisionNote] = React.useState("");
  const [error, setError] = React.useState("");
  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{t("Base Kitchen RAW requests to Central", "Base Kitchen ki Central ko RAW requests")}</h3>
    <p className="text-xs text-muted-foreground">{t("Requests are explicit, never automatic orders. Central approval and fulfillment are separate actions; fulfillment moves eligible Central lots into Base Kitchen once.", "Request explicit hai, automatic order nahi. Central approval aur fulfillment alag actions hain; fulfillment eligible Central lots ko ek baar Base Kitchen bhejta hai.")}</p>
    {[records.error, materials.error, warehouses.error, error].filter(Boolean).map((e,i) => <p role="alert" key={i} className="text-destructive">{e}</p>)}
    {mode === "BASE_KITCHEN" ? <form onSubmit={async e => { e.preventDefault(); const m = materials.data?.rawMaterials.find(row => row.id === rawMaterialId); if (m?.sourceWarehouseType !== "CENTRAL" || !kitchenQuantity(qty)) { setError(t("Choose CENTRAL-sourced RAW and a positive quantity.", "CENTRAL-sourced RAW aur positive quantity chunein.")); return; } setError(""); await action.run({ rawMaterialId, qty, ...(reasonNote.trim() ? { reasonNote: reasonNote.trim() } : {}) }, records.reload); }}><fieldset disabled={action.blocked} className="flex flex-wrap items-end gap-2"><label>{t("Central RAW material", "Central RAW material")}<Select required value={rawMaterialId} onChange={e => setRawMaterialId(e.target.value)}><option value="">{t("Select", "Chunein")}</option>{materials.data?.rawMaterials.filter(m => m.sourceWarehouseType === "CENTRAL" && m.isActive !== false).map(m => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select></label><label>{t("Quantity requested", "Maangi quantity")}<Input type="number" min="0.001" step="0.001" required value={qty} onChange={e => setQty(e.target.value)} /></label><label>{t("Reason", "Wajah")}<Input maxLength={500} value={reasonNote} onChange={e => setReasonNote(e.target.value)} /></label><Button>{t("Create material request", "Material request banayein")}</Button></fieldset></form> : <fieldset disabled={action.blocked} className="flex flex-wrap gap-2"><label>{t("Fulfill from Central warehouse", "Is Central warehouse se fulfill karein")}<Select value={fromWarehouseId} onChange={e => setFromWarehouseId(e.target.value)}><option value="">{t("Select Central warehouse", "Central warehouse chunein")}</option>{warehouses.data?.warehouses.filter(w => w.type === "CENTRAL").map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></label><label>{t("Decision note", "Decision note")}<Input maxLength={400} value={decisionNote} onChange={e => setDecisionNote(e.target.value)} /></label></fieldset>}
    <KitchenWriteStatus action={action} />
    {action.pending && <p className="text-xs text-amber-700">{t("This route has no retry key. An unknown write is blocked: inspect saved requests and ask Owner to reconcile before a replacement.", "Is route mein retry key nahi hai. Unknown write blocked hai: saved requests dekhein aur replacement se pehle Owner se reconcile karayein.")}</p>}
    <Button type="button" variant="outline" disabled={action.busy} onClick={records.reload}>{t("Reload material requests", "Material requests reload karein")}</Button>
    <div className="max-h-96 space-y-3 overflow-auto">{records.data?.requests.map(row => { const m = materials.data?.rawMaterials.find(item => item.id === row.rawMaterialId); return <div key={row.id} className="space-y-2 rounded border p-3 text-sm"><p>{m?.name ?? row.rawMaterialId} · {row.qty} {m?.unit} · {row.status}</p><p className="text-xs">{row.reasonNote} · {row.decisionNote} · {row.createdAt} · {row.id}</p><div className="flex flex-wrap gap-2">{materialRequestActions(mode, row.status).map(decision => <Button key={decision} type="button" variant={decision === "REJECT" ? "destructive" : "outline"} disabled={action.blocked || (decision === "FULFILL" && !fromWarehouseId)} onClick={() => action.run(decision === "FULFILL" ? { fromWarehouseId } : { decision, ...(decisionNote.trim() ? { decisionNote: decisionNote.trim() } : {}) }, records.reload, `/api/base-kitchen/material-requests/${encodeURIComponent(row.id)}/${decision === "FULFILL" ? "fulfill" : "decide"}`)}>{decision === "APPROVE" ? t("Approve request", "Request approve karein") : decision === "REJECT" ? t("Reject request", "Request reject karein") : t("Fulfill approved request", "Approved request fulfill karein")}</Button>)}</div></div>; })}</div>
    {records.data && !records.data.requests.length && <p>{t("No material requests yet.", "Abhi material requests nahi hain.")}</p>}
  </section>;
}
