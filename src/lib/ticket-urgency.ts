// Dec 2026 (Owner-requested UI/UX simplification audit): ONE shared
// ticket/order-urgency convention reused by Kitchen's ticket cards, Waiter's
// table-status-board.tsx and POS's lifecycle-panel.tsx — previously each
// screen had its own copy (or none at all) of "how stale is this". Amber
// past ELAPSED_AMBER_MIN minutes, red past ELAPSED_RED_MIN minutes, with a
// stronger visual cue (border + pulse) applied consistently everywhere a
// ticket/order's age is shown, not just a color change on a small badge.
export const ELAPSED_AMBER_MIN = 10;
export const ELAPSED_RED_MIN = 15;

export function elapsedMinutes(createdAt: string, nowMs: number): number {
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return 0;
  return Math.max(0, Math.floor((nowMs - created) / 60000));
}

export type TicketUrgency = "normal" | "amber" | "red";

export function ticketUrgency(minutes: number): TicketUrgency {
  if (minutes >= ELAPSED_RED_MIN) return "red";
  if (minutes > ELAPSED_AMBER_MIN) return "amber";
  return "normal";
}

/** Classes for the small "X min ago" pill. */
export function urgencyBadgeClass(urgency: TicketUrgency): string {
  if (urgency === "red") return "bg-destructive/15 text-destructive ring-1 ring-destructive/30";
  if (urgency === "amber") return "bg-warning/20 text-warning ring-1 ring-warning/30";
  return "bg-muted text-muted-foreground ring-1 ring-border";
}

/** Stronger visual escalation for the ticket/order CARD itself — a visible
 * border colour plus a pulse once a ticket is red-urgent, not just the
 * badge colour. Append to the card's existing className. */
export function urgencyCardClass(urgency: TicketUrgency): string {
  if (urgency === "red") return "border-destructive/60 ring-2 ring-destructive/20 animate-pulse";
  if (urgency === "amber") return "border-warning/50 ring-1 ring-warning/15";
  return "";
}
