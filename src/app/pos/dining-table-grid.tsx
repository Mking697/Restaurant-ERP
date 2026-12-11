"use client";
import * as React from "react";
import { requestJson, RequestJsonError, useCurrentUser, hasCurrentModule } from "@/lib/current-user";
import { useOrderWriteGuard } from "@/lib/order-write-guard";

type Table = { id: string; tableNo: string; revision: number; evidence: string; status: "OCCUPIED" | "FREE" | "NEEDS_BUSSING" };
type Data = { tables: Table[]; canConfigure: boolean; hasUnconfiguredTables: boolean };
type Intent = { body: string; tableId?: string; hadUnknown?: boolean };
const buttonClass = "rounded-md border px-3 py-2 text-sm disabled:opacity-50";
export function DiningTableGrid({ branchId, refreshToken = 0, disabled = false }: { branchId: string; refreshToken?: number; disabled?: boolean }) {
  const actor = useCurrentUser();
  return <TableGrid key={`${actor.id}:${branchId}:${actor.role}:${actor.moduleAccess.join(",")}`} branchId={branchId} refreshToken={refreshToken} disabled={disabled} />;
}
function TableGrid({ branchId, refreshToken, disabled }: { branchId: string; refreshToken: number; disabled: boolean }) {
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "POS_CASHIER", "POS_WAITER");
  const [data, setData] = React.useState<Data | null>(null);
  const [message, setMessage] = React.useState("");
  const [tableNo, setTableNo] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [, render] = React.useState(0);
  const guard = useOrderWriteGuard<Intent>(`table-grid:${actor.id}:${branchId}`, () => render(n => n + 1));
  const mounted = React.useRef(true), inFlight = React.useRef(false), generation = React.useRef(0);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  const url = `/api/pos/table-status?branchId=${encodeURIComponent(branchId)}`;
  const reload = React.useCallback(async () => {
    const version = ++generation.current;
    if (!allowed || !branchId) return;
    try {
      const result = await requestJson<Data>(`/api/pos/table-status?branchId=${encodeURIComponent(branchId)}`);
      if (mounted.current && generation.current === version) setData(result);
    } catch (err) { if (mounted.current && generation.current === version) { setData(null); setMessage(err instanceof Error ? err.message : "Could not load configured tables"); } }
  }, [branchId, allowed]);
  React.useEffect(() => { void reload(); }, [reload, refreshToken]);
  async function execute(input?: Record<string, unknown>) {
    if (!allowed || disabled || !guard.ready || !mounted.current || inFlight.current) return;
    if (!guard.ref.current) {
      if (!input) return;
      guard.persist({ body: JSON.stringify({ ...input, requestKey: `table-${crypto.randomUUID()}` }) });
    }
    const intent = guard.ref.current!;
    inFlight.current = true; setBusy(true); setMessage("");
    try {
      const result = await requestJson<{ table: { id: string; tableNo: string; revision: number; status: string } }>(url, { method: "POST", body: intent.body });
      const input = JSON.parse(intent.body);
      const verified = input.action === "CLEAR"
        ? result.table?.id === input.tableId && result.table.revision === input.expectedRevision + 1 && result.table.status === "FREE"
        : !!result.table?.id && result.table.tableNo === input.tableNo && result.table.revision === 1 && result.table.status === "NEEDS_BUSSING";
      if (!verified) throw new Error("Unverified table acknowledgment");
      guard.clear();
      if (!mounted.current) return;
      setMessage("Table action confirmed."); setTableNo(""); await reload();
    } catch (err) {
      if (err instanceof RequestJsonError && err.outcome === "rejected" && !intent.hadUnknown) guard.clear();
      else { intent.hadUnknown = true; guard.persist(intent); }
      if (mounted.current) setMessage(guard.ref.current ? "Outcome unknown. Replay the exact table action; do not create a new request." : err instanceof Error ? err.message : "Table action rejected");
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }
  if (!allowed || !branchId) return null;
  const frozen = disabled || busy || !!guard.ref.current || !guard.ready;
  return <section aria-label="Configured dining tables" className="my-4 space-y-3 rounded-md border p-4">
    <h2 className="text-lg font-semibold">Configured tables — occupied / free / needs bussing</h2>
    <p className="text-sm text-muted-foreground">Free requires a staff acknowledgment after service closes or guests move away. Time elapsed never marks a table clean. New tables need an initial clean check.</p>
    {message && <p role="status">{message}</p>}
    <button type="button" className={buttonClass} disabled={busy} onClick={() => void reload()}>Refresh configured tables</button>
    {guard.ref.current && <button type="button" className={buttonClass} disabled={busy || disabled} onClick={() => void execute()}>Replay exact table action</button>}
    {data?.hasUnconfiguredTables && <p role="alert">Some order table labels are not configured. Ask a manager to add those tables; they are not silently treated as free.</p>}
    {data && !data.tables.length && <p>No configured tables. A Branch Manager or Owner can add the actual branch table labels below.</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{data?.tables.map(table => <article key={table.id} className={`rounded-lg border p-3 ${table.status === "FREE" ? "bg-success/10" : table.status === "OCCUPIED" ? "bg-info/10" : "bg-warning/10"}`}>
      <h3 className="font-semibold">Table {table.tableNo}</h3><p>{table.status === "NEEDS_BUSSING" ? "Needs bussing" : table.status === "FREE" ? "Free" : "Occupied"}</p>
      {table.status === "NEEDS_BUSSING" && <button type="button" className={buttonClass} disabled={frozen} onClick={() => void execute({ action: "CLEAR", tableId: table.id, expectedRevision: table.revision, evidence: table.evidence })}>I confirm table is clean</button>}
    </article>)}</div>
    {data?.canConfigure && <div className="flex flex-wrap items-end gap-2"><label>Actual table label<input className="block rounded border p-2" maxLength={40} value={tableNo} disabled={frozen} onChange={event => setTableNo(event.target.value)} /></label><button type="button" className={buttonClass} disabled={frozen || !tableNo.trim()} onClick={() => void execute({ action: "CONFIGURE", tableNo: tableNo.trim() })}>Add configured table</button></div>}
  </section>;
}
