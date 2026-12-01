import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { requestPosOrderBilling } from "@/lib/server/pos-lifecycle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (Owner-requested Waiter workflow): a Waiter or Cashier raises a
// non-financial "this table wants the bill" flag for the Cashier to see on
// the POS Tables & Service tab. No body — purely a flip-to-true signal.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => requestPosOrderBilling(tx, actor, id));
    return json(result);
  });
}
