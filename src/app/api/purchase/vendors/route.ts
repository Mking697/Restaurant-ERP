import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { vendors } from "@/db/schema/vendors";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, assertOwner, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vendor master is a global catalog (not branch-scoped), same convention as
// /api/raw-materials. GET is a read-only lookup for PO/Central-Purchase
// vendor dropdowns, optionally filtered by `scope` (CENTRAL | STORE — see
// src/db/schema/vendors.ts's scope note). POST creates a new vendor —
// previously this route had no writer at all (vendor rows only ever existed
// from a one-time seed); Owner-only, same gate as approve/suspend.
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
      assertOwner(actor);
      assertModule(actor, "PURCHASE_ORDER");
      const input = await body(request);
      const name = string(input.name, "name").slice(0, 200);
      const phoneE164 = string(input.phoneE164, "phoneE164");
      if (!/^\+\d{8,15}$/.test(phoneE164)) throw new HttpError(400, "phoneE164 must be E.164 (e.g. +255712345678)");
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
