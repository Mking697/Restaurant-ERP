import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { ledgerDate } from "@/lib/server/accounts-ledger";
import { istDayKey, istDayRange } from "../_aggregation";
import { HttpError } from "@/lib/server/permissions";
import { indentStatusReport } from "@/lib/server/procurement-reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/reports/indent-status?branchId=&from=&to= — Owner-requested
// compiled report: total indents raised, how many fulfilled/short/pending,
// per branch. `from`/`to` are optional (EAT calendar dates); omit both for
// an all-time total. Real DB-derived shortfall, same definition as the
// Purchase & GRN page's own fulfillment timeline — never a second,
// drifting source of truth.
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const query = new URL(request.url).searchParams;
    const branchId = query.get("branchId");
    const fromRaw = query.get("from"), toRaw = query.get("to");
    let range = null as { start: Date; end: Date } | null;
    if (fromRaw || toRaw) {
      const from = fromRaw ?? istDayKey(new Date(Date.now() - 365 * 86400000));
      const to = toRaw ?? istDayKey(new Date());
      ledgerDate(from); ledgerDate(to);
      const start = istDayRange(new Date(`${from}T12:00:00+03:00`)).start;
      const end = istDayRange(new Date(`${to}T12:00:00+03:00`)).end;
      if (start >= end || end.getTime() - start.getTime() > 367 * 86400000) throw new HttpError(400, "Invalid date range (maximum 366 days)");
      range = { start, end };
    }
    const result = await indentStatusReport(db, actor, { branchId, range });
    return json(result);
  });
}
