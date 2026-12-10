import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertModule, branchScope } from "@/lib/server/permissions";
import { bestSellingItems, reportBranches, reportMonth } from "../_data";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// GET /api/reports/best-sellers?branchId=&month= — Top-Selling Items report
// (qty sold, revenue, rank) built from real completed POS order lines,
// reusing the same query pattern as /api/reports/food-cost's branchFoodCost
// (see src/app/api/reports/_data.ts's bestSellingItems) — no new data
// plumbing invented for this report.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "REPORTS");
    const query = new URL(request.url).searchParams;
    const scope = branchScope(actor, query.get("branchId"));
    const month = reportMonth(query.get("month"));
    await reportBranches(scope);
    const items = await bestSellingItems(actor, scope, month);
    return json({ month: month.month, branchId: scope, items, notes: ["Qty sold and revenue (price x qty) from real completed POS order lines; no BOM/vendor-rate cost is applied here. Rank is by quantity sold, ties broken by revenue."] });
  });
}
