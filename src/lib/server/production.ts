import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { bomRecipes, menuItems, rawMaterials } from "../../db/schema/menu";
import { inventoryStock } from "../../db/schema/inventory";
import { semiFgProductions, semiFgStock, type ProductionSnapshot } from "../../db/schema/production";
import type { Executor } from "./auth";
import { HttpError } from "./permissions";
import { assertProductionItem, productionInput } from "./production-policy";
import { decimal, directRequirements, MAX_QUANTITY, quantity, type Requirements } from "./production-quantity";
import { postStockMovement } from "./stock-ledger";
import { allocateConsume } from "./stock-batches";
import { allocatePreparedConsume } from "./prepared-batches";

// All recipe writers, production and POS must acquire this BEFORE reading a
// recipe. Row locks + guarded SQL additionally protect stock from other writers.
export async function lockRecipeStock(tx: Executor, branchId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'recipe-stock:' + branchId}))`);
}
export async function readStockRecipe(tx: Executor, branchId: string, menuItemIds: string[]) {
  return tx.select().from(bomRecipes).where(and(eq(bomRecipes.branchId, branchId), inArray(bomRecipes.menuItemId, menuItemIds)));
}

export async function deductStock(tx: Executor, branchId: string, required: Requirements, source: { type: string; id: string; actorId: string; eventId?: string }) {
  const rawIds = [...required.raw.keys()].sort(), semiIds = [...required.semiFg.keys()].sort();
  // Validate the direct Semi-FG component catalog. Never inspect its embedded
  // recipe or silently substitute raw materials when its stock is missing.
  if (semiIds.length) {
    const components = await tx.select().from(menuItems).where(inArray(menuItems.id, semiIds));
    const byId = new Map(components.map(item => [item.id, item]));
    for (const id of semiIds) assertProductionItem(byId.get(id), branchId);
  }
  const rawRows = rawIds.length ? await tx.select().from(inventoryStock).where(and(eq(inventoryStock.branchId, branchId), inArray(inventoryStock.rawMaterialId, rawIds))).orderBy(asc(inventoryStock.rawMaterialId), asc(inventoryStock.id)).for("update") : [];
  const semiRows = semiIds.length ? await tx.select().from(semiFgStock).where(and(eq(semiFgStock.branchId, branchId), inArray(semiFgStock.menuItemId, semiIds))).orderBy(asc(semiFgStock.menuItemId)).for("update") : [];
  const rawById = new Map(rawRows.map(row => [row.rawMaterialId, row]));
  const semiById = new Map(semiRows.map(row => [row.menuItemId, row]));
  // Legacy inventory_stock has no unique constraint. Fail closed rather than
  // picking an arbitrary duplicate row and corrupting the branch stock total.
  if (rawById.size !== rawRows.length) throw new HttpError(409, "Duplicate raw stock rows; reconcile inventory first");
  for (const id of rawIds) {
    const row = rawById.get(id), needed = required.raw.get(id)!;
    if (!row || quantity(row.qtyOnHand, true) < needed) throw new HttpError(409, `Insufficient raw stock: ${id} needs ${decimal(needed)}, has ${row?.qtyOnHand ?? "0.000"}`);
  }
  for (const id of semiIds) {
    const row = semiById.get(id), needed = required.semiFg.get(id)!;
    if (!row || quantity(row.qtyOnHand, true) < needed) throw new HttpError(409, `Insufficient Semi-FG stock: ${id} needs ${decimal(needed)}, has ${row?.qtyOnHand ?? "0.000"}. Produce it first.`);
  }
  for (const id of rawIds) {
    const amount = decimal(required.raw.get(id)!);
    // GAP-006 HARD BLOCK: FEFO-allocate against real batches BEFORE
    // touching the aggregate qtyOnHand. If the NON-EXPIRED batch total is
    // insufficient, this throws 409 and the whole transaction rolls back —
    // even when the blind aggregate qtyOnHand (checked above) looked
    // sufficient, because some of it is sitting expired. allowExpired is
    // deliberately false: this is real consumption feeding production/POS,
    // never allowed to draw from expired stock.
    await allocateConsume(tx, branchId, id, amount, { allowExpired: false, actorId: source.actorId, sourceType: source.type, sourceId: source.id });
    const changed = await tx.update(inventoryStock).set({ qtyOnHand: sql`${inventoryStock.qtyOnHand} - ${amount}::numeric`, updatedAt: new Date() }).where(and(eq(inventoryStock.id, rawById.get(id)!.id), eq(inventoryStock.branchId, branchId), gte(inventoryStock.qtyOnHand, amount))).returning({ id: inventoryStock.id });
    if (!changed.length) throw new HttpError(409, "Raw stock changed; retry");
    // GAP-004 first slice: audited parallel ledger record of this real raw
    // debit, alongside (not instead of) the qtyOnHand update above. See
    // src/lib/server/stock-ledger.ts. Semi-FG debits below are NOT yet
    // wired — flagged limitation, not silently claimed as complete.
    await postStockMovement(tx, {
      branchId, rawMaterialId: id, qtyDelta: -required.raw.get(id)!,
      movementType: "PRODUCTION_CONSUME", sourceType: source.type, sourceId: source.id, sourceEventId: source.eventId, actorId: source.actorId,
    });
  }
  for (const id of semiIds) {
    const amount = decimal(required.semiFg.get(id)!);
    // Batch helper allocates real unexpired lots; caller owns aggregate debit.
    await allocatePreparedConsume(tx, { branchId, menuItemId: id }, amount, { actorId: source.actorId, sourceType: source.type, sourceId: source.id });
    const changed = await tx.update(semiFgStock).set({ qtyOnHand: sql`${semiFgStock.qtyOnHand} - ${amount}::numeric`, updatedAt: new Date() }).where(and(eq(semiFgStock.id, semiById.get(id)!.id), eq(semiFgStock.branchId, branchId), gte(semiFgStock.qtyOnHand, amount))).returning({ id: semiFgStock.id });
    if (!changed.length) throw new HttpError(409, "Semi-FG stock changed; retry");
    // GAP-004: audited parallel ledger record of this real Semi-FG debit
    // (e.g. a dish recipe consuming a prepared item), alongside the
    // qtyOnHand update above. See src/lib/server/stock-ledger.ts.
    await postStockMovement(tx, {
      branchId, menuItemId: id, qtyDelta: -required.semiFg.get(id)!,
      movementType: "SEMI_FG_CONSUME", sourceType: source.type, sourceId: source.id, sourceEventId: source.eventId, actorId: source.actorId,
    });
  }
  return {
    inventoryDeducted: rawIds.map(rawMaterialId => ({ rawMaterialId, qtyDeducted: decimal(required.raw.get(rawMaterialId)!) })),
    semiFgDeducted: semiIds.map(menuItemId => ({ menuItemId, qtyDeducted: decimal(required.semiFg.get(menuItemId)!) })),
  };
}

export async function produceSemiFg(tx: Executor, actorId: string, branchId: string, input: Record<string, unknown>) {
  // Owner's 8-point real-use-audit spec, point #2 (Nov 2026): a branch can
  // no longer produce Semi-FG at all — only the Base Kitchen warehouse can
  // (see src/lib/server/base-kitchen.ts's produceBaseKitchenSemiFg).
  // Unconditional, not gated on whether a Base Kitchen is configured yet —
  // per the Owner's own words, branches lose this access outright. The
  // formerly-branch-based production body (Fixed-Recipe BOM consumption,
  // semiFgStock credit, semiFgProductions audit row, stock_movements
  // PRODUCTION_OUTPUT posting) was removed here, not merely disabled —
  // historical rows it already created remain untouched and still readable
  // via GET /api/semi-fg/production.
  void tx; void actorId; void branchId; void input;
  throw new HttpError(403, "Branches can no longer produce Semi-FG directly — production now happens only at Base Kitchen; raise an internal requisition (PREPARED) to receive it.");
}
