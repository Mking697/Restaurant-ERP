import { mutate } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { fulfillBaseKitchenMaterialRequest } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). Central
// Warehouse fulfils its own already-APPROVED request to Base Kitchen —
// one atomic CENTRAL debit / BASE_KITCHEN credit (see
// src/lib/server/base-kitchen.ts's fulfillBaseKitchenMaterialRequest for
// why this skips the branch-shaped two-step dispatch/receive flow).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => {
      const input = await body(request);
      const fromWarehouseId = string(input.fromWarehouseId, "fromWarehouseId");
      return fulfillBaseKitchenMaterialRequest(tx, actor, id, fromWarehouseId);
    });
    return json({ request: result });
  });
}
