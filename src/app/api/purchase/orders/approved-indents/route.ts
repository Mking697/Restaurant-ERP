import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { indents, indentLines } from "@/db/schema/purchase";
import { rawMaterials, menuItems } from "@/db/schema/menu";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, branchScope } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Read-only purchasing choices: PURCHASE_ORDER does not grant draft reads or
// indent approval. POST revalidates status and exact quantities under mutate().
//
// Dec 2026 (Requisition -> Indent merge): now returns BOTH RAW lines (for
// the raw stock-transfer dispatch dialog) and PREPARED lines (for the new
// Base Kitchen prepared-dispatch form) — each line carries its own
// lineType so either caller can filter to the kind it actually dispatches.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const scope = branchScope(actor, new URL(request.url).searchParams.get("branchId"));
    const rows = await db.select({ id: indents.id, branchId: indents.branchId, indentNumber: indents.indentNumber })
      .from(indents)
      .where(and(eq(indents.status, "APPROVED"), scope ? eq(indents.branchId, scope) : undefined))
      .orderBy(desc(indents.createdAt)).limit(200);
    if (!rows.length) return json({ indents: [] });
    const lineRows = await db.select({ id: indentLines.id, indentId: indentLines.indentId, lineType: indentLines.lineType, rawMaterialId: indentLines.rawMaterialId, menuItemId: indentLines.menuItemId, qty: indentLines.qty, rawName: rawMaterials.name, rawUnit: rawMaterials.unit, menuName: menuItems.name, menuUnit: menuItems.outputUnit })
      .from(indentLines)
      .leftJoin(rawMaterials, eq(rawMaterials.id, indentLines.rawMaterialId))
      .leftJoin(menuItems, eq(menuItems.id, indentLines.menuItemId))
      .where(inArray(indentLines.indentId, rows.map((r) => r.id)));
    const lines = lineRows.map(({ indentId: _indentId, rawName, rawUnit, menuName, menuUnit, ...line }) => ({
      ...line,
      name: line.lineType === "PREPARED" ? (menuName ?? line.menuItemId ?? "") : (rawName ?? line.rawMaterialId ?? ""),
      unit: line.lineType === "PREPARED" ? (menuUnit ?? "") : (rawUnit ?? ""),
    }));
    return json({ indents: rows.map((row) => ({ ...row, lines: lineRows.filter((line) => line.indentId === row.id).map((l) => lines.find((x) => x.id === l.id)!) })) });
  });
}
