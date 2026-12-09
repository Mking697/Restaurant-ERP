import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, HttpError } from "@/lib/server/permissions";
import { listPendingRawMaterialRequirements } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Nov 2026 follow-up to the Owner's 8-point real-use-audit spec, points #1
// and #2: a single "what does this warehouse still owe a branch" list,
// surfaced directly in the Central/Base Kitchen tabs of /warehouse — pulls
// together APPROVED branch Indents and internal Requisition RAW lines not
// yet fully dispatched, filtered by the raw material's own declared
// sourceWarehouseType. Read-only; the real dispatch (POST
// /api/stock-transfers) still does its own full fulfillability check.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "WAREHOUSE_TRANSFER");
    const type = new URL(request.url).searchParams.get("type");
    if (type !== "CENTRAL" && type !== "BASE_KITCHEN") throw new HttpError(400, "type must be CENTRAL or BASE_KITCHEN");
    const requirements = await listPendingRawMaterialRequirements(db, type);
    return json({ requirements });
  });
}
