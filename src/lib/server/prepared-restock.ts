import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { preparedBatches, preparedBatchMovements } from "../../db/schema/prepared-batches";
import type { Executor } from "./auth";
import { lockPreparedLocation } from "./prepared-batches";
import { decimal, quantity } from "./production-quantity";
import { HttpError } from "./permissions";

/** Caller owns aggregate credit and an enclosing restock savepoint/transaction.
 * Credit the ORIGINAL rows, including expired/unknown lots (still held by the
 * consumption policy). Never create a lot or assign a fresh expiry on a void.
 */
export async function restorePreparedForOrder(tx: Executor, location: { branchId: string; menuItemId: string }, qty: string, source: { actorId: string; sourceId: string }) {
  const amount = quantity(qty);
  await lockPreparedLocation(tx, location);
  const batches = await tx.select().from(preparedBatches).where(and(eq(preparedBatches.branchId, location.branchId), eq(preparedBatches.menuItemId, location.menuItemId))).orderBy(asc(preparedBatches.id)).for("update");
  if (!batches.length) throw new HttpError(409, "No original prepared lots for this order; record waste");
  const movements = await tx.select().from(preparedBatchMovements).where(and(eq(preparedBatchMovements.sourceId, source.sourceId), inArray(preparedBatchMovements.batchId, batches.map(batch => batch.id))));
  const available = batches.map(batch => {
    const consumed = movements.filter(row => row.batchId === batch.id && row.sourceType === "POS_ORDER" && row.qtyDelta.startsWith("-")).reduce((sum, row) => sum + quantity(row.qtyDelta.slice(1)), 0n);
    const restored = movements.filter(row => row.batchId === batch.id && row.sourceType === "POS_ORDER_VOID" && !row.qtyDelta.startsWith("-")).reduce((sum, row) => sum + quantity(row.qtyDelta), 0n);
    if (restored > consumed) throw new HttpError(409, "Invalid original prepared consumption evidence; record waste");
    return { batch, amount: consumed - restored };
  });
  if (available.reduce((sum, row) => sum + row.amount, 0n) < amount) throw new HttpError(409, "Insufficient original prepared consumption evidence; record waste");
  let remaining = amount;
  for (const { batch, amount: availableAmount } of available) {
    if (!availableAmount) continue;
    const take = availableAmount < remaining ? availableAmount : remaining;
    const balance = quantity(batch.qtyRemaining, true);
    if (balance + take > quantity(batch.qtyReceived)) throw new HttpError(409, "Original prepared lot capacity is inconsistent; record waste");
    const changed = await tx.update(preparedBatches).set({ qtyRemaining: decimal(balance + take) }).where(and(eq(preparedBatches.id, batch.id), eq(preparedBatches.qtyRemaining, batch.qtyRemaining))).returning({ id: preparedBatches.id });
    if (changed.length !== 1) throw new HttpError(409, "Prepared batch stock changed; retry");
    await tx.insert(preparedBatchMovements).values({ id: randomUUID(), batchId: batch.id, qtyDelta: decimal(take), actorId: source.actorId, sourceType: "POS_ORDER_VOID", sourceId: source.sourceId, evidence: "Restored original consumed lot on unserved POS void" });
    remaining -= take;
    if (!remaining) break;
  }
  if (remaining) throw new HttpError(409, "Insufficient original prepared consumption evidence; record waste");
}
