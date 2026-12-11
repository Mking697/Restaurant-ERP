import { mutate, locked, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { HttpError } from "@/lib/server/permissions";
import { listPosTableStatus, actPosTable } from "@/lib/server/pos-tables";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Explicit branch configuration and persisted clean acknowledgment.
export async function POST(request: Request) {
  return api(async () => {
    const branchId = new URL(request.url).searchParams.get("branchId");
    if (!branchId) throw new HttpError(400, "branchId is required");
    const input = await body(request);
    return json(await mutate(request, (tx, actor) => actPosTable(tx, actor, branchId, input)));
  });
}

export async function GET(request: Request) {
  return api(async () => {
    const branchId = new URL(request.url).searchParams.get("branchId");
    if (!branchId) throw new HttpError(400, "branchId is required");
    const result = await locked(async tx => listPosTableStatus(tx, await requireIdentity(request, tx), branchId));
    return json(result);
  });
}
