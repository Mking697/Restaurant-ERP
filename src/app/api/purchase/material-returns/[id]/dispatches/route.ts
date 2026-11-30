import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";
import { listReturnDispatches } from "@/lib/server/vendor-return-dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: read-only history. Owner decision (Dec 2026): the branch material-
// return pipeline is retired and its rows were deleted, so this now
// always returns an empty list.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const actor = await requireIdentity(request);
    const dispatches = await listReturnDispatches(db, actor, id);
    return json({ dispatches });
  });
}

// POST /api/purchase/material-returns/[id]/dispatches — RETIRED (Dec 2026).
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
