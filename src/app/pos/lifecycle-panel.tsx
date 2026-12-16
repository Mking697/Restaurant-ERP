"use client";
import * as React from "react";
import { requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { PosTicketPreview } from "@/components/pos-ticket-preview";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DiningTableGrid } from "./dining-table-grid";
import { elapsedMinutes, ticketUrgency, urgencyBadgeClass, urgencyCardClass } from "@/lib/ticket-urgency";

type DraftPayload = { channel: string; tableNo?: string; counterNo?: string; customerPhone?: string; customerName?: string; tenderType?: string; tenderCurrencyCode?: string; lines: { menuItemId: string; qty: number }[] };
type Draft = { id: string; branchId: string; status: string; revision: number; payload: DraftPayload; orderId: string | null };
type Event = { id: string; action: string; actorId: string; createdAt: string; revision: number; reason?: string };
type Ticket = { id: string; branchId: string; status: string; revision: number; ticketNumber: string; allowedActions: string[]; createdAt?: string };
type LifecycleOrder = { id: string; branchId: string; orderNumber: string; tableNo: string; channel: string; operatingConcept: string; status: string; serviceStatus: string; revision: number; readyForBilling?: boolean; tickets: Ticket[]; history: Event[] };
type LifecycleData = { drafts: Draft[]; orders: LifecycleOrder[]; visibilityScope: "actual" | "access-filtered"; limit: number; truncated: boolean; capabilities: { canCashier: boolean; canCancel: boolean; canPrepare: boolean } };
export type LifecyclePending = { identity: string; branchId: string; entityId: string; action: string; url: string; method: string; body: string; hadUnknown?: boolean };
type MenuOption = { id: string; branchId: string; name: string; isActive: boolean; isSellable: boolean };
type Props = {
  refreshToken?: number;
  branchId: string; branchName: string; operatingConcept: string; identity: string; allowed: boolean; canMutate: boolean;
  menuOptions: MenuOption[]; menuLoading: boolean; menuError: string; currencyCodes: string[];
  pendingIntent: React.MutableRefObject<LifecyclePending | null>;
  acquireMutation: (kind: "lifecycle") => boolean; releaseMutation: (kind: "lifecycle") => void;
  onPendingChange: (pending: boolean) => void; onChanged: () => Promise<unknown>;
};
const inputClass = "w-full rounded-md border bg-card px-3 py-2 text-sm";
const buttonClass = "rounded-md border px-3 py-2 text-sm disabled:opacity-50";
// Dec 2026 (UX): common cancellation reasons as one-tap presets -- still a
// free-text field underneath, a chip only pre-fills it (fully editable).
const CANCEL_REASON_PRESETS = ["Wrong item", "Customer complaint", "Staff meal", "Duplicate order"];
const freshPayload = (): DraftPayload => ({ channel: "DINE_IN", tableNo: "", counterNo: "COUNTER_1", lines: [] });
// Dec 2026 (Owner-requested: "ye sb kya likh kr aa rha hia, aasan samajh
// me aana chahiye"): plain-language labels for channel/action codes shown
// to staff. The raw code stays in the DOM too (title attribute / parens in
// the collapsed technical-details section) so nothing is actually hidden —
// only the DEFAULT, visible wording changed.
const CHANNEL_LABELS: Record<string, string> = { DINE_IN: "Dine-in", TAKEAWAY: "Takeaway", PIKI: "Piki delivery", BOLT_FOOD: "Bolt Food", SELCOM_DUKA: "Selcom Duka", KUKURICO: "Kukurico", SWIGGY: "Swiggy", ZOMATO: "Zomato" };
const channelLabel = (value: string) => CHANNEL_LABELS[value] ?? value;
const ACTION_LABELS: Record<string, string> = { CREATE: "Order created", DISPATCH: "Sent to kitchen", CLOSE: "Service closed", CANCEL: "Order cancelled", SETTLE: "Payment settled", VOIDED: "Order cancelled" };
const actionLabel = (value: string) => ACTION_LABELS[value] ?? value.replace(/_/g, " ").toLowerCase().replace(/^./, c => c.toUpperCase());

export function PosLifecyclePanel(props: Props) {
  const actor = useCurrentUser();
  const owner = actor.role === "SUPER_ADMIN";
  const { branchId, identity, pendingIntent } = props;
  const context = JSON.stringify([identity, branchId, props.allowed]);
  const liveContext = React.useRef(context);
  liveContext.current = context;
  const loadedContext = React.useRef("");
  const [loadedData, setData] = React.useState<LifecycleData | null>(null);
  const data = loadedContext.current === context ? loadedData : null;
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [includeClosed, setIncludeClosed] = React.useState(false);
  const [editing, setEditing] = React.useState<Draft | "NEW" | null>(null);
  const [payload, setPayload] = React.useState<DraftPayload>(freshPayload);
  const [busy, setBusy] = React.useState(false);
  const [ticketId, setTicketId] = React.useState<string | null>(null);
  const [tableTargets, setTableTargets] = React.useState<Record<string, string>>({});
  const [cancelling, setCancelling] = React.useState<{ kind: "DRAFT" | "ORDER"; id: string; branchId: string; revision: number } | null>(null);
  const [reason, setReason] = React.useState("");
  const inFlight = React.useRef(false);
  const mounted = React.useRef(true);
  const generation = React.useRef(0);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  const menu = props.menuOptions.filter(item => item.branchId === branchId && item.isActive && item.isSellable);
  const pending = pendingIntent.current;
  const ownPending = pending?.identity === identity && pending.branchId === branchId;
  const frozen = busy || !!pending;
  const ready = props.allowed && props.canMutate && !!branchId && !!data?.capabilities.canCashier && !loading && !error;
  const reload = React.useCallback(async () => {
    const version = ++generation.current;
    setLoading(true); setData(null); setError(""); setTicketId(null); setEditing(null); setCancelling(null); setReason("");
    if (!props.allowed) { setLoading(false); return false; }
    try {
      const result = await requestJson<LifecycleData>(`/api/pos/lifecycle?${branchId ? `branchId=${encodeURIComponent(branchId)}&` : ""}includeClosed=${includeClosed}`);
      if (!mounted.current || liveContext.current !== context || version !== generation.current) return false;
      if (!Array.isArray(result.drafts) || !Array.isArray(result.orders) || !Number.isInteger(result.limit) || result.limit < 1 || typeof result.truncated !== "boolean" || !result.capabilities || typeof result.capabilities.canCashier !== "boolean" || typeof result.capabilities.canCancel !== "boolean" || result.visibilityScope !== (owner ? "actual" : "access-filtered")) throw new Error("Unverified lifecycle response. Reload safely.");
      loadedContext.current = context;
      setData(result);
      return true;
    } catch (err) { if (mounted.current && liveContext.current === context && version === generation.current) setError(err instanceof Error ? err.message : "Could not load lifecycle."); return false; }
    finally { if (mounted.current && liveContext.current === context && version === generation.current) setLoading(false); }
  }, [branchId, includeClosed, props.allowed, context, owner]);
  React.useEffect(() => { void reload(); return () => { generation.current++; }; }, [reload, props.refreshToken]);

  async function mutate(entityId: string, action: string, url: string, method: string, body: Record<string, unknown>) {
    if (!mounted.current || liveContext.current !== context || !ready || frozen || inFlight.current || pendingIntent.current || !props.acquireMutation("lifecycle")) return;
    const intent: LifecyclePending = { identity, branchId, entityId, action, url, method, body: JSON.stringify({ ...body, [action === "CHANGE_TABLE" ? "idempotencyKey" : "requestKey"]: `pos-life-${Date.now()}-${Math.random().toString(36).slice(2)}` }) };
    pendingIntent.current = intent;
    await execute(intent);
  }
  async function execute(intent: LifecyclePending) {
    inFlight.current = true; setBusy(true); setMessage(""); props.onPendingChange(true);
    try {
      const result = await requestJson<{ draft?: Draft; ticket?: Ticket; order?: LifecycleOrder }>(intent.url, { method: intent.method, body: intent.body });
      if (!mounted.current || liveContext.current !== context || pendingIntent.current !== intent) { intent.hadUnknown = true; return; }
      const entity = intent.action.endsWith("DRAFT") ? result.draft : intent.action === "SERVE" ? result.ticket : result.order;
      const expectedRevision = JSON.parse(intent.body).expectedRevision ?? 0;
      const expectedStatus: Record<string, string> = { CREATE_DRAFT: "DRAFT", EDIT_DRAFT: "DRAFT", DISPATCH_DRAFT: "DISPATCHED", CANCEL_DRAFT: "CANCELLED", SERVE: "SERVED", CANCEL: "VOIDED", CHANGE_TABLE: "OPEN" };
      if (!entity?.id || (intent.entityId !== "NEW" && entity.id !== intent.entityId) || entity.branchId !== intent.branchId || !Number.isInteger(entity.revision) || entity.revision <= expectedRevision || (intent.action === "CLOSE" ? result.order?.serviceStatus !== "CLOSED" : entity.status !== expectedStatus[intent.action])) throw new Error("Unverified lifecycle acknowledgment.");
      pendingIntent.current = null;
      if (!mounted.current || liveContext.current !== context) return;
      setMessage("Action confirmed. Reloading current work; do not submit it again.");
      // Refresh failures cannot change the already verified write outcome.
      try {
        const refreshed = await reload();
        const parentRefreshed = await props.onChanged();
        if (mounted.current && liveContext.current === context) setMessage(refreshed && parentRefreshed !== false ? "Action confirmed. Current work refreshed." : "Action confirmed, but refresh failed. Reload current work; do not submit the action again.");
      } catch {
        if (mounted.current && liveContext.current === context) setMessage("Action confirmed, but refresh failed. Reload current work; do not submit the action again.");
      }
    } catch (err) {
      if (!mounted.current || liveContext.current !== context || pendingIntent.current !== intent) { intent.hadUnknown = true; return; }
      if (err instanceof RequestJsonError && err.outcome === "rejected" && !intent.hadUnknown) { pendingIntent.current = null; props.releaseMutation("lifecycle"); props.onPendingChange(false); }
      else intent.hadUnknown = true;
      if (mounted.current && liveContext.current === context) {
        setMessage(pendingIntent.current ? "Outcome unknown. Replay the exact lifecycle request; never create a duplicate." : err instanceof Error ? err.message : "Action rejected.");
        if (err instanceof RequestJsonError && [401, 403, 404, 409].includes(err.status ?? 0)) await reload();
      }
    } finally { if (!pendingIntent.current) { props.releaseMutation("lifecycle"); props.onPendingChange(false); } inFlight.current = false; if (mounted.current && liveContext.current === context) setBusy(false); }
  }
  async function saveDraft() {
    if (!editing || props.menuLoading || props.menuError || !payload.lines.length || payload.lines.some(line => !menu.some(item => item.id === line.menuItemId) || !Number.isInteger(line.qty) || line.qty < 1 || line.qty > 500)) return;
    const create = editing === "NEW";
    await mutate(create ? "NEW" : editing.id, create ? "CREATE_DRAFT" : "EDIT_DRAFT", create ? "/api/pos/drafts" : `/api/pos/drafts/${encodeURIComponent(editing.id)}`, create ? "POST" : "PATCH", create ? { branchId, payload } : { payload, expectedRevision: editing.revision });
  }
  function beginCancellation(target: { id: string; branchId: string; revision: number }, kind: "DRAFT" | "ORDER") {
    if (!ready || frozen || target.branchId !== branchId || (kind === "ORDER" && !data?.capabilities.canCancel)) return;
    setCancelling({ ...target, kind }); setReason("");
  }
  async function cancel() {
    if (!cancelling || cancelling.branchId !== branchId || reason.trim().length < 3 || reason.trim().length > 500 || (cancelling.kind === "ORDER" && !data?.capabilities.canCancel)) return;
    await mutate(cancelling.id, cancelling.kind === "DRAFT" ? "CANCEL_DRAFT" : "CANCEL", cancelling.kind === "DRAFT" ? `/api/pos/drafts/${encodeURIComponent(cancelling.id)}/cancel` : `/api/pos/orders/${encodeURIComponent(cancelling.id)}/lifecycle`, "POST", { expectedRevision: cancelling.revision, reason: reason.trim(), ...(cancelling.kind === "ORDER" ? { action: "CANCEL" } : {}) });
  }

  if (!props.allowed) return <p role="alert">POS / Cashier permission is required.</p>;
  return <section aria-label="Draft and table lifecycle" className="my-4 space-y-3 rounded-md border p-4">
    <h2 className="text-lg font-semibold">Drafts / Tables / Service</h2>
    <DiningTableGrid branchId={branchId} refreshToken={props.refreshToken} disabled={!ready || frozen} />
    <p>Branch: {props.branchName || "All branches — select an explicit branch to mutate"}. Concept: {branchId ? props.operatingConcept : "target order snapshot"}.</p>
    <p className="text-sm">Drafts do not deduct stock, COGS or revenue and create no tickets or receipts. Dispatch validates current stock and sellability. FAST_FOOD and non-dine-in are payment-first; only CONVENTIONAL dine-in opens unpaid.</p>
    <label><input type="checkbox" checked={includeClosed} disabled={frozen} onChange={event => setIncludeClosed(event.target.checked)} /> Include closed / cancelled history</label>
    <button className={buttonClass} disabled={loading || busy} onClick={() => void reload()}>Reload lifecycle</button>
    {loading && <p role="status">Loading drafts and service work…</p>}
    {error && <p role="alert">{error} Reload lifecycle before trying again.</p>}
    {loadedContext.current === context && message && <p role="status">{message}</p>}
    {pending && <p role="alert">{ownPending ? "Outcome unknown. Frozen exact request; do not create a duplicate." : "An unresolved mutation belongs to a different authority or branch. Return to its original context; no new mutation is allowed."}</p>}
    {ownPending && <button className={buttonClass} disabled={busy || !props.allowed || !props.canMutate} onClick={() => { const intent = pendingIntent.current; if (!mounted.current || liveContext.current !== context || inFlight.current || !intent || intent.identity !== identity || intent.branchId !== branchId || !props.allowed || !props.canMutate || !props.acquireMutation("lifecycle")) return; return execute(intent); }}>Replay exact lifecycle request</button>}
    {data && <p className="text-sm">{data.visibilityScope === "actual" ? "Actual scope" : "Access-filtered, not actual branch totals"}. Backend bound: {data.limit}. {data.truncated ? "Results truncated; narrow the branch scope." : "No truncation reported."}</p>}
    <button className={buttonClass} disabled={!ready || frozen || props.menuLoading || !!props.menuError || !menu.length} onClick={() => { if (!ready || frozen) return; setEditing("NEW"); setPayload({ ...freshPayload(), lines: menu[0] ? [{ menuItemId: menu[0].id, qty: 1 }] : [] }); }}>New draft</button>
    {props.menuLoading && <p>Loading branch menu…</p>}{props.menuError && <p role="alert">{props.menuError}</p>}
    {!props.menuLoading && branchId && !menu.length && <p>No same-branch sellable menu items.</p>}
    {data && editing && <div className="space-y-3 rounded border p-3"><h3>{editing === "NEW" ? "New draft" : `Edit draft ${editing.id} (revision ${editing.revision})`}</h3>
      <fieldset disabled={frozen || !ready} className="space-y-2">
        <label>Channel<Select value={payload.channel} onChange={event => setPayload({ ...payload, channel: event.target.value })}>{["DINE_IN", "TAKEAWAY", "PIKI", "BOLT_FOOD", "SELCOM_DUKA", "KUKURICO"].map(value => <option key={value}>{value}</option>)}</Select></label>
        <label>Table<Input value={payload.tableNo ?? ""} onChange={event => setPayload({ ...payload, tableNo: event.target.value })} /></label>
        <label>Counter<Select value={payload.counterNo ?? "COUNTER_1"} onChange={event => setPayload({ ...payload, counterNo: event.target.value })}>{["COUNTER_1", "COUNTER_2"].map(value => <option key={value}>{value}</option>)}</Select></label>
        <label>Tender (optional until dispatch)<Select value={payload.tenderType ?? ""} onChange={event => setPayload({ ...payload, tenderType: event.target.value || undefined })}><option value="">Not recorded</option>{["CASH", "UPI", "CREDIT_CARD", "DEBIT_CARD"].map(value => <option key={value} value={value}>{value === "UPI" ? "Mobile Money" : value}</option>)}</Select></label>
        <label>Tender currency<Select value={payload.tenderCurrencyCode ?? "INR"} onChange={event => setPayload({ ...payload, tenderCurrencyCode: event.target.value })}>{props.currencyCodes.map(value => <option key={value} value={value}>{value === "INR" ? "TZS (TSh)" : value}</option>)}</Select></label>
        {payload.lines.map((line, index) => <div key={index} className="flex gap-2"><label>Item<Select value={line.menuItemId} onChange={event => setPayload({ ...payload, lines: payload.lines.map((row, i) => i === index ? { ...row, menuItemId: event.target.value } : row) })}>{!menu.some(item => item.id === line.menuItemId) && <option value={line.menuItemId}>Unavailable item — replace before save</option>}{menu.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label><label>Quantity<Input type="number" min={1} max={500} value={line.qty} onChange={event => setPayload({ ...payload, lines: payload.lines.map((row, i) => i === index ? { ...row, qty: Number(event.target.value) } : row) })} /></label><button className={buttonClass} onClick={() => setPayload({ ...payload, lines: payload.lines.filter((_, i) => i !== index) })}>Remove draft line</button></div>)}
        <button className={buttonClass} disabled={!menu.length} onClick={() => setPayload({ ...payload, lines: [...payload.lines, { menuItemId: menu[0]?.id ?? "", qty: 1 }] })}>Add draft line</button>
      </fieldset>
      <button className={buttonClass} disabled={frozen || !ready || !payload.lines.length} onClick={saveDraft}>Save draft</button>
      <button className={buttonClass} disabled={frozen} onClick={() => setEditing(null)}>Dismiss editor</button>
    </div>}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
    {data?.drafts.map(draft => <article key={draft.id} className="space-y-2 rounded-xl border bg-card p-4 shadow-sm shadow-black/5 transition-shadow hover:shadow-md hover:shadow-black/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-lg font-bold">{draft.payload.channel === "DINE_IN" ? `Table ${draft.payload.tableNo || "—"}` : channelLabel(draft.payload.channel)}</p>
          <p className="text-sm text-muted-foreground">Draft order, not sent to kitchen yet{draft.orderId ? " — already dispatched" : ""}</p>
        </div>
        <span title={draft.status} className={`rounded-full px-3 py-1 text-xs font-semibold ${draft.status === "DRAFT" ? "bg-amber-100 text-amber-800" : draft.status === "CANCELLED" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>{draft.status === "DRAFT" ? "Not yet sent" : draft.status === "CANCELLED" ? "Cancelled" : draft.status}</span>
      </div>
      {draft.status === "DRAFT" && <div className="flex flex-wrap gap-2">
        <button className={buttonClass} disabled={!ready || frozen || draft.branchId !== branchId} onClick={() => { if (!ready || frozen || draft.branchId !== branchId) return; setEditing(draft); setPayload(JSON.parse(JSON.stringify(draft.payload))); }}>Edit draft</button>
        <button className={buttonClass} disabled={!ready || frozen || draft.branchId !== branchId} onClick={() => { if (draft.branchId !== branchId) return; return mutate(draft.id, "DISPATCH_DRAFT", `/api/pos/drafts/${encodeURIComponent(draft.id)}/dispatch`, "POST", { expectedRevision: draft.revision }); }}>Dispatch draft</button>
        <button className={buttonClass} disabled={!ready || frozen || draft.branchId !== branchId} onClick={() => beginCancellation(draft, "DRAFT")}>Cancel draft</button>
      </div>}
      <p className="text-xs text-muted-foreground">"Dispatch draft" locks the items in, reserves stock and sends it to the kitchen. If payment is needed first, it is recorded before that happens.</p>
      <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Technical details</summary>Draft ID {draft.id}; branch {draft.branchId}; status {draft.status}; revision {draft.revision}.</details>
    </article>)}
    {data?.orders.map(order => {
      const active = order.serviceStatus === "ACTIVE" && order.status !== "VOIDED";
      const allServed = order.tickets.filter(ticket => ticket.status !== "CANCELLED").every(ticket => ticket.status === "SERVED");
      const canClose = active && order.status === "PAID" && order.tickets.length > 0 && allServed;
      const targetMatches = order.branchId === branchId;
      const paidLabel = order.status === "PAID" ? "Paid" : order.status === "VOIDED" ? "Cancelled" : order.status === "COMPLETED" ? "Paid" : "Unpaid";
      const serviceLabel = order.serviceStatus === "ACTIVE" ? "In service" : order.serviceStatus === "CLOSED" ? "Closed" : order.serviceStatus;
      // Dec 2026 (shared ticket-urgency convention): escalate the WHOLE
      // order card once its oldest unserved ticket crosses the amber/red
      // thresholds -- same convention as Kitchen and Waiter.
      const ticketAges = order.tickets.filter(ticket => ticket.createdAt && ticket.status !== "SERVED" && ticket.status !== "CANCELLED").map(ticket => elapsedMinutes(ticket.createdAt!, Date.now()));
      const orderUrgency = ticketUrgency(ticketAges.length ? Math.max(...ticketAges) : 0);
      return <article key={order.id} className={`space-y-3 rounded-xl border bg-card p-4 shadow-sm shadow-black/5 transition-shadow hover:shadow-md hover:shadow-black/10 ${urgencyCardClass(orderUrgency)}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-lg font-bold">{order.channel === "DINE_IN" ? `Table ${order.tableNo || "—"}` : channelLabel(order.channel)}</p>
            <p title={order.operatingConcept} className="text-sm text-muted-foreground">Order {order.orderNumber}{order.channel === "DINE_IN" ? ` · ${channelLabel(order.channel)}` : order.tableNo ? ` · Table ${order.tableNo}` : ""}</p>
          </div>
          <div className="flex gap-2">
            {order.readyForBilling && <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-primary animate-pulse">Ready for billing</span>}
            <span title={order.status} className={`rounded-full px-3 py-1 text-xs font-semibold ${paidLabel === "Paid" ? "bg-emerald-100 text-emerald-800" : paidLabel === "Cancelled" ? "bg-destructive/10 text-destructive" : "bg-amber-100 text-amber-800"}`}>{paidLabel}</span>
            <span title={order.serviceStatus} className={`rounded-full px-3 py-1 text-xs font-semibold ${serviceLabel === "In service" ? "bg-sky-100 text-sky-800" : "bg-muted text-muted-foreground"}`}>{serviceLabel}</span>
          </div>
        </div>
        {!targetMatches && <p>Select this order’s explicit branch before service actions. Target concept and version come from the saved order, not today’s branch settings.</p>}
        <div className="space-y-1">
          <p className="text-sm font-medium">Kitchen tickets</p>
          {order.tickets.map(ticket => { const minutes = ticket.createdAt ? elapsedMinutes(ticket.createdAt, Date.now()) : 0; const urgency = ticket.createdAt ? ticketUrgency(minutes) : "normal"; return <div key={ticket.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span title={ticket.status} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ticket.status === "SERVED" ? "bg-emerald-100 text-emerald-800" : ticket.status === "CANCELLED" ? "bg-destructive/10 text-destructive" : ticket.status === "READY" ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-800"}`}>{ticket.status === "SERVED" ? "Served" : ticket.status === "CANCELLED" ? "Cancelled" : ticket.status === "READY" ? "Ready to serve" : ticket.status === "PREPARING" ? "Preparing" : "Sent to kitchen"}</span>
            {ticket.createdAt && ticket.status !== "SERVED" && ticket.status !== "CANCELLED" && <span title={`${minutes} minutes since this ticket was sent`} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyBadgeClass(urgency)}`}>{minutes} min ago</span>}
            <span className="text-muted-foreground">{ticket.ticketNumber}</span>
            <button className={buttonClass} onClick={() => setTicketId(ticket.id)}>View / reprint ticket</button>
            {(ticket.status === "READY" || ticket.status === "SENT") && ticket.allowedActions.includes("SERVE") && active && <button className={buttonClass} disabled={!ready || frozen || !targetMatches || ticket.branchId !== branchId} onClick={() => { if (!targetMatches || ticket.branchId !== branchId) return; return mutate(ticket.id, "SERVE", `/api/pos/tickets/${encodeURIComponent(ticket.id)}/action`, "POST", { action: "SERVE", expectedRevision: ticket.revision }); }}>Mark served</button>}
          </div>; })}
          {!order.tickets.length && <p className="text-sm text-muted-foreground">No kitchen tickets yet.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className={buttonClass} disabled={!ready || frozen || !targetMatches || !canClose} onClick={() => { if (!targetMatches || !canClose) return; return mutate(order.id, "CLOSE", `/api/pos/orders/${encodeURIComponent(order.id)}/lifecycle`, "POST", { action: "CLOSE", expectedRevision: order.revision }); }}>Close service</button>
          {active && order.status === "OPEN" && data.capabilities.canCancel && <button className={buttonClass} disabled={!ready || frozen || !targetMatches} onClick={() => beginCancellation(order, "ORDER")}>Cancel unpaid order</button>}
        </div>
        {active && order.status === "OPEN" && order.channel === "DINE_IN" && order.operatingConcept === "CONVENTIONAL" && <div className="space-y-2 rounded border p-2">
          <label>Move to configured free table<Input maxLength={40} value={tableTargets[order.id] ?? ""} disabled={!ready || frozen || !targetMatches} onChange={event => setTableTargets(current => ({ ...current, [order.id]: event.target.value }))} /></label>
          <button type="button" className={buttonClass} disabled={!ready || frozen || !targetMatches || !tableTargets[order.id]?.trim()} onClick={() => { const tableNo = tableTargets[order.id]?.trim(); if (!tableNo || !targetMatches) return; return mutate(order.id, "CHANGE_TABLE", `/api/pos/orders/${encodeURIComponent(order.id)}/table`, "POST", { tableNo, expectedRevision: order.revision }); }}>Change table</button>
          <p className="text-xs text-muted-foreground">Moves this bill only; occupied tables are rejected. Bill merge / line split is not available.</p>
        </div>}
        {!canClose && active && <p className="text-sm text-muted-foreground">Close once the bill is fully paid and every ticket is served. Use "Settle order" to take payment — paying does not automatically mark tickets served.</p>}
        {order.status === "PAID" && <p className="text-sm text-muted-foreground">Need to cancel or refund a paid order? That is done from the Payments &amp; Void tab, not here.</p>}
        {owner && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Technical details &amp; history</summary>
          <p>Order ID {order.id}; branch {order.branchId}; concept {order.operatingConcept}; revision {order.revision}.</p>
          {order.history.length ? <ul className="list-disc pl-4">{order.history.map(event => <li key={event.id}>{new Date(event.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} — {actionLabel(event.action)} ({event.action}); revision {event.revision}{event.reason ? `; ${event.reason}` : ""}</li>)}</ul> : <p>No saved lifecycle events.</p>}
        </details>}
      </article>;
    })}
    </div>
    {data && cancelling && <div className="space-y-2 rounded border p-3">
      <h3>Cancel {cancelling.kind.toLowerCase()} {cancelling.id} / revision {cancelling.revision}</h3>
      <p role="alert">{cancelling.kind === "ORDER" ? "This preserves original lines, amounts, costs and history, cancels tickets and marks the unpaid order VOIDED/CANCELLED: no restock and no automatic refund." : "Cancel only this persisted draft. No stock, COGS, revenue, tickets or receipts were posted."}</p>
      <label>Cancellation reason (3–500 characters)
        <div className="flex flex-wrap gap-1.5 pb-1">{CANCEL_REASON_PRESETS.map(preset => <button key={preset} type="button" className={buttonClass} disabled={frozen || !ready} onClick={() => setReason(preset)}>{preset}</button>)}</div>
        <textarea className={inputClass} minLength={3} maxLength={500} disabled={frozen || !ready} value={reason} onChange={event => setReason(event.target.value)} /></label>
      <button className={buttonClass} disabled={frozen || !ready || reason.trim().length < 3 || reason.trim().length > 500} onClick={cancel}>Confirm cancellation</button>
      <button className={buttonClass} disabled={frozen} onClick={() => setCancelling(null)}>Dismiss cancellation</button>
    </div>}
    {data && !data.drafts.length && !data.orders.length && <p>No draft or service work in this scope.</p>}
    <PosTicketPreview ticketId={data ? ticketId : null} onClose={() => setTicketId(null)} />
  </section>;
}
