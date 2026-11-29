import { eq } from "drizzle-orm";
import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertOwner, HttpError } from "@/lib/server/permissions";
import { vendors } from "@/db/schema/vendors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/vendors/[id]/rescope — Owner-only. Moves a vendor
// between CENTRAL (bulk raw-material, Central Purchase only) and STORE
// (branch-level General Purchase only). See src/db/schema/vendors.ts.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const vendor = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      if (input.scope !== "CENTRAL" && input.scope !== "STORE") throw new HttpError(400, "scope must be CENTRAL or STORE");
      const [existing] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Vendor not found");
      await tx.update(vendors).set({ scope: input.scope }).where(eq(vendors.id, id));
      const [updated] = await tx.select().from(vendors).where(eq(vendors.id, id));
      return updated;
    });
    return json({ vendor });
  });
}
