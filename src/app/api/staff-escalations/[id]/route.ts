import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { markResolved } from "@/lib/server/staff-escalations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/staff-escalations/[id] — Owner-only, marks an OPEN escalation
// RESOLVED (assertOwner inside markResolved). No other field is editable;
// this is a one-way close action, not a general edit endpoint.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const row = await mutate(request, async (tx, actor) => markResolved(tx, actor, id));
    return json({ escalation: row });
  });
}
