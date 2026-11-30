import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired, assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { loadPo } from "../../../../_shared";
import { signedPurchaseDocumentUrl } from "@/lib/server/purchase-documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/orders/[id]/bill/upload — RETIRED (Dec 2026, Owner
// decision). Branch-level PO bill upload no longer exists.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}

// GET: short-lived signed URL for a historical bill. Owner decision
// (Dec 2026): the branch PO pipeline is retired and its rows were
// deleted, so this will 404 "No bill file uploaded" for every PO now —
// kept working (not blocked) rather than 404ing stale client code at
// the route level too.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const po = await loadPo(db, id);
    branchScope(actor, po.branchId);
    if (!po.billBlobPathname) throw new HttpError(404, "No bill file uploaded for this purchase order");
    const url = await signedPurchaseDocumentUrl(po.billBlobPathname);
    return json({ url, contentType: po.billContentType, uploadedAt: po.billUploadedAt, expiresInSeconds: 300 });
  });
}
