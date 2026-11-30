import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { baseKitchenMenuItems, baseKitchenSemiFgProductions, warehouseSemiFgStock } from "@/db/schema/base-kitchen";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertBaseKitchenAccess } from "@/lib/server/permissions";
import { getBaseKitchenWarehouse, produceBaseKitchenSemiFg } from "@/lib/server/base-kitchen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). Base Kitchen's
// own production — consumes ITS OWN raw stock, credits ITS OWN flat
// Semi-FG balance. See src/lib/server/base-kitchen.ts.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertBaseKitchenAccess(actor);
    const warehouse = await getBaseKitchenWarehouse(db);
    const stock = await db.select({ baseKitchenMenuItemId: warehouseSemiFgStock.baseKitchenMenuItemId, name: baseKitchenMenuItems.name, unit: baseKitchenMenuItems.outputUnit, qtyOnHand: warehouseSemiFgStock.qtyOnHand })
      .from(warehouseSemiFgStock).innerJoin(baseKitchenMenuItems, eq(baseKitchenMenuItems.id, warehouseSemiFgStock.baseKitchenMenuItemId))
      .where(eq(warehouseSemiFgStock.warehouseId, warehouse.id));
    const productions = await db.select().from(baseKitchenSemiFgProductions).where(eq(baseKitchenSemiFgProductions.warehouseId, warehouse.id)).orderBy(desc(baseKitchenSemiFgProductions.createdAt)).limit(100);
    return json({ stock, productions });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => produceBaseKitchenSemiFg(tx, actor.id, actor, await body(request)));
    return json(result, result.replayed ? 200 : 201);
  });
}
