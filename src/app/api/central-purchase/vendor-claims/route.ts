import { eq, desc } from "drizzle-orm";
import { db } from "@/db/client";
import { centralVendorClaims, centralPurchaseOrders } from "@/db/schema/central-purchase";
import { vendors } from "@/db/schema/vendors";
import { rawMaterials } from "@/db/schema/menu";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule, HttpError } from "@/lib/server/permissions";
import { acknowledgeCentralVendorClaim } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/central-purchase/vendor-claims — Dec 2026 (Owner-requested
// improvement: "FAIL/PARTIAL quality → vendor refund claim"). Lists every
// auto-logged claim (see recordCentralGrnQuality) so Accounts can actually
// follow up with the vendor, newest first; unresolved ones are what matter
// day to day but resolved ones stay visible for history.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const rows = await db
      .select({
        id: centralVendorClaims.id, poId: centralVendorClaims.poId, poNumber: centralPurchaseOrders.poNumber,
        vendor: vendors.name, materialName: rawMaterials.name, unit: rawMaterials.unit,
        qtyFailed: centralVendorClaims.qtyFailed, valueTsh: centralVendorClaims.valueTsh, reason: centralVendorClaims.reason,
        createdAt: centralVendorClaims.createdAt, resolvedAt: centralVendorClaims.resolvedAt, resolutionNote: centralVendorClaims.resolutionNote,
        resolutionType: centralVendorClaims.resolutionType,
      })
      .from(centralVendorClaims)
      .innerJoin(centralPurchaseOrders, eq(centralPurchaseOrders.id, centralVendorClaims.poId))
      .innerJoin(vendors, eq(vendors.id, centralVendorClaims.vendorId))
      .innerJoin(rawMaterials, eq(rawMaterials.id, centralVendorClaims.rawMaterialId))
      .orderBy(desc(centralVendorClaims.createdAt))
      .limit(200);
    return json({ claims: rows });
  });
}

// PATCH /api/central-purchase/vendor-claims — { claimId, resolutionType,
// resolutionNote? }. Dec 2026 (Owner-requested gap fix: "Mark resolved" had
// zero financial linkage and could mislead Accounts into thinking money
// was actually recovered). This is now an honest ACKNOWLEDGEMENT that
// manual follow-up with the vendor happened — resolutionType is a required
// record of what that follow-up actually was (credited on next invoice,
// written off, or other with a note). Still no ledger posting/amount
// offset — deliberately out of scope for this pass, see
// acknowledgeCentralVendorClaim's own comment.
const RESOLUTION_TYPES = ["CREDITED_NEXT_INVOICE", "WRITTEN_OFF", "OTHER"] as const;
export async function PATCH(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      const input = await body(request);
      const claimId = typeof input.claimId === "string" ? input.claimId : "";
      if (!claimId) throw new HttpError(400, "claimId is required");
      const resolutionType = typeof input.resolutionType === "string" ? input.resolutionType : "";
      if (!RESOLUTION_TYPES.includes(resolutionType as typeof RESOLUTION_TYPES[number])) throw new HttpError(400, "resolutionType must be CREDITED_NEXT_INVOICE, WRITTEN_OFF or OTHER");
      const resolutionNote = typeof input.resolutionNote === "string" ? input.resolutionNote.trim() : "";
      if (resolutionType === "OTHER" && !resolutionNote) throw new HttpError(400, "A note is required when resolutionType is OTHER");
      await acknowledgeCentralVendorClaim(tx, actor, claimId, resolutionType as typeof RESOLUTION_TYPES[number], resolutionNote);
      return { ok: true };
    });
    return json(result);
  });
}

