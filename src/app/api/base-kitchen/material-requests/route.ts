import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { baseKitchenMaterialRequests } from "@/db/schema/base-kitchen";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertBaseKitchenAccess, assertCentralStoreAccess } from "@/lib/server/permissions";
import { proposeBaseKitchenMaterialRequest } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Owner's 8-point real-use-audit spec, point #2 (Nov 2026): "ydi base
// kitchen ko koi matareil chahiye jo wo central warehouse ko request daal
// kr le skta hai" — Base Kitchen's own raw-material shortfall request to
// the Central Warehouse. Visible to both Base Kitchen (who raised it) and
// Central/Owner (who approve it) — no branch scoping involved, this is
// entirely HQ-level.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    try { assertBaseKitchenAccess(actor); } catch { assertCentralStoreAccess(actor); }
    const rows = await db.select().from(baseKitchenMaterialRequests).orderBy(desc(baseKitchenMaterialRequests.createdAt)).limit(200);
    return json({ requests: rows });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => proposeBaseKitchenMaterialRequest(tx, actor, await body(request)));
    return json({ request: result }, 201);
  });
}
