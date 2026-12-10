import { eq, and, desc } from "drizzle-orm";
import { db } from "@/db/client";
import { centralPurchaseOrders, centralPurchaseOrderLines } from "@/db/schema/central-purchase";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/vendor-rates?vendorId=&rawMaterialId= — Dec 2026
// (Owner-requested improvement: "Vendor rate history — pichhli baar jo rate
// tha wo auto-suggest ho"). Read-only lookup of the last rate this vendor
// was actually bought at for this material, newest PO first. Purely a
// convenience prefill — the Indent form still lets the Owner/manager type a
// different rate, this never locks or validates against it.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const url = new URL(request.url);
    const vendorId = url.searchParams.get("vendorId");
    const rawMaterialId = url.searchParams.get("rawMaterialId");
    if (!vendorId || !rawMaterialId) return json({ lastRate: null, lastBoughtAt: null });
    const [row] = await db
      .select({ rate: centralPurchaseOrderLines.rate, boughtAt: centralPurchaseOrders.boughtAt, poNumber: centralPurchaseOrders.poNumber })
      .from(centralPurchaseOrderLines)
      .innerJoin(centralPurchaseOrders, eq(centralPurchaseOrders.id, centralPurchaseOrderLines.poId))
      .where(and(eq(centralPurchaseOrders.vendorId, vendorId), eq(centralPurchaseOrderLines.rawMaterialId, rawMaterialId)))
      .orderBy(desc(centralPurchaseOrders.boughtAt))
      .limit(1);
    return json({ lastRate: row?.rate ?? null, lastBoughtAt: row?.boughtAt ?? null, lastPoNumber: row?.poNumber ?? null });
  });
}
