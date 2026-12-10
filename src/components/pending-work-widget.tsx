"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ListChecks } from "lucide-react";

interface PendingWorkItem { type: string; count: number; href: string }
interface PendingWorkResponse { items: PendingWorkItem[] }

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
};

// Money/approval-gating items get a stronger (destructive-red) accent than
// routine to-dos (amber) — purely visual grouping, same data/order as before.
const STRONG_TYPES = new Set(["invoice_approval", "invoice_payment", "central_invoice_approval", "central_invoice_payment", "ho_cash_dispatch", "central_purchase_approval", "low_stock", "central_low_stock"]);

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
