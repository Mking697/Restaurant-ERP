import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { listBaseKitchenPreparedDemands } from "@/lib/server/base-kitchen-prepared-demands";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    return json({ demands: await listBaseKitchenPreparedDemands(db, actor) });
  });
}
