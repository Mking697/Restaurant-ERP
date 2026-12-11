"use client";
import * as React from "react";
import { UtensilsCrossed, ChefHat, Package, Pencil, Eye, Trash2, ClipboardList, FlaskConical } from "lucide-react";
import { useUiCopy } from "@/lib/ui-copy";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { DataCard } from "@/components/dashboard/enhanced-cards";
import { StatCard } from "@/components/dashboard/enhanced-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { TodayAvailability } from "./today-availability";
import { RecipeBuilder } from "./recipe-builder";
import { MaterialStatusPanel } from "./material-status-panel";
import { RecipeHistory } from "./recipe-history";
import { VariantPanel } from "./variant-panel";
import { ProductionPanel } from "./production-panel";
import { PreparedStockThresholdsPanel } from "./prepared-stock-thresholds-panel";
import { SemiFgTransferPanel } from "./semi-fg-transfer-panel";
import { foodCostPercent, type BomRow, type MenuItemRow, type RawMaterialRow } from "./menu-ui-helpers";

interface ConsumptionRow { type: "RAW_MATERIAL" | "SEMI_FG"; id: string; name: string; unit: string; required: number; available: number; shortage: number; }
interface ExplodeResult {
  requirements: { rawMaterialId: string; name: string; unit: string; qty: number; rateAvailable: boolean }[];
  estimatedCost: number | null; costNote: string; consumption: ConsumptionRow[]; consumptionNote: string;
}

export default function MenuWorkspace() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const { branches, error: branchError } = useBranches();
  const allowed = hasCurrentModule(actor, "MENU_BOM");
  const owner = actor.role === "SUPER_ADMIN";
  const [items, setItems] = React.useState<MenuItemRow[]>([]);
  const [materials, setMaterials] = React.useState<RawMaterialRow[]>([]);
  const [loadedScope, setLoadedScope] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");

  const [builderOpen, setBuilderOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<MenuItemRow | null>(null);
  const [editingRecipe, setEditingRecipe] = React.useState<BomRow[]>([]);

  const [activeItemId, setActiveItemId] = React.useState("");
  const [recipe, setRecipe] = React.useState<BomRow[]>([]);
  const [recipeLoading, setRecipeLoading] = React.useState(false);
  const [explodeQty, setExplodeQty] = React.useState("1");
  const [explodeResult, setExplodeResult] = React.useState<ExplodeResult | null>(null);
  const [explodeBusy, setExplodeBusy] = React.useState(false);

  const scopeKey = `${actor.id}:${actor.role}:${actor.branchId ?? ""}:${selected}`;
  const liveScope = React.useRef(scopeKey); liveScope.current = scopeKey;
  const itemsUrl = "/api/menu-items" + (selected !== "all" ? `?branchId=${encodeURIComponent(selected)}` : "");

  const load = React.useCallback(async () => {
    const [itemData, materialData] = await Promise.all([
      requestJson<{ menuItems: MenuItemRow[] }>(itemsUrl),
      requestJson<{ rawMaterials: RawMaterialRow[] }>("/api/raw-materials"),
    ]);
    if (liveScope.current !== scopeKey) throw new Error("Branch scope changed; reload the current scope");
    setItems(itemData.menuItems); setMaterials(materialData.rawMaterials); setLoadedScope(scopeKey);
  }, [itemsUrl, scopeKey]);

  React.useEffect(() => {
    setItems([]); setActiveItemId(""); setRecipe([]); setExplodeResult(null); setMessage("");
    if (!allowed) return;
    let active = true; setLoading(true); setError("");
    load().catch(err => { if (active) setError(err instanceof Error ? err.message : "Load failed"); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [allowed, load]);

  React.useEffect(() => {
    if (!allowed) return;
    const timer = window.setInterval(() => { void load().catch(() => {}); }, 60_000);
    return () => window.clearInterval(timer);
  }, [allowed, load]);

  const visibleItems = loadedScope === scopeKey && allowed ? items : [];
  const activeItem = visibleItems.find(item => item.id === activeItemId) ?? null;

  async function openRecipe(itemId: string) {
    setActiveItemId(itemId); setRecipe([]); setExplodeResult(null); setError("");
    setRecipeLoading(true);
    try { const data = await requestJson<{ bomRecipes: BomRow[] }>(`/api/bom-recipes?menuItemId=${encodeURIComponent(itemId)}`); setRecipe(data.bomRecipes); }
    catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
    finally { setRecipeLoading(false); }
  }

  async function openBuilder(item: MenuItemRow | null) {
    setError(""); setMessage("");
    if (!item) { setEditingItem(null); setEditingRecipe([]); setBuilderOpen(true); return; }
    try {
      const data = await requestJson<{ bomRecipes: BomRow[] }>(`/api/bom-recipes?menuItemId=${encodeURIComponent(item.id)}`);
      setEditingItem(item); setEditingRecipe(data.bomRecipes); setBuilderOpen(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
  }

  const [deletingId, setDeletingId] = React.useState("");
  async function deleteItem(item: MenuItemRow) {
    setError(""); setMessage("");
    if (!window.confirm(uiText(
      `Delete "${item.name}" permanently? This cannot be undone. If it was ever used in a sale or production record, the delete will be blocked automatically.`,
      `"${item.name}" ko hamesha ke liye delete karein? Ye wapas nahi hoga. Agar yeh kabhi sale ya production mein use hui hai, to delete khud-ba-khud block ho jaayega.`
    ))) return;
    setDeletingId(item.id);
    try {
      await requestJson(`/api/menu-items/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      if (activeItemId === item.id) { setActiveItemId(""); setRecipe([]); setExplodeResult(null); }
      await load();
      setMessage(uiText(`"${item.name}" deleted.`, `"${item.name}" delete ho gaya.`));
    } catch (err) { setError(err instanceof Error ? err.message : uiText("Delete failed", "Delete nahi hua")); }
    finally { setDeletingId(""); }
  }

  async function explode() {
    if (!activeItem) return;
    setExplodeBusy(true); setError(""); setExplodeResult(null);
    try { setExplodeResult(await requestJson<ExplodeResult>(`/api/bom-recipes/explode?menuItemId=${encodeURIComponent(activeItem.id)}&qty=${encodeURIComponent(explodeQty)}`)); }
    catch (err) { setError(err instanceof Error ? err.message : "Explode failed"); }
    finally { setExplodeBusy(false); }
  }

  const materialName = (id: string) => materials.find(m => m.id === id)?.name ?? id;
  const itemName = (id: string) => visibleItems.find(i => i.id === id)?.name ?? id;

  return <AppShell activeHref="/menu">
    <PageHeader title={uiText("Menu & BOM")} description={uiText(
      "Dishes, Semi-FG bases and their recipe tree. Saving a recipe never touches stock — production and sale do.",
      "Dishes, Semi-FG bases aur unki recipe. Recipe save karne se stock nahi badalta — production aur sale se badalta hai."
    )}>
      {allowed && <Button size="sm" onClick={() => openBuilder(null)}><Pencil className="h-4 w-4" />{uiText("Recipe Builder", "Recipe banayein")}</Button>}
    </PageHeader>
    {!allowed ? <p role="alert">{uiText("Menu & BOM permission is required.", "Menu & BOM ki permission chahiye.")}</p> : <>
      {(error || branchError) && <p role="alert" className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error || branchError}</p>}
      {message && <p role="status" className="mb-4 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">{message}</p>}

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label={uiText("Menu items", "Menu items")} value={String(visibleItems.length)} icon={UtensilsCrossed} accent="primary" loading={loading} />
        <StatCard label={uiText("Semi-FG bases", "Semi-FG bases")} value={String(visibleItems.filter(i => i.isSemiFg).length)} icon={ChefHat} accent="chart-2" loading={loading} />
        <StatCard label={uiText("Raw materials tracked", "Raw materials tracked")} value={String(materials.length)} icon={Package} accent="chart-3" loading={loading} />
      </div>

      <DataCard
        title={uiText("Menu items", "Menu items")}
        description={uiText("Dishes and Semi-FG bases in the current branch scope.", "Current branch scope ke dishes aur Semi-FG bases.")}
        bodyClassName="p-0"
      >
        {loading ? <div className="p-5"><TableSkeleton rows={5} cols={6} /></div> : visibleItems.length ? <Table><TableHeader><TableRow>
          <TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Branch")}</TableHead>
          <TableHead>{uiText("Price (incl. VAT)", "Price (VAT included)")}</TableHead><TableHead>{uiText("Output unit", "Output unit")}</TableHead>
          <TableHead>{uiText("Flags")}</TableHead><TableHead></TableHead>
        </TableRow></TableHeader><TableBody>
          {visibleItems.map(item => <TableRow key={item.id} className={item.id === activeItemId ? "bg-accent/40" : ""}>
            <TableCell className="font-medium">{item.name}</TableCell>
            <TableCell className="text-muted-foreground">{branches.find(b => b.id === item.branchId)?.name ?? uiText("Own branch", "Apni branch")}</TableCell>
            <TableCell className="font-mono tabular-nums">TSh {item.price}</TableCell>
            <TableCell className="text-muted-foreground">{item.outputUnit}</TableCell>
            <TableCell className="flex flex-wrap gap-1">
              {item.soldOutToday && <Badge variant="warning">Sold out today · EAT</Badge>}
              {!item.isActive && <Badge variant="outline">Inactive (permanent)</Badge>}
              {item.variantLabel && <Badge variant="secondary">Variant · {item.variantLabel}</Badge>}
              {item.isSemiFg && <Badge variant="outline">{uiText("Semi-FG")}</Badge>}
              {!item.isSellable && <Badge variant="outline">{uiText("Not sellable", "Nahi bikta")}</Badge>}
              {branches.find(b => b.id === item.branchId)?.operatingConcept === "FAST_FOOD" && <Badge variant="secondary" title={uiText("Editing the recipe here updates every other Fast Food branch too. Only price and Active/Inactive stay separate per branch.", "Yahan recipe badlne se har Fast Food branch bhi badal jaati hai. Sirf price aur Active/Inactive branch-wise alag rehta hai.")}>{uiText("Shared · Fast Food", "Shared · Fast Food")}</Badge>}
            </TableCell>
            <TableCell className="flex gap-2">
              {(owner || actor.role === "BRANCH_MANAGER") && <TodayAvailability key={`${scopeKey}:${item.id}`} item={item} onSaved={load} />}
              <Button size="sm" variant="outline" onClick={() => openRecipe(item.id)}><Eye className="h-3.5 w-3.5" />{uiText("View recipe", "Recipe dekhein")}</Button>
              <Button size="sm" variant="outline" onClick={() => openBuilder(item)}><Pencil className="h-3.5 w-3.5" />{uiText("Edit recipe", "Recipe badlein")}</Button>
              {owner && <Button size="sm" variant="destructive" disabled={deletingId === item.id} onClick={() => deleteItem(item)}><Trash2 className="h-3.5 w-3.5" />{deletingId === item.id ? uiText("Deleting…", "Delete ho raha…") : uiText("Delete", "Delete")}</Button>}
            </TableCell>
          </TableRow>)}
        </TableBody></Table> : !error && <EmptyState icon={UtensilsCrossed} title={uiText("No menu items in this scope.", "Is scope mein koi menu item nahi hai.")} />}
      </DataCard>

      {owner && <MaterialStatusPanel key={scopeKey} materials={materials} onSaved={load} />}

      {activeItem && <DataCard
        className="mt-4"
        title={<span className="flex items-center gap-2"><ClipboardList className="h-4 w-4 text-muted-foreground" />{uiText("Recipe for", "Recipe —")} {activeItem.name}</span>}
        action={<Badge variant="outline">{uiText("Per 1", "Har 1 ke liye")} {activeItem.outputUnit}</Badge>}
      >
        <div className="space-y-4">
        <RecipeHistory key={`${activeItem.id}:${recipe.map(r => r.qtyPerUnit).join(",")}`} itemId={activeItem.id} materials={materials} items={visibleItems} />
        {!activeItem.isSemiFg && !activeItem.variantParentId && <VariantPanel key={activeItem.id} item={activeItem} onSaved={load} />}
        {recipeLoading ? <TableSkeleton rows={3} cols={4} /> : recipe.length ? <Table><TableHeader><TableRow>
          <TableHead>{uiText("Component")}</TableHead><TableHead>{uiText("Type")}</TableHead>
          <TableHead>{uiText("Qty per unit", "Qty per unit")}</TableHead><TableHead>{uiText("Locked")}</TableHead>
        </TableRow></TableHeader><TableBody>
          {recipe.map(row => <TableRow key={row.id}>
            <TableCell className="font-medium">{row.componentType === "RAW_MATERIAL" ? materialName(row.rawMaterialId!) : itemName(row.componentMenuItemId!)}</TableCell>
            <TableCell>{row.componentType === "SEMI_FG" ? <Badge variant="outline">{uiText("Semi-FG")}</Badge> : <span className="text-muted-foreground">{uiText("Raw material", "Raw material")}</span>}</TableCell>
            <TableCell className="font-mono tabular-nums">{row.qtyPerUnit}</TableCell>
            <TableCell>{row.lockedByHq ? <Badge variant="secondary">{uiText("HQ locked", "HQ locked")}</Badge> : ""}</TableCell>
          </TableRow>)}
        </TableBody></Table> : <EmptyState icon={ClipboardList} title={uiText("No recipe saved yet — use Edit recipe to add ingredients.", "Abhi recipe save nahi hui — ingredients add karne ke liye Edit recipe use karein.")} />}

        <div className="flex flex-wrap items-end gap-2 border-t pt-4">
          <label className="block space-y-1 text-xs font-medium"><span>{uiText("Qty ordered", "Kitni qty")}</span>
            <input type="number" min="1" step="1" className="w-28 rounded-md border border-input bg-background px-3 py-2 text-sm" value={explodeQty} onChange={e => setExplodeQty(e.target.value)} />
          </label>
          <Button size="sm" variant="outline" disabled={explodeBusy || !recipe.length} onClick={explode}><FlaskConical className="h-3.5 w-3.5" />{explodeBusy ? uiText("Checking…", "Check ho raha hai…") : uiText("Preview stock & cost", "Stock & cost dekhein")}</Button>
        </div>
        {explodeResult && <div className="space-y-3">
          <div className="rounded-md border border-primary/20 bg-primary/5 p-3 text-sm space-y-2">
            <p className="font-medium">{uiText("Theoretical raw requirement (costing only):", "Theoretical raw requirement (sirf costing ke liye):")}</p>
            <ul className="list-disc pl-5">{explodeResult.requirements.map(req => <li key={req.rawMaterialId}>{req.name}: {req.qty} {req.unit}{!req.rateAvailable && <Badge variant="warning" className="ml-1">{uiText("no vendor rate", "vendor rate nahi hai")}</Badge>}</li>)}</ul>
            <p>{uiText("Estimated cost:", "Andaazan cost:")} <span className="font-mono tabular-nums">{explodeResult.estimatedCost !== null ? `TSh ${explodeResult.estimatedCost}` : uiText("unavailable", "available nahi")}</span>
              {explodeResult.estimatedCost !== null && <> · {uiText("Food cost", "Food cost")} {(() => { const pct = foodCostPercent(explodeResult.estimatedCost, activeItem.price, explodeQty); return pct === null ? "—" : `${pct.toFixed(1)}%`; })()}</>}
            </p>
            <p className="text-xs text-muted-foreground">{explodeResult.costNote}</p>
          </div>
          <div className="rounded-md border p-3 text-sm space-y-2">
            <p className="font-medium">{uiText("Direct stock this will actually consume:", "Yeh direct stock actually consume hoga:")}</p>
            <Table><TableHeader><TableRow>
              <TableHead>{uiText("Ingredient")}</TableHead><TableHead>{uiText("Required", "Zaroori")}</TableHead>
              <TableHead>{uiText("Available", "Available")}</TableHead><TableHead>{uiText("Shortage", "Kami")}</TableHead>
            </TableRow></TableHeader><TableBody>
              {explodeResult.consumption.map(row => <TableRow key={row.type + ":" + row.id}>
                <TableCell>{row.name} {row.type === "SEMI_FG" && <Badge variant="outline">{uiText("Semi-FG")}</Badge>}</TableCell>
                <TableCell className="font-mono tabular-nums">{row.required} {row.unit}</TableCell><TableCell className="font-mono tabular-nums">{row.available} {row.unit}</TableCell>
                <TableCell>{row.shortage > 0 ? <Badge variant="destructive">{row.shortage} {row.unit}</Badge> : "—"}</TableCell>
              </TableRow>)}
            </TableBody></Table>
            <p className="text-xs text-muted-foreground">{explodeResult.consumptionNote}</p>
          </div>
        </div>}
        </div>
      </DataCard>}

      {actor.branchId && <ProductionPanel branchId={actor.branchId} identity={actor.id} items={visibleItems} />}
      {!actor.branchId && selected !== "all" && <ProductionPanel branchId={selected} identity={actor.id} items={visibleItems} />}



      {actor.branchId && <PreparedStockThresholdsPanel branchId={actor.branchId} items={visibleItems} />}
      {!actor.branchId && selected !== "all" && <PreparedStockThresholdsPanel branchId={selected} items={visibleItems} />}

      {actor.branchId && <SemiFgTransferPanel branchId={actor.branchId} items={visibleItems} branches={branches} />}
      {!actor.branchId && selected !== "all" && <SemiFgTransferPanel branchId={selected} items={visibleItems} branches={branches} />}

      {builderOpen && <RecipeBuilder
        item={editingItem} recipe={editingRecipe} items={visibleItems} materials={materials}
        branches={branches} branchId={actor.branchId ?? (selected !== "all" ? selected : "")} owner={owner}
        onClose={() => setBuilderOpen(false)}
        onSaved={async (syncedToBranches) => {
          await load(); if (editingItem) await openRecipe(editingItem.id);
          setMessage(syncedToBranches && syncedToBranches.length > 0
            ? uiText(`Recipe saved and synced to ${syncedToBranches.length} other Fast Food branch(es): ${syncedToBranches.join(", ")}.`, `Recipe save ho gayi aur ${syncedToBranches.length} aur Fast Food branch(es) mein bhi sync ho gayi: ${syncedToBranches.join(", ")}.`)
            : uiText("Recipe saved.", "Recipe save ho gayi."));
        }}
      />}
    </>}
  </AppShell>;
}
