import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, assertRequisitionRetired } from "@/lib/server/permissions";
import { listRequisitions } from "@/lib/server/requisitions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GAP-014. Internal requisition — mixed RAW+PREPARED lines, Owner-only
// approval (see [id]/approve/route.ts), fulfillment via the EXISTING
// stock-transfers / semi-fg-transfers dispatch endpoints. See
// src/db/schema/requisitions.ts for the full design note.
//
// Dec 2026 (Owner decision): retired for NEW demand — merged into Indent
// (see assertRequisitionRetired's comment). GET stays working as a
// read-only history view of whatever already exists.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "INVENTORY");
    const requisitions = await listRequisitions(db, actor, { branchId: new URL(request.url).searchParams.get("branchId") });
    return json({ requisitions });
  });
}

export async function POST() {
  return api(async () => assertRequisitionRetired());
}
