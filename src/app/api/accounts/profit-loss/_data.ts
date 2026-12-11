import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { branchExpenses } from "@/db/schema/expenses";
import { payrollRuns, payrollSnapshots } from "@/db/schema/workforce";
import { posOrders } from "@/db/schema/pos";
import { posSaleTime } from "@/lib/server/pos-reporting";
import type { Identity } from "@/lib/server/permissions";
import { expenseMonth, expenseProfitLoss } from "@/lib/server/expenses";
import { operationalOrderVisibility } from "@/lib/server/order-visibility";
import { businessMonthRange } from "@/lib/server/business-calendar";
import { ensureExpenseBranch, expenseWindow } from "../_shared";

// Shared by profit-loss/route.ts (single month) and profit-loss/trend/route.ts
// (loops this exact function over several months) — see
// restaurant-erp-feature-development skill's convention of extracting a
// shared computation into a sibling non-route file rather than exporting a
// second function from route.ts, which Next.js App Router doesn't expect.
export async function computeMonthProfitLoss(actor: Identity, scope: string | null, monthValue: unknown) {
  const range = expenseMonth(monthValue);
  const salesWindow=businessMonthRange(new Date(`${range.month}-01T12:00:00Z`));
  await ensureExpenseBranch(db, scope);
  const expenses = await db.select({ category: branchExpenses.category, amount: branchExpenses.amount, status: branchExpenses.status }).from(branchExpenses).where(expenseWindow(scope, range));
  const payroll = await db.select({ amount: payrollSnapshots.amount }).from(payrollSnapshots).innerJoin(payrollRuns, eq(payrollSnapshots.runId, payrollRuns.id)).where(and(isNull(payrollRuns.reversedAt), eq(payrollSnapshots.month, range.month), scope ? eq(payrollSnapshots.branchId, scope) : undefined));
  const [revenueRow] = await db
    .select({ revenue: sql<string>`coalesce(sum(${posOrders.totalAmount}), 0)::numeric(20,2)::text` })
    .from(posOrders)
    .where(and(
      scope ? eq(posOrders.branchId, scope) : undefined,
      gte(posSaleTime, salesWindow.start),
      lt(posSaleTime, salesWindow.end),
      inArray(posOrders.status, ["PAID", "COMPLETED"]),
      operationalOrderVisibility(actor)
    ));
  const [cogsRow] = await db
    .select({
      cogs: sql<string>`coalesce(sum(${posOrders.cogsAmount}), 0)::numeric(20,2)::text`,
      cogsComplete: sql<boolean>`coalesce(bool_and(${posOrders.cogsComplete}), true)`,
    })
    .from(posOrders)
    .where(and(
      scope ? eq(posOrders.branchId, scope) : undefined,
      gte(posSaleTime, salesWindow.start),
      lt(posSaleTime, salesWindow.end),
      inArray(posOrders.status, ["PAID", "COMPLETED"]),
      operationalOrderVisibility(actor)
    ));
  return expenseProfitLoss(range.month, expenses, payroll, revenueRow.revenue, cogsRow.cogs, cogsRow.cogsComplete);
}

/** Returns the last `months` COMPLETED-or-current months ending at `endMonth`
 * (inclusive), oldest first — a plain loop over computeMonthProfitLoss, no
 * new ledger logic. `months` is clamped to [1,24] so a bad query param can
 * never trigger an unbounded number of DB round trips. */
export function trendMonths(endMonth: string, months: number): string[] {
  const count = Number.isFinite(months) ? Math.min(24, Math.max(1, Math.trunc(months))) : 6;
  const [year, mon] = endMonth.split("-").map(Number);
  const result: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const date = new Date(Date.UTC(year, mon - 1 - i, 1));
    result.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return result;
}
