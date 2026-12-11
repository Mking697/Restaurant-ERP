import { eq } from "drizzle-orm";
import { centralPurchaseOrderLines } from "@/db/schema/central-purchase";
import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { HttpError } from "@/lib/server/permissions";
import { receiveCentralPo, parseGrnReceiveLines } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/orders/[id]/receive — Step 3 (Material
// Receive). Creates a PENDING-quality GRN; no stock posted until the
// separate quality-check call. v1: one receive per PO (no partial-delivery
// split — see the schema file's comment).
// Dec 2026 (Owner-requested purchase-flow spec): batch number is now
// mandatory per line (notes optional) — body.lines must list every PO
// line's rawMaterialId with its real batch number.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const result = await mutate(request, async (tx, actor) => {
      const poLines = await tx.select({ id: centralPurchaseOrderLines.id, rawMaterialId: centralPurchaseOrderLines.rawMaterialId }).from(centralPurchaseOrderLines).where(eq(centralPurchaseOrderLines.poId, id));
      if (!poLines.length) throw new HttpError(404, "Central purchase order not found or has no lines");
      const input = await body(request);
      const receiveLines = parseGrnReceiveLines(input.lines, poLines);
      if (typeof input.receiptId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.receiptId)) throw new HttpError(400, "receiptId must be a UUID v4");
      return receiveCentralPo(tx, actor, id, receiveLines, input.receiptId);
    });
    return json(result, 201);
  });
}
