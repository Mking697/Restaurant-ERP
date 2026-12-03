import { requireIdentity } from "@/lib/server/auth";
import { api } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, HttpError } from "@/lib/server/permissions";
import { assertCentralPoWarehouseAccess, readCentralPoInvoice } from "@/lib/server/central-purchase";
import { db } from "@/db/client";
import { contentTypeFromExt, readPrivateFile } from "@/lib/server/local-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (Owner decision: "VPS pr sab kuchh karo, Vercel nahi use karna
// hai") — re-runs the SAME role/module check ../route.ts's GET already
// performs, then streams the stored file from local disk.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    // Dec 2026 security-audit fix (HIGH): see assertCentralPoWarehouseAccess
    // — without this, the actual invoice file bytes of another warehouse
    // type were downloadable by id.
    await assertCentralPoWarehouseAccess(db, actor, id);
    const result = await readCentralPoInvoice(db, id);
    if (!result.invoice?.blobPathname) throw new HttpError(404, "No invoice document uploaded for this purchase order");
    const buffer = await readPrivateFile(result.invoice.blobPathname);
    return new Response(new Uint8Array(buffer), { status: 200, headers: { "Content-Type": result.invoice.contentType || contentTypeFromExt(result.invoice.blobPathname), "Cache-Control": "private, no-store" } });
  });
}
