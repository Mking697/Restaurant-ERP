"use client";
import * as React from "react";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";

export type TicketAction = "START" | "READY" | "SERVE";
export interface PosTicket {
  id: string; orderId: string; branchId: string; orderNumber: string; tableNo: string;
  station: "KITCHEN" | "BAR"; ticketNumber: string;
  status: "SENT" | "PREPARING" | "READY" | "SERVED" | "CANCELLED";
  revision: number; createdAt: string; snapshotAvailable: boolean;
  lines: { orderLineId?: string; menuItemId: string; name: string; qty: number }[];
  history: { id: string; action: string; actorId: string; createdAt: string; revision: number; reason?: string; fromStatus?: string; toStatus?: string }[];
  allowedActions: TicketAction[];
}
const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function ticketDocument(ticket: PosTicket) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Preparation ticket</title><style>body{font:16px monospace;padding:16px}li{margin:10px 0}</style></head><body><h1>${escapeHtml(ticket.ticketNumber)}</h1><p>${escapeHtml(ticket.station)} · ${escapeHtml(ticket.status)}</p><p>Order ${escapeHtml(ticket.orderNumber)} · Table ${escapeHtml(ticket.tableNo || "—")}</p><p>Branch ${escapeHtml(ticket.branchId)} · ${escapeHtml(ticket.createdAt)}</p><ul>${ticket.lines.map(line => `<li>${escapeHtml(line.qty)} × ${escapeHtml(line.name)}</li>`).join("")}</ul><p>Saved immutable preparation snapshot. Reprinting does not change stock or service state.</p></body></html>`;
}
export function PosTicketPreview({ ticketId, onClose }: { ticketId: string | null; onClose: () => void }) {
  const actor = useCurrentUser();
  const identity = JSON.stringify([actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.moduleAccess]);
  if (!ticketId) return null;
  return <TicketPreview key={JSON.stringify([identity, ticketId])} ticketId={ticketId} onClose={onClose} />;
}
const previewButtonClass = "mr-3 rounded-md border px-3 py-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground hover:border-primary/40 disabled:pointer-events-none disabled:opacity-50";
const previewPrintClass = "mr-3 rounded-md bg-gradient-to-b from-primary to-[var(--primary-glow)] px-3 py-2 text-sm font-medium text-primary-foreground shadow-sm shadow-primary/30 transition-all hover:shadow-md hover:shadow-primary/40 hover:-translate-y-px disabled:pointer-events-none disabled:opacity-50";
function TicketPreview({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "POS_KITCHEN", "POS_CASHIER");
  const [ticket, setTicket] = React.useState<PosTicket | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [attempt, setAttempt] = React.useState(0);
  const [printDoc, setPrintDoc] = React.useState("");
  const [printSequence, setPrintSequence] = React.useState(0);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Dec 2026 (Owner-requested: "snapshot and history open karne par back
  // hone ka option nahi hai") — the Close button was there all along but
  // completely unstyled, so it read as plain text, not a clickable
  // control. Styled it like every other preview/dialog's Close button
  // (same classes pos-document-preview.tsx already used) and added Escape
  // as a second, discoverable way out.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") onClose(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  React.useEffect(() => {
    let active = true;
    setTicket(null); setError(""); setPrintDoc("");
    if (!allowed) { setLoading(false); return; }
    setLoading(true);
    requestJson<{ ticket: PosTicket }>(`/api/pos/tickets/${encodeURIComponent(ticketId)}`)
      .then(data => { if (active) { if (data.ticket?.id !== ticketId) throw new Error("Ticket acknowledgment did not match the requested snapshot."); setTicket(data.ticket); } })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : "Could not load ticket."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [allowed, ticketId, attempt]);
  return <section role="dialog" aria-modal="true" aria-label="Preparation ticket snapshot" className="fixed inset-0 z-50 overflow-auto bg-black/40 p-6" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="mx-auto max-w-2xl space-y-4 rounded-xl border bg-card p-6 shadow-lg">
      <div className="flex items-center justify-between gap-2 border-b pb-3">
        <h2 className="text-xl font-semibold">Preparation ticket snapshot</h2>
        <button type="button" onClick={onClose} aria-label="Close preview" className="rounded-full border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground">✕ Close preview</button>
      </div>
      {!allowed ? <p role="alert">Kitchen or cashier access is required.</p> : <>
        {loading && <p role="status">Loading ticket…</p>}
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={loading} onClick={() => { setTicket(null); setPrintDoc(""); setAttempt(n => n + 1); }} className={previewButtonClass}>Refresh snapshot</button>
        {!loading && !error && ticket && <>
          <h3>{ticket.ticketNumber} · {ticket.station} · {ticket.status}</h3>
          <p>Order {ticket.orderNumber} · Table {ticket.tableNo || "—"} · Branch {ticket.branchId}</p>
          <p>Created {ticket.createdAt} · Revision {ticket.revision}</p>
          {ticket.snapshotAvailable ? <ul>{ticket.lines.map((line, index) => <li key={line.orderLineId ?? index}>{line.qty} × {line.name}</li>)}</ul> : <p role="status">Legacy ticket: saved snapshot unavailable. Current catalog data is not substituted.</p>}
          <h3>Lifecycle history</h3>
          {ticket.history.length ? <ol>{ticket.history.map(event => <li key={event.id}>{event.createdAt} · {event.action} · {event.fromStatus ? `${event.fromStatus} → ` : ""}{event.toStatus} · Revision {event.revision}{event.reason ? ` · ${event.reason}` : ""}</li>)}</ol> : <p>No recorded lifecycle events.</p>}
          <button type="button" disabled={!ticket.snapshotAvailable} onClick={() => { if (ticket.snapshotAvailable) { setPrintDoc(ticketDocument(ticket)); setPrintSequence(n => n + 1); } }} className={previewPrintClass}>Print / reprint ticket</button>
          <p>Browser print of the saved ticket only. No stock or service changes. Physical printer/device delivery is not verified.</p>
        </>}
        {printDoc && <iframe key={printSequence} title="Ticket-only print document" style={{ position: "fixed", left: "-10000px", width: "1px", height: "1px", border: 0 }} srcDoc={printDoc} onLoad={event => { if (!mounted.current) return; const target = event.currentTarget.contentWindow; target?.focus(); target?.print(); }} />}
      </>}
    </div>
  </section>;
}
