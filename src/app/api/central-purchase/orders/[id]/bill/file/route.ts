import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { centralPurchaseOrders } from "@/db/schema/central-purchase";
import { requireIdentity } from "@/lib/server/auth";
import { api } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, HttpError } from "@/lib/server/permissions";
import { contentTypeFromExt, readPrivateFile } from "@/lib/server/local-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadCentralPo(id: string) {
  const [row] = await db.select().from(centralPurchaseOrders).where(eq(centralPurchaseOrders.id, id)).limit(1);
  if (!row) throw new HttpError(404, "Central purchase order not found");
  return row;
}

// Dec 2026 (Owner decision: "VPS pr sab kuchh karo, Vercel nahi use karna
// hai") — re-runs the SAME role/module check ../upload/route.ts's GET
// already performs, then streams the stored file from local disk.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const actor = await requireIdentity(request);
    assertAnyWarehouseManagerRole(actor);
    assertModule(actor, "PURCHASE_ORDER");
    const po = await loadCentralPo(id);
    if (!po.billBlobPathname) throw new HttpError(404, "No bill file uploaded for this purchase order");
    const buffer = await readPrivateFile(po.billBlobPathname);
    return new Response(new Uint8Array(buffer), { status: 200, headers: { "Content-Type": po.billContentType || contentTypeFromExt(po.billBlobPathname), "Cache-Control": "private, no-store" } });
  });
}
