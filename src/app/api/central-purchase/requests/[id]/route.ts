import { mutate } from "@/lib/server/auth";
import { ensureRawMaterial } from "../../../purchase/_shared";
import { api, body, json } from "@/lib/server/http";
import { allowedFields } from "@/lib/server/purchase";
import { parseCentralLines, updateCentralPurchaseRequest } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/central-purchase/requests/[id] — Dec 2026 (Owner-requested gap
// fix: "no way to edit a PO/Indent once created, even before any bill/GRN
// exists — only cancel+recreate"). Edits an Indent's own lines in place
// instead of forcing a cancel + fresh submit; see
// updateCentralPurchaseRequest for the exact PENDING_APPROVAL/APPROVED
// gate. Value approval applies only at PO creation.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const result = await mutate(request, async (tx, actor) => {
      const input = await body(request);
      allowedFields(input, ["lines"]);
      const lines = parseCentralLines(input.lines, { requireRate: false });
      for (const line of lines) await ensureRawMaterial(tx, line.rawMaterialId);
      return updateCentralPurchaseRequest(tx, actor, id, lines);
    });
    return json({ request: result });
  });
}
