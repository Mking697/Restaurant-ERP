import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { ledgerDate } from "@/lib/server/accounts-ledger";
import { istDayKey, istDayRange } from "../_aggregation";
import { HttpError } from "@/lib/server/permissions";
import { warehousePurchaseStatusReport } from "@/lib/server/procurement-reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/reports/warehouse-purchase-status?warehouseId=&from=&to() —
// Owner-requested compiled report: what Central Warehouse/Base Kitchen
// purchased from vendors, how much was received vs still pending, and how
// much came up short at GRN quality check. A non-Owner warehouse manager
// MUST pass their own warehouseId (same cross-warehouse-type disclosure
// protection as GET /api/central-purchase/orders).
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const query = new URL(request.url).searchParams;
    const warehouseId = query.get("warehouseId");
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
    const result = await warehousePurchaseStatusReport(db, actor, { warehouseId, range });
    return json(result);
  });
}
