import { mutate } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { HttpError } from "@/lib/server/permissions";
import { decideBaseKitchenMaterialRequest } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). Approve/reject
// is Central Warehouse's own authority (assertCentralStoreAccess, inside
// decideBaseKitchenMaterialRequest), mirroring the ad-hoc-dispatch
// separation-of-duty pattern in reverse: the WAREHOUSE side (Central) here
// decides the REQUESTING side's (Base Kitchen) ask.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => {
      const input = await body(request);
      const decision = string(input.decision, "decision");
      if (decision !== "APPROVE" && decision !== "REJECT") throw new HttpError(400, "decision must be APPROVE or REJECT");
      const decisionNote = input.decisionNote === undefined ? "" : string(input.decisionNote, "decisionNote", 400);
      return decideBaseKitchenMaterialRequest(tx, actor, id, decision, decisionNote);
    });
    return json({ request: result });
  });
}
