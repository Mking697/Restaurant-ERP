import { HttpError } from "./permissions";
import { decimal, MAX_QUANTITY, quantity } from "./production-quantity";
import { batchDisposition } from "./batch-policy";

type RecipeMaterial = { rawMaterialId: string; qtyPerUnit: string; name: string; unit: string; sourceWarehouseType: string };
type Balance = { rawMaterialId: string; qtyOnHand: string };
type Lot = { rawMaterialId: string; qtyRemaining: string; expiryDate: string | null; expiryStatus: string };

// Read-only planning: never reserve, produce or raise a request. Required
// quantities use the same once-per-material upward rounding as production.
export function planBaseKitchenProduction(outputQty: string, recipe: RecipeMaterial[], balances: Balance[], lots: Lot[], asOf: string) {
  const output = quantity(outputQty);
  if (!recipe.length) throw new HttpError(409, "No recipe configured for this Base Kitchen item");
  const demands = new Map<string, { material: RecipeMaterial; exact: bigint }>();
  for (const line of recipe) {
    const current = demands.get(line.rawMaterialId);
    demands.set(line.rawMaterialId, { material: line, exact: (current?.exact ?? 0n) + quantity(line.qtyPerUnit) * output });
  }
  const materials = [...demands.values()].map(({ material, exact }) => {
    const required = (exact + 999n) / 1000n;
    if (required > MAX_QUANTITY) throw new HttpError(409, "Required raw quantity exceeds capacity");
    const matching = balances.filter(row => row.rawMaterialId === material.rawMaterialId);
    if (matching.length > 1) throw new HttpError(409, "Duplicate Base Kitchen raw stock balances; reconcile first");
    const onHand = quantity(matching[0]?.qtyOnHand ?? "0", true);
    const verified = lots.filter(row => row.rawMaterialId === material.rawMaterialId && !batchDisposition(row, asOf).held)
      .reduce((sum, row) => sum + quantity(row.qtyRemaining, true), 0n);
    const usable = verified < onHand ? verified : onHand;
    const shortage = required > usable ? required - usable : 0n;
    const recommendation = shortage === 0n ? "NONE" : material.sourceWarehouseType === "CENTRAL" ? "CENTRAL_REQUEST" : material.sourceWarehouseType === "BASE_KITCHEN" ? "PURCHASE" : "CONFIGURE_SOURCE";
    return { rawMaterialId: material.rawMaterialId, name: material.name, unit: material.unit, sourceWarehouseType: material.sourceWarehouseType,
      requiredQty: decimal(required), onHandQty: decimal(onHand), usableQty: decimal(usable), shortageQty: decimal(shortage), recommendation };
  });
  return { quantity: decimal(output), canProduce: materials.every(row => row.shortageQty === "0.000"), materials };
}
