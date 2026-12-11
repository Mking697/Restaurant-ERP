import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { bomRecipes, bomRecipeHistory, menuItems } from "@/db/schema/menu";
import { branches } from "@/db/schema/platform";
import type { Executor } from "@/lib/server/auth";
import { lockRecipeBranch } from "@/lib/server/recipe-write";

// Called within mutate, BEFORE any recipe replacement. Include existing Fast Food
// destination recipes because the established fan-out overwrites those too.
export async function snapshotRecipes(tx: Executor, actorId: string, itemId: string) {
  const [source] = await tx.select().from(menuItems).where(eq(menuItems.id, itemId)).limit(1);
  if (!source) return;
  const [branch] = await tx.select({ operatingConcept: branches.operatingConcept }).from(branches).where(eq(branches.id, source.branchId)).limit(1);
  let targets = [source];
  if (branch?.operatingConcept === "FAST_FOOD") {
    const siblings = await tx.select({ id: branches.id }).from(branches).where(eq(branches.operatingConcept, "FAST_FOOD"));
    const ids = siblings.map(row => row.id);
    if (ids.length) targets = await tx.select().from(menuItems).where(and(inArray(menuItems.branchId, ids), eq(menuItems.name, source.name)));
  }
  for (const item of targets.sort((a, b) => a.branchId.localeCompare(b.branchId))) {
    await lockRecipeBranch(tx, item.branchId);
    const rows = await tx.select().from(bomRecipes).where(eq(bomRecipes.menuItemId, item.id));
    await tx.insert(bomRecipeHistory).values({ id: randomUUID(), branchId: item.branchId, menuItemId: item.id, actorId, componentsSnapshot: rows });
  }
}
