import { and, desc, eq, gte, lt } from "drizzle-orm";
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
// query filters narrow the same capped window. Dec 2026 (UI/UX
// simplification audit): optional `from`/`to` (YYYY-MM-DD) date-range
// filter, same shared pattern as other history pages in this app — `to`
// is treated as exclusive-upper-bound-plus-one-day so the whole day is
// included.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertOwner(actor);
    const url = new URL(request.url);
    const branchId = url.searchParams.get("branchId") || undefined;
    const action = url.searchParams.get("action") || undefined;
    const from = url.searchParams.get("from") || undefined;
    const to = url.searchParams.get("to") || undefined;
    const conditions = [
      branchId ? eq(adminAuditLog.branchId, branchId) : undefined,
      action ? eq(adminAuditLog.action, action) : undefined,
      from ? gte(adminAuditLog.createdAt, new Date(`${from}T00:00:00.000Z`)) : undefined,
      to ? lt(adminAuditLog.createdAt, new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000)) : undefined,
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
