import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { cancelCentralPurchaseRequest } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/requests/[id]/cancel — Dec 2026 (Owner-
// requested gap fix): cancel an Indent that has no PO yet (PENDING_APPROVAL
// or APPROVED). Restricted to that warehouse's own manager (or Owner) —
// see cancelCentralPurchaseRequest for the exact gate.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const result = await mutate(request, async (tx, actor) => cancelCentralPurchaseRequest(tx, actor, id));
    return json({ request: result });
  });
}
