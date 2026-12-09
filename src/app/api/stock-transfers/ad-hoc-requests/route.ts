import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { adHocDispatchRequests } from "@/db/schema/warehouses";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, numeric, string } from "@/lib/server/http";
import { assertModule, assertAnyWarehouseManagerRole, branchScope } from "@/lib/server/permissions";
import { createAdHocDispatchRequest } from "@/lib/server/ad-hoc-dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Nov 2026 (real-use audit, GAP: ad-hoc dispatch with no request at all had
// no guard). GET lists requests scoped to the destination branch — a
// branch-scoped actor (its own Branch Manager) only ever sees requests
// FOR their own branch (never another branch's), matching branchScope's
// existing convention everywhere else; Owner/INVENTORY-at-HQ sees all or
// filters by ?branchId=.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "WAREHOUSE_TRANSFER");
    const scope = branchScope(actor, new URL(request.url).searchParams.get("branchId"));
    const rows = await db.select().from(adHocDispatchRequests)
      .where(scope ? eq(adHocDispatchRequests.branchId, scope) : undefined)
      .orderBy(desc(adHocDispatchRequests.createdAt)).limit(200);
    return json({ requests: rows });
  });
}

// POST creates a new ad-hoc dispatch PROPOSAL (PENDING_APPROVAL) — the
// Warehouse side declaring "I want to send this branch X qty of Y with no
// requisition/indent behind it". It is not itself a dispatch; the real
// stock-transfers POST still requires this to be APPROVED by the
// destination branch's own Branch Manager (or Owner) first.
export async function POST(request: Request) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "WAREHOUSE_TRANSFER");
      // Dec 2026 security-audit fix (CRITICAL): this is the Warehouse side's
      // own proposal ("I want to send this branch X qty of Y") — it must be
      // restricted to a warehouse manager (or Owner), same as the dispatch
      // it ultimately authorizes (see stock-transfers/route.ts). Previously
      // any INVENTORY-module holder, including a plain Branch Manager,
      // could originate one for an arbitrary branch.
      assertAnyWarehouseManagerRole(actor);
      const input = await body(request);
      const branchId = string(input.branchId, "branchId");
      const rawMaterialId = string(input.rawMaterialId, "rawMaterialId");
      const qty = numeric(input.qty, "qty");
      const reasonNote = input.reasonNote === undefined ? "" : string(input.reasonNote, "reasonNote").slice(0, 400);
      return createAdHocDispatchRequest(tx, actor.id, { branchId, rawMaterialId, qty, reasonNote });
    });
    return json({ request: result }, 201);
  });
}
