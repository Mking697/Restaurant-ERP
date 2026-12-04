import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { wasteExpiredPreparedBatch } from "@/lib/server/prepared-batches";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// POST /api/prepared-batches/[id]/waste — Dec 2026 (Owner-requested). Writes
// off a genuinely expired prepared/Semi-FG lot (mandatory evidence, fails
// closed if the lot isn't actually expired or qty exceeds what's left on
// it). See wasteExpiredPreparedBatch's own comment for the full contract.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const batch = await mutate(request, async (tx, actor) => wasteExpiredPreparedBatch(tx, actor, id, await body(request)));
    return json({ batch });
  });
}
