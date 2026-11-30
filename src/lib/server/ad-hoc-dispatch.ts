import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { adHocDispatchRequests, warehouses } from "@/db/schema/warehouses";
import type { Executor } from "./auth";
import { HttpError } from "./permissions";
import { decimal, quantity } from "./production-quantity";

// ---------------------------------------------------------------------------
// AD-HOC DISPATCH APPROVAL (Nov 2026, real-use audit, GAP: a Central
// Warehouse dispatch with no linked requisition/indent had no guard at
// all — anyone with INVENTORY access could send stock to a branch that
// never asked for it). This module is the missing approval gate between
// "Warehouse Manager wants to send X" and "stock actually leaves the
// warehouse": the destination branch's own Branch Manager (or Owner) must
// approve the exact (branch, raw material, qty) first.
//
// Deliberately NOT reusing the indents table (an ad-hoc push has no
// rolling-average spike concept, no branch-raised request at all — the
// INITIATIVE here comes from the warehouse side, the opposite direction
// of an indent) and NOT reusing internalRequisitions (same reason).
// ---------------------------------------------------------------------------

export async function createAdHocDispatchRequest(tx: Executor, requestedById: string, input: { branchId: string; rawMaterialId: string; qty: string; reasonNote?: string }) {
  if (!(Number(input.qty) > 0)) throw new HttpError(400, "qty must be positive");
  const [branch] = await tx.select({ id: warehouses.branchId }).from(warehouses).where(and(eq(warehouses.branchId, input.branchId), eq(warehouses.type, "BRANCH"))).limit(1);
  if (!branch) throw new HttpError(400, "Destination branch has no warehouse yet");
  const id = randomUUID();
  await tx.insert(adHocDispatchRequests).values({
    id, branchId: input.branchId, rawMaterialId: input.rawMaterialId, qty: input.qty,
    reasonNote: (input.reasonNote ?? "").trim(), requestedById,
  });
  const [row] = await tx.select().from(adHocDispatchRequests).where(eq(adHocDispatchRequests.id, id));
  return row!;
}

export async function decideAdHocDispatchRequest(tx: Executor, id: string, decidedById: string, approve: boolean, note: string) {
  const [row] = await tx.select().from(adHocDispatchRequests).where(eq(adHocDispatchRequests.id, id)).limit(1);
  if (!row) throw new HttpError(404, "Ad-hoc dispatch request not found");
  if (row.status !== "PENDING_APPROVAL") throw new HttpError(409, `Request is already ${row.status}, not pending`);
  await tx.update(adHocDispatchRequests).set({ status: approve ? "APPROVED" : "REJECTED", decidedById, decidedAt: new Date(), decisionNote: note.trim() }).where(eq(adHocDispatchRequests.id, id));
  const [updated] = await tx.select().from(adHocDispatchRequests).where(eq(adHocDispatchRequests.id, id));
  return updated!;
}

// Validated and CONSUMED inside the same transaction as the real dispatch
// (src/app/api/stock-transfers/route.ts) — a request can authorize exactly
// one dispatch, for at most its approved qty, to the exact branch+material
// it was approved for. Never a second source of truth for "was this
// approved" once consumed.
export async function assertAdHocRequestFulfillable(tx: Executor, adHocRequestId: string, expectedBranchId: string, rawMaterialId: string, qtyThisDispatch: string) {
  const [row] = await tx.select().from(adHocDispatchRequests).where(eq(adHocDispatchRequests.id, adHocRequestId)).limit(1);
  if (!row) throw new HttpError(400, "Ad-hoc dispatch request not found");
  if (row.status !== "APPROVED") throw new HttpError(409, `Ad-hoc dispatch request is ${row.status}, not approved`);
  if (row.branchId !== expectedBranchId) throw new HttpError(400, "Ad-hoc dispatch request does not belong to the destination branch of this dispatch");
  if (row.rawMaterialId !== rawMaterialId) throw new HttpError(400, "Ad-hoc dispatch request is for a different raw material");
  if (quantity(qtyThisDispatch, true) > quantity(row.qty, true)) throw new HttpError(409, `This dispatch (${qtyThisDispatch}) exceeds the approved ad-hoc qty (${decimal(quantity(row.qty, true))})`);
  await tx.update(adHocDispatchRequests).set({ status: "CONSUMED" }).where(eq(adHocDispatchRequests.id, adHocRequestId));
}
