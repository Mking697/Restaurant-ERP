import { eq, and, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { warehouses } from "@/db/schema/warehouses";
import { rawMaterials } from "@/db/schema/menu";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/low-stock — Dec 2026 (Owner-requested
// improvement: "Low-stock → auto-suggest Indent — jab stock kam ho jaaye,
// system khud reminder de"). Uses the Min/Max par-level columns Central/
// Base Kitchen warehouse_stock already has (Nov 2026 follow-up) — this is
// just the first screen to actually surface "below minimum" as an
// actionable list, with a suggested reorder qty (minStockLevel - qtyOnHand,
// never negative). Only materials with a real minStockLevel set (> 0) are
// ever flagged — an unconfigured par level is never treated as "always low".
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const rows = await db
      .select({
        warehouseId: warehouseStock.warehouseId, warehouseName: warehouses.name, warehouseType: warehouses.type,
        rawMaterialId: warehouseStock.rawMaterialId, materialName: rawMaterials.name, unit: rawMaterials.unit,
        qtyOnHand: warehouseStock.qtyOnHand, minStockLevel: warehouseStock.minStockLevel,
      })
      .from(warehouseStock)
      .innerJoin(warehouses, eq(warehouses.id, warehouseStock.warehouseId))
      .innerJoin(rawMaterials, eq(rawMaterials.id, warehouseStock.rawMaterialId))
      .where(and(gt(warehouseStock.minStockLevel, "0"), lt(warehouseStock.qtyOnHand, warehouseStock.minStockLevel)))
      .orderBy(sql`(${warehouseStock.minStockLevel} - ${warehouseStock.qtyOnHand}) DESC`)
      .limit(100);
    const result = rows.map((r) => ({ ...r, suggestedQty: (Number(r.minStockLevel) - Number(r.qtyOnHand)).toFixed(3) }));
    return json({ lowStock: result });
  });
}
