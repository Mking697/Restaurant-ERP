import { HttpError } from "./permissions";

// ---------------------------------------------------------------------------
// WhatsApp trigger copy — pure string builders, kept separate from the
// network layer (src/lib/chatxflow.ts) so message wording is unit-testable
// without a real ChatXFlow token. Both triggers are best-effort: a failed
// send never blocks the order or the campaign record — see call sites.
// ---------------------------------------------------------------------------

export function validOptionalPhone(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new HttpError(400, "Invalid phone");
  const digits = value.replace(/\D/g, "");
  // Tanzanian mobile numbers: 9 digits starting 6 or 7, with or without a
  // leading 0 (local dialling convention), or the full 255 country code.
  if (digits.length === 9 && /^[67]/.test(digits)) return digits;
  if (digits.length === 10 && /^0[67]/.test(digits)) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith("255") && /^255[67]/.test(digits)) return digits.slice(3);
  throw new HttpError(400, "Enter a valid Tanzanian mobile number");
}

// GAP-038: customer membership registration requires a real phone (it is
// the unique identity key) — unlike the optional POS order capture above.
export function requiredPhone(value: unknown): string {
  const result = validOptionalPhone(value);
  if (!result) throw new HttpError(400, "Enter a valid Tanzanian mobile number");
  return result;
}

export function thankYouMessage(params: { customerName: string; orderNumber: string; totalAmount: string; branchName: string; communityUrl?: string; optOutUrl?: string }): string {
  const name = params.customerName.trim() || "Guest";
  let message = `Habari ${name}! Agizo lako #${params.orderNumber} limethibitishwa — Jumla TSh ${params.totalAmount} (${params.branchName}). Asante, karibu tena! 🙏`;
  // GAP-037: the link is only ever offered, never auto-joined — clicking it
  // is the customer's own voluntary act on WhatsApp's side; we never create
  // membership/consent ourselves just because a phone was captured on an
  // order. Only shown when an Owner has actually configured a real
  // community link (empty by default — no link, no line at all).
  const community = params.communityUrl?.trim();
  if (community) message += ` Kama unataka kujiunga na jumuiya yetu ya WhatsApp (si lazima): ${community}`;
  message += optOutSuffix(params.optOutUrl);
  return message;
}

export function offerMessage(params: { offerText: string; validUntil: string; branchName: string; optOutUrl?: string }): string {
  const text = params.offerText.trim();
  return `${params.branchName}: ${text}${params.validUntil ? ` (Inatumika hadi ${params.validUntil})` : ""}${optOutSuffix(params.optOutUrl)}`;
}

// GAP-037: printed on every customer-facing message (thank-you + offer) so
// the customer always has a way to stop being contacted — see
// src/lib/server/whatsapp-preferences.ts. Omitted (not blocking) when the
// Owner hasn't configured a public URL to build the link from yet.
function optOutSuffix(optOutUrl?: string): string {
  const url = optOutUrl?.trim();
  return url ? ` Kuzuia ujumbe ujao: ${url}` : "";
}

// ---------------------------------------------------------------------------
// AUTOMATION-1b — STAFF/OWNER-FACING ONLY (task reminders, overdue
// escalation notices, the ~8AM daily operational summary). Explicitly NOT
// customer-facing — thankYouMessage/offerMessage above are untouched and
// remain the only customer-facing templates. Plain, clear English by
// default with a short Swahili line (Nov 2026 real-use audit: this was
// previously a Hindi line, wrong for a Tanzania restaurant — fixed to
// match the Tanzania aggregator/currency rebrand already done elsewhere).
// No t()/uiText() call here because those exist for CLIENT UI copy only —
// every WhatsApp body in this file, customer- or staff-facing, has always
// been a plain string builder.
// ---------------------------------------------------------------------------

// Real-use audit (Nov 2026, GAP: WhatsApp automation not Owner-configurable)
// — settings keys an Owner can flip off in /admin/settings/whatsapp. See
// settingEnabled() in src/lib/settings.ts: missing/unset always reads as
// enabled, matching the pre-existing always-on behavior.
export const WA_TRIGGER_KEYS = {
  taskReminder: "WA_TASK_REMINDER_ENABLED",
  taskEscalation: "WA_TASK_ESCALATION_ENABLED",
  dailySummary: "WA_DAILY_SUMMARY_ENABLED",
  indentApproval: "WA_INDENT_APPROVAL_ENABLED",
  thankYou: "WA_THANKYOU_ENABLED",
} as const;

function shortClock(date: Date): string {
  // Fixed +03:00 Tanzania EAT wall-clock label, matching
  // src/lib/server/task-generation.ts's own EAT-anchored due-date
  // arithmetic (GAP-008, October 31, 2026 — was previously IST +05:30) —
  // this is the same business clock the scheduler itself uses, not a
  // claim about the branch's real timezone.
  const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + EAT_OFFSET_MS);
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function taskReminderMessage(params: { doerName: string; title: string; branchName: string; dueAt: Date }): string {
  const name = params.doerName.trim() || "Team";
  return `Reminder: "${params.title}" at ${params.branchName} is due now (${shortClock(params.dueAt)}). Please complete it and mark it done. / ${name}, kazi hii imefikia wakati wake, tafadhali ikamilishe sasa. 🙏`;
}

export function taskEscalationMessage(params: { title: string; doerName: string; branchName: string; dueAt: Date }): string {
  const doer = params.doerName.trim() || "the assigned staff member";
  return `OVERDUE: "${params.title}" at ${params.branchName}, assigned to ${doer}, is more than 30 minutes overdue (due ${shortClock(params.dueAt)}). Please follow up. / Kazi hii imechelewa zaidi ya muda, tafadhali fuatilia sasa.`;
}

export function dailySummaryMessage(params: {
  branchName: string;
  completedSales: number | null;
  overdueTasks: number;
  pendingHandover: boolean;
  lowStockCount: number;
  preparedLowStockCount?: number;
  preparedHighStockCount?: number;
}): string {
  const salesLine = params.completedSales === null ? "sales data not available" : `${params.completedSales} completed sale(s)`;
  const handoverLine = params.pendingHandover ? ", 1 shift handover pending acceptance" : "";
  const lowStockLine = params.lowStockCount > 0 ? `, ${params.lowStockCount} item(s) below minimum stock level` : "";
  // GAP-012: prepared (Semi-FG) low/high breaches, labeled separately from
  // raw — never merged into one combined count, so a manager can tell
  // which inventory kind needs attention.
  const preparedLowLine = (params.preparedLowStockCount ?? 0) > 0 ? `, ${params.preparedLowStockCount} prepared item(s) below minimum` : "";
  const preparedHighLine = (params.preparedHighStockCount ?? 0) > 0 ? `, ${params.preparedHighStockCount} prepared item(s) above maximum` : "";
  return `Good morning! Daily summary for ${params.branchName}: ${salesLine} today so far, ${params.overdueTasks} overdue task(s)${handoverLine}${lowStockLine}${preparedLowLine}${preparedHighLine}. / Muhtasari wa leo wa tawi; tafadhali pitia. 🙏`;
}

// ---------------------------------------------------------------------------
// PURCHASE-4 (AUTOMATION-1c, completing the previously-documented gap) — real
// WhatsApp owner/approver ping when an Indent is routed to PENDING_APPROVAL
// by the rolling-average spike check (src/lib/server/purchase.ts
// evaluateIndentSpike). Best-effort, same convention as every trigger above:
// a failed send never blocks the submit response.
// ---------------------------------------------------------------------------
export function indentApprovalMessage(params: { branchName: string; indentId: string; spikePercent: string | null; hasData: boolean }): string {
  const reason = !params.hasData
    ? "not enough purchase history yet to compare"
    : `${params.spikePercent}% over the rolling average`;
  return `Indent approval needed at ${params.branchName}: ${reason}. Open Purchase & GRN to approve/reject indent #${params.indentId.slice(0, 8)}. / Ombi la bidhaa linasubiri idhini, tafadhali pitia. 🙏`;
}
