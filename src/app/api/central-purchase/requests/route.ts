import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { centralPurchaseRequests } from "@/db/schema/central-purchase";
import { users } from "@/db/schema/auth";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, assertWarehouseManagerAccess, HttpError } from "@/lib/server/permissions";
import { allowedFields } from "@/lib/server/purchase";
import { parseCentralLines, submitCentralPurchaseRequest } from "@/lib/server/central-purchase";
import { assertCentralWarehouse } from "@/lib/server/warehouse-stock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/requests?warehouseId= — the Indent list. Dec
// 2026 restructure: an Indent has no vendor anymore (see schema comment),
// so there is no vendor join here.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const warehouseId = new URL(request.url).searchParams.get("warehouseId");
    // Dec 2026 security-audit fix (HIGH): assertAnyWarehouseManagerRole only
    // confirms the actor manages SOME warehouse, not that it's THIS one — a
    // CENTRAL_STORE_MGR could previously pass an arbitrary BASE_KITCHEN
    // warehouseId (or omit it) and read the other kitchen's full purchase
    // request history. Owner only is exempt (sees everything).
    if (actor.role !== "SUPER_ADMIN") {
      if (!warehouseId) throw new HttpError(400, "Select your own warehouse to view its purchase requests");
      const warehouse = await assertCentralWarehouse(db, warehouseId);
      assertWarehouseManagerAccess(actor, warehouse.type);
    }
    const rows = await db
      .select({
        id: centralPurchaseRequests.id, warehouseId: centralPurchaseRequests.warehouseId,
        requestedById: centralPurchaseRequests.requestedById, requestedBy: users.name,
        linesJson: centralPurchaseRequests.linesJson, status: centralPurchaseRequests.status,
        approvedById: centralPurchaseRequests.approvedById,
        approvedAt: centralPurchaseRequests.approvedAt, createdAt: centralPurchaseRequests.createdAt,
      })
      .from(centralPurchaseRequests)
      .innerJoin(users, eq(users.id, centralPurchaseRequests.requestedById))
      .where(warehouseId ? eq(centralPurchaseRequests.warehouseId, warehouseId) : undefined)
      .orderBy(centralPurchaseRequests.createdAt)
      .limit(200);
    return json({ centralPurchaseRequests: rows });
  });
}

// POST /api/central-purchase/requests — Dec 2026 restructure (Owner-
// requested: "Indent is a request from a branch, cannot have a price on
// that"). Any PURCHASE_ORDER actor can raise an Indent — just material +
// qty (+ optional per-line destination); no vendor, no rate, always
// immediately APPROVED (no value-gate at this stage anymore — see
// createCentralPurchaseOrder for where that moved).
export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      allowedFields(input, ["warehouseId", "lines"]);
      const warehouseId = string(input.warehouseId, "warehouseId");
      await assertCentralWarehouse(tx, warehouseId);
      const lines = parseCentralLines(input.lines, { requireRate: false });
      return submitCentralPurchaseRequest(tx, actor, warehouseId, lines);
    });
    return json(result, 201);
  });
}
