import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired, assertModule } from "@/lib/server/permissions";
import { readPoInvoice } from "@/lib/server/vendor-invoices";
import { signedPurchaseDocumentUrl } from "@/lib/server/purchase-documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/orders/[id]/invoice — RETIRED (Dec 2026, Owner
// decision). Branch-level vendor invoice recording no longer exists.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}

// GET /api/purchase/orders/[id]/invoice — read-only history. Owner
// decision (Dec 2026): the branch PO pipeline is retired and its rows
// were deleted, so this now always returns { invoice: null } — kept
// working (not blocked) rather than 404ing stale client code.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const result = await readPoInvoice(db, actor, id);
    if (!result.invoice) return json(result);
    const url = result.invoice.blobPathname ? await signedPurchaseDocumentUrl(result.invoice.blobPathname) : null;
    return json({ ...result, documentUrl: url });
  });
}
