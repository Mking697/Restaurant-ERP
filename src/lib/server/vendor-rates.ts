import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { vendorRates, vendors } from "../../db/schema/vendors";
import { rawMaterials } from "../../db/schema/menu";
import type { Executor } from "./auth";
import { assertOwner, HttpError, type Identity } from "./permissions";

// Dec 2026 (Owner-requested trust/accountability fix: "updating a vendor
// rate silently overwrites the old value — nobody can see the rate trend or
// notice a vendor quietly raising prices"). See the vendorRates table's own
// comment in src/db/schema/vendors.ts for the full design note. Setting a
// rate is Owner-only, same authority as the pre-existing lockedByUserId
// comment ("SUPER_ADMIN who locked it") already implied.
//
// No write path for vendorRates existed anywhere in this codebase before
// this fix — this module is the first one, and it is append-only from day
// one (never update-in-place), so there is no legacy overwrite behavior to
// migrate away from here.
export async function setVendorRate(tx: Executor, actor: Identity, vendorId: string, rawMaterialId: string, rate: string) {
  assertOwner(actor);
  if (!/^\d+(\.\d{1,2})?$/.test(rate) || Number(rate) <= 0) throw new HttpError(400, "rate must be a positive decimal (up to 2 decimal places)");

  const [vendor] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.id, vendorId)).limit(1);
  if (!vendor) throw new HttpError(404, "Vendor not found");
  const [material] = await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, rawMaterialId)).limit(1);
  if (!material) throw new HttpError(404, "Raw material not found");

  // Supersede the current active row (if any) and insert the new one as a
  // single atomic step — mirrors src/lib/server/yield-standards.ts's own
  // setYieldStandard convention — never two active rows for the same pair.
  await tx.update(vendorRates).set({ isActive: false }).where(and(eq(vendorRates.vendorId, vendorId), eq(vendorRates.rawMaterialId, rawMaterialId), eq(vendorRates.isActive, true)));
  const id = randomUUID();
  const [created] = await tx.insert(vendorRates).values({
    id, vendorId, rawMaterialId, rate, lockedByUserId: actor.id, isActive: true,
  }).returning();
  return created;
}

export async function currentVendorRate(tx: Executor, vendorId: string, rawMaterialId: string) {
  const [row] = await tx.select().from(vendorRates)
    .where(and(eq(vendorRates.vendorId, vendorId), eq(vendorRates.rawMaterialId, rawMaterialId), eq(vendorRates.isActive, true)))
    .limit(1);
  return row ?? null;
}

// Read-only, ordered oldest -> newest so the UI/API caller can diff each
// entry against the one immediately before it (e.g. to flag an increase).
export async function listVendorRateHistory(tx: Executor, vendorId: string, rawMaterialId: string) {
  const [vendor] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.id, vendorId)).limit(1);
  if (!vendor) throw new HttpError(404, "Vendor not found");
  const rows = await tx.select().from(vendorRates)
    .where(and(eq(vendorRates.vendorId, vendorId), eq(vendorRates.rawMaterialId, rawMaterialId)))
    .orderBy(desc(vendorRates.lockedAt), desc(vendorRates.id));
  return rows.reverse(); // oldest first
}

// Dec 2026 (Owner-requested UI-simplification audit): the Vendor Rate
// History dialog's material dropdown used to list EVERY raw material in
// the system, even ones this vendor has never been bought from — read-only
// distinct list of materials that have at least one locked rate (active or
// superseded) for this vendor, so the picker only shows materials actually
// relevant to them.
export async function listVendorRatedMaterials(tx: Executor, vendorId: string) {
  const rows = await tx.selectDistinct({ rawMaterialId: vendorRates.rawMaterialId }).from(vendorRates).where(eq(vendorRates.vendorId, vendorId));
  return rows.map((r) => r.rawMaterialId);
}
