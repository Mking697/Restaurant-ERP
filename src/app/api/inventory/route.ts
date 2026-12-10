import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { inventoryStock } from "@/db/schema/inventory";
import { rawMaterials } from "@/db/schema/menu";
import { branches } from "@/db/schema/platform";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, numeric, string } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { creditBatch } from "@/lib/server/stock-batches";
import { parseBatchInput } from "@/lib/server/batch-policy";
import { assertValidUom } from "@/lib/server/uom";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const columns = { id: inventoryStock.id, branchId: inventoryStock.branchId, rawMaterialId: inventoryStock.rawMaterialId, name: rawMaterials.name, unit: rawMaterials.unit, category: rawMaterials.category, isHighValue: rawMaterials.isHighValue, qtyOnHand: inventoryStock.qtyOnHand, minStockLevel: inventoryStock.minStockLevel, maxStockLevel: inventoryStock.maxStockLevel, updatedAt: inventoryStock.updatedAt };
export async function GET(request: Request) { return api(async () => {
  const actor = await requireIdentity(request); assertModule(actor, "INVENTORY"); const scope = branchScope(actor, new URL(request.url).searchParams.get("branchId"));
  const inventory = await db.select(columns).from(inventoryStock).innerJoin(rawMaterials, eq(rawMaterials.id, inventoryStock.rawMaterialId)).where(scope ? eq(inventoryStock.branchId, scope) : undefined).orderBy(rawMaterials.name);
  return json({ inventory });
}); }
export async function POST(request: Request) { return api(async () => {
  const inventory = await mutate(request, async (tx, actor) => {
    assertModule(actor, "INVENTORY"); const input = await body(request);
    const branchId = branchScope(actor, input.branchId === undefined ? undefined : string(input.branchId, "branchId"));
    if (!branchId) throw new HttpError(400, "Select a branch");
    if (!(await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, branchId)).limit(1)).length) throw new HttpError(400, "Branch not found");
    const qtyOnHand = numeric(input.qtyOnHand, "qtyOnHand"), minStockLevel = numeric(input.minStockLevel, "minStockLevel"), maxStockLevel = numeric(input.maxStockLevel, "maxStockLevel");
    if (Number(maxStockLevel) > 0 && Number(maxStockLevel) < Number(minStockLevel)) throw new HttpError(400, "Max stock must be at least minimum stock");
    let rawMaterialId: string;
    if (input.rawMaterialId !== undefined) {
      rawMaterialId = string(input.rawMaterialId, "rawMaterialId");
      if (!(await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, rawMaterialId)).limit(1)).length) throw new HttpError(400, "Material not found");
    } else {
      const name = string(input.name, "name"), unit = string(input.unit, "unit", 30);
      await assertValidUom(unit);
      // Owner's 8-point real-use-audit spec, point #1 (Nov 2026): optional
      // at creation — defaults to CENTRAL, exactly the pre-existing
      // behavior, so every caller that doesn't know about this yet is
      // unaffected.
      let sourceWarehouseType: "CENTRAL" | "BASE_KITCHEN" = "CENTRAL";
      if (input.sourceWarehouseType !== undefined) {
        const value = string(input.sourceWarehouseType, "sourceWarehouseType");
        if (value !== "CENTRAL" && value !== "BASE_KITCHEN") throw new HttpError(400, "sourceWarehouseType must be CENTRAL or BASE_KITCHEN");
        sourceWarehouseType = value;
      }
      // Catalog is global by existing schema; stock and par levels remain branch-local.
      // Reusing a catalog name never edits the shared catalog or another branch.
      // Dec 2026 (GAP fix): matched on trim+lower-case so "Tomato" reuses the
      // same catalog row as an existing "tomato" instead of silently creating
      // a duplicate that only differs by case/whitespace.
      const [existing] = await tx.select().from(rawMaterials).where(sql`lower(trim(${rawMaterials.name})) = lower(trim(${name}))`).limit(1);
      if (existing && existing.unit !== unit) throw new HttpError(409, "Material name already uses another unit");
      if (existing) rawMaterialId = existing.id;
      else { rawMaterialId = randomUUID(); await tx.insert(rawMaterials).values({ id: rawMaterialId, name, unit, sourceWarehouseType }); }
    }
    if ((await tx.select({ id: inventoryStock.id }).from(inventoryStock).where(and(eq(inventoryStock.branchId, branchId), eq(inventoryStock.rawMaterialId, rawMaterialId))).limit(1)).length) throw new HttpError(409, "Item already exists in this branch");
    const id = randomUUID(); await tx.insert(inventoryStock).values({ id, branchId, rawMaterialId, qtyOnHand, minStockLevel, maxStockLevel });
    // Dec 2026 (Owner real-use review): the Add Item dialog already collects
    // batchNo/expiryDate/nonExpiring/evidence, but this route previously
    // ignored all four and always credited an UNKNOWN-origin batch — so a
    // real expiry date typed here was silently thrown away. Parse it the
    // same way /api/warehouses/[id]/stock-in does, with the same
    // Owner-only non-expiring-with-evidence rule, and only fall back to the
    // old "unknown origin" batch when the user genuinely left it blank.
    const batchInput = parseBatchInput(input, actor.role === "SUPER_ADMIN");
    await creditBatch(tx, branchId, rawMaterialId, qtyOnHand, batchInput.expiryDate, "", { actorId: actor.id, sourceType: "INVENTORY_OPENING", sourceId: id }, batchInput);
    const [row] = await tx.select(columns).from(inventoryStock).innerJoin(rawMaterials, eq(rawMaterials.id, inventoryStock.rawMaterialId)).where(eq(inventoryStock.id, id)); return row;
  }); return json({ item: inventory }, 201);
}); }

// PATCH /api/inventory — Nov 2026 real-use follow-up: POST only ever
// created a brand-new inventory_stock row (and explicitly 409s if one
// already exists for that branch+material) — there was no way to go back
// and correct an existing item's min/max par levels afterwards except by
// editing the database directly. qty_on_hand is deliberately NOT editable
// here: that must stay a real movement (stock-in/dispatch/stock-count),
// never a silent overwrite with no batch/audit trail.
export async function PATCH(request: Request) { return api(async () => {
  const updated = await mutate(request, async (tx, actor) => {
    assertModule(actor, "INVENTORY");
    const input = await body(request);
    const id = string(input.id, "id");
    const minStockLevel = numeric(input.minStockLevel, "minStockLevel");
    const maxStockLevel = numeric(input.maxStockLevel, "maxStockLevel");
    if (Number(maxStockLevel) > 0 && Number(maxStockLevel) < Number(minStockLevel)) throw new HttpError(400, "Max stock must be at least minimum stock");
    const [existing] = await tx.select({ id: inventoryStock.id, branchId: inventoryStock.branchId }).from(inventoryStock).where(eq(inventoryStock.id, id)).limit(1);
    if (!existing) throw new HttpError(404, "Inventory item not found");
    branchScope(actor, existing.branchId);
    await tx.update(inventoryStock).set({ minStockLevel, maxStockLevel, updatedAt: new Date() }).where(eq(inventoryStock.id, id));
    const [row] = await tx.select(columns).from(inventoryStock).innerJoin(rawMaterials, eq(rawMaterials.id, inventoryStock.rawMaterialId)).where(eq(inventoryStock.id, id));
    return row;
  });
  return json({ item: updated });
}); }
