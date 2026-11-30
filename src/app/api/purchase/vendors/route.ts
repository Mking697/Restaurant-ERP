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
      assertAnyWarehouseManagerRole(actor);
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      const name = string(input.name, "name").slice(0, 200);
      const phoneE164 = string(input.phoneE164, "phoneE164");
      if (!/^\+\d{8,15}$/.test(phoneE164)) throw new HttpError(400, "phoneE164 must be E.164 (e.g. +255****5678)");
      const email = input.email === undefined || input.email === null ? "" : String(input.email).slice(0, 200);
      const tin = input.tin === undefined || input.tin === null ? "" : String(input.tin).slice(0, 50);
      const scope = input.scope === "CENTRAL" ? "CENTRAL" : "STORE";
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
