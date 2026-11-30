import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/general-purchase-requests/[id]/approve — RETIRED
// (Dec 2026, Owner decision). General Purchase Request is retired; a
// branch now raises an Indent instead, which Central/Base Kitchen
// dispatches against.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
