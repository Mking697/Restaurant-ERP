import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { rawMaterials } from "@/db/schema/menu";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertOwner, hasModule, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Raw materials are a global catalog (not branch-scoped), same convention as
// the inventory POST route's catalog-reuse comment. Gated to either module
// that reads this catalog today.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    if (!hasModule(actor, "MENU_BOM") && !hasModule(actor, "INVENTORY")) throw new HttpError(403, "Module access required");
    const materials = await db.select({ id: rawMaterials.id, name: rawMaterials.name, unit: rawMaterials.unit, category: rawMaterials.category, sourceWarehouseType: rawMaterials.sourceWarehouseType }).from(rawMaterials).orderBy(rawMaterials.name);
    return json({ rawMaterials: materials });
  });
}

// PATCH /api/raw-materials — Owner-only: (re)tag a material's supply point
// (CENTRAL Warehouse vs Base Kitchen). Owner's 8-point real-use-audit spec,
// point #1 (Nov 2026). This is a structural/routing decision, same
// authority level as creating a warehouse itself (assertOwner), not a
// routine INVENTORY-module action — it changes which warehouse type future
// indent dispatches/stock-transfers for this material must come from.
export async function PATCH(request: Request) {
  return api(async () => {
    const updated = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      const id = string(input.id, "id");
      const sourceWarehouseType = string(input.sourceWarehouseType, "sourceWarehouseType");
      if (sourceWarehouseType !== "CENTRAL" && sourceWarehouseType !== "BASE_KITCHEN") throw new HttpError(400, "sourceWarehouseType must be CENTRAL or BASE_KITCHEN");
      const [existing] = await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Raw material not found");
      await tx.update(rawMaterials).set({ sourceWarehouseType: sourceWarehouseType as "CENTRAL" | "BASE_KITCHEN" }).where(eq(rawMaterials.id, id));
      const [row] = await tx.select({ id: rawMaterials.id, name: rawMaterials.name, unit: rawMaterials.unit, category: rawMaterials.category, sourceWarehouseType: rawMaterials.sourceWarehouseType }).from(rawMaterials).where(eq(rawMaterials.id, id));
      return row;
    });
    return json({ rawMaterial: updated });
  });
}
