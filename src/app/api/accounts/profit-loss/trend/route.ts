import { businessDateString } from "@/lib/server/business-calendar";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { expenseMonth, expensePermission, expenseScope } from "@/lib/server/expenses";
import { HttpError } from "@/lib/server/permissions";
import { computeMonthProfitLoss, trendMonths } from "../_data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Month-over-month expense trend: loops the exact same single-month
// computation (computeMonthProfitLoss, shared with the plain /profit-loss
// endpoint) over the last N completed-or-current months for a branch — no
// new ledger logic, just the existing per-category computation run N times.
export async function GET(request: Request) { return api(async () => {
  const actor = await requireIdentity(request); expensePermission(actor, true);
  const query = new URL(request.url).searchParams;
  const scope = expenseScope(actor, query.get("branchId"));
  const endMonth = expenseMonth(query.get("month") ?? businessDateString().slice(0, 7)).month;
  const monthsParam = query.get("months");
  const months = monthsParam === null ? 6 : Number(monthsParam);
  if (monthsParam !== null && (!/^\d+$/.test(monthsParam) || Number(monthsParam) < 1)) throw new HttpError(400, "Invalid months");
  const monthList = trendMonths(endMonth, months);
  const rows = [];
  for (const month of monthList) rows.push(await computeMonthProfitLoss(actor, scope, month));
  return json({ branchId: scope, months: rows });
}); }
