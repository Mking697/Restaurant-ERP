"use client";
import { useUiCopy } from "@/lib/ui-copy";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { ACCENT_STYLES, type StatAccent } from "@/components/dashboard/enhanced-cards";
import { cn } from "@/lib/utils";
import { REPORT_DEFS, reportReadModule, type ReportSlug } from "@/lib/reports";
import { hasCurrentModule, useCurrentUser } from "@/lib/current-user";
import {
  ArrowRight,
  TrendingUp,
  Trophy,
  UtensilsCrossed,
  AlertTriangle,
  Wallet,
  Truck,
  Boxes,
  Lock,
  ClipboardList,
  PackageCheck,
  Flame,
  type LucideIcon,
} from "lucide-react";

const REPORT_VISUALS: Record<ReportSlug, { icon: LucideIcon; accent: StatAccent }> = {
  "sales-trend": { icon: TrendingUp, accent: "chart-2" },
  "mis-scorecard": { icon: Trophy, accent: "chart-5" },
  "food-cost": { icon: UtensilsCrossed, accent: "chart-4" },
  "inventory-variance": { icon: AlertTriangle, accent: "destructive" },
  "cash-reconciliation": { icon: Wallet, accent: "primary" },
  "aggregator-recon": { icon: Truck, accent: "chart-1" },
  "eod-stock": { icon: Boxes, accent: "chart-3" },
  "indent-status": { icon: ClipboardList, accent: "chart-2" },
  "warehouse-purchase-status": { icon: PackageCheck, accent: "chart-4" },
  "best-sellers": { icon: Flame, accent: "chart-5" },
};

export default function ReportsPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  return (
    <AppShell activeHref="/reports">
      <PageHeader
        title={uiText("Reports")}
        description={uiText("Har report ke apne charts hain — click karke kholo. Har report mein Export CSV button se data download kar sakte ho.")}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {REPORT_DEFS.map((r) => {
          const visual = REPORT_VISUALS[r.slug];
          const granted = hasCurrentModule(actor, reportReadModule(r.slug));
          const Icon = visual.icon;
          const styles = ACCENT_STYLES[visual.accent];
          const card = (
            <div
              className={cn(
                "group relative flex h-full flex-col gap-3 overflow-hidden rounded-xl border border-border/80 bg-card p-5 text-card-foreground shadow-xs transition-all duration-200",
                granted ? "hover:-translate-y-0.5 hover:shadow-md" : "opacity-70"
              )}
            >
              <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r opacity-90", styles.stripe)} />
              <div className="flex items-start justify-between gap-3">
                <div className={cn("flex shrink-0 items-center justify-center rounded-lg border p-2.5", styles.badge)} aria-hidden="true">
                  {granted ? <Icon className={cn("h-5 w-5", styles.text)} /> : <Lock className="h-5 w-5 text-muted-foreground" />}
                </div>
                {granted ? (
                  <ArrowRight className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-foreground" />
                ) : (
                  <span className="inline-flex items-center rounded-full border border-border/80 bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {uiText("Locked", "Locked")}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold tracking-tight text-foreground">{uiText(r.title)}</h3>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {granted
                    ? uiText(r.description)
                    : uiText(`Requires ${reportReadModule(r.slug)} access. Ask an administrator to grant it.`, `${reportReadModule(r.slug)} access chahiye. Administrator se grant maango.`)}
                </p>
              </div>
            </div>
          );
          return granted ? (
            <Link key={r.slug} href={`/reports/${r.slug}`} className="block h-full">
              {card}
            </Link>
          ) : (
            <div key={r.slug} className="h-full">
              {card}
            </div>
          );
        })}
      </div>
    </AppShell>
  );
}

