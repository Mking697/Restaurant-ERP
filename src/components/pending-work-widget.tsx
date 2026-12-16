"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ListChecks, AlertTriangle, AlertOctagon, PackageX } from "lucide-react";

interface PendingWorkItem { type: string; count: number; href: string; detailErrorMessage?: string; detailActorName?: string; detailBranchName?: string }
interface PendingWorkResponse { items: PendingWorkItem[] }

interface TodayAttentionAlert { type: "no_sales_today" | "stale_shift_close"; branchId: string; branchName: string; detail: string }
interface TodayAttentionResponse { alerts: TodayAttentionAlert[] }

const ATTENTION_LABELS: Record<TodayAttentionAlert["type"], [string, string]> = {
  no_sales_today: ["No sales recorded today", "Aaj koi sale record nahi hui"],
  stale_shift_close: ["Shift close / cash drop overdue", "Shift close / cash drop overdue hai"],
};

const LABELS: Record<string, [string, string]> = {
  my_tasks: ["pending task(s) assigned to you", "aapko assign kiye gaye pending task"],
  shift_handover: ["shift handover waiting for acceptance", "shift handover accept karna baki hai"],
  ho_cash_dispatch: ["HO cash dispatch waiting for your acceptance", "HO cash dispatch aapke accept karne ka intezaar kar raha hai"],
  leave_review: ["leave request(s) waiting for your review", "leave request(s) aapke review ka intezaar kar rahe hain"],
  indent_approval: ["indent(s) waiting for your approval", "indent(s) aapke approval ka intezaar kar rahe hain"],
  stock_count_review: ["stock count(s) submitted, waiting for review", "stock count(s) submit hue hain, review baaki hai"],
  grn_quality: ["GRN(s) waiting for quality check", "GRN(s) ka quality check baaki hai"],
  invoice_approval: ["vendor invoice(s) matched, waiting for approval", "vendor invoice(s) match ho gaye, approval baaki hai"],
  invoice_payment: ["vendor invoice(s) approved, waiting for payment", "vendor invoice(s) approve ho gaye, payment baaki hai"],
  ho_stock_review: ["HO stock review item(s) still open", "HO stock review ke item abhi open hain"],
  central_purchase_approval: ["Central/Base Kitchen purchase request(s) waiting for your approval", "Central/Base Kitchen purchase request(s) aapke approval ka intezaar kar rahe hain"],
  central_grn_quality: ["Central/Base Kitchen GRN(s) waiting for quality check", "Central/Base Kitchen GRN(s) ka quality check baaki hai"],
  central_invoice_approval: ["Central/Base Kitchen vendor invoice(s) matched, waiting for approval", "Central/Base Kitchen vendor invoice(s) match ho gaye, approval baaki hai"],
  central_invoice_payment: ["Central/Base Kitchen vendor invoice(s) approved, waiting for payment", "Central/Base Kitchen vendor invoice(s) approve ho gaye, payment baaki hai"],
  low_stock: ["branch item(s) below minimum stock", "branch item(s) minimum stock se neeche hain"],
  central_low_stock: ["Central/Base Kitchen item(s) below minimum stock", "Central/Base Kitchen item(s) minimum stock se neeche hain"],
  staff_escalation: ["staff escalation(s) waiting for your attention", "staff escalation(s) aapke dhyaan ka intezaar kar rahe hain"],
};

// Money/approval-gating items get a stronger (destructive-red) accent than
// routine to-dos (amber) — purely visual grouping, same data/order as before.
const STRONG_TYPES = new Set(["invoice_approval", "invoice_payment", "central_invoice_approval", "central_invoice_payment", "ho_cash_dispatch", "central_purchase_approval", "low_stock", "central_low_stock"]);

// Low-stock items get their own slightly-louder "mini row" treatment
// (amber/warning, not destructive-red) inside NeedsAttentionNow — distinct
// from a routine pill, but one notch below a real staff escalation.
const LOW_STOCK_TYPES = new Set(["low_stock", "central_low_stock"]);

function usePendingWorkItems() {
  const actor = useCurrentUser();
  const [items, setItems] = React.useState<PendingWorkItem[]>([]);
  React.useEffect(() => {
    if (!actor.authenticated) return;
    const controller = new AbortController();
    requestJson<PendingWorkResponse>("/api/pending-work", { signal: controller.signal })
      .then((data) => setItems(data.items))
      .catch((err) => { if (!(err instanceof RequestJsonError && err.outcome === "unknown")) setItems([]); });
    return () => controller.abort();
  }, [actor.authenticated, actor.id]);
  return items;
}

function useTodayAttentionAlerts() {
  const actor = useCurrentUser();
  const [alerts, setAlerts] = React.useState<TodayAttentionAlert[]>([]);
  React.useEffect(() => {
    if (!actor.authenticated) return;
    const controller = new AbortController();
    requestJson<TodayAttentionResponse>("/api/dashboard/today-attention", { signal: controller.signal })
      .then((data) => setAlerts(data.alerts))
      .catch((err) => { if (!(err instanceof RequestJsonError && err.outcome === "unknown")) setAlerts([]); });
    return () => controller.abort();
  }, [actor.authenticated, actor.id]);
  return alerts;
}

/**
 * Compact "what's waiting on you" banner. Federated read across existing
 * module tables (no new central table) — see src/lib/server/pending-work.ts.
 * Drop this near the top of any module page; it silently renders nothing
 * when the actor has no pending items for that module.
 *
 * Dec 2026 (UI/UX simplification audit): staff_escalation now renders as a
 * dedicated card above the pill row — not just another pill — with the
 * real error text inline so you don't need to click through to see what
 * happened.
 */
export function PendingWorkWidget() {
  const uiText = useUiCopy();
  const items = usePendingWorkItems();
  const escalation = items.find((item) => item.type === "staff_escalation");
  const pillItems = items.filter((item) => item.type !== "staff_escalation");

  if (!items.length) return null;

  return (
    <div className="mb-5">
      {escalation && <StaffEscalationCard item={escalation} uiText={uiText} />}
      {pillItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-gradient-to-r from-primary/8 via-primary/4 to-transparent px-4 py-3 shadow-xs">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ListChecks className="size-4 text-primary" />
            {uiText("Pending for you:", "Aapke liye pending:")}
          </span>
          {pillItems.map((item) => {
            const label = LABELS[item.type];
            const strong = STRONG_TYPES.has(item.type);
            return (
              <a
                key={item.type}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs transition-all hover:-translate-y-px hover:shadow-sm",
                  strong ? "border-destructive/30 hover:border-destructive/60" : "border-border hover:border-primary/50"
                )}
              >
                <Badge variant={strong ? "destructive" : "warning"}>{item.count}</Badge>
                <span>{label ? uiText(label[0], label[1]) : item.type}</span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Dedicated staff-escalation card — distinct destructive accent, real error
 * text inline (not hidden behind a click to /admin/staff-escalations).
 */
function StaffEscalationCard({ item, uiText }: { item: PendingWorkItem; uiText: ReturnType<typeof useUiCopy> }) {
  return (
    <a
      href={item.href}
      className="mb-3 flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm transition-colors hover:bg-destructive/15"
    >
      <AlertOctagon className="mt-0.5 size-5 shrink-0 text-destructive" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 font-semibold text-destructive">
          {uiText("Staff escalation", "Staff escalation")}
          <Badge variant="destructive">{item.count}</Badge>
        </span>
        {item.detailErrorMessage && (
          <span className="mt-1 block truncate text-xs text-foreground" title={item.detailErrorMessage}>
            {item.detailActorName ? `${item.detailActorName}: ` : ""}
            {item.detailErrorMessage}
            {item.detailBranchName ? ` (${item.detailBranchName})` : ""}
          </span>
        )}
        <span className="mt-0.5 block text-xs text-muted-foreground">{uiText("Tap to review and resolve", "Review aur resolve karne ke liye tap karein")}</span>
      </span>
    </a>
  );
}

/**
 * "Today's attention needed" — real-data Dashboard alerts, same federated
 * read as PendingWorkWidget above (see getTodayAttentionAlerts in
 * src/lib/server/pending-work.ts): branches with zero sales today past
 * the opening cutoff, and branches whose last shift close / cash drop is
 * stale. Renders nothing when there is nothing to flag — never a fake
 * "all clear" banner, just silence.
 *
 * Kept exported for any other caller; the Dashboard itself now uses
 * NeedsAttentionNow below, which merges this with staff escalations and
 * low-stock items into one single top-of-page severity-sorted block.
 */
export function TodayAttentionCard() {
  const uiText = useUiCopy();
  const alerts = useTodayAttentionAlerts();
  if (!alerts.length) return null;
  return (
    <Card className="mb-6 border-destructive/30 bg-destructive/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="size-4 text-destructive" />{uiText("Today's attention needed", "Aaj ka dhyaan dene wala")}</CardTitle>
        <CardDescription>{uiText("Real checks only — zero sales past opening time, or a branch that has stopped closing shifts / dropping cash.", "Sirf real checks — opening time ke baad zero sales, ya shift close / cash drop band ho gaya.")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {alerts.map((alert) => (
          <div key={`${alert.type}:${alert.branchId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/20 bg-background px-3 py-2">
            <div className="flex items-center gap-2">
              <Badge variant="destructive">{alert.branchName}</Badge>
              <span className="text-sm font-medium">{uiText(...ATTENTION_LABELS[alert.type])}</span>
            </div>
            <span className="text-xs text-muted-foreground">{alert.detail}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Dec 2026 (UI/UX simplification audit): the Dashboard used to render
 * PendingWorkWidget's generic pill row AND a separate TodayAttentionCard,
 * with staff escalations and low-stock buried as pills inside the first.
 * This merges ALL of it into ONE single "Needs your attention now" block,
 * severity-sorted: a branch gone quiet (no sales / stale shift close) is
 * the most urgent signal, then a staff escalation (a real person hit a
 * hard block), then low stock (an operational risk but not yet a hard
 * block), then everything else (routine pending approvals) as pills —
 * same real underlying data as before, just one coherent ordering instead
 * of two separate widgets fighting for attention.
 */
export function NeedsAttentionNow() {
  const uiText = useUiCopy();
  const alerts = useTodayAttentionAlerts();
  const items = usePendingWorkItems();
  const escalation = items.find((item) => item.type === "staff_escalation");
  const lowStockItems = items.filter((item) => LOW_STOCK_TYPES.has(item.type));
  const routineItems = items.filter((item) => item.type !== "staff_escalation" && !LOW_STOCK_TYPES.has(item.type));

  if (!alerts.length && !items.length) return null;

  return (
    <Card className="mb-6 border-destructive/30 bg-destructive/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="size-4 text-destructive" />{uiText("Needs your attention now", "Abhi dhyaan dene wala")}</CardTitle>
        <CardDescription>{uiText("Sorted by severity — branches gone quiet first, then staff escalations, then low stock, then routine pending approvals.", "Severity ke hisaab se sorted — pehle quiet branches, phir staff escalations, phir low stock, phir routine pending approvals.")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {/* Tier 1: branch gone quiet */}
        {alerts.map((alert) => (
          <div key={`${alert.type}:${alert.branchId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/20 bg-background px-3 py-2">
            <div className="flex items-center gap-2">
              <Badge variant="destructive">{alert.branchName}</Badge>
              <span className="text-sm font-medium">{uiText(...ATTENTION_LABELS[alert.type])}</span>
            </div>
            <span className="text-xs text-muted-foreground">{alert.detail}</span>
          </div>
        ))}

        {/* Tier 2: staff escalation — dedicated row, real error text inline */}
        {escalation && (
          <a
            href={escalation.href}
            className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-background px-3 py-2 text-sm transition-colors hover:bg-destructive/5"
          >
            <AlertOctagon className="mt-0.5 size-4 shrink-0 text-destructive" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-destructive">
                {uiText("Staff escalation", "Staff escalation")}
                <Badge variant="destructive">{escalation.count}</Badge>
              </span>
              {escalation.detailErrorMessage && (
                <span className="mt-1 block truncate text-xs text-foreground" title={escalation.detailErrorMessage}>
                  {escalation.detailActorName ? `${escalation.detailActorName}: ` : ""}
                  {escalation.detailErrorMessage}
                  {escalation.detailBranchName ? ` (${escalation.detailBranchName})` : ""}
                </span>
              )}
            </span>
          </a>
        )}

        {/* Tier 3: low stock */}
        {lowStockItems.map((item) => (
          <a key={item.type} href={item.href} className="flex items-center gap-2 rounded-lg border border-warning/30 bg-background px-3 py-2 text-sm transition-colors hover:bg-warning/5">
            <PackageX className="size-4 shrink-0 text-warning" />
            <Badge variant="warning">{item.count}</Badge>
            <span>{LABELS[item.type] ? uiText(LABELS[item.type][0], LABELS[item.type][1]) : item.type}</span>
          </a>
        ))}

        {/* Tier 4: routine pending approvals — pills, same style as before */}
        {routineItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {routineItems.map((item) => {
              const label = LABELS[item.type];
              const strong = STRONG_TYPES.has(item.type);
              return (
                <a
                  key={item.type}
                  href={item.href}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs transition-all hover:-translate-y-px hover:shadow-sm",
                    strong ? "border-destructive/30 hover:border-destructive/60" : "border-border hover:border-primary/50"
                  )}
                >
                  <Badge variant={strong ? "destructive" : "warning"}>{item.count}</Badge>
                  <span>{label ? uiText(label[0], label[1]) : item.type}</span>
                </a>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

