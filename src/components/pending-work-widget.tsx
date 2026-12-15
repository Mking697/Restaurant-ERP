"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ListChecks, AlertTriangle } from "lucide-react";

interface PendingWorkItem { type: string; count: number; href: string }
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
const STRONG_TYPES = new Set(["invoice_approval", "invoice_payment", "central_invoice_approval", "central_invoice_payment", "ho_cash_dispatch", "central_purchase_approval", "low_stock", "central_low_stock", "staff_escalation"]);

/**
 * Compact "what's waiting on you" banner. Federated read across existing
 * module tables (no new central table) — see src/lib/server/pending-work.ts.
 * Drop this near the top of any module page; it silently renders nothing
 * when the actor has no pending items for that module.
 */
export function PendingWorkWidget() {
  const uiText = useUiCopy();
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

  if (!items.length) return null;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-gradient-to-r from-primary/8 via-primary/4 to-transparent px-4 py-3 shadow-xs">
      <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <ListChecks className="size-4 text-primary" />
        {uiText("Pending for you:", "Aapke liye pending:")}
      </span>
      {items.map((item) => {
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
  );
}

/**
 * "Today's attention needed" — real-data Dashboard alerts, same federated
 * read as PendingWorkWidget above (see getTodayAttentionAlerts in
 * src/lib/server/pending-work.ts): branches with zero sales today past
 * the opening cutoff, and branches whose last shift close / cash drop is
 * stale. Renders nothing when there is nothing to flag — never a fake
 * "all clear" banner, just silence.
 */
export function TodayAttentionCard() {
  const uiText = useUiCopy();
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
