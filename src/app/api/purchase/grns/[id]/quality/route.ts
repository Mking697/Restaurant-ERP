import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/grns/[id]/quality — RETIRED (Dec 2026, Owner
// decision). Branch-level GRN quality decision no longer exists; see
// assertBranchPurchaseRetired.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
