"use client";
import * as React from "react";
import { requestJson, RequestJsonError } from "@/lib/current-user";
import { PosTicketPreview } from "@/components/pos-ticket-preview";
import { elapsedMinutes, ticketUrgency, urgencyBadgeClass, urgencyCardClass } from "@/lib/ticket-urgency";

// Dec 2026 (Owner-requested Waiter workflow): "Waiter ke dashboard mein kaha
// par table assign kare, order le, aur serve kare, last mein Send for
// Billing kar sake" — the Waiter page already does table-assign + order-take
// (see page-content.tsx). This board adds the missing middle/end of that
// flow for the SAME screen: live ticket status, a Waiter-safe "Mark served"
// action, and a "Send for Billing" signal to the Cashier — all read through
// the same /api/pos/lifecycle the Cashier's own Tables & Service tab uses
// (now also allowed for POS_WAITER server-side; see pos-lifecycle.ts).
// Deliberately does NOT include Close Service / Cancel / Dispatch Draft —
// those stay Cashier-only (assertModule(actor,"POS_CASHIER") in
// actPosOrder), so even if a Waiter somehow triggered them, the API itself
// rejects it; this component just never renders those controls at all.
type Ticket = { id: string; branchId: string; status: string; revision: number; ticketNumber: string; allowedActions: string[]; createdAt?: string };
type Order = { id: string; branchId: string; orderNumber: string; tableNo: string; channel: string; status: string; serviceStatus: string; readyForBilling?: boolean; tickets: Ticket[] };
type LifecycleData = { orders: Order[] };

const CHANNEL_LABELS: Record<string, string> = { DINE_IN: "Dine-in", TAKEAWAY: "Takeaway", PIKI: "Piki delivery", BOLT_FOOD: "Bolt Food", SELCOM_DUKA: "Selcom Duka", KUKURICO: "Kukurico", SWIGGY: "Swiggy", ZOMATO: "Zomato" };
const channelLabel = (value: string) => CHANNEL_LABELS[value] ?? value;
const TICKET_STATUS_LABEL: Record<string, string> = { SENT: "Sent to kitchen", PREPARING: "Preparing", READY: "Ready to serve", SERVED: "Served", CANCELLED: "Cancelled" };
const TICKET_STATUS_CLASS: Record<string, string> = { SENT: "bg-amber-100 text-amber-800", PREPARING: "bg-sky-100 text-sky-800", READY: "bg-emerald-100 text-emerald-800", SERVED: "bg-muted text-muted-foreground", CANCELLED: "bg-destructive/10 text-destructive" };
const actionButtonClass = "rounded-md bg-gradient-to-b from-primary to-[var(--primary-glow)] px-3 py-2 text-sm font-medium text-primary-foreground shadow-sm shadow-primary/30 transition-all hover:shadow-md hover:shadow-primary/40 hover:-translate-y-px disabled:pointer-events-none disabled:opacity-50";
const ghostButtonClass = "rounded-md border px-3 py-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground hover:border-primary/40 disabled:pointer-events-none disabled:opacity-50";

export function WaiterTableStatusBoard({ branchId, allowed, refreshToken }: { branchId: string; allowed: boolean; refreshToken?: number }) {
  const [data, setData] = React.useState<LifecycleData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [previewId, setPreviewId] = React.useState<string | null>(null);
  const mounted = React.useRef(true);
  const inFlight = React.useRef(false);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Dec 2026 (shared ticket-urgency convention): re-render every 30s purely
  // to age the urgency badges -- never triggers a network reload on its own.
  const [nowMs, tickClock] = React.useState(() => Date.now());
  React.useEffect(() => { const id = setInterval(() => tickClock(Date.now()), 30000); return () => clearInterval(id); }, []);

  const reload = React.useCallback(async () => {
    setLoading(true); setError("");
    if (!allowed || !branchId) { setData(null); setLoading(false); return; }
    try {
      const result = await requestJson<LifecycleData>(`/api/pos/lifecycle?branchId=${encodeURIComponent(branchId)}&includeClosed=false`);
      if (mounted.current) setData(result);
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Could not load table status."); }
    finally { if (mounted.current) setLoading(false); }
  }, [allowed, branchId]);
  React.useEffect(() => { void reload(); }, [reload, refreshToken]);

  async function serveTicket(ticket: Ticket) {
    if (!mounted.current || inFlight.current || busyId) return;
    inFlight.current = true; setBusyId(ticket.id); setMessage(""); setError("");
    try {
      await requestJson(`/api/pos/tickets/${encodeURIComponent(ticket.id)}/action`, { method: "POST", body: JSON.stringify({ action: "SERVE", expectedRevision: ticket.revision, requestKey: `wtr-serve-${ticket.id}-${ticket.revision}` }) });
      if (!mounted.current) return;
      setMessage("Marked served.");
      await reload();
    } catch (err) {
      if (!mounted.current) return;
      // Nov 2026 doctrine (shared across this app's POS mutations): on an
      // unknown-outcome network failure, never silently re-click with a NEW
      // key — the fixed requestKey above makes a manual retry of the SAME
      // button safe (server replay dedupes it), so just surface the error
      // and let the waiter press the button again if needed.
      const unknown = !(err instanceof RequestJsonError && err.outcome === "rejected");
      setError(unknown ? "Outcome unknown — reloading before you try again." : err instanceof Error ? err.message : "Could not mark served.");
      await reload();
    } finally { inFlight.current = false; if (mounted.current) setBusyId(null); }
  }

  async function requestBilling(order: Order) {
    if (!mounted.current || inFlight.current || busyId) return;
    inFlight.current = true; setBusyId(order.id); setMessage(""); setError("");
    try {
      await requestJson(`/api/pos/orders/${encodeURIComponent(order.id)}/request-billing`, { method: "POST", body: "{}" });
      if (!mounted.current) return;
      setMessage("Cashier notified — table flagged for billing.");
      await reload();
    } catch (err) {
      if (!mounted.current) return;
      setError(err instanceof Error ? err.message : "Could not send for billing.");
      await reload();
    } finally { inFlight.current = false; if (mounted.current) setBusyId(null); }
  }

  if (!allowed || !branchId) return null;
  return <section aria-label="Open tables status" className="my-4 space-y-3 rounded-md border p-4">
    <h2 className="text-lg font-semibold">Open tables — status &amp; serve</h2>
    <p className="text-sm text-muted-foreground">See where each sent order stands, mark it served once delivered, then send it for billing when the table is ready to pay.</p>
    {loading && <p role="status">Loading table status…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!loading && data && !data.orders.length && <p className="text-sm text-muted-foreground">No open tables right now.</p>}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data?.orders.map(order => { const ticketAges = order.tickets.filter(t => t.createdAt).map(t => elapsedMinutes(t.createdAt!, nowMs)); const orderUrgency = ticketUrgency(ticketAges.length ? Math.max(...ticketAges) : 0); return <article key={order.id} className={`space-y-3 rounded-xl border bg-card p-4 shadow-sm shadow-black/5 transition-shadow hover:shadow-md hover:shadow-black/10 ${urgencyCardClass(orderUrgency)}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-lg font-bold">{order.channel === "DINE_IN" ? `Table ${order.tableNo || "—"}` : channelLabel(order.channel)}</p>
            <p className="text-sm text-muted-foreground">Order {order.orderNumber}</p>
          </div>
          {order.readyForBilling && <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-primary animate-pulse">Billing requested</span>}
        </div>
        <div className="space-y-1">
          {order.tickets.map(ticket => { const minutes = ticket.createdAt ? elapsedMinutes(ticket.createdAt, nowMs) : 0; const urgency = ticket.createdAt ? ticketUrgency(minutes) : "normal"; return <div key={ticket.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span title={ticket.status} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TICKET_STATUS_CLASS[ticket.status] ?? "bg-muted text-muted-foreground"}`}>{TICKET_STATUS_LABEL[ticket.status] ?? ticket.status}</span>
            {ticket.createdAt && <span title={`${minutes} minutes since this ticket was sent`} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyBadgeClass(urgency)}`}>{minutes} min ago</span>}
            <span className="text-muted-foreground">{ticket.ticketNumber}</span>
            <button type="button" className={ghostButtonClass} onClick={() => setPreviewId(ticket.id)}>View</button>
            {ticket.allowedActions.includes("SERVE") && <button type="button" disabled={busyId === ticket.id} className={actionButtonClass} onClick={() => void serveTicket(ticket)}>{busyId === ticket.id ? "Marking…" : "Mark served"}</button>}
          </div>; })}
          {!order.tickets.length && <p className="text-sm text-muted-foreground">No kitchen tickets yet.</p>}
        </div>
        <button type="button" disabled={busyId === order.id || !!order.readyForBilling} className={actionButtonClass} onClick={() => void requestBilling(order)}>{order.readyForBilling ? "Billing requested" : busyId === order.id ? "Sending…" : "Send for Billing"}</button>
      </article>; })}
    </div>
    <PosTicketPreview ticketId={previewId} onClose={() => setPreviewId(null)} />
  </section>;
}
