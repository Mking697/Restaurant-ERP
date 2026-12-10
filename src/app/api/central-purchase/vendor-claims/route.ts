import { eq, desc } from "drizzle-orm";
import { db } from "@/db/client";
import { centralVendorClaims, centralPurchaseOrders } from "@/db/schema/central-purchase";
import { vendors } from "@/db/schema/vendors";
import { rawMaterials } from "@/db/schema/menu";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule, assertOwner, HttpError } from "@/lib/server/permissions";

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

// PATCH /api/central-purchase/vendor-claims — { claimId, resolutionNote? }
// Marks a claim resolved once Accounts has actually settled it with the
// vendor (credit note, next-invoice adjustment, cash refund, etc. — kept
// out of scope here deliberately, same v1-simplification spirit as the
// rest of this pipeline).
export async function PATCH(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_ORDER");
      assertOwner(actor);
      const input = await body(request);
      const claimId = typeof input.claimId === "string" ? input.claimId : "";
      if (!claimId) throw new HttpError(400, "claimId is required");
      const [claim] = await tx.select().from(centralVendorClaims).where(eq(centralVendorClaims.id, claimId)).limit(1);
      if (!claim) throw new HttpError(404, "Claim not found");
      if (claim.resolvedAt) throw new HttpError(409, "Claim already resolved");
      await tx.update(centralVendorClaims).set({ resolvedAt: new Date(), resolvedById: actor.id, resolutionNote: typeof input.resolutionNote === "string" ? input.resolutionNote : "" }).where(eq(centralVendorClaims.id, claimId));
      return { ok: true };
    });
    return json(result);
  });
}
