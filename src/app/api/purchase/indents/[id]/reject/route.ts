import { eq } from "drizzle-orm";
import { indents } from "@/db/schema/purchase";
import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertCentralStoreAccess } from "@/lib/server/permissions";
import { allowedFields, assertIndentPending } from "@/lib/server/purchase";
import { loadIndent } from "../../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/indents/[id]/reject — Nov 2026: Central Warehouse
// (Owner or CENTRAL_STORE_MGR), same rule as approve (see that route's
// comment — every PENDING_APPROVAL indent is a mandatory review by
// construction; no branchScope() — a CENTRAL_STORE_MGR's own branchId is
// null and reviews across all branches, same as Owner).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertCentralStoreAccess(actor);
      allowedFields(await body(request), []);
      const { id } = await context.params;
      const indent = await loadIndent(tx, id);
      assertIndentPending(indent.status);
      await tx.update(indents).set({ status: "REJECTED", approvedById: actor.id }).where(eq(indents.id, id));
      const [row] = await tx.select().from(indents).where(eq(indents.id, id));
      return { indent: row };
    });
    return json(result);
  });
}
