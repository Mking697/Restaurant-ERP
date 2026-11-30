import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/orders/[id]/receive — RETIRED (Dec 2026, Owner
// decision). Branch-level GRN creation/material-receive no longer
// exists; see assertBranchPurchaseRetired.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
