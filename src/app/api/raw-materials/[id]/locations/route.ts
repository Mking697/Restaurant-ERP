import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { rawMaterials } from "@/db/schema/menu";
import { warehouses } from "@/db/schema/warehouses";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { inventoryStock } from "@/db/schema/inventory";
import { branches } from "@/db/schema/platform";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/raw-materials/[id]/locations — Dec 2026 (Owner-requested
// purchase-flow spec: "Before we input quantity here, the system should
// display the current quantity for all locations"). Read-only: Central
// Warehouse + Base Kitchen stock (warehouse_stock) plus every branch's own
// inventory_stock row for this exact material, so whoever is raising a
// Purchase Order line can see the full real picture before typing a qty —
// never a reason to change any existing stock-read API's own shape.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const { id } = await params;
    const [material] = await db.select({ id: rawMaterials.id, name: rawMaterials.name, unit: rawMaterials.unit }).from(rawMaterials).where(eq(rawMaterials.id, id)).limit(1);
    if (!material) throw new HttpError(404, "Raw material not found");
    const [warehouseRows, branchRows] = await Promise.all([
      db.select({ warehouseId: warehouseStock.warehouseId, warehouseName: warehouses.name, warehouseType: warehouses.type, qtyOnHand: warehouseStock.qtyOnHand })
        .from(warehouseStock)
        .innerJoin(warehouses, eq(warehouses.id, warehouseStock.warehouseId))
        .where(eq(warehouseStock.rawMaterialId, id)),
      db.select({ branchId: inventoryStock.branchId, branchName: branches.name, branchCode: branches.code, qtyOnHand: inventoryStock.qtyOnHand })
        .from(inventoryStock)
        .innerJoin(branches, eq(branches.id, inventoryStock.branchId))
        .where(eq(inventoryStock.rawMaterialId, id)),
    ]);
    return json({ material, warehouses: warehouseRows, branches: branchRows });
  });
}
