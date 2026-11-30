import { eq } from "drizzle-orm";
import { vendors, vendorReviewEvents, vendorRates } from "@/db/schema/vendors";
import { purchaseOrders, generalPurchaseRequests, vendorInvoices, vendorPayments, debitNotes } from "@/db/schema/purchase";
import { centralPurchaseRequests, centralPurchaseOrders, centralVendorInvoices } from "@/db/schema/central-purchase";
import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/purchase/vendors/[id] — Owner decision (Dec 2026): "vendor
// add ya remove karne ka kaam sirf Central Warehouse ya Base Kitchen
// karega, Branch nahi kar sakta", and remove = a real hard DELETE, not a
// status flip (the Owner explicitly chose this over a safer deactivate,
// after being told the consequence). The one guardrail kept regardless:
// a vendor with ANY real purchase/invoice/payment/debit-note history
// (branch-legacy OR Central/Base-Kitchen) is NEVER actually deletable —
// that would either orphan a real financial document's vendor identity or
// silently fail on the FK constraint; this checks every such table up
// front and blocks with a clear 409 instead. Only vendor-LIFECYCLE rows
// (vendorReviewEvents approve/suspend history, vendorRates locked rates —
// metadata about the vendor itself, not a purchase transaction) are
// cascade-deleted along with the vendor row.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const result = await mutate(request, async (tx, actor) => {
      assertAnyWarehouseManagerRole(actor);
      const { id } = await params;
      const [vendor] = await tx.select({ id: vendors.id, name: vendors.name }).from(vendors).where(eq(vendors.id, id)).limit(1);
      if (!vendor) throw new HttpError(404, "Vendor not found");

      const counts = await Promise.all([
        tx.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.vendorId, id)).limit(1),
        tx.select({ id: generalPurchaseRequests.id }).from(generalPurchaseRequests).where(eq(generalPurchaseRequests.vendorId, id)).limit(1),
        tx.select({ id: vendorInvoices.id }).from(vendorInvoices).where(eq(vendorInvoices.vendorId, id)).limit(1),
        tx.select({ id: vendorPayments.id }).from(vendorPayments).where(eq(vendorPayments.vendorId, id)).limit(1),
        tx.select({ id: debitNotes.id }).from(debitNotes).where(eq(debitNotes.vendorId, id)).limit(1),
        tx.select({ id: centralPurchaseRequests.id }).from(centralPurchaseRequests).where(eq(centralPurchaseRequests.vendorId, id)).limit(1),
        tx.select({ id: centralPurchaseOrders.id }).from(centralPurchaseOrders).where(eq(centralPurchaseOrders.vendorId, id)).limit(1),
        tx.select({ id: centralVendorInvoices.id }).from(centralVendorInvoices).where(eq(centralVendorInvoices.vendorId, id)).limit(1),
      ]);
      const labels = ["branch purchase order(s)", "branch general purchase request(s)", "branch vendor invoice(s)", "branch vendor payment(s)", "branch debit note(s)", "Central/Base Kitchen purchase request(s)", "Central/Base Kitchen purchase order(s)", "Central/Base Kitchen vendor invoice(s)"];
      const hit = counts.findIndex((rows) => rows.length > 0);
      if (hit !== -1) throw new HttpError(409, `Cannot delete "${vendor.name}" — it has ${labels[hit]} on record. Real purchase history is never deleted.`);

      await tx.delete(vendorReviewEvents).where(eq(vendorReviewEvents.vendorId, id));
      await tx.delete(vendorRates).where(eq(vendorRates.vendorId, id));
      await tx.delete(vendors).where(eq(vendors.id, id));
      return { deleted: true, id };
    });
    return json(result);
  });
}
