import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertModule } from "@/lib/server/permissions";
import { approveStockCount, parseApproveCountInput } from "@/lib/server/stock-count";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "INVENTORY");
      const { id } = await params;
      // Optional body: an approve with no body (or an empty object) is the
      // common case, same as before this field existed — varianceReason is
      // never required. See parseApproveCountInput/approveStockCount.
      const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
      const input = contentType.startsWith("application/json") ? await body(request) : {};
      const varianceReasons = parseApproveCountInput(input);
      return approveStockCount(tx, actor, id, varianceReasons);
    });
    return json({ stockCount: result });
  });
}
