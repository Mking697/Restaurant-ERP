import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouses } from "@/db/schema/warehouses";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { stockBatches } from "@/db/schema/inventory";
import { rawMaterials } from "@/db/schema/menu";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule } from "@/lib/server/permissions";
import { inventoryRates } from "@/app/api/reports/_data";
import { computeInventoryValue } from "@/app/api/reports/_aggregation";
import { batchDisposition } from "@/lib/server/batch-policy";
import { businessDateString } from "@/lib/server/business-calendar";
import { readBusinessPolicy } from "@/lib/server/business-policy";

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
const STALE_STOCK_DAYS = 30;

async function summarize(type: "CENTRAL" | "BASE_KITCHEN" | "BRANCH", rateMap: Map<string, number>) {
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

// Dec 2026 follow-up (Owner-requested "what can we improve" pass, item #2):
// money sitting in HELD/expired lots or in untracked ("unbatched") quantity
// is real risk — stock nobody can currently prove is safe to use/dispatch,
// or stock with no lot evidence trail at all. Surfaced as one combined
// "at risk" total per warehouse type so the Owner can see it without
// opening the Expiry & Batches tab and adding it up by hand.
//
// Valuation order of preference, never fabricated:
//   1. A HELD/expired lot uses its OWN snapshotted unitCostTsh (the real
//      vendor cost recorded at GRN receipt) when known — more precise than
//      a current vendor rate for a specific aging lot.
//   2. Falls back to the latest known vendor rate (same rateMap used above)
//      only when unitCostTsh is null (opening stock, surplus, etc.).
//   3. Unbatched quantity (no lot record at all) has no per-lot cost by
//      definition, so it always uses the vendor rate.
//   4. Anything with neither is excluded from the total and counted in
//      valueUnknownForCount, exactly like computeInventoryValue's own
//      ratesMissingForCount contract.
async function atRisk(type: "CENTRAL" | "BASE_KITCHEN", rateMap: Map<string, number>, warnCutoff: string | null) {
  const typeWarehouses = await db.select({ id: warehouses.id }).from(warehouses).where(inArray(warehouses.type, [type]));
  if (!typeWarehouses.length) return { atRiskValue: 0, valueUnknownForCount: 0, nearExpiryValue: 0 };
  const ids = typeWarehouses.map((w) => w.id);
  const today = businessDateString();
  const [batchRows, stockRows] = await Promise.all([
    db.select({ rawMaterialId: stockBatches.rawMaterialId, qtyRemaining: stockBatches.qtyRemaining, expiryDate: stockBatches.expiryDate, expiryStatus: stockBatches.expiryStatus, unitCostTsh: stockBatches.unitCostTsh }).from(stockBatches).where(inArray(stockBatches.warehouseId, ids)),
    db.select({ rawMaterialId: warehouseStock.rawMaterialId, qtyOnHand: warehouseStock.qtyOnHand }).from(warehouseStock).where(inArray(warehouseStock.warehouseId, ids)),
  ]);

  let total = 0;
  let unknownCount = 0;
  let nearExpiryTotal = 0;

  // HELD/expired lots, each at its own cost (or the fallback vendor rate).
  const batchQtyByMaterial = new Map<string, number>();
  for (const row of batchRows) {
    batchQtyByMaterial.set(row.rawMaterialId, (batchQtyByMaterial.get(row.rawMaterialId) ?? 0) + Number(row.qtyRemaining));
    const disposition = batchDisposition({ expiryDate: row.expiryDate, expiryStatus: row.expiryStatus }, today);
    const cost = row.unitCostTsh !== null ? Number(row.unitCostTsh) : rateMap.get(row.rawMaterialId);
    if (disposition.held) {
      if (cost === undefined) { unknownCount += 1; continue; }
      total += Number(row.qtyRemaining) * cost;
      continue;
    }
    // Still safe to use, but genuinely expiring soon — a DATED lot only,
    // tracked separately so it never double-counts into the HELD total.
    const nearExpiry = !disposition.expired && warnCutoff !== null && row.expiryDate !== null && row.expiryDate <= warnCutoff;
    if (nearExpiry && cost !== undefined) nearExpiryTotal += Number(row.qtyRemaining) * cost;
  }

  // Unbatched quantity per material (on-hand total minus everything a real lot accounts for).
  for (const row of stockRows) {
    const unbatched = Number(row.qtyOnHand) - (batchQtyByMaterial.get(row.rawMaterialId) ?? 0);
    if (unbatched <= 0) continue;
    const rate = rateMap.get(row.rawMaterialId);
    if (rate === undefined) { unknownCount += 1; continue; }
    total += unbatched * rate;
  }

  return { atRiskValue: Math.round(total * 100) / 100, valueUnknownForCount: unknownCount, nearExpiryValue: Math.round(nearExpiryTotal * 100) / 100 };
}

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "INVENTORY");
    const [rateMap, policy] = await Promise.all([inventoryRates(), readBusinessPolicy()]);
    const today = businessDateString();
    const warnDays = policy.nearExpiryWarningDays === null ? null : Number(policy.nearExpiryWarningDays);
    const warnCutoff = warnDays === null ? null : new Date(new Date(today).getTime() + warnDays * 86400000).toISOString().slice(0, 10);
    const [central, baseKitchen, branchStores, centralRisk, baseKitchenRisk] = await Promise.all([
      summarize("CENTRAL", rateMap),
      summarize("BASE_KITCHEN", rateMap),
      summarize("BRANCH", rateMap),
      atRisk("CENTRAL", rateMap, warnCutoff),
      atRisk("BASE_KITCHEN", rateMap, warnCutoff),
    ]);
    return json({
      central: { ...central, ...centralRisk },
      baseKitchen: { ...baseKitchen, ...baseKitchenRisk },
      branchStores,
      nearExpiryWarningConfigured: warnDays !== null,
    });
  });
}
