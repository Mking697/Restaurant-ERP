import { eq } from "drizzle-orm";
import { baseKitchenMenuItems } from "@/db/schema/base-kitchen";
import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertOwner, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/base-kitchen/menu-items/[id] — Owner-only (Dec 2026,
// Owner-requested: "isme se kuchh delete karna ho to uska bhi option hona
// chahiye" on the Base Kitchen Semi-FG catalog). Same real guarantee as
// DELETE /api/raw-materials/[id]: no cascade on any FK referencing this
// catalog item (recipes, prepared batches/stock, production history,
// material requests, Semi-FG transfers), so Postgres raises a real
// foreign_key_violation (23503) the moment anything still references it —
// surfaced by http.ts's api() wrapper as a clean 409, never a silent
// partial delete or an orphaned recipe/batch.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const [existing] = await tx.select({ id: baseKitchenMenuItems.id }).from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Base Kitchen item not found");
      await tx.delete(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.id, id));
    });
    return json({ deleted: true });
  });
}
