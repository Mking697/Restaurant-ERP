import { eq, inArray } from "drizzle-orm";
import { bomRecipes, rawMaterials } from "@/db/schema/menu";
import type { Executor } from "@/lib/server/auth";
import { parseComponents } from "@/lib/server/bom";
import { HttpError } from "@/lib/server/permissions";

// Retirement prohibits new selections, not reading or maintaining an old recipe.
export async function assertActiveNewMaterials(tx: Executor, branchId: string, itemId: string, components: unknown) {
  const parsed = parseComponents(components, branchId, itemId);
  const existing = await tx.select({ rawMaterialId: bomRecipes.rawMaterialId }).from(bomRecipes).where(eq(bomRecipes.menuItemId, itemId));
  const old = new Set(existing.map(row => row.rawMaterialId));
  const ids = parsed.flatMap(row => row.rawMaterialId && !old.has(row.rawMaterialId) ? [row.rawMaterialId] : []);
  if (!ids.length) return;
  const materials = await tx.select({ id: rawMaterials.id, isActive: rawMaterials.isActive }).from(rawMaterials).where(inArray(rawMaterials.id, ids));
  if (materials.some(row => row.isActive === false)) throw new HttpError(400, "Inactive raw materials cannot be added to a new recipe selection");
}
