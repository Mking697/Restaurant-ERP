import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { previewBaseKitchenProduction } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(await db.transaction(tx => previewBaseKitchenProduction(tx, actor, query)));
  });
}
