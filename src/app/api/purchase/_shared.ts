import { and, eq } from "drizzle-orm";
import { branches } from "@/db/schema/platform";
import { vendors } from "@/db/schema/vendors";
import { rawMaterials, menuItems } from "@/db/schema/menu";
import { indents, purchaseOrders, grns } from "@/db/schema/purchase";
import type { Executor } from "@/lib/server/auth";
import { HttpError } from "@/lib/server/permissions";

export async function ensureBranch(tx: Executor, branchId: string) {
  if (!(await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, branchId)).limit(1)).length) {
    throw new HttpError(400, "Branch not found");
  }
}
export async function ensureVendor(tx: Executor, vendorId: string) {
  if (!(await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.id, vendorId)).limit(1)).length) {
    throw new HttpError(400, "Vendor not found");
  }
}
export async function ensureRawMaterial(tx: Executor, rawMaterialId: string) {
  if (!(await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, rawMaterialId)).limit(1)).length) {
    throw new HttpError(400, "Raw material not found");
  }
}
// Dec 2026 (Requisition -> Indent merge): a PREPARED indent line must
// reference a real Semi-FG menu item belonging to THIS SAME requesting
// branch — same validation RequisitionPanel's dropdown used to enforce
// client-side only (item.isSemiFg && item.branchId === branchId), now
// enforced server-side for the Indent path too.
export async function ensureSemiFgMenuItem(tx: Executor, branchId: string, menuItemId: string) {
  const [row] = await tx.select({ id: menuItems.id, isSemiFg: menuItems.isSemiFg }).from(menuItems).where(and(eq(menuItems.id, menuItemId), eq(menuItems.branchId, branchId))).limit(1);
  if (!row) throw new HttpError(400, "Prepared (Semi-FG) item not found for this branch");
  if (!row.isSemiFg) throw new HttpError(400, "This menu item is not marked Semi-FG");
}
export async function loadIndent(tx: Executor, id: string) {
  const [row] = await tx.select().from(indents).where(eq(indents.id, id)).limit(1);
  if (!row) throw new HttpError(404, "Indent not found");
  return row;
}
export async function loadPo(tx: Executor, id: string) {
  const [row] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
  if (!row) throw new HttpError(404, "Purchase order not found");
  return row;
}
export async function loadGrn(tx: Executor, id: string) {
  const [row] = await tx.select().from(grns).where(eq(grns.id, id)).limit(1);
  if (!row) throw new HttpError(404, "GRN not found");
  return row;
}
