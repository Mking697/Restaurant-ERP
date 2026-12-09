import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { warehouses } from "@/db/schema/warehouses";
import { branches } from "@/db/schema/platform";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json, string } from "@/lib/server/http";
import { assertModule, assertOwner, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WAREHOUSE_TYPES = ["CENTRAL", "BRANCH", "BASE_KITCHEN"] as const;

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertModule(actor, "WAREHOUSE_TRANSFER");
    const rows = await db.select().from(warehouses).orderBy(warehouses.type, warehouses.name);
    return json({ warehouses: rows });
  });
}

// Structural/HQ-level, same convention as creating a branch — Owner only.
export async function POST(request: Request) {
  return api(async () => {
    const warehouse = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      const name = string(input.name, "name");
      if (!(WAREHOUSE_TYPES as readonly unknown[]).includes(input.type)) throw new HttpError(400, "Invalid type");
      const type = input.type as (typeof WAREHOUSE_TYPES)[number];
      let branchId: string | null = null;
      if (type === "BRANCH") {
        branchId = string(input.branchId, "branchId");
        if (!(await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, branchId)).limit(1)).length) throw new HttpError(400, "Branch not found");
      } else if (input.branchId !== undefined && input.branchId !== null) {
        throw new HttpError(400, "A CENTRAL or BASE_KITCHEN warehouse cannot have a branchId");
      }
      // Owner's 8-point real-use-audit spec, point #1: the Owner confirmed
      // exactly one Base Kitchen exists — enforced here so a second
      // BASE_KITCHEN warehouse can never be created by mistake (CENTRAL
      // stays unconstrained, matching its existing pre-this-change behavior).
      if (type === "BASE_KITCHEN" && (await tx.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.type, "BASE_KITCHEN")).limit(1)).length) {
        throw new HttpError(409, "A Base Kitchen warehouse already exists — only one is supported");
      }
      const id = randomUUID();
      await tx.insert(warehouses).values({ id, type, branchId, name });
      const [row] = await tx.select().from(warehouses).where(eq(warehouses.id, id));
      return row;
    });
    return json({ warehouse }, 201);
  });
}

// PATCH /api/warehouses — Owner-only: edit a warehouse's address (Dec 2026,
// Owner-requested purchase-flow spec: PO should show the destination's
// detailed address for the vendor). Only address is editable here — type/
// branchId/name stay structural, same convention as raw-materials' own
// narrow PATCH surface.
export async function PATCH(request: Request) {
  return api(async () => {
    const warehouse = await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      const id = string(input.id, "id");
      const address = input.address === undefined || input.address === null ? "" : string(input.address, "address", 500);
      const [existing] = await tx.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Warehouse not found");
      await tx.update(warehouses).set({ address }).where(eq(warehouses.id, id));
      const [row] = await tx.select().from(warehouses).where(eq(warehouses.id, id));
      return row;
    });
    return json({ warehouse });
  });
}
