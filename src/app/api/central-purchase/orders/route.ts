import { eq, inArray } from "drizzle-orm";
import { decimal, quantity } from "@/lib/server/production-quantity";
import { db } from "@/db/client";
import { centralPurchaseOrders, centralPurchaseOrderLines, centralGrns, centralGrnLines } from "@/db/schema/central-purchase";
import { warehouses } from "@/db/schema/warehouses";
import { vendors } from "@/db/schema/vendors";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, assertWarehouseManagerAccess, HttpError } from "@/lib/server/permissions";
import { allowedFields } from "@/lib/server/purchase";
import { readBusinessPolicy } from "@/lib/server/business-policy";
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
        valueTsh: centralPurchaseOrders.valueTsh, sourceRequestIds: centralPurchaseOrders.sourceRequestIds,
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
    const allLines = await db.select({ id: centralPurchaseOrderLines.id, poId: centralPurchaseOrderLines.poId, rawMaterialId: centralPurchaseOrderLines.rawMaterialId, qty: centralPurchaseOrderLines.qty, rate: centralPurchaseOrderLines.rate, vatPercent: centralPurchaseOrderLines.vatPercent, warehouseId: centralPurchaseOrderLines.warehouseId }).from(centralPurchaseOrderLines).where(inArray(centralPurchaseOrderLines.poId, rows.map((r) => r.id)));
    const byPo = new Map<string, typeof allLines>();
    for (const line of allLines) { const bucket = byPo.get(line.poId) ?? []; bucket.push(line); byPo.set(line.poId, bucket); }
    const receipts = await db.select({ id: centralGrns.id, poId: centralGrns.poId, qualityResult: centralGrns.qualityResult }).from(centralGrns).where(inArray(centralGrns.poId, rows.map((r) => r.id)));
    const receiptLines = receipts.length ? await db.select().from(centralGrnLines).where(inArray(centralGrnLines.grnId, receipts.map((r) => r.id))) : [];
    return json({ centralPurchaseOrders: rows.map((r) => {
      const poLines = byPo.get(r.id) ?? [];
      const poReceipts = receipts.filter((g) => g.poId === r.id);
      return { ...r, qualityPending: poReceipts.some((g) => g.qualityResult === "PENDING"), lines: poLines.map((l) => {
        const history = receiptLines.filter((old) => poReceipts.some((g) => g.id === old.grnId) && (old.poLineId ? old.poLineId === l.id : old.rawMaterialId === l.rawMaterialId && (old.warehouseId ?? r.warehouseId) === (l.warehouseId ?? r.warehouseId) && Number(old.rateOrdered) === Number(l.rate) && poLines.filter((x) => x.rawMaterialId === l.rawMaterialId && (x.warehouseId ?? r.warehouseId) === (l.warehouseId ?? r.warehouseId) && Number(x.rate) === Number(l.rate)).length === 1));
        const received = history.reduce((sum, old) => sum + quantity(old.qtyReceived, true), 0n);
        const accepted = history.filter((old) => poReceipts.find((g) => g.id === old.grnId)?.qualityResult !== "PENDING").reduce((sum, old) => sum + quantity(old.qtyReceived, true) - quantity(old.qtyFailed, true), 0n);
        return { ...l, receivedQty: decimal(received), acceptedQty: decimal(accepted), remainingQty: decimal(quantity(l.qty, true) - received) };
      }) };
    }) });
  });
}

// POST /api/central-purchase/orders — Step 1 (Buy). Dec 2026 restructure
// (Owner-requested): accepts 0+ Indents (`requestIds`, was a single
// `requestId`) so one PO can combine several, or none at all for a fully
// direct PO. Vendor + real rate are chosen HERE (the Indent no longer
// carries either) — the Owner's existing value-threshold approval gate
// moved to this exact point (see createCentralPurchaseOrder).
export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      allowedFields(input, ["warehouseId", "vendorId", "requestIds", "lines", "lineExtras"]);
      const warehouseId = string(input.warehouseId, "warehouseId");
      const vendorId = string(input.vendorId, "vendorId");
      await ensureVendor(tx, vendorId);
      const requestIds = Array.isArray(input.requestIds) ? input.requestIds.map((r, i) => string(r, `requestIds ${i + 1}`)) : [];
      const lines = parseCentralLines(input.lines);
      for (const line of lines) await ensureRawMaterial(tx, line.rawMaterialId);
      const lineExtras = parseCentralPoLineExtras(input.lineExtras, lines);
      const policy = await readBusinessPolicy();
      return createCentralPurchaseOrder(tx, actor, warehouseId, vendorId, requestIds, lines, lineExtras, policy.indentValueThresholdTsh);
    });
    return json(result, 201);
  });
}
