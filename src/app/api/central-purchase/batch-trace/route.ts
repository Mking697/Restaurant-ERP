import { eq, and, like } from "drizzle-orm";
import { db } from "@/db/client";
import { stockBatches } from "@/db/schema/inventory";
import { batchMovements } from "@/db/schema/batch-audit";
import { centralGrns, centralPurchaseOrders } from "@/db/schema/central-purchase";
import { vendors } from "@/db/schema/vendors";
import { rawMaterials } from "@/db/schema/menu";
import { warehouses } from "@/db/schema/warehouses";
import { branches } from "@/db/schema/platform";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/batch-trace?batchNo= — Dec 2026 (Owner-requested
// improvement: "Batch traceability report — ye batch kis GRN/vendor se aaya
// tha"). Read-only: the data was already being captured (batchMovements.
// sourceType/sourceId, see creditLocatedBatch in central-purchase.ts) — this
// is just the first report screen to actually surface it. Only traces real
// Central Purchase receipts (sourceType CENTRAL_GRN); a batch opened by any
// other route (branch GRN, physical count, transfer, reconciliation) is
// shown with its location/qty but without a vendor/PO, exactly as honest.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const batchNo = new URL(request.url).searchParams.get("batchNo")?.trim();
    if (!batchNo || batchNo.length < 2) throw new HttpError(400, "Enter at least 2 characters of the batch number");

    const matches = await db
      .select({
        id: stockBatches.id, batchNo: stockBatches.batchNo, rawMaterialId: stockBatches.rawMaterialId, materialName: rawMaterials.name, unit: rawMaterials.unit,
        qtyReceived: stockBatches.qtyReceived, qtyRemaining: stockBatches.qtyRemaining, expiryDate: stockBatches.expiryDate, expiryStatus: stockBatches.expiryStatus,
        receivedAt: stockBatches.receivedAt, warehouseId: stockBatches.warehouseId, warehouseName: warehouses.name, branchId: stockBatches.branchId, branchName: branches.name,
      })
      .from(stockBatches)
      .innerJoin(rawMaterials, eq(rawMaterials.id, stockBatches.rawMaterialId))
      .leftJoin(warehouses, eq(warehouses.id, stockBatches.warehouseId))
      .leftJoin(branches, eq(branches.id, stockBatches.branchId))
      .where(like(stockBatches.batchNo, `%${batchNo}%`))
      .orderBy(stockBatches.receivedAt)
      .limit(100);
    if (!matches.length) return json({ results: [] });

    const results = await Promise.all(matches.map(async (m) => {
      const [movement] = await db.select({ sourceType: batchMovements.sourceType, sourceId: batchMovements.sourceId })
        .from(batchMovements).where(and(eq(batchMovements.batchId, m.id), eq(batchMovements.sourceType, "CENTRAL_GRN"))).limit(1);
      if (!movement) return { ...m, vendor: null, poNumber: null, grnId: null };
      const [grn] = await db.select({ poId: centralGrns.poId }).from(centralGrns).where(eq(centralGrns.id, movement.sourceId)).limit(1);
      if (!grn) return { ...m, vendor: null, poNumber: null, grnId: movement.sourceId };
      const [po] = await db.select({ poNumber: centralPurchaseOrders.poNumber, vendorId: centralPurchaseOrders.vendorId }).from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, grn.poId)).limit(1);
      if (!po) return { ...m, vendor: null, poNumber: null, grnId: movement.sourceId };
      const [vendor] = await db.select({ name: vendors.name }).from(vendors).where(eq(vendors.id, po.vendorId)).limit(1);
      return { ...m, vendor: vendor?.name ?? null, poNumber: po.poNumber, grnId: movement.sourceId };
    }));
    return json({ results });
  });
}
