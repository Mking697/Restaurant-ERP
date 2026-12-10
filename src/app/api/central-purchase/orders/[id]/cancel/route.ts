import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { cancelCentralPurchaseOrder } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/orders/[id]/cancel — Dec 2026 (Owner-requested
// gap fix): cancel a PO before any bill is uploaded and before any GRN/
// material receipt exists. Restricted to that warehouse's own manager (or
// Owner) — see cancelCentralPurchaseOrder for the exact gate. The row is
// kept (status flip to CANCELLED) for audit, never deleted.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const result = await mutate(request, async (tx, actor) => cancelCentralPurchaseOrder(tx, actor, id));
    return json({ purchaseOrder: result });
  });
}
