import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { resubmitCentralVendorInvoice } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/orders/[id]/invoice/resubmit — Dec 2026
// (Owner-requested gap fix): the real recovery path out of a
// THREE_WAY_LOCKED purchase order. Corrects the recorded invoice amount/
// tax adjustment and re-runs the exact same 3-way comparison used at
// invoice-creation time. ACCOUNTS_EXPENSES gate — same role that can
// approve/pay — see resubmitCentralVendorInvoice for the exact rules.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const input = await body(request);
    const result = await mutate(request, async (tx, actor) => resubmitCentralVendorInvoice(tx, actor, id, input));
    return json(result);
  });
}
