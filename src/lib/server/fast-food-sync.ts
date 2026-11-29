import { randomUUID } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { menuItems, bomRecipes } from "../../db/schema/menu";
import { branches } from "../../db/schema/platform";
import type { Executor } from "./auth";
import { HttpError } from "./permissions";

// ---------------------------------------------------------------------------
// Nov 2026 (Owner-requested): a FAST_FOOD-concept branch's menu item + BOM
// recipe is a SHARED catalog across every FAST_FOOD branch — add or edit it
// once on any one branch and it is immediately visible (same ingredients,
// same quantities) on every other FAST_FOOD branch, with zero manual
// re-entry. CONVENTIONAL-concept branches are completely unaffected —
// fan-out only ever triggers from/to a FAST_FOOD branch.
//
// Deliberately implemented as a write-time FAN-OUT to each sibling branch's
// OWN menuItems/bomRecipes rows (matched by exact name — the same
// established pattern GAP-013's Semi-FG transfer already uses to match a
// destination branch's item, see semi-fg-transfers.ts) rather than a
// shared/nullable-branchId schema rewrite. Every existing reader (POS
// orders, stock deduction/BOM explosion, COGS, reports, branch-clone,
// requisitions, semi-fg-transfers) keeps reading one real per-branch row
// exactly as before — this file is the ONLY place that knows about sharing.
//
// Price and isActive stay branch-own: fan-out never overwrites an existing
// destination item's price or isActive (only seeds price once, at first
// creation, as a starting default a branch can then set independently).
// Everything else that defines "the recipe" (category, outputUnit,
// productionStation, isSemiFg, isSellable, vatRatePercent, productCode,
// imageUrl) is kept in sync.
// ---------------------------------------------------------------------------

type MenuItemRow = typeof menuItems.$inferSelect;

export async function isFastFoodBranch(tx: Executor, branchId: string): Promise<boolean> {
  const [row] = await tx.select({ operatingConcept: branches.operatingConcept }).from(branches).where(eq(branches.id, branchId)).limit(1);
  return row?.operatingConcept === "FAST_FOOD";
}

async function siblingFastFoodBranchIds(tx: Executor, branchId: string): Promise<string[]> {
  const rows = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.operatingConcept, "FAST_FOOD"), ne(branches.id, branchId)));
  return rows.map((r) => r.id);
}

// Finds (or creates) the sibling branch's own menu-item row for the same
// dish, matched by exact name. Keeps shared fields in sync with the source;
// never touches price/isActive once the row already exists.
async function syncItemMetadata(tx: Executor, sourceItem: MenuItemRow, destBranchId: string): Promise<MenuItemRow> {
  const [existing] = await tx.select().from(menuItems).where(and(eq(menuItems.branchId, destBranchId), eq(menuItems.name, sourceItem.name))).limit(1);
  const shared = {
    category: sourceItem.category,
    outputUnit: sourceItem.outputUnit,
    productionStation: sourceItem.productionStation,
    isSemiFg: sourceItem.isSemiFg,
    isSellable: sourceItem.isSellable,
    vatRatePercent: sourceItem.vatRatePercent,
    productCode: sourceItem.productCode,
    imageUrl: sourceItem.imageUrl,
    imageUpdatedAt: sourceItem.imageUpdatedAt,
  };
  if (existing) {
    await tx.update(menuItems).set(shared).where(eq(menuItems.id, existing.id));
    return { ...existing, ...shared };
  }
  const id = randomUUID();
  await tx.insert(menuItems).values({ id, branchId: destBranchId, name: sourceItem.name, price: sourceItem.price, isActive: true, ...shared });
  const [created] = await tx.select().from(menuItems).where(eq(menuItems.id, id));
  return created!;
}

// Plain metadata fan-out — used when a menu item is created/renamed with no
// recipe (yet). Safe/cheap no-op for a CONVENTIONAL branch or an item with
// no FAST_FOOD siblings.
export async function fanOutMenuItemToFastFoodSiblings(tx: Executor, branchId: string, menuItemId: string) {
  if (!(await isFastFoodBranch(tx, branchId))) return;
  const [sourceItem] = await tx.select().from(menuItems).where(eq(menuItems.id, menuItemId)).limit(1);
  if (!sourceItem) return;
  for (const destBranchId of await siblingFastFoodBranchIds(tx, branchId)) await syncItemMetadata(tx, sourceItem, destBranchId);
}

export interface FanOutComponentRow {
  componentType: "RAW_MATERIAL" | "SEMI_FG";
  rawMaterialId: string | null;
  componentMenuItemId: string | null;
  qtyPerUnit: string;
  lockedByHq: boolean;
}

// Full recipe fan-out — the real sharing mechanism. `sourceRows` is the
// COMPLETE, already-written component set for (branchId, menuItemId); each
// sibling FAST_FOOD branch's own bomRecipes rows for its own sibling item
// are replaced to match exactly. RAW_MATERIAL components carry their
// rawMaterialId unchanged (raw materials are a global catalog, not
// branch-scoped). SEMI_FG components are resolved to the sibling branch's
// OWN matching Semi-FG item (created via the same name-match fan-out if it
// doesn't exist yet) — never a dangling cross-branch menuItemId reference.
export async function fanOutRecipeToFastFoodSiblings(tx: Executor, branchId: string, menuItemId: string, sourceRows: FanOutComponentRow[]) {
  if (!(await isFastFoodBranch(tx, branchId))) return;
  const [sourceItem] = await tx.select().from(menuItems).where(eq(menuItems.id, menuItemId)).limit(1);
  if (!sourceItem) return;
  for (const destBranchId of await siblingFastFoodBranchIds(tx, branchId)) {
    // Same advisory-lock convention as recipe-write.ts's lockRecipeBranch,
    // duplicated here (not imported) to avoid a recipe-write <-> fast-food-sync
    // circular import — replaceRecipe calls into this module, not vice versa.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'recipe-stock:' + destBranchId}))`);
    const destItem = await syncItemMetadata(tx, sourceItem, destBranchId);
    const destRows: { componentType: "RAW_MATERIAL" | "SEMI_FG"; rawMaterialId: string | null; componentMenuItemId: string | null; qtyPerUnit: string; lockedByHq: boolean }[] = [];
    for (const row of sourceRows) {
      if (row.componentType === "RAW_MATERIAL") { destRows.push(row); continue; }
      const [semiSource] = await tx.select().from(menuItems).where(eq(menuItems.id, row.componentMenuItemId!)).limit(1);
      if (!semiSource) throw new HttpError(400, "Semi-FG component menu item not found while syncing Fast Food branches");
      const destSemi = await syncItemMetadata(tx, semiSource, destBranchId);
      destRows.push({ ...row, componentMenuItemId: destSemi.id });
    }
    await tx.delete(bomRecipes).where(and(eq(bomRecipes.branchId, destBranchId), eq(bomRecipes.menuItemId, destItem.id)));
    if (destRows.length) {
      await tx.insert(bomRecipes).values(destRows.map((row) => ({
        id: randomUUID(), branchId: destBranchId, menuItemId: destItem.id,
        componentType: row.componentType, rawMaterialId: row.rawMaterialId, componentMenuItemId: row.componentMenuItemId,
        qtyPerUnit: row.qtyPerUnit, lockedByHq: row.lockedByHq,
      })));
    }
  }
}

// Re-reads the branch's CURRENT full component set for menuItemId from the
// DB and fans that out — used by the single-row add/delete endpoints
// (POST/DELETE /api/bom-recipes), which only ever touch one row at a time
// and so don't already have the full set in memory like replaceRecipe does.
export async function resyncFastFoodRecipeFromDb(tx: Executor, branchId: string, menuItemId: string) {
  if (!(await isFastFoodBranch(tx, branchId))) return;
  const rows = await tx.select().from(bomRecipes).where(and(eq(bomRecipes.branchId, branchId), eq(bomRecipes.menuItemId, menuItemId)));
  await fanOutRecipeToFastFoodSiblings(tx, branchId, menuItemId, rows.map((r) => ({ componentType: r.componentType, rawMaterialId: r.rawMaterialId, componentMenuItemId: r.componentMenuItemId, qtyPerUnit: r.qtyPerUnit, lockedByHq: r.lockedByHq })));
}
