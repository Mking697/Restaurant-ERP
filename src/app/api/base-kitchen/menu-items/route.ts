import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { baseKitchenMenuItems } from "@/db/schema/base-kitchen";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertBaseKitchenAccess } from "@/lib/server/permissions";
import { createBaseKitchenMenuItem } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). Base Kitchen's
// own Semi-FG catalog — deliberately separate from the branch-based
// menuItems table. See src/db/schema/base-kitchen.ts for the design note.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertBaseKitchenAccess(actor);
    const rows = await db.select().from(baseKitchenMenuItems).where(eq(baseKitchenMenuItems.isActive, true)).orderBy(baseKitchenMenuItems.name);
    return json({ items: rows });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const item = await mutate(request, async (tx, actor) => createBaseKitchenMenuItem(tx, actor, await body(request)));
    return json({ item }, 201);
  });
}
