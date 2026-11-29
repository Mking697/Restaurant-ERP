import { mutate } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { HttpError } from "@/lib/server/permissions";
import { fields } from "@/lib/server/batch-policy";
import { recordCentralGrnQuality } from "@/lib/server/central-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Nov 2026 real-use bugfix: this file previously ALSO contained a GET list
// handler intended for the base /api/central-purchase/grns path — but a
// nested [id]/quality/route.ts only ever matches /api/central-purchase/grns/<id>/quality,
// never the base path, so that GET was never actually reachable here and
// every real request to the base list endpoint got a framework 404. Moved
// to the correct src/app/api/central-purchase/grns/route.ts.
//
// POST /api/central-purchase/grns/[id]/quality — once-only PASS/FAIL/PARTIAL
// decision. PASS/PARTIAL credits the accepted qty into Central warehouse
// stock + a real stock-batches lot; FAIL/PARTIAL lines just record
// qtyFailed (no automatic vendor-refund claim in v1 — see schema comment).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const result = await mutate(request, async (tx, actor) => {
      const input = await body(request);
      fields(input, ["result", "note", "failedLines"]);
      const result = string(input.result, "result");
      if (!["PASS", "FAIL", "PARTIAL"].includes(result)) throw new HttpError(400, "Invalid result");
      const note = input.note === undefined || input.note === null ? "" : String(input.note).slice(0, 500);
      const failedLines = Array.isArray(input.failedLines)
        ? input.failedLines.map((l: unknown, i: number) => {
            if (!l || typeof l !== "object") throw new HttpError(400, `Invalid failed line ${i + 1}`);
            const line = l as Record<string, unknown>;
            return { lineId: string(line.lineId, `failed line ${i + 1} lineId`), qtyFailed: string(line.qtyFailed, `failed line ${i + 1} qtyFailed`) };
          })
        : [];
      return recordCentralGrnQuality(tx, actor, id, result as "PASS" | "FAIL" | "PARTIAL", note, failedLines);
    });
    return json(result);
  });
}
