import { assertActiveNewMaterials } from "../../../bom-recipes/_materials";
import { snapshotRecipes } from "../../../bom-recipes/_history";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { bomRecipes, menuItems, menuItemVariants } from "@/db/schema/menu";
import { mutate } from "@/lib/server/auth";
import { api, body, json, numeric, string } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { lockRecipeBranch, replaceRecipe } from "@/lib/server/recipe-write";
import { scaleVariantQuantity } from "../../_variant-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A variant is a real dish: price and recipe are frozen independently of its parent.
// The multiplier only seeds its first recipe. Later edit the child using the normal builder.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "MENU_BOM");
      const input = await body(request);
      const [parent] = await tx.select().from(menuItems).where(eq(menuItems.id, id)).limit(1);
      if (!parent) throw new HttpError(404, "Menu item not found");
      branchScope(actor, parent.branchId);
      if (parent.isSemiFg) throw new HttpError(400, "Variants require a dish, not a Semi-FG base");
      await lockRecipeBranch(tx, parent.branchId);
      const label = string(input.label, "label", 40);
      const price = numeric(input.price, "price");
      if (!/^\d{1,8}(\.\d{1,2})?$/.test(price)) throw new HttpError(400, "Invalid variant price");
      const multiplier = input.qtyMultiplier === undefined ? "1" : string(input.qtyMultiplier, "qtyMultiplier", 10);
      const links = await tx.select().from(menuItemVariants).where(eq(menuItemVariants.menuItemId, id));
      if (links.length >= 20) throw new HttpError(400, "At most 20 variants");
      const prior = links.find(row => row.label.toLowerCase() === label.toLowerCase());
      // Stable label identity prevents an uncertain retry from minting a second dish.
      if (prior) throw new HttpError(409, "Variant already exists; reload and edit its dish");
      const name = `${parent.name} · ${label}`;
      if ((await tx.select({ id: menuItems.id }).from(menuItems).where(and(eq(menuItems.branchId, parent.branchId), eq(menuItems.name, name))).limit(1)).length) throw new HttpError(409, "A dish with this variant name already exists");
      const base = await tx.select().from(bomRecipes).where(eq(bomRecipes.menuItemId, id));
      if (actor.role !== "SUPER_ADMIN" && base.some(row => row.lockedByHq)) throw new HttpError(403, "Only the Owner can derive variants from an HQ-locked recipe");
      if (!base.length) throw new HttpError(409, "Save the parent recipe first");
      let components;
      try { components = base.map(row => ({ componentType: row.componentType, rawMaterialId: row.rawMaterialId, componentMenuItemId: row.componentMenuItemId, qtyPerUnit: scaleVariantQuantity(row.qtyPerUnit, multiplier) })); }
      catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "Invalid multiplier"); }
      const childId = randomUUID();
      await tx.insert(menuItems).values({ id: childId, branchId: parent.branchId, name, category: parent.category, price, outputUnit: parent.outputUnit, productionStation: parent.productionStation, isSemiFg: false, isActive: parent.isActive, isSellable: parent.isSellable, vatRatePercent: parent.vatRatePercent, productCode: parent.productCode, imageUrl: parent.imageUrl });
      await assertActiveNewMaterials(tx, parent.branchId, childId, components);
      await snapshotRecipes(tx, actor.id, childId);
      await replaceRecipe(tx, actor, parent.branchId, childId, components);
      const variant = { id: randomUUID(), branchId: parent.branchId, menuItemId: id, variantMenuItemId: childId, label, qtyMultiplier: multiplier, isActive: true };
      await tx.insert(menuItemVariants).values(variant);
      const [child] = await tx.select().from(menuItems).where(eq(menuItems.id, childId));
      return { variant, menuItem: child };
    });
    return json(result, 201);
  });
}
