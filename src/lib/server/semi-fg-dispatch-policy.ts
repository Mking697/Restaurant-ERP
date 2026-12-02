import { HttpError } from "./permissions";
import { decimal, quantity } from "./production-quantity";

function identifier(value: unknown, field: string, max = 200) {
  if (typeof value !== "string" || !value || value !== value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw new HttpError(400, `Invalid ${field}`);
  return value;
}
export function preparedDispatchInput(raw: Record<string, unknown>) {
  const fields = ["fromWarehouseId", "toBranchId", "sourceBaseKitchenMenuItemId", "qtyDispatched", "indentLineId", "requisitionLineId", "idempotencyKey"];
  if (Object.keys(raw).some(key => !fields.includes(key))) throw new HttpError(400, "Unexpected dispatch field");
  if (!!raw.indentLineId === !!raw.requisitionLineId) throw new HttpError(400, "Exactly one of requisitionLineId or indentLineId is required");
  return {
    fromWarehouseId: identifier(raw.fromWarehouseId, "fromWarehouseId"),
    toBranchId: identifier(raw.toBranchId, "toBranchId"),
    sourceBaseKitchenMenuItemId: identifier(raw.sourceBaseKitchenMenuItemId, "sourceBaseKitchenMenuItemId"),
    qtyDispatched: decimal(quantity(raw.qtyDispatched)),
    ...(raw.indentLineId ? { indentLineId: identifier(raw.indentLineId, "indentLineId") } : { requisitionLineId: identifier(raw.requisitionLineId, "requisitionLineId") }),
    idempotencyKey: identifier(raw.idempotencyKey, "idempotencyKey", 128),
  };
}
