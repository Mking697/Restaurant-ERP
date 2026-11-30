import { randomUUID } from "node:crypto";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { menuItems, rawMaterials } from "../../db/schema/menu";
import { inventoryStock } from "../../db/schema/inventory";
import { semiFgStock } from "../../db/schema/production";
import { actualCuttingProductions, type CuttingInputLine } from "../../db/schema/cutting-production";
import type { Executor } from "./auth";
import { HttpError } from "./permissions";
import { decimal, MAX_QUANTITY, quantity } from "./production-quantity";
import { assertProductionItem } from "./production-policy";
import { postStockMovement } from "./stock-ledger";
import { allocateConsume } from "./stock-batches";
import { readBusinessPolicy } from "./business-policy";
import { lockRecipeStock } from "./production";
import { evaluateYieldDeviation } from "./yield-standards";

// GAP-009. See src/db/schema/cutting-production.ts for the full design
// note. "Actual Cutting" is a separate production path from the existing
// Fixed-BOM src/lib/server/production.ts (produceSemiFg) — chosen per
// production EVENT by the operator, not a per-item setting.

export interface CuttingInput {
  menuItemId: string;
  inputs: { rawMaterialId: string; qtyKg: string }[];
  outputQty: string;
  outputMassKg?: string; // required when the output unit isn't already kg
  wasteQtyKg: string;
  idempotencyKey: string;
}

function identifier(value: unknown, field: string, max = 200): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > max) throw new HttpError(400, `Invalid ${field}`);
  return value;
}
function unsignedDecimal(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^\d{1,9}(\.\d{1,3})?$/.test(value)) throw new HttpError(400, `Invalid ${field} (decimal string, up to 3 decimal places)`);
  return value;
}

// GAP-010 money helpers. unitCostTsh comes out of Postgres numeric(12,4) as
// a fixed-point string ("3500.0000"); parsed here into a bigint scaled by
// 10^4 so every multiply/sum below is exact integer arithmetic, never a
// float. divRoundHalfUp is the one place rounding happens, used ONLY at the
// final aggregate step (never per input line) per the Owner's "money
// rounding is exact" rule — summing already-rounded per-line values first
// would let rounding error compound across many small input lines.
function rateMicro(rate: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(rate);
  if (!m) throw new HttpError(409, "Invalid stored batch unit cost; reconciliation required");
  const [, sign, whole, frac = ""] = m;
  const fixed = (frac + "0000").slice(0, 4);
  const value = BigInt(whole) * 10000n + BigInt(fixed);
  return sign === "-" ? -value : value;
}
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (2n * numerator + denominator) / (2n * denominator);
}
function centiToDecimal(centi: bigint): string {
  const neg = centi < 0n;
  const abs = neg ? -centi : centi;
  return `${neg ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

export function parseCuttingInput(input: Record<string, unknown>): CuttingInput {
  if (Object.keys(input).some((key) => !["menuItemId", "inputs", "outputQty", "outputMassKg", "wasteQtyKg", "idempotencyKey"].includes(key))) throw new HttpError(400, "Unexpected field");
  const menuItemId = identifier(input.menuItemId, "menuItemId");
  if (!Array.isArray(input.inputs) || input.inputs.length < 1 || input.inputs.length > 20) throw new HttpError(400, "Supply 1-20 input raw materials");
  const seen = new Set<string>();
  const inputs = input.inputs.map((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Invalid input line");
    const line = value as Record<string, unknown>;
    if (Object.keys(line).some((key) => !["rawMaterialId", "qtyKg"].includes(key))) throw new HttpError(400, "Unexpected input field");
    const rawMaterialId = identifier(line.rawMaterialId, "rawMaterialId");
    if (seen.has(rawMaterialId)) throw new HttpError(400, "Duplicate input raw material");
    seen.add(rawMaterialId);
    return { rawMaterialId, qtyKg: unsignedDecimal(line.qtyKg, "input qtyKg") };
  });
  const outputQty = unsignedDecimal(input.outputQty, "outputQty");
  const outputMassKg = input.outputMassKg === undefined ? undefined : unsignedDecimal(input.outputMassKg, "outputMassKg");
  const wasteQtyKg = input.wasteQtyKg === undefined ? "0.000" : unsignedDecimal(input.wasteQtyKg, "wasteQtyKg");
  const idempotencyKey = identifier(input.idempotencyKey, "idempotencyKey", 128);
  return { menuItemId, inputs, outputQty, outputMassKg, wasteQtyKg, idempotencyKey };
}

export async function recordActualCutting(tx: Executor, actorId: string, branchId: string, raw: Record<string, unknown>) {
  // Owner's 8-point real-use-audit spec, point #2 (Nov 2026): Actual
  // Cutting is also a Semi-FG production mode, so it is blocked at the
  // branch level the same way Fixed-Recipe production is (see
  // production.ts's produceSemiFg) — unconditional, not gated on whether
  // Base Kitchen is configured yet. The formerly-branch-based body (raw
  // conservation/tolerance checks, FEFO consumption, Semi-FG credit,
  // actualCuttingProductions audit row) was removed here, not merely
  // disabled; historical rows remain untouched and readable.
  void tx; void actorId; void branchId; void raw;
  throw new HttpError(403, "Branches can no longer produce Semi-FG directly (including Actual Cutting) — production now happens only at Base Kitchen; raise an internal requisition (PREPARED) to receive it.");
}
