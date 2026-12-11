import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { adminAuditLog } from "@/db/schema/admin-audit-log";
import { requireIdentity } from "@/lib/server/auth";
import { assertOwner } from "@/lib/server/permissions";
import { api, json } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ROWS = 200;

// Owner-only, read-only listing for the /admin/audit-log page. Newest
// first, capped at MAX_ROWS (no open-ended pagination — this is an
// investigative tool, not a report export). Optional `branchId`/`action`
// query filters narrow the same capped window.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertOwner(actor);
    const url = new URL(request.url);
    const branchId = url.searchParams.get("branchId") || undefined;
    const action = url.searchParams.get("action") || undefined;
    const conditions = [
      branchId ? eq(adminAuditLog.branchId, branchId) : undefined,
      action ? eq(adminAuditLog.action, action) : undefined,
    ].filter((c): c is NonNullable<typeof c> => c !== undefined);
    const rows = await db
      .select()
      .from(adminAuditLog)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminAuditLog.createdAt))
      .limit(MAX_ROWS);
    const result = json({ rows, cap: MAX_ROWS });
    result.headers.set("Cache-Control", "no-store");
    return result;
  });
}
