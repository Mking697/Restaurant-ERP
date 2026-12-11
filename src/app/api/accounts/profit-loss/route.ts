import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { expensePermission, expenseScope } from "@/lib/server/expenses";
import { computeMonthProfitLoss } from "./_data";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { return api(async () => {
  const actor = await requireIdentity(request); expensePermission(actor, true);
  const query = new URL(request.url).searchParams;
  const scope = expenseScope(actor, query.get("branchId"));
  return json(await computeMonthProfitLoss(actor, scope, query.get("month")));
}); }
