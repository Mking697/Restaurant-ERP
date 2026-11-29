import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { indents, indentLines } from "@/db/schema/purchase";
import { branches } from "@/db/schema/platform";
import { rawMaterials } from "@/db/schema/menu";
import { stockTransfers } from "@/db/schema/warehouses";
import { users } from "@/db/schema/auth";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { allowedFields, INDENT_STATUSES, parseIndentLines, parseStatusFilter } from "@/lib/server/purchase";
import { ensureBranch, ensureRawMaterial } from "../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/purchase/indents?branchId=&status= — branch-scoped list for the
// Indents tab. Line count is a cheap aggregate, not a full line dump (the UI
// only needs a count per the mock-data shape it previously rendered).
//
// Nov 2026 (real-use audit, GAP: "approved Indent is a dead end"): once an
// indent is APPROVED, the branch Purchase page previously showed nothing
// else until the status silently flipped to FULFILLED — no visibility into
// how much of each raw material has actually arrived via Central Warehouse
// stock-transfer in between. `lines` now carries, for every APPROVED or
// FULFILLED indent only (DRAFT/PENDING/REJECTED have nothing to show and
// skip the extra query), each line's requested qty alongside the REAL
// qtyDispatched/qtyReceived summed from linked stock_transfers — the exact
// same derivation assertIndentLineFulfillable/maybeCloseFulfilledIndent use,
// never a second source of truth.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_INDENT");
    const query = new URL(request.url).searchParams;
    const scope = branchScope(actor, query.get("branchId"));
    const status = parseStatusFilter(query.get("status"), INDENT_STATUSES);

    const rows = await db
      .select({
        id: indents.id,
        branchId: indents.branchId,
        branch: branches.name,
        raisedById: indents.raisedById,
        raisedBy: users.name,
        status: indents.status,
        spikePercent: indents.spikePercent,
        dailyAvgQtyJson: indents.dailyAvgQtyJson,
        approvedById: indents.approvedById,
        createdAt: indents.createdAt,
      })
      .from(indents)
      .innerJoin(branches, eq(branches.id, indents.branchId))
      .innerJoin(users, eq(users.id, indents.raisedById))
      .where(and(scope ? eq(indents.branchId, scope) : undefined, status ? eq(indents.status, status) : undefined))
      .orderBy(desc(indents.createdAt))
      .limit(200);

    if (!rows.length) return json({ indents: [] });
    const lineCounts = await db
      .select({ indentId: indentLines.indentId, count: sql<number>`count(*)::int` })
      .from(indentLines)
      .where(inArray(indentLines.indentId, rows.map((r) => r.id)))
      .groupBy(indentLines.indentId);
    const countMap = new Map(lineCounts.map((l) => [l.indentId, l.count]));

    const fulfillmentIndentIds = rows.filter((r) => r.status === "APPROVED" || r.status === "FULFILLED").map((r) => r.id);
    const fulfillmentByIndentId = new Map<string, { rawMaterialId: string; name: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyReceived: string }[]>();
    if (fulfillmentIndentIds.length) {
      const lineRows = await db
        .select({ indentId: indentLines.indentId, lineId: indentLines.id, rawMaterialId: indentLines.rawMaterialId, qty: indentLines.qty, name: rawMaterials.name, unit: rawMaterials.unit })
        .from(indentLines)
        .innerJoin(rawMaterials, eq(rawMaterials.id, indentLines.rawMaterialId))
        .where(inArray(indentLines.indentId, fulfillmentIndentIds));
      const transferSums = lineRows.length
        ? await db
            .select({ indentLineId: stockTransfers.indentLineId, dispatched: sql<string>`coalesce(sum(${stockTransfers.qtyDispatched}), 0)`, received: sql<string>`coalesce(sum(${stockTransfers.qtyReceived}), 0)` })
            .from(stockTransfers)
            .where(inArray(stockTransfers.indentLineId, lineRows.map((l) => l.lineId)))
            .groupBy(stockTransfers.indentLineId)
        : [];
      const sumsByLineId = new Map(transferSums.map((t) => [t.indentLineId, t]));
      for (const line of lineRows) {
        const sums = sumsByLineId.get(line.lineId);
        const entry = { rawMaterialId: line.rawMaterialId, name: line.name, unit: line.unit, qtyRequested: line.qty, qtyDispatched: sums?.dispatched ?? "0", qtyReceived: sums?.received ?? "0" };
        const existing = fulfillmentByIndentId.get(line.indentId) ?? [];
        existing.push(entry);
        fulfillmentByIndentId.set(line.indentId, existing);
      }
    }
    return json({ indents: rows.map((r) => ({ ...r, lineCount: countMap.get(r.id) ?? 0, lines: fulfillmentByIndentId.get(r.id) ?? null })) });
  });
}

// POST /api/purchase/indents — create a DRAFT indent with 1-50 lines.
export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_INDENT");
      const input = await body(request);
      allowedFields(input, ["branchId", "lines"]);
      const branchId = branchScope(actor, string(input.branchId, "branchId"));
      if (!branchId) throw new HttpError(400, "Select a branch");
      await ensureBranch(tx, branchId);
      const lines = parseIndentLines(input.lines);
      for (const line of lines) await ensureRawMaterial(tx, line.rawMaterialId);

      const id = randomUUID();
      await tx.insert(indents).values({ id, branchId, raisedById: actor.id, status: "DRAFT" });
      await tx.insert(indentLines).values(lines.map((l) => ({ id: randomUUID(), indentId: id, rawMaterialId: l.rawMaterialId, qty: l.qty })));
      const [row] = await tx.select().from(indents).where(eq(indents.id, id));
      return { indent: row, lines };
    });
    return json(result, 201);
  });
}
