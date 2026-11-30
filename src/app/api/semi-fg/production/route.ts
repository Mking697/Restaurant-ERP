import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { menuItems } from "@/db/schema/menu";
import { semiFgProductions, semiFgStock } from "@/db/schema/production";
import { actualCuttingProductions } from "@/db/schema/cutting-production";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { produceSemiFg } from "@/lib/server/production";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "MENU_BOM");
    const branchId = branchScope(actor, new URL(request.url).searchParams.get("branchId"));
    if (!branchId) throw new HttpError(400, "Select a branch");
    const stock = await db.select({ menuItemId: menuItems.id, name: menuItems.name, unit: menuItems.outputUnit, qtyOnHand: sql<string>`coalesce(${semiFgStock.qtyOnHand}, 0)::numeric(12,3)::text` })
      .from(menuItems).leftJoin(semiFgStock, and(eq(semiFgStock.branchId, menuItems.branchId), eq(semiFgStock.menuItemId, menuItems.id)))
      .where(and(eq(menuItems.branchId, branchId), eq(menuItems.isSemiFg, true))).orderBy(asc(menuItems.name), asc(menuItems.id));
    const productions = await db.select().from(semiFgProductions).where(eq(semiFgProductions.branchId, branchId)).orderBy(desc(semiFgProductions.createdAt), desc(semiFgProductions.id)).limit(100);
    // GAP-009: Actual Cutting records are a separate audit trail, always
    // returned alongside the existing Fixed-BOM productions above — both
    // modes' history is visible in one place.
    const cuttingProductions = await db.select().from(actualCuttingProductions).where(eq(actualCuttingProductions.branchId, branchId)).orderBy(desc(actualCuttingProductions.producedAt), desc(actualCuttingProductions.id)).limit(100);
    return json({ stock, productions, cuttingProductions });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    // Owner's 8-point real-use-audit spec, point #2 (Nov 2026): produceSemiFg
    // now unconditionally rejects every branch call (403) — this route is
    // kept only so an old client gets that clear, specific error instead of
    // a generic 404; it never reaches json() below.
    await mutate(request, async (tx, actor) => {
      assertModule(actor, "MENU_BOM");
      const input = await body(request);
      if (input.branchId !== undefined && (typeof input.branchId !== "string" || !input.branchId)) throw new HttpError(400, "Invalid branchId");
      const branchId = branchScope(actor, input.branchId as string | undefined);
      if (!branchId) throw new HttpError(400, "Select a branch");
      await produceSemiFg(tx, actor.id, branchId, input);
    });
    return json({}, 201);
  });
}
