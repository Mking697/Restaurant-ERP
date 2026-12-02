import { db } from "@/db/client";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { listPreparedBatches, reconcilePreparedBatches } from "@/lib/server/prepared-batches";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(await db.transaction(tx => listPreparedBatches(tx, actor, query)));
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => reconcilePreparedBatches(tx, actor, await body(request)));
    return json(result, 201);
  });
}
