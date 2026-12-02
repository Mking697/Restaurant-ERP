import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { markCentralThreeWayPaid } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/orders/[id]/three-way/paid — ACCOUNTS_EXPENSES.
// Dec 2026 (real-use audit fix): now requires paymentMethod so the real
// cash-out journal entry can post (see markCentralThreeWayPaid's comment).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const input = await body(request);
    const result = await mutate(request, async (tx, actor) => markCentralThreeWayPaid(tx, actor, id, input));
    return json(result);
  });
}
