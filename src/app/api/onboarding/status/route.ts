import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertOwner } from "@/lib/server/permissions";
import { branches } from "@/db/schema/platform";
import { vendors } from "@/db/schema/vendors";
import { menuItems } from "@/db/schema/menu";
import { users } from "@/db/schema/auth";
import { branchShifts } from "@/db/schema/shifts";
import { ledgerAccounts } from "@/db/schema/accounts";
import { sql } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Nov 2026 (real-use audit, GAP: "no onboarding checklist for first-time
// setup"): a brand-new deployment previously dropped the Owner straight
// onto an empty Dashboard with zero guidance on what to configure first —
// including the exact gap the Owner named verbatim ("vendor add karne ka
// option nahi tha", i.e. "there was no way to add a vendor") because
// nothing ever pointed them at the Purchase > Vendors page. This reports 6
// REAL completion signals (never a client-side guess) so the Dashboard can
// show a "Getting Started" checklist that disappears once every step is
// genuinely done — Owner-only, since only the Owner can act on most of
// these (branches, users, chart of accounts).
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertOwner(actor);
    const [[branchRow], [vendorRow], [menuItemRow], [staffRow], [shiftRow], [ledgerRow]] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(branches),
      db.select({ count: sql<number>`count(*)::int` }).from(vendors),
      db.select({ count: sql<number>`count(*)::int` }).from(menuItems),
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db.select({ count: sql<number>`count(*)::int` }).from(branchShifts),
      db.select({ count: sql<number>`count(*)::int` }).from(ledgerAccounts),
    ]);
    return json({
      hasBranch: branchRow.count > 0,
      hasVendor: vendorRow.count > 0,
      hasMenuItem: menuItemRow.count > 0,
      // Owner's own account always counts as 1 — this is "done" only once
      // at least one OTHER staff account (cashier, waiter, manager...) exists.
      hasStaff: staffRow.count > 1,
      hasShiftConfig: shiftRow.count > 0,
      hasChartOfAccounts: ledgerRow.count > 0,
    });
  });
}
