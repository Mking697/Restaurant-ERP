import { eq } from "drizzle-orm";
import { menuItems } from "@/db/schema/menu";
import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertOwner, HttpError } from "@/lib/server/permissions";
import { deleteMenuImage } from "@/lib/server/menu-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/menu-items/[id] — Owner-only (Dec 2026, Owner-requested: a real
// delete option for a dish, not just the Active/Inactive toggle).
// Menu items are referenced from many tables (bom_recipes as both
// menuItemId and componentMenuItemId, pos_order_lines, actual_cutting_*,
// yield standards, indent/requisition lines, semi_fg_* tables,
// stock_movements, ...). Same convention as the raw-materials delete
// route: rely on Postgres's own foreign_key_violation (23503) rather than
// hand-enumerating every referencing table — src/lib/server/http.ts's api()
// wrapper already turns that into a clean 409 "Record has linked data or
// invalid reference". In practice this means a dish that was ever actually
// sold or used in a recipe/production record cannot be deleted — only a
// never-used dish (e.g. a placeholder/test item) can be, which is the
// correct safety behaviour; the Active/Inactive toggle remains the right
// tool for retiring a dish that has real history.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const [existing] = await tx.select({ id: menuItems.id, imageUrl: menuItems.imageUrl }).from(menuItems).where(eq(menuItems.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Menu item not found");
      await tx.delete(menuItems).where(eq(menuItems.id, id));
      return { imageUrl: existing.imageUrl };
    });
    if (result.imageUrl) await deleteMenuImage(result.imageUrl);
    return json({ deleted: true });
  });
}
