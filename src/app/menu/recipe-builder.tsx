"use client";
import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUiCopy } from "@/lib/ui-copy";
import { requestJson, RequestJsonError } from "@/lib/current-user";
import { eligibleSemiFg, normalizeQuantity, recipeComponents, selectableMaterials, type BomRow, type IngredientDraft, type MenuItemRow, type RawMaterialRow } from "./menu-ui-helpers";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
export const inputClass = "w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-60";
export function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block min-w-0 space-y-1.5 text-xs font-medium"><span>{label}</span>{children}</label>; }
const newRow = (): IngredientDraft => ({ key: crypto.randomUUID(), componentType: "RAW_MATERIAL", componentId: "", quantity: "", search: "", locked: false });

export function RecipeBuilder({ item, recipe, items, materials, branches, branchId, owner, onClose, onSaved }: {
  item: MenuItemRow | null; recipe: BomRow[]; items: MenuItemRow[]; materials: RawMaterialRow[]; branches: { id: string; name: string; operatingConcept?: "FAST_FOOD" | "CONVENTIONAL" }[]; branchId: string; owner: boolean; onClose: () => void; onSaved: (syncedToBranches?: string[]) => Promise<void>;
}) {
  const uiText = useUiCopy();
  const [metadata, setMetadata] = React.useState({ name: item?.name ?? "", branchId: item?.branchId ?? branchId, category: item?.category ?? "", price: item?.price ?? "0", outputUnit: item?.outputUnit ?? "portion", productionStation: item?.productionStation ?? "KITCHEN", isSemiFg: item?.isSemiFg ?? false, vatRatePercent: item?.vatRatePercent ?? "18.00", productCode: item?.productCode ?? "", isActive: item?.isActive ?? true, isSellable: item?.isSellable ?? true });
  // Nov 2026 (real-use audit — Fast Food sync disclosure): saving a recipe
  // on a FAST_FOOD branch silently rewrites every sibling FAST_FOOD
  // branch's own copy of this item (see fast-food-sync.ts). This was
  // previously invisible to the owner — only a generic "Recipe saved" toast.
  // Compute the sibling list client-side (branches are already loaded) and
  // show it plainly before they commit, so nobody is surprised that editing
  // one branch just changed N others.
  const fastFoodSiblings = metadata.branchId && branches.find(b => b.id === metadata.branchId)?.operatingConcept === "FAST_FOOD"
    ? branches.filter(b => b.id !== metadata.branchId && b.operatingConcept === "FAST_FOOD")
    : [];
  const [rows, setRows] = React.useState<IngredientDraft[]>(() => recipe.length ? recipe.map(row => ({ key: row.id, componentType: row.componentType, componentId: row.rawMaterialId ?? row.componentMenuItemId ?? "", quantity: row.qtyPerUnit, search: "", locked: row.lockedByHq && !owner })) : [newRow()]);

  const [recipeYield, setRecipeYield] = React.useState("1");
  const [busy, setBusy] = React.useState(false);
  const [uncertain, setUncertain] = React.useState(false);
  const [fastFoodConfirmed, setFastFoodConfirmed] = React.useState(false);
  const [error, setError] = React.useState("");
  // Dec 2026 (Owner-requested UI-simplification audit): split into a
  // lightweight two-step flow — Step 1 "Dish details" (name/branch/
  // category/price/VAT/output unit/photo), Step 2 "Ingredients" (the full
  // editable grid). Same single dialog, same single onSubmit save — this
  // is just which section is visible, not a new wizard library or a
  // multi-request save. The Fast-Food cross-branch sync warning is now a
  // BLOCKING interstitial (its own small confirm dialog) that must be
  // acknowledged before the ingredient grid can be edited/saved, instead
  // of an inline banner that could be scrolled past unread.
  const [step, setStep] = React.useState<"details" | "ingredients">("details");
  const [fastFoodInterstitialAcked, setFastFoodInterstitialAcked] = React.useState(false);
  const [showFastFoodInterstitial, setShowFastFoodInterstitial] = React.useState(false);
  const alive = React.useRef(true);
  const submitting = React.useRef(false);
  const [photoUrl, setPhotoUrl] = React.useState<string | null>(item?.imageUrl ?? null);
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const [photoError, setPhotoError] = React.useState("");
  async function uploadPhoto(file: File) {
    if (!item) return;
    setPhotoBusy(true); setPhotoError("");
    try {
      const form = new FormData(); form.append("photo", file);
      const res = await fetch(`/api/menu-items/${encodeURIComponent(item.id)}/image`, { method: "POST", credentials: "same-origin", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Photo upload failed (${res.status})`);
      if (alive.current) setPhotoUrl(data.imageUrl ?? null);
    } catch (err) { if (alive.current) setPhotoError(err instanceof Error ? err.message : uiText("Photo upload failed")); }
    finally { if (alive.current) setPhotoBusy(false); }
  }
  async function removePhoto() {
    if (!item) return;
    setPhotoBusy(true); setPhotoError("");
    try {
      const res = await fetch(`/api/menu-items/${encodeURIComponent(item.id)}/image`, { method: "DELETE", credentials: "same-origin" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Photo remove failed (${res.status})`);
      if (alive.current) setPhotoUrl(null);
    } catch (err) { if (alive.current) setPhotoError(err instanceof Error ? err.message : uiText("Photo remove failed")); }
    finally { if (alive.current) setPhotoBusy(false); }
  }
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const options = eligibleSemiFg(items, metadata.branchId, item?.id);
  const update = (key: string, patch: Partial<IngredientDraft>) => setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (submitting.current || uncertain) return;
    setError("");
    let components;
    try {
      components = recipeComponents(rows, recipeYield);
      for (const row of rows) {
        if (row.componentType === "SEMI_FG" && !options.some(option => option.id === row.componentId) && !row.locked) throw new Error(uiText("Select an active Semi-FG from this branch.", "Isi branch ka active Semi-FG chunein."));
      }
    } catch (err) { setError(err instanceof Error ? err.message : uiText("Invalid recipe", "Recipe sahi nahi hai")); return; }
    // Nov 2026 (Fast Food sync disclosure): require an explicit second click
    // before committing a write that is about to fan out to other branches —
    // same spirit as a destructive-action confirm, since this silently
    // overwrites each sibling's ingredient list.
    if (fastFoodSiblings.length > 0 && !fastFoodConfirmed) { setFastFoodConfirmed(true); return; }
    submitting.current = true; setBusy(true);
    try {
      if (item) {
        // Dec 2026: metadata (price/category/output unit/VAT/product code/
        // Active/Sellable) is a separate PATCH from the recipe PUT below —
        // this dialog used to let you set these ONLY at creation; now
        // editing an existing dish can correct them too.
        const patch: Record<string, unknown> = { category: metadata.category, outputUnit: metadata.outputUnit, price: metadata.price, vatRatePercent: metadata.vatRatePercent, productCode: metadata.productCode };
        if (owner) { patch.isActive = metadata.isActive; patch.isSellable = metadata.isSellable; }
        await requestJson(`/api/menu-items/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify(patch) });
      }
      await requestJson(item ? "/api/bom-recipes" : "/api/menu-items", { method: item ? "PUT" : "POST", body: JSON.stringify(item ? { menuItemId: item.id, branchId: item.branchId, productionStation: metadata.productionStation, components } : { ...metadata, components }) });
      if (!alive.current) return;
      await onSaved(fastFoodSiblings.map(sibling => sibling.name));
      if (alive.current) onClose();
    } catch (err) {
      if (!alive.current) return;
      setError(err instanceof Error ? err.message : uiText("Save failed"));
      if (err instanceof RequestJsonError && err.outcome === "unknown") setUncertain(true);
    } finally { if (alive.current) { setBusy(false); submitting.current = false; } }
  }
  return <><Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="max-w-5xl max-h-[92dvh] p-4 sm:p-6"><DialogHeader>
    <DialogTitle>{item ? uiText("Edit recipe", "Recipe badlein") : uiText("Recipe Builder", "Recipe banayein")}</DialogTitle>
    <DialogDescription>{step === "details" ? uiText("Step 1 of 2 — Dish details. Ingredients are entered on the next step.", "Step 1 of 2 — Dish details. Ingredients agle step par daalein.") : uiText("Step 2 of 2 — Ingredients. Create a dish and all its ingredients in one save. Saving a recipe never deducts stock.", "Step 2 of 2 — Ingredients. Dish aur saare ingredients ek saath save karein. Recipe save karne se stock nahi katega.")}</DialogDescription>
  </DialogHeader><form onSubmit={save}><fieldset disabled={busy || uncertain} className="min-w-0 space-y-5">
    {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {step === "details" && <>
    <section className="grid gap-3 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <h3 className="sm:col-span-2 lg:col-span-4 font-semibold">{uiText("Dish details", "Dish details")}</h3>
      <div className="sm:col-span-2"><Field label={uiText("Dish / Semi-FG name", "Dish / Semi-FG ka naam")}><Input required maxLength={120} disabled={!!item} value={metadata.name} onChange={e => setMetadata({ ...metadata, name: e.target.value })} /></Field></div>
      <Field label={uiText("Branch")}><Select required disabled={!!item || !owner} value={metadata.branchId} onChange={e => { setMetadata({ ...metadata, branchId: e.target.value }); setRows([newRow()]); setFastFoodConfirmed(false); setFastFoodInterstitialAcked(false); }}><option value="">{uiText("Select branch")}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</Select></Field>
      <Field label={uiText("Item type", "Item ka type")}><Select disabled={!!item} value={metadata.isSemiFg ? "SEMI_FG" : "DISH"} onChange={e => setMetadata({ ...metadata, isSemiFg: e.target.value === "SEMI_FG", outputUnit: e.target.value === "SEMI_FG" ? "kg" : "portion" })}><option value="DISH">{uiText("Sellable dish", "Bechne wali dish")}</option><option value="SEMI_FG">{uiText("Semi-FG base", "Semi-FG base")}</option></Select></Field>
      <Field label={uiText("Production station")}><Select value={metadata.productionStation} onChange={e => setMetadata({ ...metadata, productionStation: e.target.value as "KITCHEN" | "BAR" })}><option value="KITCHEN">{uiText("Kitchen (KOT)")}</option><option value="BAR">{uiText("Bar (BOT)")}</option></Select></Field>
      <Field label={uiText("Category", "Category")}><Input value={metadata.category} onChange={e => setMetadata({ ...metadata, category: e.target.value })} /></Field>
      <Field label={uiText("Selling price (TSh)", "Bechne ki keemat (TSh)")}><Input required type="number" min="0" step="0.01" value={metadata.price} onChange={e => setMetadata({ ...metadata, price: e.target.value })} /></Field>
      <Field label={uiText("Output unit", "Taiyar item ki unit")}><Input required disabled={!!item && rows.some(row => row.locked)} maxLength={20} list="recipe-output-units" value={metadata.outputUnit} onChange={e => setMetadata({ ...metadata, outputUnit: e.target.value })} /><datalist id="recipe-output-units">{["portion", "kg", "g", "ltr", "ml", "pcs"].map(unit => <option key={unit} value={unit} />)}</datalist></Field>
      <Field label={uiText("VAT rate %", "VAT rate %")}><Input required type="number" min="0" max="100" step="0.01" value={metadata.vatRatePercent} onChange={e => setMetadata({ ...metadata, vatRatePercent: e.target.value })} /></Field>
      <Field label={uiText("Product code (optional)", "Product code (optional)")}><Input maxLength={60} value={metadata.productCode} onChange={e => setMetadata({ ...metadata, productCode: e.target.value })} /></Field>
      <Field label={uiText("Recipe yield (batch output)", "Recipe yield (batch mein taiyar quantity)")}><Input required type="number" min="0.001" step="any" disabled={rows.some(row => row.locked)} value={recipeYield} onChange={e => setRecipeYield(e.target.value)} /></Field>
      {item && owner && <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
        <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={metadata.isActive} onChange={e => setMetadata({ ...metadata, isActive: e.target.checked })} />{uiText("Active (shown on menu)", "Active (menu par dikhegi)")}</label>
        <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={metadata.isSellable} onChange={e => setMetadata({ ...metadata, isSellable: e.target.checked })} />{uiText("Sellable (shown in POS/Waiter picker)", "Sellable (POS/Waiter mein dikhegi)")}</label>
      </div>}
      {item && <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">{uiText("Name, branch and item type cannot be changed — delete and recreate if those are wrong.", "Naam, branch aur item type badle nahi ja sakte — galat hone par delete karke dobara banayein.")}<br />{uiText("HQ-locked ingredients cannot be changed by branch users.", "Branch users HQ-locked ingredients nahi badal sakte.")}</p>}
      {fastFoodSiblings.length > 0 && <p className="text-xs text-amber-700 sm:col-span-2 lg:col-span-4">{uiText("This is a Fast Food item — a confirmation about the cross-branch sync will appear before the Ingredients step.", "Ye Fast Food item hai — Ingredients step se pehle cross-branch sync ki confirmation aayegi.")}</p>}
    </section>
    {item && <section className="space-y-2 rounded-lg border bg-muted/20 p-4">
      <h3 className="font-semibold">{uiText("Dish photo", "Dish ki photo")}</h3>
      <p className="text-xs text-muted-foreground">{uiText("Shown as a touch tile on the POS New Order screen. PNG, JPEG or WebP up to 8 MB; optional.", "POS New Order screen par touch tile mein dikhegi. PNG, JPEG ya WebP, 8 MB tak; optional.")}</p>
      {photoError && <p role="alert" className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{photoError}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-md border bg-card">
          {photoUrl ? <img src={photoUrl} alt={uiText("Dish photo")} className="h-full w-full object-cover" /> : <span aria-hidden className="text-2xl text-muted-foreground">🍽</span>}
        </div>
        <label className="inline-block"><span className="sr-only">{uiText("Upload dish photo")}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={photoBusy} className="text-xs" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void uploadPhoto(file); }} />
        </label>
        {photoUrl && <Button type="button" variant="outline" size="sm" disabled={photoBusy} onClick={removePhoto}>{uiText("Remove photo", "Photo hatayein")}</Button>}
        {photoBusy && <span className="text-xs text-muted-foreground">{uiText("Saving…")}</span>}
      </div>
    </section>}
    <div className="flex justify-end"><Button type="button" disabled={!metadata.branchId || !metadata.name.trim()} onClick={() => { if (fastFoodSiblings.length > 0 && !fastFoodInterstitialAcked) { setShowFastFoodInterstitial(true); return; } setStep("ingredients"); }}>{uiText("Next: Ingredients", "Aage: Ingredients")}</Button></div>
    </>}
    {step === "ingredients" && <>
    <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{uiText("Ingredients", "Ingredients")} <span className="text-muted-foreground">({rows.length})</span></h3><Badge variant="outline">{uiText("Auto unit · normalized per 1 output", "Auto unit · har 1 output ke hisaab se")}</Badge></div>
      <p className="text-xs text-muted-foreground">{uiText("Enter all quantities for the batch yield above. Each row is divided by yield and rounded to 3 decimals when saved.", "Upar diye batch yield ke liye quantity bharein. Save par har quantity yield se divide hokar 3 decimals mein save hogi.")}</p>
      {rows.map((row, index) => {
        const priorMaterial = recipe.some(saved => saved.rawMaterialId === row.componentId) ? row.componentId : "";
        const candidates = row.componentType === "RAW_MATERIAL" ? selectableMaterials(materials, priorMaterial) : options;
        const selected = candidates.find(candidate => candidate.id === row.componentId);
        const filtered = candidates.filter(candidate => candidate.id === row.componentId || candidate.name.toLocaleLowerCase().includes(row.search.toLocaleLowerCase()));
        const unit = row.componentType === "RAW_MATERIAL" ? materials.find(material => material.id === row.componentId)?.unit : items.find(option => option.id === row.componentId)?.outputUnit;
        let normalized = "—"; try { normalized = normalizeQuantity(row.quantity, recipeYield); } catch { /* Incomplete draft, not a saved quantity. */ }
        const isLastRemovableRow = !row.locked && rows.filter(candidate => !candidate.locked).length <= 1;
        return <div key={row.key} className="grid min-w-0 gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-[140px_minmax(0,1fr)_130px_90px_100px_40px]">
          <Field label={`${index + 1}. ${uiText("Type")}`}><Select disabled={row.locked} value={row.componentType} onChange={e => update(row.key, { componentType: e.target.value as IngredientDraft["componentType"], componentId: "", search: "" })}><option value="RAW_MATERIAL">{uiText("Raw material", "Raw material")}</option><option value="SEMI_FG">{uiText("Semi-FG", "Semi-FG")}</option></Select></Field>
          <div className="min-w-0 space-y-1.5"><Field label={uiText("Search ingredient", "Ingredient khojein")}><Input disabled={row.locked} value={row.search} onChange={e => update(row.key, { search: e.target.value })} placeholder={uiText("Type to filter…", "Naam likhkar khojein…")} /></Field><Select aria-label={`${uiText("Ingredient", "Ingredient")} ${index + 1}`} required disabled={row.locked || !metadata.branchId} value={row.componentId} onChange={e => update(row.key, { componentId: e.target.value })}><option value="">{uiText("Select ingredient", "Ingredient chunein")}</option>{!selected && row.componentId && <option value={row.componentId}>{items.find(option => option.id === row.componentId)?.name ?? row.componentId} ({uiText("Unavailable", "Available nahi")})</option>}{filtered.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</Select></div>
          <Field label={uiText("Batch quantity", "Batch quantity")}><Input required disabled={row.locked} type="number" min="0.000001" step="any" value={row.quantity} onChange={e => update(row.key, { quantity: e.target.value })} /></Field>
          <Field label={uiText("Unit")}><Input readOnly className="bg-muted/40" value={unit ?? "—"} /></Field>
          <div className="space-y-2 text-xs"><span className="font-medium">{uiText("Per 1", "Har 1 ke liye")} {metadata.outputUnit}</span><p className="font-mono">{normalized}</p>{row.locked && <Badge variant="outline">{uiText("HQ locked", "HQ locked")}</Badge>}</div>
          <div className="space-y-1">
            <Button type="button" variant="ghost" size="icon" disabled={row.locked || isLastRemovableRow} aria-label={`${uiText("Remove ingredient", "Ingredient hatayein")} ${index + 1}`} onClick={() => setRows(current => current.filter(candidate => candidate.key !== row.key))}><Trash2 className="size-4" /></Button>
            {isLastRemovableRow && !row.locked && <p className="text-[11px] text-muted-foreground">{uiText("A recipe needs at least one ingredient", "Recipe mein kam se kam ek ingredient zaroori hai")}</p>}
          </div>
        </div>;
      })}
      <Button type="button" variant="outline" onClick={() => setRows(current => [...current, newRow()])}><Plus className="mr-2 size-4" />{uiText("Add Item")}</Button>
    </section>
    <div className="flex flex-wrap justify-between gap-3 border-t pt-4"><p className="max-w-md text-xs text-muted-foreground">{uiText("One atomic save: dish + complete recipe. No inventory movement.", "Ek atomic save: dish aur poori recipe. Stock nahi badlega.")}</p><div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setStep("details")}>{uiText("Back", "Peeche")}</Button><Button type="button" variant="outline" onClick={onClose}>{uiText("Cancel")}</Button><Button type="submit" disabled={!metadata.branchId || !rows.length}>{busy ? uiText("Saving…") : uiText("Save recipe", "Recipe save karein")}</Button></div></div>
    </>}
  </fieldset>{uncertain && <div className="mt-3 space-y-2 rounded border p-3 text-sm"><p>{uiText("Save outcome is unknown. Close and reload saved records before creating or editing again.", "Save ka result confirm nahi hua. Band karke saved records reload karein, phir dobara badlein.")}</p><Button type="button" variant="outline" onClick={async () => { if (submitting.current) return; submitting.current = true; try { await onSaved(); if (alive.current) onClose(); } catch (err) { if (alive.current) setError(err instanceof Error ? err.message : uiText("Load failed", "Load nahi hua")); } finally { submitting.current = false; } }}>{uiText("Reload saved records", "Saved records reload karein")}</Button></div>}</form>
  </DialogContent></Dialog>
  {/* Dec 2026 (Owner-requested UI-simplification audit): BLOCKING
      interstitial — a small confirm dialog that must be acknowledged
      before the ingredient grid becomes reachable, instead of an inline
      banner that could be scrolled past unread. Kept as a sibling Dialog
      (not nested inside the outer DialogContent) for clean Radix
      focus-trap behavior, same pattern this codebase's useConfirm hook
      already uses. */}
  <Dialog open={showFastFoodInterstitial} onOpenChange={(v) => { if (!v) setShowFastFoodInterstitial(false); }}><DialogContent><DialogHeader>
    <DialogTitle>{uiText("This recipe syncs across branches", "Ye recipe branches me sync hoti hai")}</DialogTitle>
    <DialogDescription>{uiText(`This is a Fast Food item — saving will immediately update the SAME recipe on ${fastFoodSiblings.length} other branch(es): ${fastFoodSiblings.map(b => b.name).join(", ")}. Shared: ingredients, category, VAT rate, production station and photo. Stays branch-own: selling price and Active/Inactive status.`, `Yeh Fast Food item hai — save karne se ${fastFoodSiblings.length} aur branch(es) ki recipe bhi turant badal jaayegi: ${fastFoodSiblings.map(b => b.name).join(", ")}. Shared: ingredients, category, VAT rate, production station aur photo. Branch-own rehta hai: selling price aur Active/Inactive status.`)}</DialogDescription>
  </DialogHeader>
    <DialogFooter><Button type="button" variant="outline" onClick={() => setShowFastFoodInterstitial(false)}>{uiText("Cancel")}</Button><Button type="button" onClick={() => { setFastFoodInterstitialAcked(true); setFastFoodConfirmed(true); setShowFastFoodInterstitial(false); setStep("ingredients"); }}>{uiText("I understand — continue", "Samajh gaya — aage badhein")}</Button></DialogFooter>
  </DialogContent></Dialog>
  </>;
}
