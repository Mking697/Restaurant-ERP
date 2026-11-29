import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { vendors } from "@/db/schema/vendors";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertCentralStoreAccess, assertModule, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vendor master is a global catalog (not branch-scoped), same convention as
// /api/raw-materials. GET is a read-only lookup for PO/Central-Purchase
// vendor dropdowns, optionally filtered by `scope` (CENTRAL | STORE — see
// src/db/schema/vendors.ts's scope note). POST creates a new vendor —
// Nov 2026 (real-use audit): widened from Owner-only to any actor holding
// PURCHASE_ORDER (Branch Manager, a dedicated Purchaser, or Owner) — a
// vendor someone needs mid-PO shouldn't require waiting on the Owner to
// come online. Safe because creation only ever produces a DRAFT row;
// approveVendor (vendors/[id]/approve/route.ts) stays strictly Owner-only,
// and assertVendorEligible (vendor-approval.ts) already hard-blocks any
// real PO/indent submit against a non-APPROVED vendor with a clear 409 —
// widening who can PROPOSE a vendor never widens who can let one start
// receiving real purchases. The GET list below is intentionally
// unfiltered by status (a DRAFT vendor DOES appear) so the PO screen can
// label it "pending approval" instead of the vendor silently vanishing.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const scopeParam = new URL(request.url).searchParams.get("scope");
    if (scopeParam && scopeParam !== "CENTRAL" && scopeParam !== "STORE") throw new HttpError(400, "Invalid scope filter");
    const rows = await db
      .select({ id: vendors.id, name: vendors.name, phoneE164: vendors.phoneE164, email: vendors.email, tin: vendors.tin, status: vendors.status, approvedBranchId: vendors.approvedBranchId, approvedCategory: vendors.approvedCategory, scope: vendors.scope })
      .from(vendors)
      .where(scopeParam ? eq(vendors.scope, scopeParam as "CENTRAL" | "STORE") : undefined)
      .orderBy(vendors.name);
    return json({ vendors: rows });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const vendor = await mutate(request, async (tx, actor) => {
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      const name = string(input.name, "name").slice(0, 200);
      const phoneE164 = string(input.phoneE164, "phoneE164");
      if (!/^\+\d{8,15}$/.test(phoneE164)) throw new HttpError(400, "phoneE164 must be E.164 (e.g. +255712345678)");
      const email = input.email === undefined || input.email === null ? "" : String(input.email).slice(0, 200);
      const tin = input.tin === undefined || input.tin === null ? "" : String(input.tin).slice(0, 50);
      // Nov 2026: any PURCHASE_ORDER holder may propose a STORE-scope vendor
      // (the only kind a branch/PO screen ever needs); a CENTRAL-scope
      // vendor (Central Warehouse purchasing) still requires the same
      // Owner/CENTRAL_STORE_MGR authority every other central-purchase
      // route already requires — never silently downgraded by this widening.
      const scope = input.scope === "CENTRAL" ? "CENTRAL" : "STORE";
      if (scope === "CENTRAL") assertCentralStoreAccess(actor);
      const [existing] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.phoneE164, phoneE164)).limit(1);
      if (existing) throw new HttpError(409, "A vendor with this phone number already exists");
      const id = randomUUID();
      await tx.insert(vendors).values({ id, name, phoneE164, email, tin, scope, status: "DRAFT" });
      const [row] = await tx.select().from(vendors).where(eq(vendors.id, id));
      return row;
    });
    return json({ vendor }, 201);
  });
}
