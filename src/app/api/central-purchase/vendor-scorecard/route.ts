import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { centralPurchaseOrders, centralGrns, centralVendorClaims } from "@/db/schema/central-purchase";
import { vendors } from "@/db/schema/vendors";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/vendor-scorecard — Dec 2026 (Owner-requested
// improvement: "Vendor performance scorecard — kaun sa vendor time pe
// deliver karta hai, kiska quality-pass rate accha hai"). Read-only
// aggregation across already-captured data: no new tracking fields, just a
// report over centralPurchaseOrders/centralGrns/centralVendorClaims.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");

    const rows = await db
      .select({
        vendorId: vendors.id, vendorName: vendors.name,
        totalPos: sql<number>`count(distinct ${centralPurchaseOrders.id})`,
        receivedPos: sql<number>`count(distinct ${centralPurchaseOrders.id}) filter (where ${centralPurchaseOrders.materialReceivedAt} is not null)`,
        passGrns: sql<number>`count(distinct ${centralGrns.id}) filter (where ${centralGrns.qualityResult} = 'PASS')`,
        failGrns: sql<number>`count(distinct ${centralGrns.id}) filter (where ${centralGrns.qualityResult} = 'FAIL')`,
        partialGrns: sql<number>`count(distinct ${centralGrns.id}) filter (where ${centralGrns.qualityResult} = 'PARTIAL')`,
        avgReceiveDays: sql<string>`avg(extract(epoch from (${centralPurchaseOrders.materialReceivedAt} - ${centralPurchaseOrders.boughtAt})) / 86400) filter (where ${centralPurchaseOrders.materialReceivedAt} is not null)`,
        openClaims: sql<number>`count(distinct ${centralVendorClaims.id}) filter (where ${centralVendorClaims.resolvedAt} is null)`,
      })
      .from(vendors)
      .innerJoin(centralPurchaseOrders, eq(centralPurchaseOrders.vendorId, vendors.id))
      .leftJoin(centralGrns, eq(centralGrns.poId, centralPurchaseOrders.id))
      .leftJoin(centralVendorClaims, eq(centralVendorClaims.vendorId, vendors.id))
      .groupBy(vendors.id, vendors.name)
      .orderBy(vendors.name);

    const scorecard = rows.map((r) => {
      const totalGrns = Number(r.passGrns) + Number(r.failGrns) + Number(r.partialGrns);
      return {
        vendorId: r.vendorId, vendorName: r.vendorName, totalPos: Number(r.totalPos), receivedPos: Number(r.receivedPos),
        qualityPassRate: totalGrns > 0 ? `${((Number(r.passGrns) / totalGrns) * 100).toFixed(0)}%` : "—",
        avgReceiveDays: r.avgReceiveDays ? Number(r.avgReceiveDays).toFixed(1) : "—",
        openClaims: Number(r.openClaims),
      };
    });
    return json({ scorecard });
  });
}
