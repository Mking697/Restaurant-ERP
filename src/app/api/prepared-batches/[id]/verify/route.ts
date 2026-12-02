import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { verifyPreparedBatch } from "@/lib/server/prepared-batches";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const batch = await mutate(request, async (tx, actor) => verifyPreparedBatch(tx, actor, id, await body(request)));
    return json({ batch });
  });
}
