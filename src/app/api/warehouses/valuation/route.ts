import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouses } from "@/db/schema/warehouses";
import { warehouseStock } from "@/db/schema/warehouse-stock";
import { stockBatches } from "@/db/schema/inventory";
import { warehouseValuationSnapshots } from "@/db/schema/platform";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule } from "@/lib/server/permissions";
import { inventoryRates } from "@/app/api/reports/_data";
import { batchDisposition } from "@/lib/server/batch-policy";
import { businessDateString } from "@/lib/server/business-calendar";
import { readBusinessPolicy } from "@/lib/server/business-policy";
import { summarize } from "./_data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

// Dec 2026 (final item of the Owner's "what can we improve" pass): a
// day-over-day / week-over-week value trend, computed from the real daily
// snapshots the warehouse-valuation-snapshot cron writes (see
// src/app/api/cron/warehouse-valuation-snapshot/route.ts). Returns null
// (never a fabricated/guessed delta) when no snapshot exists that far back
// yet — the UI shows nothing rather than a misleading 0%.
async function trend(type: "CENTRAL" | "BASE_KITCHEN", currentValue: number) {
  const dateNDaysAgo = (n: number) => businessDateString(new Date(Date.now() - n * 86400000));
  const [yesterday, lastWeek] = await Promise.all([
    db.select({ totalValue: warehouseValuationSnapshots.totalValue }).from(warehouseValuationSnapshots).where(and(eq(warehouseValuationSnapshots.warehouseType, type), eq(warehouseValuationSnapshots.snapshotDate, dateNDaysAgo(1)))).limit(1),
    db.select({ totalValue: warehouseValuationSnapshots.totalValue }).from(warehouseValuationSnapshots).where(and(eq(warehouseValuationSnapshots.warehouseType, type), eq(warehouseValuationSnapshots.snapshotDate, dateNDaysAgo(7)))).limit(1),
  ]);
  const pctChange = (base: number) => (base > 0 ? Math.round(((currentValue - base) / base) * 1000) / 10 : null);
  return {
    dayOverDayPercent: yesterday[0] ? pctChange(Number(yesterday[0].totalValue)) : null,
    weekOverWeekPercent: lastWeek[0] ? pctChange(Number(lastWeek[0].totalValue)) : null,
  };
}

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "WAREHOUSE_TRANSFER");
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
    const [centralTrend, baseKitchenTrend] = await Promise.all([
      trend("CENTRAL", central.totalValue),
      trend("BASE_KITCHEN", baseKitchen.totalValue),
    ]);
    return json({
      central: { ...central, ...centralRisk, ...centralTrend },
      baseKitchen: { ...baseKitchen, ...baseKitchenRisk, ...baseKitchenTrend },
      branchStores,
      nearExpiryWarningConfigured: warnDays !== null,
    });
  });
}
