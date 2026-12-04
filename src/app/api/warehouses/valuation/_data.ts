import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouses } from "@/db/schema/warehouses";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { rawMaterials } from "@/db/schema/menu";
import { computeInventoryValue } from "@/app/api/reports/_aggregation";

// Dec 2026 (Owner-requested): the Warehouse page's top stat row only ever
// showed a combined "Warehouses" count (Central + Base Kitchen + Branch
// lumped together) with no visibility into how many distinct items or how
// much money is actually sitting in the Central Warehouse vs the Base
// Kitchen specifically. Reuses the SAME valuation formula the Dashboard's
// "Total Inventory Value" KPI already uses (computeInventoryValue +
// inventoryRates — latest known vendor rate by lockedAt, never a fabricated
// rate) so the two numbers never silently disagree.
// Dec 2026 follow-up (Owner-requested "what can we improve" pass, item:
// dead/slow-moving stock): an item nobody has stock-in'd, dispatched from,
// or received into for a long stretch is a real signal — either it is
// quietly going to waste, or nobody actually needs it anymore and money is
// tied up for no reason. warehouseStock.updatedAt already changes on every
// real stock movement (stock-in, dispatch debit, transfer receive), so it
// is a true "last activity" timestamp, not a guess. 30 days is a
// deliberately simple, fixed threshold — there is no existing Owner
// setting for this, so it is surfaced plainly in the UI rather than
// hidden behind an unconfigurable number.
//
// Pulled out of route.ts into this shared, non-route module (same
// convention as @/app/api/reports/_data and _aggregation) so the daily
// warehouse-valuation-snapshot cron can call the exact same computation
// directly instead of making a self-HTTP call.
const STALE_STOCK_DAYS = 30;

export async function summarize(type: "CENTRAL" | "BASE_KITCHEN" | "BRANCH", rateMap: Map<string, number>) {
  const typeWarehouses = await db.select({ id: warehouses.id }).from(warehouses).where(inArray(warehouses.type, [type]));
  if (!typeWarehouses.length) return { itemCount: 0, totalValue: 0, ratesMissingForCount: 0, lowStockCount: 0, topItems: [] as { name: string; value: number }[], staleCount: 0, staleValue: 0, allItems: [] as { name: string; qty: number; value: number }[] };
  const ids = typeWarehouses.map((w) => w.id);
  const rows = await db.select({ rawMaterialId: warehouseStock.rawMaterialId, qtyOnHand: warehouseStock.qtyOnHand, minStockLevel: warehouseStock.minStockLevel, name: rawMaterials.name, updatedAt: warehouseStock.updatedAt })
    .from(warehouseStock).innerJoin(rawMaterials, eq(rawMaterials.id, warehouseStock.rawMaterialId)).where(inArray(warehouseStock.warehouseId, ids));
  const withStock = rows.filter((r) => Number(r.qtyOnHand) > 0);
  // Several warehouses of the same type can each stock the SAME material —
  // combine their quantities before valuing/ranking so one real item never
  // appears twice in the Top 5 under the same name.
  const qtyByMaterial = new Map<string, { name: string; qty: number }>();
  for (const row of withStock) {
    const existing = qtyByMaterial.get(row.rawMaterialId);
    qtyByMaterial.set(row.rawMaterialId, { name: row.name, qty: (existing?.qty ?? 0) + Number(row.qtyOnHand) });
  }
  const itemCount = qtyByMaterial.size;
  const lowStockCount = rows.filter((r) => Number(r.minStockLevel) > 0 && Number(r.qtyOnHand) < Number(r.minStockLevel)).length;
  const staleCutoff = Date.now() - STALE_STOCK_DAYS * 86400000;
  const staleRows = withStock.filter((r) => r.updatedAt.getTime() < staleCutoff);
  const staleCount = staleRows.length;
  const staleValue = Math.round(staleRows.reduce((sum, r) => sum + Number(r.qtyOnHand) * (rateMap.get(r.rawMaterialId) ?? 0), 0) * 100) / 100;
  const { totalInventoryValueInr, ratesMissingForCount } = computeInventoryValue(withStock, rateMap);
  const valuedItems = [...qtyByMaterial.entries()]
    .map(([rawMaterialId, { name, qty }]) => ({ name, qty, value: qty * (rateMap.get(rawMaterialId) ?? 0), hasRate: rateMap.has(rawMaterialId) }))
    .filter((r) => r.hasRate && r.value > 0)
    .sort((a, b) => b.value - a.value)
    .map(({ name, qty, value }) => ({ name, qty: Math.round(qty * 1000) / 1000, value: Math.round(value * 100) / 100 }));
  const topItems = valuedItems.slice(0, 5);
  return { itemCount, totalValue: totalInventoryValueInr, ratesMissingForCount, lowStockCount, topItems, staleCount, staleValue, allItems: valuedItems };
}
