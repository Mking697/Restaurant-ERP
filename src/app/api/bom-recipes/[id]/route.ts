import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { bomRecipes } from "@/db/schema/menu";
import { snapshotRecipes } from "../_history";
import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { lockRecipeBranch } from "@/lib/server/recipe-write";
import { resyncFastFoodRecipeFromDb } from "@/lib/server/fast-food-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    await mutate(request, async (tx, actor) => {
      assertModule(actor, "MENU_BOM");
      const [row] = await tx.select().from(bomRecipes).where(eq(bomRecipes.id, id)).limit(1);
      if (!row) throw new HttpError(404, "BOM row not found");
      branchScope(actor, row.branchId);
      await lockRecipeBranch(tx, row.branchId);
      if (row.lockedByHq && actor.role !== "SUPER_ADMIN") throw new HttpError(403, "This component is HQ-locked");
      // Dec 2026 (real-use audit, GAP: deleting single rows down to zero left
      // a menu item with NO recipe at all, with no warning here — it only
      // surfaced much later as "Missing recipe for X" at order time, or a
      // silently-incomplete COGS at sale time. The bulk Recipe Builder save
      // already enforces "1-50 ingredient rows" (bom.ts) for exactly this
      // reason; this single-row delete path bypassed that floor entirely.
      const siblings = await tx.select({ id: bomRecipes.id }).from(bomRecipes).where(and(eq(bomRecipes.menuItemId, row.menuItemId), eq(bomRecipes.branchId, row.branchId)));
      if (siblings.length <= 1) throw new HttpError(409, "Cannot delete the last remaining ingredient — a dish needs at least one recipe row. Edit the recipe to replace it instead.");
      await snapshotRecipes(tx, actor.id, row.menuItemId);
      await tx.delete(bomRecipes).where(eq(bomRecipes.id, id));
      await resyncFastFoodRecipeFromDb(tx, row.branchId, row.menuItemId);
    });
    return json({ deleted: true });
  });
}
