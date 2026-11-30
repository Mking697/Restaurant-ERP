import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/grns/[id]/returns — RETIRED (Dec 2026, Owner
// decision). Branch-level GRN quality-fail vendor returns no longer
// exist; see assertBranchPurchaseRetired.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
