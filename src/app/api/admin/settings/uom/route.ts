import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { assertOwner } from "@/lib/server/permissions";
import { getUomUnits, setUomUnits } from "@/lib/server/uom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (Owner-requested purchase-flow spec: "UOM ... Should be able to
// define this in the masters"). GET is open to any authenticated user (every
// Item Master / stock-in / receive-stock dropdown across the app reads this
// the same way it used to read the hardcoded list) — it is not sensitive
// data. PATCH (replace the whole list) is Owner-only, same gate as every
// other catalog-shaping action in this app.
export async function GET(request: Request) {
  return api(async () => {
    await requireIdentity(request);
    const units = await getUomUnits();
    return json({ units });
  });
}

export async function PATCH(request: Request) {
  return api(async () => {
    const units = await mutate(request, async (_tx, actor) => {
      assertOwner(actor);
      const input = await body(request);
      return setUomUnits(input.units);
    });
    return json({ units });
  });
}
