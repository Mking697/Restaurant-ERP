import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, assertWarehouseManagerAccess, HttpError } from "@/lib/server/permissions";
import { assertCentralWarehouse, creditWarehouseStock } from "@/lib/server/warehouse-stock";
import { creditLocatedBatch } from "@/lib/server/stock-batches";
import { parseBatchInput, fields } from "@/lib/server/batch-policy";
import { rawMaterials } from "@/db/schema/menu";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { assertValidUom } from "@/lib/server/uom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/warehouses/[id]/stock-in — GAP-004 follow-up slice, extended by
// GAP-006 to also record a real stockBatches lot (location {warehouseId})
// for this credit, alongside (not instead of) the flat warehouseStock
// aggregate — same dual aggregate/lot invariant inventory_stock/stockBatches
// already enforces for branches. A caller may supply batchNo/expiryDate for
// a real known lot; omitting both leaves the lot UNKNOWN (held, per the
// Owner's hard-block policy) rather than guessing a date. nonExpiring is
// Owner-only with mandatory evidence (see batch-policy.ts).
//
// Nov 2026 real-use follow-up (Owner-requested "Add Item"): two changes —
// (1) access is no longer Owner-only. A CENTRAL_STORE_MGR can stock-in
//     their own CENTRAL warehouse, a BASE_KITCHEN_MGR their own
//     BASE_KITCHEN one, same symmetric rule as the Purchase pipeline
//     (central-purchase.ts) and warehouse dispatch — Owner can still do
//     either. This was deliberately Owner-only before this change; the
//     restriction's real intent (no vendor/invoice/PO trail for central
//     stock) is unchanged, it just now also trusts the warehouse's own
//     dedicated manager, not only the Owner.
// (2) rawMaterialId is now OPTIONAL — a caller may instead supply
//     name+unit to either reuse an existing catalog entry by exact name
//     (same convention as POST /api/inventory) or create a brand-new one
//     on the spot, defaulting its sourceWarehouseType to THIS warehouse's
//     own type (the material is being onboarded into this warehouse, so
//     that is its real home unless an Owner retags it later via
//     PATCH /api/raw-materials).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      const { id } = await context.params;
      const warehouse = await assertCentralWarehouse(tx, id);
      assertWarehouseManagerAccess(actor, warehouse.type);
      assertModule(actor, "WAREHOUSE_TRANSFER");
      const input = await body(request);
      fields(input, ["rawMaterialId", "name", "unit", "qty", "note", "batchNo", "expiryDate", "nonExpiring", "evidence"]);
      const qty = input.qty as string;
      const note = input.note === undefined || input.note === null ? "" : String(input.note).slice(0, 500);
      const batch = parseBatchInput(input, actor.role === "SUPER_ADMIN");

      let rawMaterialId: string;
      if (input.rawMaterialId !== undefined) {
        rawMaterialId = string(input.rawMaterialId, "rawMaterialId");
        const [material] = await tx.select().from(rawMaterials).where(eq(rawMaterials.id, rawMaterialId)).limit(1);
        if (!material) throw new HttpError(400, "Raw material not found");
      } else {
        const name = string(input.name, "name");
        const unit = string(input.unit, "unit", 30);
        await assertValidUom(unit);
        // Dec 2026 (GAP fix): trim+lower-case match, same convention as
        // POST /api/inventory — "Tomato" reuses an existing "tomato" row.
        const [existing] = await tx.select().from(rawMaterials).where(sql`lower(trim(${rawMaterials.name})) = lower(trim(${name}))`).limit(1);
        if (existing && existing.unit !== unit) throw new HttpError(409, "Material name already uses another unit");
        if (existing) rawMaterialId = existing.id;
        else { rawMaterialId = randomUUID(); await tx.insert(rawMaterials).values({ id: rawMaterialId, name, unit, sourceWarehouseType: warehouse.type }); }
      }

      await creditWarehouseStock(tx, id, rawMaterialId, qty);
      const sourceId = randomUUID();
      await creditLocatedBatch(tx, { warehouseId: id }, rawMaterialId, qty, batch, { actorId: actor.id, sourceType: "WAREHOUSE_STOCK_IN", sourceId });
      return { warehouseId: warehouse.id, rawMaterialId, qty, note, stockedById: actor.id };
    });
    return json(result, 201);
  });
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "WAREHOUSE_TRANSFER");
    const { id } = await context.params;
    const rows = await db.select().from(warehouseStock).where(eq(warehouseStock.warehouseId, id));
    return json({ warehouseStock: rows });
  });
}

// PATCH /api/warehouses/[id]/stock-in — Nov 2026 real-use follow-up
// (Owner-requested): lets this warehouse's own manager (or Owner) correct
// an existing material's min/max par levels, same convention and same
// qty-is-never-editable-here rule as PATCH /api/inventory for branches.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const updated = await mutate(request, async (tx, actor) => {
      const { id } = await context.params;
      const warehouse = await assertCentralWarehouse(tx, id);
      assertWarehouseManagerAccess(actor, warehouse.type);
      assertModule(actor, "WAREHOUSE_TRANSFER");
      const input = await body(request);
      fields(input, ["rawMaterialId", "minStockLevel", "maxStockLevel"]);
      const rawMaterialId = string(input.rawMaterialId, "rawMaterialId");
      const minStockLevel = input.minStockLevel as string;
      const maxStockLevel = input.maxStockLevel as string;
      if (Number(maxStockLevel) > 0 && Number(maxStockLevel) < Number(minStockLevel)) throw new HttpError(400, "Max stock must be at least minimum stock");
      const [existing] = await tx.select({ id: warehouseStock.id }).from(warehouseStock).where(and(eq(warehouseStock.warehouseId, id), eq(warehouseStock.rawMaterialId, rawMaterialId))).limit(1);
      if (!existing) throw new HttpError(404, "Warehouse stock row not found — stock-in this material first");
      await tx.update(warehouseStock).set({ minStockLevel, maxStockLevel, updatedAt: new Date() }).where(eq(warehouseStock.id, existing.id));
      const [row] = await tx.select().from(warehouseStock).where(eq(warehouseStock.id, existing.id));
      return row;
    });
    return json({ item: updated });
  });
}
