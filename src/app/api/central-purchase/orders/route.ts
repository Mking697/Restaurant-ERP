import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { centralPurchaseOrders, centralPurchaseOrderLines } from "@/db/schema/central-purchase";
import { warehouses } from "@/db/schema/warehouses";
import { vendors } from "@/db/schema/vendors";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, assertWarehouseManagerAccess, HttpError } from "@/lib/server/permissions";
import { allowedFields } from "@/lib/server/purchase";
import { createCentralPurchaseOrder, parseCentralLines, parseCentralPoLineExtras } from "@/lib/server/central-purchase";
import { assertCentralWarehouse } from "@/lib/server/warehouse-stock";
import { ensureRawMaterial, ensureVendor } from "../../purchase/_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/orders?warehouseId= — the Central Purchase Order list.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const warehouseId = new URL(request.url).searchParams.get("warehouseId");
    // Dec 2026 security-audit fix (HIGH): see requests/route.ts for the same
    // cross-warehouse-type disclosure this closes (PO status, vendor, boughtAt,
    // line qty/rate were all readable across warehouse types before this).
    if (actor.role !== "SUPER_ADMIN") {
      if (!warehouseId) throw new HttpError(400, "Select your own warehouse to view its purchase orders");
      const warehouse = await assertCentralWarehouse(db, warehouseId);
      assertWarehouseManagerAccess(actor, warehouse.type);
    }
    const rows = await db
      .select({
        id: centralPurchaseOrders.id, poNumber: centralPurchaseOrders.poNumber, warehouseId: centralPurchaseOrders.warehouseId,
        warehouseAddress: warehouses.address,
        vendorId: centralPurchaseOrders.vendorId, vendor: vendors.name, status: centralPurchaseOrders.status,
        boughtAt: centralPurchaseOrders.boughtAt, billUploadedAt: centralPurchaseOrders.billUploadedAt,
        materialReceivedAt: centralPurchaseOrders.materialReceivedAt, createdAt: centralPurchaseOrders.createdAt,
      })
      .from(centralPurchaseOrders)
      .innerJoin(vendors, eq(vendors.id, centralPurchaseOrders.vendorId))
      .innerJoin(warehouses, eq(warehouses.id, centralPurchaseOrders.warehouseId))
      .where(warehouseId ? eq(centralPurchaseOrders.warehouseId, warehouseId) : undefined)
      .orderBy(centralPurchaseOrders.createdAt)
      .limit(200);
    if (!rows.length) return json({ centralPurchaseOrders: [] });
    const allLines = await db.select({ poId: centralPurchaseOrderLines.poId, rawMaterialId: centralPurchaseOrderLines.rawMaterialId, qty: centralPurchaseOrderLines.qty, rate: centralPurchaseOrderLines.rate, vatPercent: centralPurchaseOrderLines.vatPercent, batchNoHint: centralPurchaseOrderLines.batchNoHint, warehouseId: centralPurchaseOrderLines.warehouseId }).from(centralPurchaseOrderLines);
    const byPo = new Map<string, typeof allLines>();
    for (const line of allLines) { const bucket = byPo.get(line.poId) ?? []; bucket.push(line); byPo.set(line.poId, bucket); }
    return json({ centralPurchaseOrders: rows.map((r) => ({ ...r, lines: byPo.get(r.id) ?? [] })) });
  });
}

// POST /api/central-purchase/orders — Step 1 (Buy). Requires an APPROVED,
// not-yet-consumed Central Purchase Request matching this exact
// warehouse/vendor/lines (see createCentralPurchaseOrder).
export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      allowedFields(input, ["warehouseId", "vendorId", "requestId", "lines", "lineExtras"]);
      const warehouseId = string(input.warehouseId, "warehouseId");
      const vendorId = string(input.vendorId, "vendorId");
      await ensureVendor(tx, vendorId);
      const requestId = string(input.requestId, "requestId");
      const lines = parseCentralLines(input.lines);
      for (const line of lines) await ensureRawMaterial(tx, line.rawMaterialId);
      const lineExtras = parseCentralPoLineExtras(input.lineExtras, lines);
      return createCentralPurchaseOrder(tx, actor, warehouseId, vendorId, requestId, lines, lineExtras);
    });
    return json(result, 201);
  });
}
