import { and, eq } from "drizzle-orm";
import { stockBatches } from "@/db/schema/inventory";
import { batchMovement } from "@/lib/server/stock-batches";
import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertOwner, HttpError } from "@/lib/server/permissions";
import { calendarDate, fields, text } from "@/lib/server/batch-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/inventory/batches/[id]/verify — Owner-only. Two real uses:
// 1) Resolves an UNKNOWN-expiry batch to either a real known expiryDate OR
//    an explicitly verified NON_EXPIRING disposition (original behavior).
// 2) Dec 2026 (Owner-requested: "Owner usko edit kr ske, expire date change
//    kr ske") — CORRECTS an already-DATED/NON_EXPIRING batch's expiry (e.g.
//    a genuine data-entry mistake that wrongly shows "Expired stock"). This
//    is never silent: mandatory evidence is required either way, and the
//    OLD expiryDate/expiryStatus is always captured in the audit metadata
//    alongside the new one, so the correction itself — who, when, why, and
//    exactly what changed — is permanently auditable. Nothing here ever
//    rewrites qtyRemaining or any already-consumed movement; only the
//    expiry disposition changes.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    const result = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      fields(input, ["expiryDate", "nonExpiring", "evidence"]);
      const expiryDate = calendarDate(input.expiryDate);
      const nonExpiring = input.nonExpiring === true;
      if (expiryDate && nonExpiring) throw new HttpError(400, "Choose expiryDate or nonExpiring, not both");
      if (!expiryDate && !nonExpiring) throw new HttpError(400, "Supply a real expiryDate or explicit nonExpiring");
      const evidence = text(input.evidence, "evidence", 2000);
      if (evidence.length < 3) throw new HttpError(400, "Auditable evidence is required");

      const [batch] = await tx.select().from(stockBatches).where(eq(stockBatches.id, id)).limit(1).for("update");
      if (!batch) throw new HttpError(404, "Batch not found");

      const wasUnknown = batch.expiryStatus === "UNKNOWN";
      const expiryStatus = expiryDate ? "DATED" : "NON_EXPIRING";
      if (!wasUnknown && batch.expiryDate === expiryDate && batch.expiryStatus === expiryStatus) throw new HttpError(409, "No change — that is already this batch's saved expiry");

      await tx.update(stockBatches).set({ expiryDate, expiryStatus }).where(and(eq(stockBatches.id, id), eq(stockBatches.expiryStatus, batch.expiryStatus)));
      await batchMovement(tx, id, 0n, { actorId: actor.id, sourceType: wasUnknown ? "BATCH_VERIFY" : "BATCH_EXPIRY_CORRECTION", sourceId: id, evidence }, { expiryDate, expiryStatus, previousExpiryDate: batch.expiryDate, previousExpiryStatus: batch.expiryStatus });
      const [updated] = await tx.select().from(stockBatches).where(eq(stockBatches.id, id));
      return updated;
    });
    return json({ batch: result }, 200);
  });
}
