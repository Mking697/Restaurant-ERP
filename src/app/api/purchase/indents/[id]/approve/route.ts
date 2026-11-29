import { eq } from "drizzle-orm";
import { indents } from "@/db/schema/purchase";
import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertCentralStoreAccess } from "@/lib/server/permissions";
import { allowedFields, assertIndentPending } from "@/lib/server/purchase";
import { loadIndent } from "../../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/indents/[id]/approve — Nov 2026: Central Warehouse
// (Owner or a dedicated CENTRAL_STORE_MGR "Warehouse Manager") approval,
// previously Owner-only. A PENDING_APPROVAL indent only ever exists because
// the Owner's own mandatory HO-approval policy (quantity spike or value
// threshold, src/lib/server/business-policy.ts) forced it there — the free,
// no-review path already auto-approves below-threshold indents. So every
// indent reaching this endpoint is, by construction, a mandatory review, and
// self/unauthorized approval by the branch actor who raised it is not
// possible (CENTRAL_STORE_MGR/Owner are distinct roles from every branch
// requester, branchId is null for both). No branchScope() call here —
// CENTRAL_STORE_MGR reviews indents across ALL branches by design, same as
// Owner; branchScope() only special-cases SUPER_ADMIN and would wrongly
// 403 a CENTRAL_STORE_MGR actor (whose own branchId is null) otherwise.
// Approval no longer leads to a vendor Purchase Order — fulfillment is now
// a real Central Warehouse stock-transfer against this indent (see
// src/lib/server/purchase.ts's assertIndentLineFulfillable /
// maybeCloseFulfilledIndent).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertCentralStoreAccess(actor);
      allowedFields(await body(request), []);
      const { id } = await context.params;
      const indent = await loadIndent(tx, id);
      assertIndentPending(indent.status);
      await tx.update(indents).set({ status: "APPROVED", approvedById: actor.id }).where(eq(indents.id, id));
      const [row] = await tx.select().from(indents).where(eq(indents.id, id));
      return { indent: row };
    });
    return json(result);
  });
}
