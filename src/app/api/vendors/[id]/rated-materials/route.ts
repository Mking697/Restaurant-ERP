import { requireIdentity } from "@/lib/server/auth";
import { db } from "@/db/client";
import { api, json } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole } from "@/lib/server/permissions";
import { listVendorRatedMaterials } from "@/lib/server/vendor-rates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/vendors/[id]/rated-materials — Dec 2026 (Owner-requested
// UI-simplification audit): read-only distinct list of rawMaterialIds that
// have ever had a rate locked for this vendor, so the Vendor Rate History
// dialog's material dropdown can be filtered to only materials actually
// relevant to this vendor instead of every raw material in the system.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const { id: vendorId } = await params;
    const rawMaterialIds = await listVendorRatedMaterials(db, vendorId);
    return json({ rawMaterialIds });
  });
}
