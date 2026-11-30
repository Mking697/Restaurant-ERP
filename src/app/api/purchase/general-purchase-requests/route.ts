import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { generalPurchaseRequests } from "@/db/schema/purchase";
import { users } from "@/db/schema/auth";
import { branches } from "@/db/schema/platform";
import { vendors } from "@/db/schema/vendors";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired, assertModule, branchScope, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/purchase/general-purchase-requests?branchId= — read-only
// history. Owner decision (Dec 2026): General Purchase Request is
// retired and its rows were deleted, so this now always returns an
// empty list — kept working (not blocked) rather than 404ing stale
// client code.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const query = new URL(request.url).searchParams;
    const scope = branchScope(actor, query.get("branchId"));
    if (!scope) throw new HttpError(400, "Select a branch");
    const rows = await db
      .select({
        id: generalPurchaseRequests.id, branchId: generalPurchaseRequests.branchId, branch: branches.name,
        requestedById: generalPurchaseRequests.requestedById, requestedBy: users.name,
        vendorId: generalPurchaseRequests.vendorId, vendor: vendors.name,
        linesJson: generalPurchaseRequests.linesJson, valueTsh: generalPurchaseRequests.valueTsh,
        status: generalPurchaseRequests.status, approvedById: generalPurchaseRequests.approvedById,
        approvedAt: generalPurchaseRequests.approvedAt, createdAt: generalPurchaseRequests.createdAt,
      })
      .from(generalPurchaseRequests)
      .innerJoin(branches, eq(branches.id, generalPurchaseRequests.branchId))
      .innerJoin(users, eq(users.id, generalPurchaseRequests.requestedById))
      .innerJoin(vendors, eq(vendors.id, generalPurchaseRequests.vendorId))
      .where(eq(generalPurchaseRequests.branchId, scope))
      .orderBy(generalPurchaseRequests.createdAt)
      .limit(200);
    return json({ generalPurchaseRequests: rows });
  });
}

// POST /api/purchase/general-purchase-requests — RETIRED (Dec 2026,
// Owner decision): "General Request sirf ek maang ban kar rahegi —
// Branch ki tarah Indent/Requisition flow use hoga" — a branch's
// general purchasing need is now raised as an Indent instead, same
// mechanism Central/Base Kitchen already dispatches against.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
