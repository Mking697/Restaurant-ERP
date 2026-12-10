import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { vendors } from "@/db/schema/vendors";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertAnyWarehouseManagerRole, assertModule, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vendor master is a global catalog (not branch-scoped), same convention as
// /api/raw-materials. GET is a read-only lookup for PO/Central-Purchase
// vendor dropdowns, optionally filtered by `scope` (CENTRAL | STORE — see
// src/db/schema/vendors.ts's scope note).
//
// Owner decision (Dec 2026, reversing the Nov 2026 real-use-audit
// widening documented below): a Branch can no longer propose a vendor at
// all, even a STORE-scope one. Vendor onboarding (create) is Central
// Warehouse / Base Kitchen / Owner ONLY, same gate as every other vendor-
// identity-changing action on this file (see DELETE below) — "vendor add
// ya remove karne ka kaam sirf Central Warehouse ya Base Kitchen karega,
// Branch nahi kar sakta", verbatim. The prior (Nov 2026) widening comment
// is kept only as history of why POST used to be looser; it no longer
// describes current behaviour.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "PURCHASE_ORDER");
    const scopeParam = new URL(request.url).searchParams.get("scope");
    if (scopeParam && scopeParam !== "CENTRAL" && scopeParam !== "STORE") throw new HttpError(400, "Invalid scope filter");
    const rows = await db
      .select({ id: vendors.id, name: vendors.name, phoneE164: vendors.phoneE164, email: vendors.email, tin: vendors.tin, status: vendors.status, approvedBranchId: vendors.approvedBranchId, approvedCategory: vendors.approvedCategory, scope: vendors.scope, contactPerson: vendors.contactPerson, address: vendors.address, vrn: vendors.vrn, currency: vendors.currency, paymentTerms: vendors.paymentTerms, bankDetails: vendors.bankDetails })
      .from(vendors)
      .where(scopeParam ? eq(vendors.scope, scopeParam as "CENTRAL" | "STORE") : undefined)
      .orderBy(vendors.name);
    return json({ vendors: rows });
  });
}

export async function POST(request: Request) {
  return api(async () => {
    const vendor = await mutate(request, async (tx, actor) => {
      assertAnyWarehouseManagerRole(actor);
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      const name = string(input.name, "name").slice(0, 200);
      const phoneE164 = string(input.phoneE164, "phoneE164");
      if (!/^\+\d{8,15}$/.test(phoneE164)) throw new HttpError(400, "phoneE164 must be E.164 (e.g. +255****5678)");
      const email = input.email === undefined || input.email === null ? "" : String(input.email).slice(0, 200);
      const tin = input.tin === undefined || input.tin === null ? "" : String(input.tin).slice(0, 50);
      const scope = input.scope === "CENTRAL" ? "CENTRAL" : "STORE";
      // Dec 2026 (Owner-requested Vendor Master addition): same optional-
      // free-text convention as email/tin above — every field defaults to
      // "" (or TZS for currency) when omitted, never required, so every
      // existing caller of this route keeps working unchanged.
      const contactPerson = input.contactPerson === undefined || input.contactPerson === null ? "" : String(input.contactPerson).slice(0, 200);
      const address = input.address === undefined || input.address === null ? "" : String(input.address).slice(0, 500);
      const vrn = input.vrn === undefined || input.vrn === null ? "" : String(input.vrn).slice(0, 50);
      const currency = input.currency === "USD" || input.currency === "EUR" ? input.currency : "TZS";
      const paymentTerms = input.paymentTerms === undefined || input.paymentTerms === null ? "" : String(input.paymentTerms).slice(0, 200);
      const bankDetails = input.bankDetails === undefined || input.bankDetails === null ? "" : String(input.bankDetails).slice(0, 500);
      const [existing] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.phoneE164, phoneE164)).limit(1);
      if (existing) throw new HttpError(409, "A vendor with this phone number already exists");
      const id = randomUUID();
      await tx.insert(vendors).values({ id, name, phoneE164, email, tin, scope, status: "DRAFT", contactPerson, address, vrn, currency, paymentTerms, bankDetails });
      const [row] = await tx.select().from(vendors).where(eq(vendors.id, id));
      return row;
    });
    return json({ vendor }, 201);
  });
}

// PATCH /api/purchase/vendors/[id] — Dec 2026 (Owner-requested Vendor
// Master addition): edit the free-text profile fields added above after
// the vendor already exists (the create form only captures them once).
// Gated the same as POST (Central/Base Kitchen warehouse manager or
// Owner) — editing a vendor's own details is the same trust level as
// onboarding one, not a lighter or heavier gate.
export async function PATCH(request: Request) {
  return api(async () => {
    const vendor = await mutate(request, async (tx, actor) => {
      assertAnyWarehouseManagerRole(actor);
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      const id = string(input.id, "id");
      const [existing] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Vendor not found");
      const patch: Partial<typeof vendors.$inferInsert> = {};
      // Dec 2026 (Owner-requested Vendor Master page): previously name/
      // phoneE164/tin could only be set once at creation — the Owner asked
      // for a real Vendor Master where "sab kuchh" (everything) is
      // editable later too. phoneE164 keeps the same E.164 shape check and
      // same-phone-taken-by-another-vendor guard as POST above.
      if (input.name !== undefined) patch.name = String(input.name).slice(0, 200);
      if (input.phoneE164 !== undefined) {
        const phoneE164 = String(input.phoneE164);
        if (!/^\+\d{8,15}$/.test(phoneE164)) throw new HttpError(400, "phoneE164 must be E.164 (e.g. +255****5678)");
        const [taken] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.phoneE164, phoneE164)).limit(1);
        if (taken && taken.id !== id) throw new HttpError(409, "A vendor with this phone number already exists");
        patch.phoneE164 = phoneE164;
      }
      if (input.contactPerson !== undefined) patch.contactPerson = String(input.contactPerson).slice(0, 200);
      if (input.address !== undefined) patch.address = String(input.address).slice(0, 500);
      if (input.vrn !== undefined) patch.vrn = String(input.vrn).slice(0, 50);
      if (input.currency !== undefined) { if (!["TZS", "USD", "EUR"].includes(String(input.currency))) throw new HttpError(400, "currency must be TZS, USD or EUR"); patch.currency = input.currency as "TZS" | "USD" | "EUR"; }
      if (input.paymentTerms !== undefined) patch.paymentTerms = String(input.paymentTerms).slice(0, 200);
      if (input.bankDetails !== undefined) patch.bankDetails = String(input.bankDetails).slice(0, 500);
      if (input.email !== undefined) patch.email = String(input.email).slice(0, 200);
      if (input.tin !== undefined) patch.tin = String(input.tin).slice(0, 50);
      if (!Object.keys(patch).length) throw new HttpError(400, "No fields to update");
      await tx.update(vendors).set(patch).where(eq(vendors.id, id));
      const [row] = await tx.select().from(vendors).where(eq(vendors.id, id));
      return row;
    });
    return json({ vendor });
  });
}
