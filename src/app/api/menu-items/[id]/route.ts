import { businessDateString } from "@/lib/server/business-calendar";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { menuItems, menuItemVariants } from "@/db/schema/menu";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, numeric, string } from "@/lib/server/http";
import { assertModule, assertOwner, branchScope, HttpError } from "@/lib/server/permissions";
import { deleteMenuImage } from "@/lib/server/menu-images";
import { OUTPUT_UNITS } from "@/lib/server/recipe-write";
import { fanOutMenuItemToFastFoodSiblings } from "@/lib/server/fast-food-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/menu-items/[id] — Dec 2026 (variants addition): the only place
// a caller can read a menu item's optional size/spice variant rows (see
// menuItemVariants in src/db/schema/menu.ts). A menu item with no variant
// rows returns an empty array — every existing caller of the menu-items
// LIST route is untouched by this and keeps seeing exactly what it saw
// before this endpoint existed.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const actor = await requireIdentity(request);
    assertModule(actor, "MENU_BOM");
    const [item] = await db.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
    if (!item) throw new HttpError(404, "Menu item not found");
    branchScope(actor, item.branchId);
    const variants = await db.select().from(menuItemVariants).where(eq(menuItemVariants.menuItemId, id)).orderBy(menuItemVariants.createdAt);
    return json({ menuItem: item, variants });
  });
}

// PATCH /api/menu-items/[id] — Dec 2026 (Owner real-use review): until now a
// dish's price/category/output unit/VAT rate/product code/Active-Sellable
// flags could ONLY be set once, at creation, with no way to correct them —
// an Owner noticing a wrong price had no path except delete-and-recreate
// (losing the dish's sale/recipe history, often blocked outright by the
// delete route's own FK safety net). MENU_BOM-gated, same as create.
// price/isActive stay branch-own (never fanned out — same rule
// fast-food-sync.ts already documents for creation); category/outputUnit/
// vatRatePercent/productCode/isSellable are "the recipe" and fan out to
// every sibling FAST_FOOD branch exactly like a recipe save does. name,
// branchId and isSemiFg remain immutable (changing them would silently
// orphan existing recipes/POS history) — unchanged from before this patch.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const item = await mutate(request, async (tx, actor) => {
      assertModule(actor, "MENU_BOM");
      const input = await body(request);
      const [existing] = await tx.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Menu item not found");
      branchScope(actor, existing.branchId);
      const update: Record<string, unknown> = {};
      if (input.price !== undefined) {
        const price = numeric(input.price, "price");
        if (price.split(".")[0].length > 8 || (price.split(".")[1]?.length ?? 0) > 2) throw new HttpError(400, "Price supports at most 8 digits and 2 decimals");
        update.price = price;
      }
      if (input.category !== undefined) update.category = input.category === "" ? "" : string(input.category, "category", 80);
      if (input.outputUnit !== undefined) {
        const outputUnit = string(input.outputUnit, "outputUnit", 20);
        if (!(OUTPUT_UNITS as readonly string[]).includes(outputUnit)) throw new HttpError(400, "Invalid output unit");
        update.outputUnit = outputUnit;
      }
      if (input.productCode !== undefined) update.productCode = input.productCode === "" ? "" : string(input.productCode, "productCode", 60);
      if (input.vatRatePercent !== undefined) {
        const value = typeof input.vatRatePercent === "number" ? input.vatRatePercent.toFixed(2) : String(input.vatRatePercent);
        if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) < 0 || Number(value) > 100) throw new HttpError(400, "Invalid VAT rate");
        update.vatRatePercent = Number(value).toFixed(2);
      }
      for (const field of ["isActive", "isSellable"] as const) {
        if (input[field] !== undefined) {
          if (typeof input[field] !== "boolean") throw new HttpError(400, `Invalid ${field}`);
          // Both flags are permanent Owner controls. Today uses soldOutOn instead.
          assertOwner(actor);
          update[field] = input[field];
        }
      }
      if (input.soldOutToday !== undefined) {
        if (actor.role !== "SUPER_ADMIN" && actor.role !== "BRANCH_MANAGER") throw new HttpError(403, "Owner or Branch Manager required");
        if (typeof input.soldOutToday !== "boolean") throw new HttpError(400, "Invalid soldOutToday");
        update.soldOutOn = input.soldOutToday ? businessDateString() : null;
      }
      if (input.variants !== undefined) throw new HttpError(400, "Create real variants through /api/menu-items/[id]/variants; edit each child dish separately");
      if (!Object.keys(update).length) throw new HttpError(400, "No fields to update");
      await tx.update(menuItems).set(update).where(eq(menuItems.id, id));
      if (Object.keys(update).some(key => ["category", "outputUnit", "productCode", "vatRatePercent", "isSellable"].includes(key)))
        await fanOutMenuItemToFastFoodSiblings(tx, existing.branchId, id);
      const [row] = await tx.select().from(menuItems).where(eq(menuItems.id, id));
      return row;
    });
    return json({ menuItem: item });
  });
}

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
