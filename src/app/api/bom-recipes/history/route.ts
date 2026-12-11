import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { bomRecipeHistory, menuItems } from "@/db/schema/menu";
import { users } from "@/db/schema/auth";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/bom-recipes/history?menuItemId=... — read-only "Recipe history"
// feed for the Recipe Builder's expandable history panel (recipe-builder.tsx).
// Returns every bom_recipe_history row for this menu item, newest first,
// each with the PRE-edit components snapshot and the actor who made that
// edit. Append-only, never mutated here — purely a human-readable audit
// trail; it is never read by order placement or COGS (see the table
// comment in src/db/schema/menu.ts and src/lib/server/cogs.ts).
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "MENU_BOM");
    const menuItemId = new URL(request.url).searchParams.get("menuItemId");
    if (!menuItemId) throw new HttpError(400, "menuItemId is required");
    const [item] = await db.select({ branchId: menuItems.branchId }).from(menuItems).where(eq(menuItems.id, menuItemId)).limit(1);
    if (!item) throw new HttpError(404, "Menu item not found");
    branchScope(actor, item.branchId);
    const rows = await db
      .select({
        id: bomRecipeHistory.id,
        branchId: bomRecipeHistory.branchId,
        menuItemId: bomRecipeHistory.menuItemId,
        componentsSnapshot: bomRecipeHistory.componentsSnapshot,
        actorId: bomRecipeHistory.actorId,
        actorName: users.name,
        createdAt: bomRecipeHistory.createdAt,
      })
      .from(bomRecipeHistory)
      .leftJoin(users, eq(users.id, bomRecipeHistory.actorId))
      .where(eq(bomRecipeHistory.menuItemId, menuItemId))
      .orderBy(desc(bomRecipeHistory.createdAt));
    return json({ history: rows });
  });
}
