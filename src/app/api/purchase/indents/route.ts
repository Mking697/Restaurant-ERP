import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { indents, indentLines } from "@/db/schema/purchase";
import { branches } from "@/db/schema/platform";
import { rawMaterials, menuItems } from "@/db/schema/menu";
import { nextDisplayNumber } from "@/lib/server/display-sequences";
import { stockTransfers } from "@/db/schema/warehouses";
import { semiFgTransfers } from "@/db/schema/semi-fg-transfers";
import { users } from "@/db/schema/auth";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, branchScope, HttpError } from "@/lib/server/permissions";
import { allowedFields, INDENT_STATUSES, parseIndentLines, parseStatusFilter } from "@/lib/server/purchase";
import { ensureBranch, ensureRawMaterial, ensureSemiFgMenuItem } from "../_shared";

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
        indentNumber: indents.indentNumber,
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
    const fulfillmentByIndentId = new Map<string, { lineType: "RAW" | "PREPARED"; rawMaterialId: string | null; menuItemId: string | null; name: string; unit: string; qtyRequested: string; qtyDispatched: string; qtyReceived: string; qtyInTransit: string; qtyShort: string }[]>();
    if (fulfillmentIndentIds.length) {
      const lineRows = await db
        .select({ indentId: indentLines.indentId, lineId: indentLines.id, lineType: indentLines.lineType, rawMaterialId: indentLines.rawMaterialId, menuItemId: indentLines.menuItemId, qty: indentLines.qty, rawName: rawMaterials.name, rawUnit: rawMaterials.unit, menuName: menuItems.name, menuUnit: menuItems.outputUnit })
        .from(indentLines)
        .leftJoin(rawMaterials, eq(rawMaterials.id, indentLines.rawMaterialId))
        .leftJoin(menuItems, eq(menuItems.id, indentLines.menuItemId))
        .where(inArray(indentLines.indentId, fulfillmentIndentIds));
      const rawLineIds = lineRows.filter((l) => l.lineType === "RAW").map((l) => l.lineId);
      const preparedLineIds = lineRows.filter((l) => l.lineType === "PREPARED").map((l) => l.lineId);
      // Dec 2026 (Owner cross-check request): "kitna aaya" alone is
      // ambiguous between "still physically in transit" (DISPATCHED, no
      // receive yet) and "already received short" (RECEIVED, but less
      // than was dispatched — a real, permanent, counted deficit). These
      // are NOT the same thing to a branch doing a cross-check, so split
      // them explicitly instead of collapsing both into one
      // dispatched-minus-received number as before.
      const transferSums = rawLineIds.length
        ? await db
            .select({
              indentLineId: stockTransfers.indentLineId,
              dispatched: sql<string>`coalesce(sum(${stockTransfers.qtyDispatched}), 0)`,
              received: sql<string>`coalesce(sum(${stockTransfers.qtyReceived}), 0)`,
              inTransit: sql<string>`coalesce(sum(case when ${stockTransfers.status} = 'DISPATCHED' then ${stockTransfers.qtyDispatched} else 0 end), 0)`,
              short: sql<string>`coalesce(sum(case when ${stockTransfers.status} = 'RECEIVED' then (${stockTransfers.qtyDispatched} - ${stockTransfers.qtyReceived}) else 0 end), 0)`,
            })
            .from(stockTransfers)
            .where(inArray(stockTransfers.indentLineId, rawLineIds))
            .groupBy(stockTransfers.indentLineId)
        : [];
      const semiFgSums = preparedLineIds.length
        ? await db
            .select({
              indentLineId: semiFgTransfers.indentLineId,
              dispatched: sql<string>`coalesce(sum(${semiFgTransfers.qtyDispatched}), 0)`,
              received: sql<string>`coalesce(sum(${semiFgTransfers.qtyReceived}), 0)`,
              inTransit: sql<string>`coalesce(sum(case when ${semiFgTransfers.status} = 'DISPATCHED' then ${semiFgTransfers.qtyDispatched} else 0 end), 0)`,
              short: sql<string>`coalesce(sum(case when ${semiFgTransfers.status} = 'RECEIVED' then (${semiFgTransfers.qtyDispatched} - ${semiFgTransfers.qtyReceived}) else 0 end), 0)`,
            })
            .from(semiFgTransfers)
            .where(inArray(semiFgTransfers.indentLineId, preparedLineIds))
            .groupBy(semiFgTransfers.indentLineId)
        : [];
      const sumsByLineId = new Map([...transferSums, ...semiFgSums].map((t) => [t.indentLineId, t]));

      // Dec 2026 (Owner request): a per-line QTY total alone doesn't show
      // WHO dispatched/received and WHEN — surface the actual individual
      // stock-transfer/semi-fg-transfer EVENTS per indent so the branch can
      // see the real history ("kya kya hua"), not just an aggregate number.
      const dispatcher = alias(users, "dispatcher");
      const receiver = alias(users, "receiver");
      const rawEvents = rawLineIds.length
        ? await db
            .select({ indentLineId: stockTransfers.indentLineId, id: stockTransfers.id, status: stockTransfers.status, qtyDispatched: stockTransfers.qtyDispatched, qtyReceived: stockTransfers.qtyReceived, dispatchedAt: stockTransfers.dispatchedAt, receivedAt: stockTransfers.receivedAt, dispatchedBy: dispatcher.name, receivedBy: receiver.name })
            .from(stockTransfers)
            .innerJoin(dispatcher, eq(dispatcher.id, stockTransfers.dispatchedById))
            .leftJoin(receiver, eq(receiver.id, stockTransfers.receivedById))
            .where(inArray(stockTransfers.indentLineId, rawLineIds))
            .orderBy(desc(stockTransfers.dispatchedAt))
        : [];
      const preparedEvents = preparedLineIds.length
        ? await db
            .select({ indentLineId: semiFgTransfers.indentLineId, id: semiFgTransfers.id, status: semiFgTransfers.status, qtyDispatched: semiFgTransfers.qtyDispatched, qtyReceived: semiFgTransfers.qtyReceived, dispatchedAt: semiFgTransfers.dispatchedAt, receivedAt: semiFgTransfers.receivedAt, dispatchedBy: dispatcher.name, receivedBy: receiver.name })
            .from(semiFgTransfers)
            .innerJoin(dispatcher, eq(dispatcher.id, semiFgTransfers.dispatchedById))
            .leftJoin(receiver, eq(receiver.id, semiFgTransfers.receivedById))
            .where(inArray(semiFgTransfers.indentLineId, preparedLineIds))
            .orderBy(desc(semiFgTransfers.dispatchedAt))
        : [];
      const eventsByLineId = new Map<string, typeof rawEvents>();
      for (const e of [...rawEvents, ...preparedEvents]) {
        if (!e.indentLineId) continue;
        const existing = eventsByLineId.get(e.indentLineId) ?? [];
        existing.push(e);
        eventsByLineId.set(e.indentLineId, existing);
      }

      for (const line of lineRows) {
        const sums = sumsByLineId.get(line.lineId);
        const events = (eventsByLineId.get(line.lineId) ?? []).map((e) => ({ id: e.id, status: e.status, qtyDispatched: e.qtyDispatched, qtyReceived: e.qtyReceived, dispatchedAt: e.dispatchedAt, receivedAt: e.receivedAt, dispatchedBy: e.dispatchedBy, receivedBy: e.receivedBy }));
        const entry = { lineType: line.lineType, rawMaterialId: line.rawMaterialId, menuItemId: line.menuItemId, name: line.lineType === "PREPARED" ? (line.menuName ?? line.menuItemId ?? "") : (line.rawName ?? line.rawMaterialId ?? ""), unit: line.lineType === "PREPARED" ? (line.menuUnit ?? "") : (line.rawUnit ?? ""), qtyRequested: line.qty, qtyDispatched: sums?.dispatched ?? "0", qtyReceived: sums?.received ?? "0", qtyInTransit: sums?.inTransit ?? "0", qtyShort: sums?.short ?? "0", events };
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
      for (const line of lines) {
        if (line.lineType === "PREPARED") await ensureSemiFgMenuItem(tx, branchId, line.menuItemId!);
        else await ensureRawMaterial(tx, line.rawMaterialId!);
      }

      const id = randomUUID();
      const indentNumber = await nextDisplayNumber(tx, branchId, "INDENT");
      await tx.insert(indents).values({ id, branchId, indentNumber, raisedById: actor.id, status: "DRAFT" });
      await tx.insert(indentLines).values(lines.map((l) => ({ id: randomUUID(), indentId: id, lineType: l.lineType, rawMaterialId: l.rawMaterialId, menuItemId: l.menuItemId, qty: l.qty })));
      const [row] = await tx.select().from(indents).where(eq(indents.id, id));
      return { indent: row, lines };
    });
    return json(result, 201);
  });
}
