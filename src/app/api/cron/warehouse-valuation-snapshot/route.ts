import { randomUUID } from "node:crypto";
import { eq, and } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouseValuationSnapshots } from "@/db/schema/platform";
import { validCronSecret } from "@/lib/server/cron-auth";
import { businessDateString } from "@/lib/server/business-calendar";
import { json } from "@/lib/server/http";
import { inventoryRates } from "@/app/api/reports/_data";
import { summarize } from "@/app/api/warehouses/valuation/_data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Machine-to-machine cron trigger ONLY — see src/lib/server/cron-auth.ts for
// the bearer-secret check shared with every other cron endpoint in this app.
//
// Dec 2026 (Owner-requested "what can we improve" pass, final item: day-
// over-day/week-over-week stock-value trend): writes exactly ONE snapshot
// row per warehouse type per calendar day. Upsert-on-conflict so re-running
// this endpoint twice in the same day (a retried cron call, a manual test)
// never creates a second row or silently doubles up — it just overwrites
// that same day's row with the latest real computation. Never backfills a
// past date it didn't actually run on.
export async function POST(request: Request) {
  if (!validCronSecret(request)) return json({ error: "Unauthorized" }, 401);
  try {
    const today = businessDateString();
    const rateMap = await inventoryRates();
    const [central, baseKitchen] = await Promise.all([
      summarize("CENTRAL", rateMap),
      summarize("BASE_KITCHEN", rateMap),
    ]);
    for (const [warehouseType, result] of [["CENTRAL", central], ["BASE_KITCHEN", baseKitchen]] as const) {
      const existing = await db.select({ id: warehouseValuationSnapshots.id }).from(warehouseValuationSnapshots)
        .where(and(eq(warehouseValuationSnapshots.snapshotDate, today), eq(warehouseValuationSnapshots.warehouseType, warehouseType))).limit(1);
      if (existing.length) {
        await db.update(warehouseValuationSnapshots).set({ itemCount: result.itemCount, totalValue: String(result.totalValue) }).where(eq(warehouseValuationSnapshots.id, existing[0].id));
      } else {
        await db.insert(warehouseValuationSnapshots).values({ id: randomUUID(), snapshotDate: today, warehouseType, itemCount: result.itemCount, totalValue: String(result.totalValue) });
      }
    }
    return json({ snapshotDate: today, central: { itemCount: central.itemCount, totalValue: central.totalValue }, baseKitchen: { itemCount: baseKitchen.itemCount, totalValue: baseKitchen.totalValue } }, 200);
  } catch {
    // Never return database details, SQL, or secret material.
    return json({ error: "Database or server unavailable" }, 503);
  }
}

// Manual GET callers retain the identical auth guarantee; nothing exposes
// an unauthenticated tick.
export const GET = POST;
