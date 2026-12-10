import { api, json } from "@/lib/server/http";
import { mutate } from "@/lib/server/auth";
import { approveCentralPurchaseOrder } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/orders/[id]/approve — Dec 2026 (Owner-requested
// restructure: the value-threshold gate moved from Indent-submission to
// PO-creation time, since real rate only exists once a vendor is chosen).
// Owner-only sign-off for a PO the gate held at PENDING_OWNER_APPROVAL.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => approveCentralPurchaseOrder(tx, actor, id));
    return json(result);
  });
}
