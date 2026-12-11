import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { posDiningTables, posTableActions, posOrders, posOrderAttempts } from "../../db/schema/pos";
import { branches } from "../../db/schema/platform";
import type { Executor } from "./auth";
import { assertAnyModule, assertModule, branchScope, HttpError, type Identity } from "./permissions";
import { assertAllowedFields, idempotencyKey, sameReplayPayload, tableNumber } from "./pos-order-policy";

function canConfigure(actor: Identity) {
  return actor.role === "SUPER_ADMIN" || (actor.role === "BRANCH_MANAGER" && actor.moduleAccess.includes("POS_CASHIER"));
}
async function visibleBranch(tx: Executor, actor: Identity, branchId: string) {
  assertAnyModule(actor, ["POS_CASHIER", "POS_WAITER"]);
  branchScope(actor, branchId);
  const [branch] = await tx.select().from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!branch) throw new HttpError(404, "Branch not found");
}

// The digest includes CLOSED/CANCELLED/legacy evidence and departures. It is
// deliberately independent of wall-clock age. Hidden orders affect occupancy,
// but their identities never leave this helper.
export async function listPosTableStatus(tx: Executor, actor: Identity, branchId: string) {
  await visibleBranch(tx, actor, branchId);
  const configured = await tx.select().from(posDiningTables).where(eq(posDiningTables.branchId, branchId));
  const orders = await tx.select().from(posOrders).where(and(eq(posOrders.branchId, branchId), eq(posOrders.channel, "DINE_IN")));
  const moves = await tx.select().from(posOrderAttempts).where(and(eq(posOrderAttempts.branchId, branchId), eq(posOrderAttempts.action, "CHANGE_TABLE")));
  const tables = configured.map(table => {
    const atTable = orders.filter(order => order.tableNo === table.tableNo);
    const occupied = atTable.some(order => order.serviceStatus === "ACTIVE" || (order.serviceStatus === "LEGACY" && ["OPEN", "PAID"].includes(order.status)));
    const events = atTable.filter(order => order.serviceStatus !== "ACTIVE").map(order => `order:${order.id}:${order.revision}:${order.serviceStatus}`);
    for (const move of moves) {
      if ((move.responseJson as { fromTableNo?: string }).fromTableNo === table.tableNo) events.push(`move:${move.id}`);
    }
    const evidence = createHash("sha256").update(JSON.stringify(events.sort())).digest("hex");
    return { id: table.id, tableNo: table.tableNo, revision: table.revision, evidence, status: occupied ? "OCCUPIED" as const : table.clearedEvidence === evidence ? "FREE" as const : "NEEDS_BUSSING" as const };
  }).sort((a, b) => a.tableNo.localeCompare(b.tableNo, undefined, { numeric: true }));
  const known = new Set(configured.map(table => table.tableNo));
  return { tables, canConfigure: canConfigure(actor), hasUnconfiguredTables: orders.some(order => !!order.tableNo && !known.has(order.tableNo)) };
}

// Must run within mutate's serialized transaction, just like order admission.
export async function actPosTable(tx: Executor, actor: Identity, branchId: string, input: Record<string, unknown>) {
  await visibleBranch(tx, actor, branchId);
  assertAllowedFields(input, ["action", "tableNo", "tableId", "expectedRevision", "evidence", "requestKey"]);
  if (input.action !== "CONFIGURE" && input.action !== "CLEAR") throw new HttpError(400, "Invalid table action");
  if (input.action === "CONFIGURE") {
    assertModule(actor, "POS_CASHIER");
    if (!canConfigure(actor)) throw new HttpError(403, "Branch Manager or Owner must configure tables");
  }
  const requestKey = idempotencyKey(input.requestKey);
  const [previous] = await tx.select().from(posTableActions).where(and(eq(posTableActions.branchId, branchId), eq(posTableActions.requestKey, requestKey))).limit(1);
  if (previous) {
    if (previous.actorId !== actor.id || !sameReplayPayload(previous.requestJson, input)) throw new HttpError(409, "requestKey was used for a different table action");
    return { ...(previous.responseJson as { table: { id: string } }), replayed: true };
  }
  let result: { table: { id: string; tableNo: string; revision: number; status: string } };
  if (input.action === "CONFIGURE") {
    const tableNo = tableNumber(input.tableNo, "PRODUCTION_FIRST");
    const [exists] = await tx.select().from(posDiningTables).where(and(eq(posDiningTables.branchId, branchId), eq(posDiningTables.tableNo, tableNo))).limit(1);
    if (exists) throw new HttpError(409, "Table is already configured");
    const table = { id: randomUUID(), branchId, tableNo, revision: 1, clearedEvidence: "" };
    await tx.insert(posDiningTables).values(table);
    result = { table: { id: table.id, tableNo, revision: 1, status: "NEEDS_BUSSING" } };
  } else {
    const { tables } = await listPosTableStatus(tx, actor, branchId);
    const table = tables.find(table => table.id === input.tableId);
    if (!table) throw new HttpError(404, "Configured table not found");
    if (table.status === "OCCUPIED") throw new HttpError(409, "Occupied table cannot be acknowledged as clean");
    if (!Number.isSafeInteger(input.expectedRevision) || table.revision !== input.expectedRevision || table.evidence !== input.evidence) throw new HttpError(409, "Table changed; reload before acknowledging bussing");
    const [updated] = await tx.update(posDiningTables).set({ clearedEvidence: table.evidence, revision: table.revision + 1 }).where(and(eq(posDiningTables.id, table.id), eq(posDiningTables.revision, table.revision))).returning();
    if (!updated) throw new HttpError(409, "Table changed concurrently");
    result = { table: { id: table.id, tableNo: table.tableNo, revision: table.revision + 1, status: "FREE" } };
  }
  await tx.insert(posTableActions).values({ id: randomUUID(), branchId, tableId: result.table.id, actorId: actor.id, action: input.action, requestKey, requestJson: input, responseJson: result });
  return result;
}
