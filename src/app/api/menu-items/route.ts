import { assertActiveNewMaterials } from "../bom-recipes/_materials";
import { snapshotRecipes } from "../bom-recipes/_history";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { menuItems, menuItemVariants } from "@/db/schema/menu";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, numeric, string } from "@/lib/server/http";
import { assertAnyModule, assertModule, branchScope, hasModule, HttpError } from "@/lib/server/permissions";
import { lockRecipeBranch, OUTPUT_UNITS, replaceRecipe } from "@/lib/server/recipe-write";
import { businessDateString } from "@/lib/server/business-calendar";
import { productionStation } from "@/lib/server/pos-order-policy";
import { fanOutMenuItemToFastFoodSiblings } from "@/lib/server/fast-food-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const columns = {
  id: menuItems.id,
  branchId: menuItems.branchId,
  name: menuItems.name,
  category: menuItems.category,
  price: menuItems.price,
  productionStation: menuItems.productionStation,
  isActive: menuItems.isActive,
  isSemiFg: menuItems.isSemiFg,
  soldOutOn: menuItems.soldOutOn,
  isSellable: menuItems.isSellable,
  outputUnit: menuItems.outputUnit,
  imageUrl: menuItems.imageUrl,
  vatRatePercent: menuItems.vatRatePercent,
  productCode: menuItems.productCode,
  createdAt: menuItems.createdAt,
};

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const recipeAccess = hasModule(actor, "MENU_BOM");
    // Billing/table-order needs sellable menu options, not recipe-edit
    // authority. POST remains MENU_BOM-only; cashier/waiter reads never
    // expose inactive/Semi-FG rows. Dec 2026: POS_WAITER added — the Waiter
    // page's own order-taking screen (page-content.tsx) already calls this
    // exact endpoint and was silently 403ing for a pure Waiter-only account.
    if (!recipeAccess) assertAnyModule(actor, ["POS_CASHIER", "POS_WAITER"]);
    const scope = branchScope(actor, new URL(request.url).searchParams.get("branchId"));
    const items = await db
      .select(columns)
      .from(menuItems)
      .where(and(scope ? eq(menuItems.branchId, scope) : undefined, recipeAccess ? undefined : and(eq(menuItems.isActive, true), eq(menuItems.isSellable, true))))
      .orderBy(menuItems.name);
    const today = businessDateString();
    const links = await db.select().from(menuItemVariants).where(scope ? eq(menuItemVariants.branchId, scope) : undefined);
    const rows = items.map(item => {
      const link = links.find(v => v.variantMenuItemId === item.id);
      return { ...item, soldOutToday: item.soldOutOn === today, variantParentId: link?.menuItemId ?? null, variantLabel: link?.label ?? null };
    });
    return json({ menuItems: recipeAccess ? rows : rows.filter(item => !item.soldOutToday), businessDate: today });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const item = await mutate(request, async (tx, actor) => {
      assertModule(actor, "MENU_BOM");
      const input = await body(request);
      const branchId = branchScope(actor, input.branchId === undefined ? undefined : string(input.branchId, "branchId"));
      if (!branchId) throw new HttpError(400, "Select a branch");
      const name = string(input.name, "name");
      const category = input.category === undefined || input.category === "" ? "" : string(input.category, "category", 80);
      const price = numeric(input.price, "price");
      const station = productionStation(input.productionStation);
      if (price.split(".")[0].length > 8 || (price.split(".")[1]?.length ?? 0) > 2) throw new HttpError(400, "Price supports at most 8 digits and 2 decimals");
      for (const field of ["isSemiFg", "isSellable"] as const) if (input[field] !== undefined && typeof input[field] !== "boolean") throw new HttpError(400, `Invalid ${field}`);
      const isSemiFg = input.isSemiFg === undefined ? false : input.isSemiFg as boolean;
      // A Semi-FG base (gravy/sauce/marinade) is not sold directly by default;
      // the caller can still flip isSellable true for a branch that does sell
      // it directly (e.g. a takeaway jar) — see the schema comment in menu.ts.
      const isSellable = input.isSellable === undefined ? !isSemiFg : Boolean(input.isSellable);
      const outputUnit = input.outputUnit === undefined ? "portion" : string(input.outputUnit, "outputUnit", 20);
      if (!(OUTPUT_UNITS as readonly string[]).includes(outputUnit)) throw new HttpError(400, "Invalid output unit");
      let vatRatePercent: string | undefined;
      if (input.vatRatePercent !== undefined) {
        const value = typeof input.vatRatePercent === "number" ? input.vatRatePercent.toFixed(2) : String(input.vatRatePercent);
        if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) < 0 || Number(value) > 100) throw new HttpError(400, "Invalid VAT rate");
        vatRatePercent = Number(value).toFixed(2);
      }
      const productCode = input.productCode === undefined || input.productCode === "" ? undefined : string(input.productCode, "productCode", 60);
      await lockRecipeBranch(tx, branchId);
      const id = randomUUID();
      await tx.insert(menuItems).values({ id, branchId, name, category, price, productionStation: station, isSemiFg, isSellable, outputUnit, ...(vatRatePercent !== undefined ? { vatRatePercent } : {}), ...(productCode !== undefined ? { productCode } : {}) });
      if (input.components !== undefined) {
        await assertActiveNewMaterials(tx, branchId, id, input.components);
        await snapshotRecipes(tx, actor.id, id);
        await replaceRecipe(tx, actor, branchId, id, input.components);
      }
      else await fanOutMenuItemToFastFoodSiblings(tx, branchId, id);
      const [row] = await tx.select(columns).from(menuItems).where(eq(menuItems.id, id));
      return row;
    });
    return json({ menuItem: item }, 201);
  });
}
