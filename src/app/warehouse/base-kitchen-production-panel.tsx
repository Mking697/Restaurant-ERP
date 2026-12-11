"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { hasCurrentModule, requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { useSelectedBranchId } from "@/lib/current-branch";
import { useUiCopy } from "@/lib/ui-copy";

export interface KitchenItem { id: string; name: string; outputUnit: string; isActive: boolean; }
export interface KitchenMaterial { id: string; name: string; unit: string; sourceWarehouseType?: string; isActive?: boolean; }
const DEFAULT_UNITS = ["kg", "g", "ltr", "ml", "pcs", "box", "pack"];
// Dec 2026 (Owner-requested purchase-flow spec: "UOM ... Should be able to
// define this in the masters") — local to this file (not a new cross-file
// import) since this file is deep-rendered by tests/base-kitchen-ui.test.cjs's
// own hand-rolled harness, whose require() shim silently returns a useless
// Proxy for any unmocked module path rather than failing fast; keeping this
// fetch self-contained avoids that risk entirely. Falls back to the
// historical hardcoded list on any read failure.
function useUomUnitsLocal(): string[] {
  const [units, setUnits] = React.useState<string[]>(DEFAULT_UNITS);
  React.useEffect(() => {
    let active = true;
    requestJson<{ units: string[] }>("/api/admin/settings/uom").then(data => { if (active && Array.isArray(data.units) && data.units.length) setUnits(data.units); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return units;
}
export function useKitchenAccess(mode: "BASE_KITCHEN" | "CENTRAL" = "BASE_KITCHEN") {
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const allowed = hasCurrentModule(actor, "WAREHOUSE_TRANSFER") && !actor.error && actor.status === "Active" && (actor.role === "SUPER_ADMIN" || actor.role === (mode === "CENTRAL" ? "CENTRAL_STORE_MGR" : "BASE_KITCHEN_MGR"));
  return { actor, allowed, scope: JSON.stringify([actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.error, actor.status, actor.moduleAccess, selected, mode, allowed]) };
}
/** Scope and read generations are checked both before sending and after completion. */
export function useKitchenRead<T>(url: string | null, scope: string, enabled = true) {
  const [stored, setStored] = React.useState<{ key: string; data: T } | null>(null);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const key = JSON.stringify([scope, url, enabled]);
  const live = React.useRef(key); live.current = key;
  const generation = React.useRef(0);
  const reload = React.useCallback(async () => {
    if (!enabled || !url || live.current !== key) return false;
    const token = ++generation.current; setLoading(true); setError("");
    try {
      const data = await requestJson<T>(url);
      if (live.current !== key || generation.current !== token) return false;
      setStored({ key, data }); return true;
    } catch (err) {
      if (live.current === key && generation.current === token) setError(err instanceof Error ? err.message : "Load failed / Load nahi hua");
      return false;
    } finally { if (live.current === key && generation.current === token) setLoading(false); }
  }, [key, url, enabled]);
  React.useEffect(() => { void reload(); return () => { generation.current++; }; }, [reload]);
  return { data: enabled && stored?.key === key ? stored.data : null, error, loading, reload };
}
interface FrozenWrite { url: string; body: string; uncertain: boolean; acknowledged?: boolean; }
/** Persist before transport. Never replace an unknown attempt, even after a later rejection. */
export function useKitchenMutation(scope: string, label: string, url: string, idempotent: boolean | "receipt", enabled = true) {
  const uiText = useUiCopy();
  // Presentation branches/grant refreshes must never erase an unknown warehouse write.
  // Live authorization still uses the complete scope below; persistence uses actor ID.
  let principal = scope;
  try { const identity: unknown = JSON.parse(scope); if (Array.isArray(identity) && typeof identity[0] === "string") principal = identity[0]; } catch { /* Non-JSON scopes are supported by isolated callers/tests. */ }
  const storageKey = `restaurant-kitchen-intent:${principal}:${label}`;
  const key = JSON.stringify([scope, label, url, enabled]);
  const live = React.useRef(key); live.current = key;
  const mounted = React.useRef(true);
  const lock = React.useRef(false);
  const intent = React.useRef<FrozenWrite | null>(null);
  const restored = React.useRef("");
  const [pending, setPending] = React.useState<FrozenWrite | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [ready, setReady] = React.useState(false);
  const valid = () => mounted.current && live.current === key && enabled && restored.current === key;
  React.useEffect(() => {
    mounted.current = true; restored.current = ""; intent.current = null; lock.current = false;
    setPending(null); setBusy(false); setReady(false); setError(""); setMessage("");
    try {
      const value: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null");
      if (value !== null) {
        const row = value as FrozenWrite;
        if (!row || typeof row.url !== "string" || typeof row.body !== "string" || typeof row.uncertain !== "boolean") throw new Error("Invalid saved intent");
        const body: unknown = JSON.parse(row.body);
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid saved payload");
        intent.current = row; setPending(row);
      }
      restored.current = key; setReady(true);
    } catch { setError(uiText("Saved request could not be restored. Check history; writes are blocked.", "Saved request restore nahi hui. History check karein; writes blocked hain.")); }
    return () => { mounted.current = false; restored.current = ""; };
  }, [key]);
  async function run(payload: Record<string, unknown>, refresh?: () => Promise<unknown>, endpoint = url) {
    if (!valid() || lock.current || intent.current?.acknowledged || (intent.current && !idempotent)) return false;
    lock.current = true; setBusy(true); setError(""); setMessage("");
    const previousUnknown = !!intent.current?.uncertain;
    const frozen = intent.current ?? { url: endpoint, body: JSON.stringify(idempotent === true ? { ...payload, idempotencyKey: crypto.randomUUID() } : payload), uncertain: false };
    let sent = false;
    try {
      // Store uncertainty before the request so a tab reload is conservative.
      window.sessionStorage.setItem(storageKey, JSON.stringify({ ...frozen, uncertain: true }));
      intent.current = { ...frozen, uncertain: true }; setPending(intent.current);
      sent = true;
      await requestJson(frozen.url, { method: "POST", body: frozen.body });
    } catch (err) {
      if (valid()) {
        setError(err instanceof Error ? err.message : uiText("Write not confirmed. Check history.", "Write confirm nahi hui. History check karein."));
        if (!sent || (!previousUnknown && err instanceof RequestJsonError && err.outcome === "rejected")) {
          try { window.sessionStorage.removeItem(storageKey); intent.current = null; setPending(null); } catch { /* Keep blocked if persistence is unavailable. */ }
        }
      }
      if (valid()) { lock.current = false; setBusy(false); }
      return false;
    }
    // Acknowledgment is final: a later read/callback failure must NEVER restore a retry.
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify({ ...frozen, uncertain: false, acknowledged: true }));
      window.sessionStorage.removeItem(storageKey);
      if (valid()) { intent.current = null; setPending(null); }
    } catch { if (valid()) { intent.current = { ...frozen, uncertain: false, acknowledged: true }; setPending(intent.current); } }
    if (!valid()) return true;
    setMessage(uiText("Saved. Reload records to verify the current balance.", "Save ho gaya. Maujooda balance ke liye records reload karein."));
    try { if (refresh && await refresh() === false) throw new Error(uiText("Saved, but refresh failed. Reload records; do not repeat the write.", "Save ho gaya, lekin refresh fail hua. Records reload karein; write dobara na karein.")); }
    catch (err) { if (valid()) setError(err instanceof Error ? err.message : uiText("Saved; refresh failed.", "Save hua; refresh fail hua.")); }
    finally { if (valid()) { lock.current = false; setBusy(false); } }
    return true;
  }
  return { run, pending: restored.current === key ? pending : null, busy, error, message, ready: ready && restored.current === key, blocked: busy || !ready || !!pending };
}
export function KitchenWriteStatus({ action }: { action: ReturnType<typeof useKitchenMutation> }) {
  const t = useUiCopy();
  return <>{action.error && <p role="alert" className="text-sm text-destructive">{action.error}</p>}{action.message && <p role="status" className="text-sm">{action.message}</p>}{action.pending && <div className="rounded border border-amber-500 p-2 text-xs"><p>{t("Original request is locked. Inspect saved records before exact retry; never create a replacement for an unknown result.", "Asli request locked hai. Exact retry se pehle saved records dekhein; unknown result ki replacement na banayein.")}</p><pre className="whitespace-pre-wrap break-all">{action.pending.body}</pre></div>}</>;
}
export function kitchenQuantity(value: string, allowZero = false) { return /^\d{1,6}(?:\.\d{1,3})?$/.test(value) && (allowZero ? Number(value) >= 0 : Number(value) > 0); }
// Dec 2026 (GAP fix: no sanity check against a "Qty per output unit" typo).
// Non-blocking only — a legitimate recipe change (e.g. switching supplier
// pack size) must never be hard-blocked, just flagged for a second look.
export function qtyPerUnitLooksLikeTypo(savedValue: string | undefined, nextValue: string): boolean {
  if (savedValue === undefined) return false;
  const saved = Number(savedValue), next = Number(nextValue);
  if (!Number.isFinite(saved) || !Number.isFinite(next) || saved <= 0 || next <= 0) return false;
  const ratio = next / saved;
  return ratio > 5 || ratio < 0.2;
}
interface Preview { warehouseId: string; baseKitchenMenuItemId: string; quantity: string; canProduce: boolean; materials: { rawMaterialId: string; name: string; unit: string; sourceWarehouseType: string; requiredQty: string; onHandQty: string; usableQty: string; shortageQty: string; recommendation: string | null }[]; }
interface ProductionData { stock: { baseKitchenMenuItemId: string; name: string; unit: string; qtyOnHand: string }[]; productions: { id: string; baseKitchenMenuItemId: string; quantity: string; batchNo?: string; expiryDate?: string; createdAt: string; snapshot?: { name?: string; unit?: string; request?: { batchNo: string; expiryDate: string } } }[]; }
export function BaseKitchenProductionPanel({ onPurchase }: { onPurchase: () => void }) {
  const t = useUiCopy(); const { allowed, scope } = useKitchenAccess();
  return allowed ? <KitchenProductionWorkspace key={scope} scope={scope} onPurchase={onPurchase} /> : null;
}
function KitchenProductionWorkspace({ scope, onPurchase }: { scope: string; onPurchase: () => void }) {
  const t = useUiCopy();
  const catalog = useKitchenRead<{ items: KitchenItem[] }>("/api/base-kitchen/menu-items", scope);
  const materials = useKitchenRead<{ rawMaterials: KitchenMaterial[] }>("/api/raw-materials", scope);
  const history = useKitchenRead<ProductionData>("/api/base-kitchen/production", scope);
  const [name, setName] = React.useState(""); const [unit, setUnit] = React.useState("kg");
  const uomUnits = useUomUnitsLocal();
  const [itemId, setItemId] = React.useState(""); const [quantity, setQuantity] = React.useState("1");
  const [batchNo, setBatchNo] = React.useState(""); const [expiryDate, setExpiryDate] = React.useState("");
  const [lines, setLines] = React.useState<{ rawMaterialId: string; qtyPerUnit: string }[]>([]);
  const [recipeScope, setRecipeScope] = React.useState("");
  const recipe = useKitchenRead<{ recipe: { rawMaterialId: string; qtyPerUnit: string }[] }>(itemId ? `/api/base-kitchen/recipes?baseKitchenMenuItemId=${encodeURIComponent(itemId)}` : null, scope);
  const [previewQuery, setPreviewQuery] = React.useState("");
  const preview = useKitchenRead<Preview>(previewQuery || null, scope);
  const create = useKitchenMutation(scope, "catalog", "/api/base-kitchen/menu-items", false);
  const saveRecipe = useKitchenMutation(scope, "recipe", "/api/base-kitchen/recipes", false);
  const produce = useKitchenMutation(scope, "production", "/api/base-kitchen/production", true);
  const request = useKitchenMutation(scope, "shortage-request", "/api/base-kitchen/material-requests", false);
  const [validation, setValidation] = React.useState("");
  React.useEffect(() => { if (recipe.data) { setLines(recipe.data.recipe.map(row => ({ rawMaterialId: row.rawMaterialId, qtyPerUnit: row.qtyPerUnit }))); setRecipeScope(itemId); } }, [recipe.data, itemId]);
  // Dec 2026 (GAP fix): snapshot of the last-saved qtyPerUnit per RAW
  // ingredient for this item, used only to flag a suspicious new value —
  // never to block the save.
  const savedQtyByMaterial = React.useMemo(() => {
    const map: Record<string, string> = {};
    if (recipeScope === itemId) for (const row of recipe.data?.recipe ?? []) map[row.rawMaterialId] = row.qtyPerUnit;
    return map;
  }, [recipe.data, recipeScope, itemId]);
  const item = catalog.data?.items.find(row => row.id === itemId);
  const previewCurrent = preview.data && preview.data.baseKitchenMenuItemId === itemId && Number(preview.data.quantity) === Number(quantity) ? preview.data : null;
  const editLocked = produce.blocked || saveRecipe.busy;
  async function submitProduction(e: React.FormEvent) {
    e.preventDefault(); setValidation("");
    if (!produce.pending && (!item || !kitchenQuantity(quantity) || !batchNo.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate) || !previewCurrent?.canProduce)) { setValidation(t("Check item, quantity, real batch, expiry and a successful RAW preview.", "Item, quantity, asli batch, expiry aur RAW preview check karein.")); return; }
    await produce.run({ baseKitchenMenuItemId: itemId, quantity, batchNo, expiryDate }, history.reload);
  }
  return <section className="space-y-5 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{t("Base Kitchen catalog, RAW recipe & production", "Base Kitchen catalog, RAW recipe aur production")}</h3>
    <p className="text-sm text-muted-foreground">{t("Independent RAW-only BOM. Only this kitchen's verified, unexpired lots are usable. Preview reserves nothing; manufacture revalidates stock.", "Apni RAW-only BOM. Sirf is kitchen ke verified, unexpired lots usable hain. Preview reservation nahi karta; production stock dobara check karti hai.")}</p>
    {[catalog.error, materials.error, history.error, recipe.error, preview.error, validation].filter(Boolean).map((err, i) => <p key={i} role="alert" className="text-destructive">{err}</p>)}
    <form onSubmit={async e => { e.preventDefault(); await create.run({ name, outputUnit: unit }, catalog.reload); }}><fieldset disabled={create.blocked} className="flex flex-wrap items-end gap-2"><label>{t("New item name", "Naye item ka naam")}<Input required maxLength={200} value={name} onChange={e => setName(e.target.value)} /></label><label>{t("Output unit", "Output unit")}<Select value={unit} onChange={e => setUnit(e.target.value)}>{uomUnits.map(u => <option key={u}>{u}</option>)}</Select></label><Button>{t("Create catalog item", "Catalog item banayein")}</Button></fieldset></form><KitchenWriteStatus action={create} />
    <label className="block">{t("Base Kitchen item", "Base Kitchen item chunein")}<Select value={itemId} disabled={editLocked} onChange={e => { setItemId(e.target.value); setRecipeScope(""); setLines([]); setPreviewQuery(""); }}><option value="">{t("Select", "Chunein")}</option>{catalog.data?.items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.outputUnit})</option>)}</Select></label>
    {itemId && <form onSubmit={async e => { e.preventDefault(); if (!lines.length || lines.some(l => !l.rawMaterialId || !kitchenQuantity(l.qtyPerUnit)) || new Set(lines.map(l => l.rawMaterialId)).size !== lines.length) { setValidation(t("Use unique RAW ingredients with positive quantities.", "Alag RAW ingredients aur positive quantities daalein.")); return; } await saveRecipe.run({ baseKitchenMenuItemId: itemId, lines }, async () => { setPreviewQuery(""); return recipe.reload(); }); }}><fieldset disabled={saveRecipe.blocked || editLocked || recipeScope !== itemId} className="space-y-2"><h4>{t("RAW ingredients per 1 output unit", "Har 1 output unit ke RAW ingredients")}</h4>{lines.map((line, index) => <div key={index} className="flex flex-wrap items-start gap-2"><Select aria-label={t("RAW ingredient", "RAW ingredient")} required value={line.rawMaterialId} onChange={e => setLines(rows => rows.map((r, i) => i === index ? { ...r, rawMaterialId: e.target.value } : r))}><option value="">{t("Select RAW", "RAW chunein")}</option>{materials.data?.rawMaterials.filter(m => m.isActive !== false || (m.id === line.rawMaterialId && savedQtyByMaterial[m.id] !== undefined)).map(m => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</Select><div><Input aria-label={t("Quantity per output unit", "Har output unit ki quantity")} type="number" min="0.001" step="0.001" required value={line.qtyPerUnit} onChange={e => setLines(rows => rows.map((r, i) => i === index ? { ...r, qtyPerUnit: e.target.value } : r))} />{qtyPerUnitLooksLikeTypo(savedQtyByMaterial[line.rawMaterialId], line.qtyPerUnit) && <p role="status" className="max-w-xs text-xs text-amber-600">{t(`Check this — very different from the last saved quantity (${savedQtyByMaterial[line.rawMaterialId]}). Not blocked; just a possible typo.`, `Check karein — pehle se saved quantity (${savedQtyByMaterial[line.rawMaterialId]}) se bahut alag hai. Block nahi hai; sirf possible typo hai.`)}</p>}</div><Button type="button" variant="outline" onClick={() => setLines(rows => rows.filter((_, i) => i !== index))}>{t("Remove", "Hataayein")}</Button></div>)}<div className="flex gap-2"><Button type="button" variant="outline" disabled={lines.length >= 50} onClick={() => setLines(rows => [...rows, { rawMaterialId: "", qtyPerUnit: "1" }])}>{t("Add RAW ingredient", "RAW ingredient jodein")}</Button><Button disabled={!lines.length}>{t("Save RAW recipe", "RAW recipe save karein")}</Button></div></fieldset></form>}<KitchenWriteStatus action={saveRecipe} />
    <form onSubmit={submitProduction} className="space-y-3"><fieldset disabled={editLocked} className="flex flex-wrap items-end gap-2"><label>{t("Output quantity", "Taiyar quantity")}<Input required type="number" min="0.001" max="999999.999" step="0.001" value={quantity} onChange={e => { setQuantity(e.target.value); setPreviewQuery(""); }} /></label><label>{t("Actual batch reference", "Asli batch reference")}<Input required maxLength={100} value={batchNo} onChange={e => setBatchNo(e.target.value)} /></label><label>{t("Actual expiry date", "Asli expiry date")}<Input type="date" required value={expiryDate} onChange={e => setExpiryDate(e.target.value)} /></label><Button type="button" variant="outline" disabled={!itemId || !kitchenQuantity(quantity)} onClick={() => { const q = `/api/base-kitchen/production/preview?${new URLSearchParams({ baseKitchenMenuItemId: itemId, quantity })}`; if (q === previewQuery) void preview.reload(); else setPreviewQuery(q); }}>{t("Preview usable RAW & shortages", "Usable RAW aur kami dekhein")}</Button></fieldset><Button disabled={produce.busy || !produce.ready || (!produce.pending && !previewCurrent?.canProduce)}>{produce.pending ? t("Retry exact production", "Wahi production retry karein") : t("Record production", "Production record karein")}</Button></form><KitchenWriteStatus action={produce} />
    {previewCurrent && <div className="space-y-2"><h4>{t("Own RAW availability", "Apna RAW stock")}</h4>{previewCurrent.materials.map(m => <div key={m.rawMaterialId} className="rounded border p-3 text-sm"><p>{m.name} ({m.unit}) · {m.sourceWarehouseType}</p><p>{t("Required / on hand / usable / shortage", "Zaroori / maujood / usable / kami")}: {m.requiredQty} / {m.onHandQty} / {m.usableQty} / {m.shortageQty}</p>{Number(m.shortageQty) > 0 && m.recommendation === "CENTRAL_REQUEST" && m.sourceWarehouseType === "CENTRAL" && <Button type="button" disabled={request.blocked} onClick={() => request.run({ rawMaterialId: m.rawMaterialId, qty: m.shortageQty, reasonNote: `Base Kitchen production shortage: ${item?.name ?? itemId}` })}>{t("Request this shortage from Central", "Yeh kami Central se maangein")}</Button>}{Number(m.shortageQty) > 0 && m.recommendation === "PURCHASE" && m.sourceWarehouseType === "BASE_KITCHEN" && <Button type="button" variant="outline" onClick={onPurchase}>{t("Open Purchasing (choose vendor & rate)", "Purchasing kholein (vendor aur rate chunein)")}</Button>}{Number(m.shortageQty) > 0 && !["CENTRAL_REQUEST", "PURCHASE"].includes(m.recommendation ?? "") && <p>{t("Unknown source: Owner must resolve this; no automatic procurement.", "Source unknown hai: Owner resolve karein; automatic procurement nahi hogi.")}</p>}</div>)}</div>}<KitchenWriteStatus action={request} />
    <Button type="button" variant="outline" disabled={produce.busy} onClick={history.reload}>{t("Reload prepared stock & history", "Taiyar stock aur history reload karein")}</Button>
    <div className="grid gap-4 lg:grid-cols-2"><div><h4 className="font-medium">{t("Stored prepared stock", "Saved taiyar stock")}</h4>{history.data?.stock.map(s => <p key={s.baseKitchenMenuItemId}>{s.name}: {s.qtyOnHand} {s.unit}</p>)}<p className="text-xs text-muted-foreground">{t("Aggregate balances may include unusable legacy stock. Unbatched stock needs Owner evidence-based reconciliation; no invented lot or expiry.", "Aggregate mein unusable purana stock ho sakta hai. Unbatched stock ko Owner evidence se reconcile karein; lot ya expiry invent na karein.")}</p></div><div><h4 className="font-medium">{t("Saved production history", "Saved production history")}</h4><div className="max-h-72 space-y-2 overflow-auto">{history.data?.productions.map(p => <p key={p.id} className="rounded border p-2 text-xs">{p.snapshot?.name ?? catalog.data?.items.find(i => i.id === p.baseKitchenMenuItemId)?.name ?? p.baseKitchenMenuItemId}: {p.quantity} {p.snapshot?.unit} · {p.snapshot?.request?.batchNo ?? p.batchNo ?? t("Legacy: no batch evidence", "Purana: batch evidence nahi")} · {p.snapshot?.request?.expiryDate ?? p.expiryDate ?? "—"} · {p.createdAt}</p>)}</div></div></div>
  </section>;
}

// Dec 2026 (Owner-requested): "isko item Master ke naam se alag tab pr
// dikhao Inventory me hi ... same Base kitchen me bhi kr dena" — the
// Owner-only rename/delete section for the Base Kitchen Semi-FG catalog
// used to be a collapsed <details> buried inside "Catalog & Production";
// moved out into its own standalone "Item Master" tab (wired in
// warehouse/page-content.tsx), mirroring RawMaterialItemMasterPanel in
// central-stock-panel.tsx. Same real behavior — in-place rename (PATCH
// /api/base-kitchen/menu-items/[id]) and FK-guarded delete (DELETE on the
// same route) — just a first-class destination instead of a hidden detail.
export function BaseKitchenItemMasterPanel() {
  const t = useUiCopy();
  const { actor, allowed, scope } = useKitchenAccess();
  const catalog = useKitchenRead<{ items: KitchenItem[] }>("/api/base-kitchen/menu-items", scope, allowed);
  // Dec 2026 (Owner-requested: "isme Min max or Qty in hand bhi dikho") —
  // reuses the same stock read the Catalog & Production tab already makes
  // (GET /api/base-kitchen/production). Only Qty on hand exists for Base
  // Kitchen Semi-FG items today — warehouse_semi_fg_stock has no Min/Max
  // columns (unlike raw-material warehouse_stock), so there is no Min/Max
  // to show here yet.
  const stock = useKitchenRead<ProductionData>("/api/base-kitchen/production", scope, allowed);
  const stockByItem = React.useMemo(() => { const map: Record<string, string> = {}; for (const row of stock.data?.stock ?? []) map[row.baseKitchenMenuItemId] = row.qtyOnHand; return map; }, [stock.data]);
  const [deleteBusyId, setDeleteBusyId] = React.useState("");
  const [deleteError, setDeleteError] = React.useState("");
  async function deleteCatalogItem(id: string, label: string) {
    if (deleteBusyId) return;
    if (!window.confirm(t(`Delete "${label}" from the Base Kitchen catalog? This only works if it is not used anywhere (recipes, prepared stock, production history...).`, `"${label}" ko Base Kitchen catalog se delete karein? Yeh tabhi hoga jab woh kahin use na ho raha ho (recipe, prepared stock, production history...).`))) return;
    setDeleteBusyId(id); setDeleteError("");
    try { await requestJson(`/api/base-kitchen/menu-items/${encodeURIComponent(id)}`, { method: "DELETE" }); await catalog.reload(); }
    catch (err) { setDeleteError(err instanceof Error ? err.message : t("Could not delete — it is probably in use somewhere.")); }
    finally { setDeleteBusyId(""); }
  }
  const [renameTargetId, setRenameTargetId] = React.useState("");
  const [renameValue, setRenameValue] = React.useState("");
  const [renameBusy, setRenameBusy] = React.useState(false);
  const [renameError, setRenameError] = React.useState("");
  async function saveRename(id: string) {
    if (renameBusy || !renameValue.trim()) return;
    setRenameBusy(true); setRenameError("");
    try { await requestJson(`/api/base-kitchen/menu-items/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name: renameValue.trim() }) }); setRenameTargetId(""); setRenameValue(""); await catalog.reload(); }
    catch (err) { setRenameError(err instanceof Error ? err.message : t("Rename failed — the name may already be in use.")); }
    finally { setRenameBusy(false); }
  }
  // Dec 2026 (Owner-requested): "item master me hi new item add krne ka
  // option do" — reuses the existing POST /api/base-kitchen/menu-items
  // (same route the "Catalog & Production" tab's own create form already
  // calls), just exposed right here too so the Owner doesn't have to
  // switch tabs just to onboard a new Base Kitchen catalog item.
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newUnit, setNewUnit] = React.useState("kg");
  const uomUnits = useUomUnitsLocal();
  const [createBusy, setCreateBusy] = React.useState(false);
  const [createError, setCreateError] = React.useState("");
  async function createItem(e: React.FormEvent) {
    e.preventDefault();
    if (createBusy || !newName.trim()) return;
    setCreateBusy(true); setCreateError("");
    try { await requestJson("/api/base-kitchen/menu-items", { method: "POST", body: JSON.stringify({ name: newName.trim(), outputUnit: newUnit }) }); setNewName(""); setNewUnit("kg"); setCreateOpen(false); await catalog.reload(); }
    catch (err) { setCreateError(err instanceof Error ? err.message : t("Could not add item — the name may already be in use.")); }
    finally { setCreateBusy(false); }
  }
  if (!allowed) return null;
  if (actor.role !== "SUPER_ADMIN") return <p role="alert">{t("Owner access required.", "Owner access chahiye.")}</p>;
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h3 className="font-semibold">{t("Item Master — Base Kitchen catalog (Owner)", "Item Master — Base Kitchen catalog (Owner)")}</h3>
    <p className="text-xs text-muted-foreground">{t("Rename only changes the display name (same record everywhere). Delete only works if this item is not referenced anywhere at all — any recipe, prepared stock (even zero) or production history blocks it.", "Rename sirf naam badalta hai (har jagah wahi record rehta hai). Delete tabhi hoga jab yeh item kahin bhi reference na ho — koi bhi recipe, prepared stock (zero bhi) ya production history isse block kar degi.")}</p>
    {!createOpen
      ? <Button size="sm" onClick={() => { setCreateOpen(true); setCreateError(""); }}>{t("+ Add New Item", "+ Naya Item Jodein")}</Button>
      : <form onSubmit={createItem}><fieldset disabled={createBusy} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
          <label>{t("New item name", "Naye item ka naam")}<Input autoFocus required maxLength={200} value={newName} onChange={e => setNewName(e.target.value)} /></label>
          <label>{t("Output unit", "Output unit")}<Select value={newUnit} onChange={e => setNewUnit(e.target.value)}>{uomUnits.map(u => <option key={u}>{u}</option>)}</Select></label>
          <Button type="submit" size="sm" disabled={createBusy || !newName.trim()}>{createBusy ? t("Adding…", "Jod rahe hain…") : t("Add item", "Item jodein")}</Button>
          <Button type="button" size="sm" variant="outline" disabled={createBusy} onClick={() => { setCreateOpen(false); setNewName(""); setCreateError(""); }}>{t("Cancel")}</Button>
        </fieldset></form>}
    {createError && <p role="alert" className="text-destructive">{createError}</p>}
    {catalog.error && <p role="alert" className="text-destructive">{catalog.error}</p>}
    {deleteError && <p role="alert" className="text-destructive">{deleteError}</p>}
    {renameError && <p role="alert" className="text-destructive">{renameError}</p>}
    <div className="space-y-2">{catalog.data?.items.map(i => <div key={i.id} className="flex items-center justify-between gap-2 rounded border p-2 text-sm">
      {renameTargetId === i.id
        ? <Input autoFocus aria-label={t("New name", "Naya naam")} value={renameValue} onChange={e => setRenameValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void saveRename(i.id); if (e.key === "Escape") setRenameTargetId(""); }} />
        : <span>{i.name} ({i.outputUnit}) · {t("Qty on hand", "Qty on hand")}: {stockByItem[i.id] ?? "0"} {i.outputUnit}</span>}
      <div className="flex flex-wrap gap-1">
        {renameTargetId === i.id
          ? <>
              <Button size="sm" disabled={renameBusy || !renameValue.trim()} onClick={() => saveRename(i.id)}>{renameBusy ? t("Saving…", "Save ho raha hai…") : t("Save", "Save")}</Button>
              <Button size="sm" variant="outline" disabled={renameBusy} onClick={() => { setRenameTargetId(""); setRenameValue(""); }}>{t("Cancel", "Cancel")}</Button>
            </>
          : <>
              <Button size="sm" variant="outline" onClick={() => { setRenameTargetId(i.id); setRenameValue(i.name); setRenameError(""); }}>{t("Rename", "Rename")}</Button>
              <Button size="sm" variant="outline" disabled={deleteBusyId === i.id} onClick={() => deleteCatalogItem(i.id, i.name)}>{deleteBusyId === i.id ? t("Deleting…") : t("Delete item")}</Button>
            </>}
      </div>
    </div>)}</div>
    {!catalog.data?.items.length && !catalog.loading && <p className="text-sm text-muted-foreground">{t("No Base Kitchen catalog items yet.", "Abhi tak koi Base Kitchen catalog item nahi hai.")}</p>}
  </section>;
}
