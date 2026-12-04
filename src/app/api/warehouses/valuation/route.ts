import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouses } from "@/db/schema/warehouses";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule } from "@/lib/server/permissions";
import { inventoryRates } from "@/app/api/reports/_data";
import { computeInventoryValue } from "@/app/api/reports/_aggregation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (Owner-requested): the Warehouse page's top stat row only ever
// showed a combined "Warehouses" count (Central + Base Kitchen + Branch
// lumped together) with no visibility into how many distinct items or how
// much money is actually sitting in the Central Warehouse vs the Base
// Kitchen specifically. Reuses the SAME valuation formula the Dashboard's
// "Total Inventory Value" KPI already uses (computeInventoryValue +
// inventoryRates — latest known vendor rate by lockedAt, never a fabricated
// rate) so the two numbers never silently disagree.
async function summarize(type: "CENTRAL" | "BASE_KITCHEN", rateMap: Map<string, number>) {
  const typeWarehouses = await db.select({ id: warehouses.id }).from(warehouses).where(inArray(warehouses.type, [type]));
  if (!typeWarehouses.length) return { itemCount: 0, totalValue: 0, ratesMissingForCount: 0 };
  const ids = typeWarehouses.map((w) => w.id);
  const rows = await db.select({ rawMaterialId: warehouseStock.rawMaterialId, qtyOnHand: warehouseStock.qtyOnHand }).from(warehouseStock).where(inArray(warehouseStock.warehouseId, ids));
  const withStock = rows.filter((r) => Number(r.qtyOnHand) > 0);
  const itemCount = new Set(withStock.map((r) => r.rawMaterialId)).size;
  const { totalInventoryValueInr, ratesMissingForCount } = computeInventoryValue(withStock, rateMap);
  return { itemCount, totalValue: totalInventoryValueInr, ratesMissingForCount };
}

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "INVENTORY");
    const rateMap = await inventoryRates();
    const [central, baseKitchen] = await Promise.all([summarize("CENTRAL", rateMap), summarize("BASE_KITCHEN", rateMap)]);
    return json({ central, baseKitchen });
  });
}
