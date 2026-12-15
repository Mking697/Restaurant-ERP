import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { createEscalation, listEscalations, type EscalationStatus } from "@/lib/server/staff-escalations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUSES: EscalationStatus[] = ["OPEN", "ACKNOWLEDGED", "RESOLVED"];

// GET /api/staff-escalations — Owner-only listing (assertOwner inside
// listEscalations). Optional ?status= filter.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status");
    const status = statusParam && (VALID_STATUSES as string[]).includes(statusParam) ? (statusParam as EscalationStatus) : undefined;
    const rows = await listEscalations(actor, status);
    const result = json({ rows });
    result.headers.set("Cache-Control", "no-store");
    return result;
  });
}

// POST /api/staff-escalations — any authenticated staff member (no module
// gate: anyone who can see a POS/Cash Drop hard-block error must be able to
// send it to the Owner). Captures the exact blocking error text staff saw.
export async function POST(request: Request) {
  return api(async () =>
    mutate(request, async (tx, actor) => {
      const input = await body(request);
      const screen = string(input.screen, "screen", 40);
      const errorMessage = string(input.errorMessage, "errorMessage", 1000);
      const contextNote = typeof input.contextNote === "string" && input.contextNote.trim() ? input.contextNote.trim().slice(0, 500) : null;
      const row = await createEscalation(tx, actor, { screen, errorMessage, contextNote, branchId: actor.branchId });
      return json({ escalation: row }, 201);
    })
  );
}
