import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { centralGrns, centralGrnLines } from "@/db/schema/central-purchase";
import { rawMaterials } from "@/db/schema/menu";
import { users } from "@/db/schema/auth";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/grns?warehouseId= — list GRNs awaiting/having a
// quality decision. Nov 2026 real-use bugfix: this handler previously lived
// (misplaced) inside grns/[id]/quality/route.ts, so Next.js never actually
// registered it at this base path — any request to GET /api/central-purchase/grns
// got a real framework 404, which the Warehouse & Transfers > Central Purchase
// screen's Promise.all surfaced as a generic "Could not confirm the request"
// error and left the whole panel (including the Vendor dropdown, loaded by
// the SAME Promise.all) empty, even though the vendor data itself was fine.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const warehouseId = new URL(request.url).searchParams.get("warehouseId");
    const rows = await db
      .select({
        id: centralGrns.id, poId: centralGrns.poId, warehouseId: centralGrns.warehouseId,
        qualityResult: centralGrns.qualityResult, qualityNote: centralGrns.qualityNote,
        receivedById: centralGrns.receivedById, receivedBy: users.name, createdAt: centralGrns.createdAt,
      })
      .from(centralGrns).innerJoin(users, eq(users.id, centralGrns.receivedById))
      .where(warehouseId ? eq(centralGrns.warehouseId, warehouseId) : undefined)
      .orderBy(centralGrns.createdAt).limit(200);
    if (!rows.length) return json({ centralGrns: [] });
    const lines = await db.select({
      id: centralGrnLines.id, grnId: centralGrnLines.grnId, rawMaterialId: centralGrnLines.rawMaterialId, name: rawMaterials.name, unit: rawMaterials.unit,
      qtyOrdered: centralGrnLines.qtyOrdered, qtyReceived: centralGrnLines.qtyReceived, qtyFailed: centralGrnLines.qtyFailed, rateOrdered: centralGrnLines.rateOrdered,
    }).from(centralGrnLines).innerJoin(rawMaterials, eq(rawMaterials.id, centralGrnLines.rawMaterialId));
    const byGrn = new Map<string, typeof lines>();
    for (const line of lines) { const bucket = byGrn.get(line.grnId) ?? []; bucket.push(line); byGrn.set(line.grnId, bucket); }
    return json({ centralGrns: rows.map((r) => ({ ...r, lines: byGrn.get(r.id) ?? [] })) });
  });
}
