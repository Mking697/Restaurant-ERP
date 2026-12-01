import { eq } from "drizzle-orm";
import { indents, indentLines } from "@/db/schema/purchase";
import { db } from "@/db/client";
import { mutate } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertModule, branchScope } from "@/lib/server/permissions";
import { aggregateIndentLinesByMaterial, allowedFields, appliesValueThresholdGate, assertIndentDraft, computeRollingAverages, estimateIndentValueTsh, evaluateIndentSpike } from "@/lib/server/purchase";
import { readBusinessPolicy } from "@/lib/server/business-policy";
import { sendIndentApprovalPing } from "@/lib/server/purchase-notifications";
import { loadIndent } from "../../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/purchase/indents/[id]/submit — DRAFT -> PENDING_APPROVAL or
// DRAFT -> APPROVED (free path), decided by TWO independent real checks:
//
// 1) A rolling-average QUANTITY spike check against actually-posted GRN
//    receipts (AUTOMATION-1c, unchanged — see below).
// 2) An Owner-configurable VALUE threshold (P0 decision, October 31, 2026 —
//    src/lib/server/business-policy.ts). If the Owner has set a TSh value
//    threshold, an indent whose estimated value (latest locked vendor rate
//    x requested qty, per src/lib/server/purchase.ts's estimateIndentValueTsh)
//    is at/above it — OR whose value cannot be fully priced (missing vendor
//    rate) — also routes to PENDING_APPROVAL, even if the quantity-spike
//    check alone would have auto-approved. Either check can force approval;
//    neither can override the other into auto-approving.
//
// Per (branchId, rawMaterialId), computeRollingAverages looks at the
// trailing ROLLING_AVERAGE_WINDOW_DAYS of already-posted GRNs (status
// APPROVED — set only on a real PASS/PARTIAL quality decision, see
// grn-quality.ts). With fewer than ROLLING_AVERAGE_MIN_SAMPLES real receipts
// for a line's material, there is no real average to compare against —
// dailyAvgQtyJson/spikePercent stay null (never fabricated). If ANY
// requested material lacks adequate history, the whole indent takes the
// fail-safe PENDING_APPROVAL path. Only complete baseline coverage allows:
// no line over the fixed >25% threshold (src/db/schema/purchase.ts) takes
// the free APPROVED path (no owner approval needed); any line over 25%
// stores the real per-material snapshot and the highest line's
// spikePercent, and status goes to PENDING_APPROVAL — matching the
// schema's own ">25% spike vs daily average -> owner WhatsApp approval"
// comment. The actual WhatsApp send (AUTOMATION-1b) is a separate,
// still-blocked item and is not touched here.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_INDENT");
      allowedFields(await body(request), []);
      const { id } = await context.params;
      const indent = await loadIndent(tx, id);
      branchScope(actor, indent.branchId);
      assertIndentDraft(indent.status);

      const allLines = await tx
        .select({ lineType: indentLines.lineType, rawMaterialId: indentLines.rawMaterialId, qty: indentLines.qty })
        .from(indentLines)
        .where(eq(indentLines.indentId, id));
      const hasPrepared = allLines.some((l) => l.lineType === "PREPARED");
      const rawLines = allLines.filter((l): l is { lineType: "RAW"; rawMaterialId: string; qty: string } => l.lineType === "RAW");
      const lines = aggregateIndentLinesByMaterial(rawLines);
      const averages = lines.length ? await computeRollingAverages(tx, indent.branchId, lines.map((l) => l.rawMaterialId)) : new Map();
      // Dec 2026 (Requisition -> Indent merge): a PREPARED line has no
      // rolling-average/vendor-rate concept at all (Base Kitchen's own
      // item, not a vendor-purchased raw material) — same as Requisition's
      // own "Owner approves everything" rule, any PREPARED line on this
      // indent forces PENDING_APPROVAL outright, independent of whatever
      // the RAW-side spike/value checks below would have decided on their
      // own.
      const spike = lines.length ? evaluateIndentSpike(lines, averages) : { dailyAvgQtyJson: null, spikePercent: null, hasData: true, isSpike: false };

      const policy = await readBusinessPolicy();
      const valueEstimate = lines.length ? await estimateIndentValueTsh(tx, lines) : { valueTsh: "0.00", allRatesKnown: true };
      const valueGate = appliesValueThresholdGate(valueEstimate, policy.indentValueThresholdTsh);

      const status = hasPrepared || spike.isSpike || !spike.hasData || valueGate ? "PENDING_APPROVAL" : "APPROVED";
      await tx
        .update(indents)
        .set({
          status,
          dailyAvgQtyJson: spike.isSpike ? spike.dailyAvgQtyJson : null,
          spikePercent: spike.isSpike ? spike.spikePercent : null,
        })
        .where(eq(indents.id, id));
      const [row] = await tx.select().from(indents).where(eq(indents.id, id));

      const notes: string[] = [];
      if (hasPrepared) notes.push("This indent includes a PREPARED (Semi-FG) line — those always require Owner approval, same as the retired Requisition system did.");
      if (lines.length) notes.push(!spike.hasData
        ? "Adequate real rolling daily-average data is missing for one or more requested materials (fewer than the minimum historical GRN receipts); retained for approval with spikePercent left null rather than fabricated."
        : spike.isSpike
          ? "Real rolling-average spike detected (>25% over the trailing-window average of actually-posted GRN receipts); routed to owner approval."
          : "Real rolling-average data exists and no line exceeded the 25% spike threshold.");
      if (policy.indentValueThresholdTsh && lines.length) {
        notes.push(!valueEstimate.allRatesKnown
          ? `Estimated indent value could not be fully priced (missing vendor rate for at least one material); routed to owner approval under the configured TSh ${policy.indentValueThresholdTsh} value threshold.`
          : valueGate
            ? `Estimated indent value TSh ${valueEstimate.valueTsh} is at/above the Owner-configured TSh ${policy.indentValueThresholdTsh} threshold; routed to owner approval.`
            : `Estimated indent value TSh ${valueEstimate.valueTsh} is below the Owner-configured TSh ${policy.indentValueThresholdTsh} threshold.`);
      }
      if (status === "APPROVED") notes.push("Auto-approved without owner review.");
      return { indent: row, spikeComputed: spike.hasData, valueEstimate, note: notes.join(" ") };
    });
    // Best-effort owner/approver ping, deliberately AFTER the transaction
    // above has committed (same ordering discipline as
    // task-notifications.ts) — a slow/unconfigured WhatsApp send must never
    // hold the advisory lock or block this response.
    if (result.indent.status === "PENDING_APPROVAL") {
      await sendIndentApprovalPing(db, { indentId: result.indent.id, branchId: result.indent.branchId, spikePercent: result.indent.spikePercent, hasData: result.spikeComputed });
    }
    return json(result);
  });
}
