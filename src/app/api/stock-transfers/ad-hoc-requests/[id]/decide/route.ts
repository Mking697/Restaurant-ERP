import { eq } from "drizzle-orm";
import { adHocDispatchRequests } from "@/db/schema/warehouses";
import { mutate } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, HttpError } from "@/lib/server/permissions";
import { decideAdHocDispatchRequest } from "@/lib/server/ad-hoc-dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Nov 2026 (real-use audit). Approve/reject an ad-hoc dispatch proposal.
// Deliberately NOT using branchScope's usual Owner/CENTRAL_STORE_MGR-both
// bypass here: the whole point of this gate is separation of duty from
// whoever on the WAREHOUSE side proposed the dispatch (typically
// CENTRAL_STORE_MGR) — only the destination branch's own scoped actor, or
// the Owner, may decide it. A Central Store Manager approving their own
// proposal would defeat the control entirely.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "WAREHOUSE_TRANSFER");
      const [row] = await tx.select({ branchId: adHocDispatchRequests.branchId }).from(adHocDispatchRequests).where(eq(adHocDispatchRequests.id, id)).limit(1);
      if (!row) throw new HttpError(404, "Ad-hoc dispatch request not found");
      if (actor.role !== "SUPER_ADMIN" && actor.branchId !== row.branchId) throw new HttpError(403, "Only the destination branch's own Branch Manager or the Owner can decide this request");
      const input = await body(request);
      const decision = string(input.decision, "decision");
      if (decision !== "APPROVE" && decision !== "REJECT") throw new HttpError(400, "decision must be APPROVE or REJECT");
      const note = input.note === undefined ? "" : string(input.note, "note").slice(0, 400);
      return decideAdHocDispatchRequest(tx, id, actor.id, decision === "APPROVE", note);
    });
    return json({ request: result });
  });
}
