import { api, json } from "@/lib/server/http";
import { assertBranchPurchaseRetired } from "@/lib/server/permissions";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// POST /api/purchase/material-return-dispatches/[id]/acknowledge — RETIRED (Dec 2026).
export async function POST() {
  return api(async () => { assertBranchPurchaseRetired(); return json({}); });
}
