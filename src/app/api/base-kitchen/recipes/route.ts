import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { baseKitchenBomRecipes } from "@/db/schema/base-kitchen";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertBaseKitchenAccess, HttpError } from "@/lib/server/permissions";
import { saveBaseKitchenRecipe } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). Base Kitchen's
// own independent recipe, set by the Owner — never copied from any
// branch's existing BOM.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertBaseKitchenAccess(actor);
    const baseKitchenMenuItemId = new URL(request.url).searchParams.get("baseKitchenMenuItemId");
    if (!baseKitchenMenuItemId) throw new HttpError(400, "baseKitchenMenuItemId query param is required");
    const rows = await db.select().from(baseKitchenBomRecipes).where(eq(baseKitchenBomRecipes.baseKitchenMenuItemId, baseKitchenMenuItemId));
    return json({ recipe: rows });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const recipe = await mutate(request, async (tx, actor) => saveBaseKitchenRecipe(tx, actor, await body(request)));
    return json({ recipe });
  });
}
