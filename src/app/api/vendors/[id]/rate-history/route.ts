import { requireIdentity } from "@/lib/server/auth";
import { db } from "@/db/client";
import { api, json } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, HttpError } from "@/lib/server/permissions";
import { listVendorRateHistory } from "@/lib/server/vendor-rates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/vendors/[id]/rate-history?rawMaterialId= — Dec 2026
// (Owner-requested trust/accountability fix: "updating a vendor rate
// silently overwrites the old value — nobody can see the rate trend or
// notice a vendor quietly raising prices"). Read-only: returns this
// vendor+material pair's full append-only rate history, oldest first, so
// the UI can show the trend and flag increases. Never mutates anything —
// setting a NEW rate still only happens through setVendorRate itself.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const { id: vendorId } = await params;
    const url = new URL(request.url);
    const rawMaterialId = url.searchParams.get("rawMaterialId");
    if (!rawMaterialId) throw new HttpError(400, "rawMaterialId query parameter is required");
    const history = await listVendorRateHistory(db, vendorId, rawMaterialId);
    return json({
      history: history.map((row) => ({
        id: row.id,
        rate: row.rate,
        isActive: row.isActive,
        lockedAt: row.lockedAt,
        lockedByUserId: row.lockedByUserId,
      })),
    });
  });
}
