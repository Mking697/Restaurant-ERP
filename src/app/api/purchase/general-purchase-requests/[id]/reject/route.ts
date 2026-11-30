import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/general-purchase-requests/[id]/reject — RETIRED
// (Dec 2026, Owner decision). See approve/route.ts's comment.
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
