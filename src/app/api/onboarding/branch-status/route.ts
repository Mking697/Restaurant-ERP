import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertOwner, HttpError } from "@/lib/server/permissions";
import { branches } from "@/db/schema/platform";
import { menuItems } from "@/db/schema/menu";
import { users } from "@/db/schema/auth";
import { branchShifts } from "@/db/schema/shifts";
import { eq, sql } from "drizzle-orm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (GAP fix: real-use audit — "taking a branch from created to can
// actually take an order spans 4+ disconnected screens with no guidance").
// The existing /api/onboarding/status is GLOBAL (restaurant-wide: "has ANY
// branch", "has ANY vendor"...) so it is already fully "done" the moment
// branch #1 is set up — useless guidance for branch #2, #3, #4. This is the
// SAME idea but scoped to one real branchId, checking only what genuinely
// differs per branch: does THIS branch have its own menu items, its own
// staff logins, and its own valid shift configuration. Vendors/chart-of-
// accounts are deliberately NOT repeated here — they are shared HQ-level
// data (see SEED_LEDGER_ACCOUNTS / vendors schema), not branch-scoped, so
// there is nothing per-branch to check for them.
//
// hasShiftConfig trusts "at least one row exists" rather than re-deriving
// the 24h-no-gap rule here, because POST /api/branch-shifts already
// enforces that invariant before any row is ever persisted — a saved row
// for this branch is already guaranteed valid.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertOwner(actor);
    const url = new URL(request.url);
    const branchId = url.searchParams.get("branchId");
    if (!branchId) throw new HttpError(400, "branchId is required");
    const [[branch]] = await Promise.all([
      db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.id, branchId)).limit(1),
    ]);
    if (!branch) throw new HttpError(404, "Branch not found");
    const [[menuItemRow], [staffRow], [shiftRow]] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(menuItems).where(eq(menuItems.branchId, branchId)),
      db.select({ count: sql<number>`count(*)::int` }).from(users).where(eq(users.branchId, branchId)),
      db.select({ count: sql<number>`count(*)::int` }).from(branchShifts).where(eq(branchShifts.branchId, branchId)),
    ]);
    return json({
      branchId,
      branchName: branch.name,
      hasMenuItems: menuItemRow.count > 0,
      hasStaff: staffRow.count > 0,
      hasShiftConfig: shiftRow.count > 0,
    });
  });
}
