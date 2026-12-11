import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { HttpError } from "@/lib/server/permissions";
import { receiveCentralPosBatch, parseGrnReceiveLines, type GrnReceiveLineInput } from "@/lib/server/central-purchase";
import { eq } from "drizzle-orm";
import { centralPurchaseOrderLines } from "@/db/schema/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/central-purchase/orders/receive-batch — Dec 2026 (Owner-requested
// purchase-flow spec: "Option to select multiple POs" at GRN time, since a
// vendor's one delivery trip can cover several orders). Body: { pos: [{
// poId, lines: [...same shape as the single-PO receive endpoint...] }] }.
// Each PO still gets its own real GRN underneath (see receiveCentralPosBatch's
// own comment) — this is purely a one-click, one-screen convenience over the
// existing single-PO receive.
export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      const input = await body(request);
      if (!Array.isArray(input.pos) || !input.pos.length) throw new HttpError(400, "pos must be a non-empty array");
      const items: { poId: string; receiptId?: string; receiveLines: Map<string, GrnReceiveLineInput> }[] = [];
      for (const [i, entry] of input.pos.entries()) {
        if (!entry || typeof entry !== "object") throw new HttpError(400, `Invalid pos entry ${i + 1}`);
        const { poId, lines, receiptId } = entry as Record<string, unknown>;
        if (typeof receiptId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receiptId)) throw new HttpError(400, "receiptId must be a UUID v4");
        if (typeof poId !== "string" || !poId) throw new HttpError(400, `pos entry ${i + 1} needs a poId`);
        const poLines = await tx.select({ id: centralPurchaseOrderLines.id, rawMaterialId: centralPurchaseOrderLines.rawMaterialId }).from(centralPurchaseOrderLines).where(eq(centralPurchaseOrderLines.poId, poId));
        if (!poLines.length) throw new HttpError(404, `Central purchase order ${poId} not found or has no lines`);
        items.push({ poId, receiptId: receiptId as string | undefined, receiveLines: parseGrnReceiveLines(lines, poLines) });
      }
      return receiveCentralPosBatch(tx, actor, items);
    });
    return json(result, 201);
  });
}
