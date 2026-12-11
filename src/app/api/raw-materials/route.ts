import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { rawMaterials } from "@/db/schema/menu";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertOwner, hasModule, HttpError } from "@/lib/server/permissions";
import { assertValidUom } from "@/lib/server/uom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (Owner-requested: "item master me hi new item add krne ka option
// do"): Item Master's own Add-New-Item button (Central Warehouse / Raw
// Materials tab) needs a pure catalog-create path — no stock quantity, no
// branch/warehouse context, unlike the existing POST /api/inventory and
// POST /api/warehouses/[id]/stock-in routes which always bundle catalog
// creation with an initial stock movement. Owner-only, same gate as this
// route's own PATCH (rename/retag). sourceWarehouseType defaults CENTRAL
// (the table's own default) since this is reached from the Central
// Warehouse Item Master tab; Owner can retag it via the existing PATCH if
// it actually belongs to Base Kitchen.
export async function POST(request: Request) {
  return api(async () => {
    const material = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      const name = string(input.name, "name", 200);
      const unit = string(input.unit, "unit", 30);
      await assertValidUom(unit);
      // Dec 2026 (Owner-requested Item Master addition): description/brand/
      // price are all optional at creation (never required), same
      // convention as every other free-text catalog field in this codebase.
      const description = input.description === undefined || input.description === null ? "" : String(input.description).slice(0, 1000);
      const brand = input.brand === undefined || input.brand === null || String(input.brand).trim() === "" ? "Generic" : String(input.brand).slice(0, 200);
      const category = input.category === undefined || input.category === null ? "" : String(input.category).slice(0, 100);
      let price: string | null = null;
      if (input.price !== undefined && input.price !== null && input.price !== "") {
        price = String(input.price);
        if (!/^\d{1,10}(\.\d{1,2})?$/.test(price)) throw new HttpError(400, "Invalid price");
      }
      // Dec 2026 (GAP fix): trim+lower-case match so "Tomato" is recognized
      // as a duplicate of an existing "tomato" row instead of silently
      // creating a second catalog entry that only differs by case/whitespace.
      const [existing] = await tx.select({ id: rawMaterials.id, name: rawMaterials.name }).from(rawMaterials).where(sql`lower(trim(${rawMaterials.name})) = lower(trim(${name}))`).limit(1);
      if (existing) throw new HttpError(409, `A raw material with this name already exists ("${existing.name}")`);
      const id = randomUUID();
      await tx.insert(rawMaterials).values({ id, name, unit, description, brand, category, price });
      const [row] = await tx.select({ id: rawMaterials.id, name: rawMaterials.name, unit: rawMaterials.unit, category: rawMaterials.category, sourceWarehouseType: rawMaterials.sourceWarehouseType, description: rawMaterials.description, brand: rawMaterials.brand, price: rawMaterials.price, isActive: rawMaterials.isActive }).from(rawMaterials).where(eq(rawMaterials.id, id));
      return row;
    });
    return json({ rawMaterial: material }, 201);
  });
}

// Raw materials are a global catalog (not branch-scoped), same convention as
// the inventory POST route's catalog-reuse comment. Gated to either module
// that reads this catalog today.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    if (!hasModule(actor, "MENU_BOM") && !hasModule(actor, "INVENTORY") && !hasModule(actor, "WAREHOUSE_TRANSFER") && !hasModule(actor, "PURCHASE_ORDER")) throw new HttpError(403, "Module access required");
    // isActive is returned for EVERY material (never filtered out here) —
    // this is the shared catalog read used both by historical displays
    // (existing stock balances, past recipes/stock rows) and by the
    // NEW-selection pickers (stock-in, stock-count start, recipe BOM
    // ingredient-add); only those specific picker UIs filter isActive
    // client-side, so history never silently loses a discontinued name.
    const materials = await db.select({ id: rawMaterials.id, name: rawMaterials.name, unit: rawMaterials.unit, category: rawMaterials.category, sourceWarehouseType: rawMaterials.sourceWarehouseType, description: rawMaterials.description, brand: rawMaterials.brand, price: rawMaterials.price, isActive: rawMaterials.isActive }).from(rawMaterials).orderBy(rawMaterials.name);
    return json({ rawMaterials: materials });
  });
}

// PATCH /api/raw-materials — Owner-only: (re)tag a material's supply point
// (CENTRAL Warehouse vs Base Kitchen), and/or rename it. Owner's 8-point
// real-use-audit spec, point #1 (Nov 2026) covers the source-type tag; the
// rename half (Dec 2026, Owner-requested: "item master me naam bhi change
// ho sake") is a plain in-place catalog edit — it does NOT touch the row's
// id, so every existing reference (recipes, stock, purchases, ledger rows,
// historical GRNs/invoices) keeps pointing at the exact same record and
// instantly shows the corrected name everywhere, with no data migration.
// At least one of sourceWarehouseType/name/description/brand/price must be
// supplied. The table's own name UNIQUE constraint still applies — a
// clashing rename surfaces as the existing 23505 -> 409 "Record already
// exists" mapping in http.ts's api() wrapper, never a silent overwrite.
export async function PATCH(request: Request) {
  return api(async () => {
    const updated = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      const id = string(input.id, "id");
      const patch: { sourceWarehouseType?: "CENTRAL" | "BASE_KITCHEN"; name?: string; description?: string; brand?: string; category?: string; price?: string | null; isActive?: boolean } = {};
      if (input.sourceWarehouseType !== undefined) {
        const sourceWarehouseType = string(input.sourceWarehouseType, "sourceWarehouseType");
        if (sourceWarehouseType !== "CENTRAL" && sourceWarehouseType !== "BASE_KITCHEN") throw new HttpError(400, "sourceWarehouseType must be CENTRAL or BASE_KITCHEN");
        patch.sourceWarehouseType = sourceWarehouseType;
      }
      if (input.name !== undefined) patch.name = string(input.name, "name");
      if (input.description !== undefined) patch.description = String(input.description).slice(0, 1000);
      if (input.brand !== undefined) patch.brand = String(input.brand).trim() === "" ? "Generic" : String(input.brand).slice(0, 200);
      if (input.category !== undefined) patch.category = String(input.category).slice(0, 100);
      if (input.price !== undefined) {
        if (input.price === null || input.price === "") patch.price = null;
        else { const price = String(input.price); if (!/^\d{1,10}(\.\d{1,2})?$/.test(price)) throw new HttpError(400, "Invalid price"); patch.price = price; }
      }
      // isActive (Dec 2026): soft retire/reinstate a discontinued material —
      // never a delete, just hides it from NEW-selection pickers (see the
      // isActive column comment in src/db/schema/menu.ts). Same Owner-only
      // gate as this route's other catalog edits.
      if (input.isActive !== undefined) {
        if (typeof input.isActive !== "boolean") throw new HttpError(400, "Invalid isActive");
        patch.isActive = input.isActive;
      }
      if (!Object.keys(patch).length) throw new HttpError(400, "sourceWarehouseType, name, description, brand, category, price or isActive is required");
      const [existing] = await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Raw material not found");
      await tx.update(rawMaterials).set(patch).where(eq(rawMaterials.id, id));
      const [row] = await tx.select({ id: rawMaterials.id, name: rawMaterials.name, unit: rawMaterials.unit, category: rawMaterials.category, sourceWarehouseType: rawMaterials.sourceWarehouseType, description: rawMaterials.description, brand: rawMaterials.brand, price: rawMaterials.price, isActive: rawMaterials.isActive }).from(rawMaterials).where(eq(rawMaterials.id, id));
      return row;
    });
    return json({ rawMaterial: updated });
  });
}
