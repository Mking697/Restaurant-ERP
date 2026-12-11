import { db } from "@/db/client";
import { mutate, requireIdentity } from "@/lib/server/auth";
import { api, body, json } from "@/lib/server/http";
import { listBankReconciliations, queryBranchId, recordBankReconciliation } from "@/lib/server/accounts-ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const query = new URL(request.url).searchParams;
    const result = await listBankReconciliations(db, actor, queryBranchId(query.get("branchId")));
    return json(result);
  });
}
export async function POST(request: Request) {
  return api(async () => {
    const checkpoint = await mutate(request, async (tx, actor) => recordBankReconciliation(tx, actor, await body(request)));
    return json({ checkpoint }, 201);
  });
}
