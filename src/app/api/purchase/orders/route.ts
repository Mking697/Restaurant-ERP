import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { purchaseOrders, purchaseOrderLines } from "@/db/schema/purchase";
import { branches } from "@/db/schema/platform";
import { vendors } from "@/db/schema/vendors";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired, assertModule, branchScope } from "@/lib/server/permissions";
import { PO_STATUSES, parseStatusFilter } from "@/lib/server/purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/purchase/orders?branchId=&status= — read-only history. Owner
// decision (Dec 2026): the branch PO pipeline is retired and its DB rows
// were deleted, so this now always returns an empty list — kept working
// (not blocked) rather than 404ing stale client code.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const query = new URL(request.url).searchParams;
    const scope = branchScope(actor, query.get("branchId"));
    const status = parseStatusFilter(query.get("status"), PO_STATUSES);

    const rows = await db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        branchId: purchaseOrders.branchId,
        branch: branches.name,
        vendorId: purchaseOrders.vendorId,
        vendor: vendors.name,
        indentId: purchaseOrders.indentId,
        isGeneralPurchase: purchaseOrders.isGeneralPurchase,
        status: purchaseOrders.status,
        boughtAt: purchaseOrders.boughtAt,
        pdfUrl: purchaseOrders.pdfUrl,
        billUploadedAt: purchaseOrders.billUploadedAt,
        materialReceivedAt: purchaseOrders.materialReceivedAt,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrders)
      .innerJoin(branches, eq(branches.id, purchaseOrders.branchId))
      .innerJoin(vendors, eq(vendors.id, purchaseOrders.vendorId))
      .where(and(scope ? eq(purchaseOrders.branchId, scope) : undefined, status ? eq(purchaseOrders.status, status) : undefined))
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(200);

    if (!rows.length) return json({ purchaseOrders: [] });
    const allLines = await db
      .select({ poId: purchaseOrderLines.poId, rawMaterialId: purchaseOrderLines.rawMaterialId, itemDescription: purchaseOrderLines.itemDescription, qty: purchaseOrderLines.qty, rate: purchaseOrderLines.rate })
      .from(purchaseOrderLines);
    const byPo = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = byPo.get(line.poId) ?? [];
      bucket.push(line);
      byPo.set(line.poId, bucket);
    }
    return json({ purchaseOrders: rows.map((r) => ({ ...r, lines: byPo.get(r.id) ?? [] })) });
  });
}

// POST /api/purchase/orders — RETIRED (Dec 2026, Owner decision). Branch-
// level vendor PO creation (indent-driven raw-material purchase OR free-
// text general purchase) no longer exists; see assertBranchPurchaseRetired.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); });
}
