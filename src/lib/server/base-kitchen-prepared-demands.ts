import { and, desc, eq, inArray } from "drizzle-orm";
import { indents, indentLines } from "../../db/schema/purchase";
import { branches } from "../../db/schema/platform";
import { menuItems } from "../../db/schema/menu";
import { semiFgTransfers } from "../../db/schema/semi-fg-transfers";
import type { Executor } from "./auth";
import { assertBaseKitchenAccess, type Identity } from "./permissions";
import { decimal, quantity } from "./production-quantity";

type Demand = { indentId: string; indentLineId: string; branchId: string; branchName: string; menuItemId: string | null; name: string; unit: string; qty: string };
type Dispatch = { indentLineId: string | null; qtyDispatched: string; qtyReceived: string | null; status: string };
export function summarizePreparedDemands(lines: Demand[], transfers: Dispatch[]) {
  return lines.map(({ qty, ...line }) => {
    const linked = transfers.filter(row => row.indentLineId === line.indentLineId);
    const issued = linked.reduce((sum, row) => sum + quantity(row.qtyDispatched, true), 0n);
    const received = linked.reduce((sum, row) => sum + quantity(row.qtyReceived ?? "0", true), 0n);
    const short = linked.filter(row => row.status === "RECEIVED").reduce((sum, row) => sum + quantity(row.qtyDispatched, true) - quantity(row.qtyReceived ?? "0", true), 0n);
    const requested = quantity(qty, true);
    return { ...line, qtyRequested: decimal(requested), qtyDispatched: decimal(issued), qtyReceived: decimal(received), qtyRemaining: decimal(requested > issued ? requested - issued : 0n), qtyShort: decimal(short) };
  });
}
export async function listBaseKitchenPreparedDemands(tx: Executor, actor: Identity) {
  assertBaseKitchenAccess(actor);
  // Current approved PREPARED work must not disappear behind newer RAW-only
  // parent indents. Historical/closed indents are excluded in the join query.
  const lines = await tx.select({ indentId: indents.id, indentLineId: indentLines.id, branchId: indents.branchId, branchName: branches.name, menuItemId: indentLines.menuItemId, name: menuItems.name, unit: menuItems.outputUnit, qty: indentLines.qty })
    .from(indentLines).innerJoin(indents, eq(indents.id, indentLines.indentId)).innerJoin(branches, eq(branches.id, indents.branchId)).innerJoin(menuItems, eq(menuItems.id, indentLines.menuItemId))
    .where(and(eq(indents.status, "APPROVED"), eq(indentLines.lineType, "PREPARED"))).orderBy(desc(indents.createdAt));
  if (!lines.length) return [];
  const transfers = await tx.select({ indentLineId: semiFgTransfers.indentLineId, qtyDispatched: semiFgTransfers.qtyDispatched, qtyReceived: semiFgTransfers.qtyReceived, status: semiFgTransfers.status }).from(semiFgTransfers).where(inArray(semiFgTransfers.indentLineId, lines.map(row => row.indentLineId)));
  return summarizePreparedDemands(lines, transfers);
}
