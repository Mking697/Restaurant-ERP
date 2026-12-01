import { MODULE_KEYS, type ModuleKey } from "../moduleAccess";
export type Role = "SUPER_ADMIN" | "CENTRAL_STORE_MGR" | "BASE_KITCHEN_MGR" | "BRANCH_MANAGER" | "CASHIER" | "KITCHEN_STAFF" | "ACCOUNTANT";
export interface Identity { id: string; name: string; email: string; phoneE164: string; role: Role; branchId: string | null; moduleAccess: string[]; status: "Active" | "Inactive"; }
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export function assertOwner(user: Identity) { if (user.role !== "SUPER_ADMIN") throw new HttpError(403, "Owner access required"); }
// Nov 2026: Central Purchase (the shared HQ/cross-branch warehouse's own
// purchase-request -> PO -> GRN -> quality -> invoice -> payment pipeline,
// src/lib/server/central-purchase.ts) was previously reachable by ANY user
// holding the generic PURCHASE_ORDER module — including a Branch Manager
// granted that module purely for their own branch's ordinary purchasing.
// CENTRAL_STORE_MGR is a real, dedicated role (branchId null, same as
// SUPER_ADMIN) that exists specifically for this cross-branch/HQ purchasing
// — restrict every central-purchase route to Owner or that role.
export function assertCentralStoreAccess(user: Identity) { if (user.role !== "SUPER_ADMIN" && user.role !== "CENTRAL_STORE_MGR") throw new HttpError(403, "Central warehouse purchasing requires Owner or Central Store Manager access"); }
// Owner's 8-point real-use-audit spec, point #2 (Nov 2026): Base Kitchen
// production/dispatch/material-request authority — Owner or the dedicated
// BASE_KITCHEN_MGR role only, same pattern as assertCentralStoreAccess.
export function assertBaseKitchenAccess(user: Identity) { if (user.role !== "SUPER_ADMIN" && user.role !== "BASE_KITCHEN_MGR") throw new HttpError(403, "Base Kitchen access requires Owner or Base Kitchen Manager access"); }
// Nov 2026 (Owner-requested): Base Kitchen Purchasing + "Add Item" opening
// stock extension. Same shape as assertCentralStoreAccess/
// assertBaseKitchenAccess above but warehouse-TYPE-aware in one function —
// a CENTRAL_STORE_MGR only manages a CENTRAL warehouse, a BASE_KITCHEN_MGR
// only manages the BASE_KITCHEN one, Owner can do either. Used by both the
// vendor Purchase pipeline (central-purchase.ts) and manual stock-in
// (warehouses/[id]/stock-in) now that both serve Base Kitchen too, not
// just Central.
export function assertWarehouseManagerAccess(user: Identity, warehouseType: "CENTRAL" | "BASE_KITCHEN") {
  if (user.role === "SUPER_ADMIN") return;
  if (warehouseType === "CENTRAL" && user.role === "CENTRAL_STORE_MGR") return;
  if (warehouseType === "BASE_KITCHEN" && user.role === "BASE_KITCHEN_MGR") return;
  throw new HttpError(403, "This warehouse requires Owner or its own dedicated manager");
}
// Coarse pre-filter for a route handler that hasn't loaded the actual
// warehouse/PO/GRN row yet (so the exact warehouseType isn't known until a
// DB read happens) — keeps everyone else (branch roles etc.) out early;
// the real type-matched decision still happens via
// assertWarehouseManagerAccess once the row is loaded.
export function assertAnyWarehouseManagerRole(user: Identity) {
  if (user.role === "SUPER_ADMIN" || user.role === "CENTRAL_STORE_MGR" || user.role === "BASE_KITCHEN_MGR") return;
  throw new HttpError(403, "Central or Base Kitchen access requires Owner, Central Store Manager, or Base Kitchen Manager");
}
// Owner decision (Dec 2026): "Puri purchasing bhi Central Warehouse karega
// ya Base Kitchen" — the Branch's own legacy vendor PO -> GRN -> 3-way-
// match -> invoice -> payment pipeline (src/db/schema/purchase.ts's
// purchaseOrders/grns/vendorInvoices/threeWayMatch/vendorPayments, plus
// its material-return/debit-note side-effects) is retired entirely; all
// real vendor purchasing now goes through the Central/Base Kitchen
// pipeline (central-purchase.ts), already reachable by Owner via
// assertWarehouseManagerAccess. Every mutating (POST/PATCH/DELETE) handler
// on the retired routes calls this FIRST so the refusal is loud and
// explicit for every caller, including Owner — there is no grandfathered
// access path left to this pipeline, by design (its historical data was
// deleted at the same time this was retired). GET handlers are
// deliberately left working (now returning empty results) rather than
// also blocked, so no client code 404s on a stale read.
export function assertBranchPurchaseRetired(): never {
  throw new HttpError(410, "Branch-level Purchase & GRN is retired. All real vendor purchasing now goes through Central Warehouse / Base Kitchen Purchase (see Warehouse & Transfers). Branches raise an Indent instead; Central/Base Kitchen dispatches against it.");
}
// Owner decision (Dec 2026): the separate "internal requisition" (GAP-014)
// system — a branch requesting RAW + PREPARED/Semi-FG items in one place,
// Owner-only approval — is merged into Indent (src/db/schema/purchase.ts's
// indentLines now supports a PREPARED line too). No NEW requisition can be
// created; GET/approve/cancel on any already-existing historical row still
// work unchanged (nothing deleted, same "retire the write path, keep old
// reads working" discipline as assertBranchPurchaseRetired above).
export function assertRequisitionRetired(): never {
  throw new HttpError(410, "Internal Requisition is retired. Raise an Indent instead — it now supports PREPARED (Semi-FG) lines alongside raw materials.");
}
export function hasModule(user: Identity, key: ModuleKey) { return user.role === "SUPER_ADMIN" || user.moduleAccess.includes(key); }
export function assertModule(user: Identity, key: ModuleKey) { if (!hasModule(user, key)) throw new HttpError(403, "Module access required"); }
export function assertAnyModule(user: Identity, keys: ModuleKey[]) { if (!keys.some(key => hasModule(user, key))) throw new HttpError(403, "Module access required"); }
export function assertUserAdmin(user: Identity) {
  if (user.role === "SUPER_ADMIN") return;
  // Nov 2026 (real-use audit, security gap): previously this only checked
  // role === BRANCH_MANAGER, so unchecking an Owner's "Create users, assign
  // roles & permissions" (USER_ADMIN) grant for a Branch Manager changed
  // NOTHING server-side — only the nav link/page UI was hidden, while
  // /api/users stayed fully open to that Branch Manager via a direct call.
  // The module grant is now the real gate, matching what the Admin UI
  // already implies it does.
  if (user.role !== "BRANCH_MANAGER" || !user.moduleAccess.includes("USER_ADMIN")) throw new HttpError(403, "User administration required");
}
// Nov 2026 (real-use audit, security gap, same class as assertUserAdmin
// above): a Branch Manager's branch-edit ability is now gated on actually
// holding the BRANCH_ADMIN module grant, not just the role — previously
// unchecking "Create/edit branches" for a Branch Manager was cosmetic only.
export function assertBranchAdmin(user: Identity) {
  if (user.role === "SUPER_ADMIN") return;
  if (user.role !== "BRANCH_MANAGER" || !user.moduleAccess.includes("BRANCH_ADMIN")) throw new HttpError(403, "Branch administration required");
}
// CENTRAL_STORE_MGR's own branchId is always null (same convention as
// SUPER_ADMIN — see assertCentralStoreAccess's comment) and the role exists
// specifically to operate across every branch (Central Purchase, Indent
// approval, warehouse dispatch) — treated the same as SUPER_ADMIN here so
// it is never wrongly branch-scoped to a branch it doesn't have.
// BASE_KITCHEN_MGR is the same convention (branchId always null — see
// src/app/admin/users/page-content.tsx's role picker) for the same reason:
// its entire job is dispatching Base Kitchen stock to WHICHEVER branch
// raised the indent/requisition, so it must never be 403'd here either.
// Nov 2026 real-use audit follow-up: this was the actual root cause of "a
// Base Kitchen Mgr approved indent dispatch 403s with 'Branch membership
// required'" — the role existed and the dispatch endpoint itself had no
// role restriction, but this shared scoping helper had not been updated
// for the new role, same as CENTRAL_STORE_MGR was never meant to be here.
export function branchScope(user: Identity, requested?: string | null): string | null {
  if (user.role === "SUPER_ADMIN" || user.role === "CENTRAL_STORE_MGR" || user.role === "BASE_KITCHEN_MGR") return requested || null;
  if (!user.branchId) throw new HttpError(403, "Branch membership required");
  if (requested && requested !== user.branchId) throw new HttpError(403, "Branch access denied");
  return user.branchId;
}
export function assertHoReviewAccess(user: Pick<Identity, "role" | "branchId" | "moduleAccess">) {
  if (user.role === "SUPER_ADMIN") return;
  if (user.role !== "CENTRAL_STORE_MGR" || user.branchId) throw new HttpError(403, "HQ stock review role required");
  if (!user.moduleAccess.includes("HO_STOCK_REVIEW")) throw new HttpError(403, "HO stock review access required");
}
export function hoReviewScope(user: Pick<Identity, "role" | "branchId" | "moduleAccess">, requested: string): string {
  assertHoReviewAccess(user);
  if (!requested) throw new HttpError(400, "Select a branch");
  return requested;
}
export function validateGrants(value: unknown): ModuleKey[] {
  if (!Array.isArray(value) || value.some(k => typeof k !== "string" || !(MODULE_KEYS as readonly string[]).includes(k))) throw new HttpError(400, "Invalid moduleAccess");
  return [...new Set(value)] as ModuleKey[];
}
export function assertDelegation(actor: Identity, target: Pick<Identity, "id" | "role" | "branchId" | "moduleAccess">) {
  assertUserAdmin(actor);
  if (actor.role === "SUPER_ADMIN") return;
  if (target.id === actor.id) throw new HttpError(403, "Branch admins cannot edit themselves");
  branchScope(actor, target.branchId);
  if (!target.branchId || !["BRANCH_MANAGER", "CASHIER", "KITCHEN_STAFF", "ACCOUNTANT"].includes(target.role)) throw new HttpError(403, "Cannot manage HQ roles");
  if (target.moduleAccess.some(key => !actor.moduleAccess.includes(key))) throw new HttpError(403, "Cannot delegate unheld grants");
}
export function safeUser(user: Omit<Identity, "email" | "phoneE164"> & { email?: string | null; phoneE164?: string | null; createdAt?: Date; reportingManagerId?: string }) {
  return { id: user.id, name: user.name, email: user.email ?? "", phoneE164: user.phoneE164 ?? "", role: user.role, branchId: user.branchId, moduleAccess: user.moduleAccess, status: user.status, reportingManagerId: user.reportingManagerId ?? "", createdAt: user.createdAt };
}
