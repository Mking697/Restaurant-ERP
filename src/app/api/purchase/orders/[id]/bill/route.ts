import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/orders/[id]/bill — RETIRED (Dec 2026, Owner decision).
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
