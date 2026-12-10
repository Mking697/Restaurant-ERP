import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { centralPurchaseOrders, centralPurchaseOrderLines } from "@/db/schema/central-purchase";
import { warehouses } from "@/db/schema/warehouses";
import { vendors } from "@/db/schema/vendors";
import { rawMaterials } from "@/db/schema/menu";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/orders/[id]/print — Dec 2026 (Owner-requested
// improvement: "Printable/WhatsApp PO document — vendor ko seedha bhejne
// layak document"). Read-only, full detail (vendor contact/address, every
// line with material name) needed to render a clean printable/shareable PO
// — the list endpoint only returns ids, this fills in the human-readable
// bits in one call.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const { id } = await params;
    const [po] = await db
      .select({
        id: centralPurchaseOrders.id, poNumber: centralPurchaseOrders.poNumber, boughtAt: centralPurchaseOrders.boughtAt,
        warehouseName: warehouses.name, warehouseAddress: warehouses.address,
        vendorName: vendors.name, vendorPhone: vendors.phoneE164, vendorAddress: vendors.address, vendorContactPerson: vendors.contactPerson,
      })
      .from(centralPurchaseOrders)
      .innerJoin(warehouses, eq(warehouses.id, centralPurchaseOrders.warehouseId))
      .innerJoin(vendors, eq(vendors.id, centralPurchaseOrders.vendorId))
      .where(eq(centralPurchaseOrders.id, id))
      .limit(1);
    if (!po) throw new HttpError(404, "Purchase order not found");
    const lines = await db
      .select({ materialName: rawMaterials.name, unit: rawMaterials.unit, qty: centralPurchaseOrderLines.qty, rate: centralPurchaseOrderLines.rate, vatPercent: centralPurchaseOrderLines.vatPercent })
      .from(centralPurchaseOrderLines)
      .innerJoin(rawMaterials, eq(rawMaterials.id, centralPurchaseOrderLines.rawMaterialId))
      .where(eq(centralPurchaseOrderLines.poId, id));
    return json({ po, lines });
  });
}
