"use client";
import { useUiCopy } from "@/lib/ui-copy";

import * as React from "react";
import { AppShell, canNavigate } from "@/components/app-shell";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { useCurrentUser } from "@/lib/current-user";
import { GUIDE_MODULES, getGuideModules, CAT_LABEL, CAT_CLASS } from "@/lib/guide-content";
import { NAV_ITEMS } from "@/lib/nav";
import { useTranslation } from "@/lib/i18n";
import { getGuideExample } from "@/lib/guide-examples";
import {
  BookOpenCheck,
  ChevronRight,
  ChevronDown,
  Info,
  Sparkles,
  Lock,
  LayoutDashboard,
  FileBarChart,
  Trophy,
  ListChecks,
  ChefHat,
  Boxes,
  Warehouse as WarehouseIcon,
  ShoppingCart,
  CreditCard,
  Gift,
  ClipboardList,
  Wallet,
  Users,
  Landmark,
  Clock,
  Building2,
  MessageCircle,
  SlidersHorizontal,
  Search,
  type LucideIcon,
} from "lucide-react";

// Same lucide-react components the sidebar (app-shell.tsx) already renders
// for each nav entry's `icon` name — reused here so a guide chapter shows
// the identical icon a user already recognizes from the menu, instead of
// inventing a second visual vocabulary.
const NAV_ICON_COMPONENTS: Record<string, LucideIcon> = {
  LayoutDashboard, FileBarChart, Trophy, ListChecks, ChefHat, Boxes,
  WarehouseIcon, ShoppingCart, CreditCard, Gift, ClipboardList, Wallet,
  Users, Landmark, Clock, Building2, MessageCircle, SlidersHorizontal,
};
function buildIconLookup() {
  const byRoute: Record<string, LucideIcon> = {};
  const byModule: Record<string, LucideIcon> = {};
  for (const item of NAV_ITEMS) {
    const Icon = NAV_ICON_COMPONENTS[item.icon];
    if (!Icon) continue;
    if (!byRoute[item.href]) byRoute[item.href] = Icon;
    if (!byModule[item.module]) byModule[item.module] = Icon;
  }
  return { byRoute, byModule };
}
const { byRoute: ICON_BY_ROUTE, byModule: ICON_BY_MODULE } = buildIconLookup();
function moduleIcon(m: { route: string; module: string }): LucideIcon {
  return ICON_BY_ROUTE[m.route] ?? ICON_BY_MODULE[m.module] ?? BookOpenCheck;
}

// Dec 2026 (Owner-requested): "Guide Book me har ek module ka process flow
// chart bhi add kro" — reuses the module's already-correct, already-bilingual
// `how` steps (no new content to write/maintain per module) and presents
// them as a connected top-to-bottom flow chart instead of a plain bullet
// list, so a non-technical Owner/manager can see the process at a glance.
function ProcessFlowSteps({ steps }: { steps: string[] }) {
  return (
    <div>
      {steps.map((step, i) => (
        <React.Fragment key={i}>
          <div className="flex items-start gap-3 rounded-lg border border-border/60 bg-muted/40 p-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground" aria-hidden="true">{i + 1}</span>
            <p className="text-muted-foreground">{step}</p>
          </div>
          {i < steps.length - 1 && <div className="flex justify-center py-0.5" aria-hidden="true"><ChevronDown className="size-4 text-muted-foreground/60" /></div>}
        </React.Fragment>
      ))}
    </div>
  );
}

// Guide Book cards follow the SAME order as the sidebar (src/lib/nav.ts) so
// "what's this module" matches "where is it in the menu" — a chapter whose
// route isn't a top-level nav item (e.g. a tab nested inside an existing
// page) sorts after every matched one, in its original relative order.
const NAV_ORDER: string[] = NAV_ITEMS.map((item) => item.href);
function navRank(route: string) {
  const index = NAV_ORDER.indexOf(route);
  return index === -1 ? NAV_ORDER.length : index;
}

export default function GuideBookPage() {
  const uiText = useUiCopy();
  const { t, language } = useTranslation();
  const user = useCurrentUser();
  const [openKey, setOpenKey] = React.useState<number | null>(null);
  const [query, setQuery] = React.useState("");

  const visibleAll = getGuideModules(t)
    .filter((m) => canNavigate(user, m.route, m.module))
    .sort((a, b) => navRank(a.route) - navRank(b.route));
  // Dec 2026 (layman-usability audit, Gap 3): the new per-page floating
  // Help button links here as `/guide?open=<route>` — auto-open that exact
  // chapter instead of making the user find it again in the grid below.
  const searchParams = useSearchParams();
  const requestedRoute = searchParams.get("open");
  React.useEffect(() => {
    if (!requestedRoute) return;
    const index = visibleAll.findIndex((m) => m.route === requestedRoute);
    if (index !== -1) setOpenKey(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedRoute]);
  // Dec 2026 (Owner-requested): simple client-side chapter filter — matches
  // against BOTH languages (English + Hinglish) regardless of the currently
  // selected UI language, by reusing the raw bilingual GUIDE_MODULES data
  // (not just the already-translated `visibleAll` strings), so switching
  // language never hides a chapter that still matches the typed text.
  const needle = query.trim().toLocaleLowerCase();
  const visible = needle
    ? visibleAll.filter((m) => {
        const source = GUIDE_MODULES.find((g) => g.module === m.module && g.route === m.route);
        const haystack = [m.title, m.short, m.what, source?.title, source?.short, source?.what, source?.hinglish.title, source?.hinglish.short, source?.hinglish.what]
          .filter((v): v is string => !!v)
          .join(" ")
          .toLocaleLowerCase();
        return haystack.includes(needle);
      })
    : visibleAll;
  const open = openKey !== null ? visible[openKey] : undefined;
  // Guide walkthrough content (guide-examples.ts) is English/Hinglish only
  // for now — Swahili chapter text is a separate content-authoring task
  // (phase 2); until then Swahili users see the English walkthrough rather
  // than a runtime error or a blank panel. (The main Guide Book cards above
  // this walkthrough already have real Swahili for the 4 floor-staff
  // modules via GUIDE_MODULES's own swahili field, unrelated to this.)
  const walkthrough = open ? getGuideExample(open.exampleKey ?? open.route, language === "sw" ? "en" : language) : undefined;
  const hiddenCount = GUIDE_MODULES.length - visibleAll.length;
  const OpenIcon = open ? moduleIcon(open) : BookOpenCheck;

  return (
    <AppShell activeHref="/guide">
      <PageHeader
        title={uiText("Guide Book")}
        description={t(`Only modules you can access are shown. Signed in as ${user.name} (${user.role.replace(/_/g, " ")}).`, `Sirf aapke access wale modules dikhte hain. Login: ${user.name} (${user.role.replace(/_/g, " ")}).`)}
      />
      {/* Dec 2026 (Owner-requested): this is the literal first screen every
          user lands on right after login (window.location.assign("/guide")
          in auth-form.tsx) -- their pending work needs to be visible HERE,
          not only inside each module page they might never open. */}
      <PendingWorkWidget />

      <Card className="mb-6">
        <CardContent className="space-y-2 p-4 text-sm text-muted-foreground">
          <h2 className="flex items-center gap-2 font-semibold text-foreground">
            <Info className="size-4 shrink-0 text-primary" />
            {t("Language, theme and demo status", "Language, theme aur demo status")}
          </h2>
          <p>{t("English is the default. Switch to Hinglish with the Language selector. Choose Amber (light), Dark, Blue or Emerald with the Theme selector. Sign in with your 9-digit Tanzanian mobile number, without +255. Preferences are remembered in this browser and do not change permissions or business records.", "English default hai. Language selector se Hinglish chuno. Theme selector mein Amber (light), Dark, Blue ya Emerald chuno. Login mein sirf 9-digit mobile number bharo, +255 nahi. Preferences isi browser mein yaad rehti hain; permissions ya business records nahi badalte.")}</p>
          <p>{t("Inventory, Users, Branches, provider/restaurant settings and Staff/Attendance/Leave/Payroll use the database. Accounts Expenses and payroll costs are real; sales/COGS and full profit reporting remain unconnected. Other labelled accounting areas and Dashboard, Reports, MIS, Tasks, Purchase, POS and Cash Drop remain demos. Demo records are not real financial postings.", "Inventory, Users, Branches, provider/restaurant settings aur Staff/Attendance/Leave/Payroll DB-backed hain. Accounts Expenses aur payroll costs real hain; sales/COGS aur full profit reporting abhi connected nahi. Baaki labelled accounting areas aur Dashboard, Reports, MIS, Tasks, Purchase, POS, Cash Drop demo hain. Demo records real financial posting nahi hain.")}</p>
        </CardContent>
      </Card>
      {user.role === "SUPER_ADMIN" && (
        <Card className="mb-6">
          <CardContent className="space-y-2 p-4 text-sm text-muted-foreground">
            <h2 className="flex items-center gap-2 font-semibold text-foreground">
              <Sparkles className="size-4 shrink-0 text-primary" />
              {t("Example: set your restaurant name and logo", "Example: restaurant ka naam aur logo set karo")}
            </h2>
            <ol className="list-decimal space-y-1 pl-5">
              <li>{t("Open Restaurant Settings as Owner. First-time Owners can enter the same details during signup.", "Owner se Restaurant Settings kholo. Naya Owner signup ke time bhi yahi details bhar sakta hai.")}</li>
              <li>{t("Enter your restaurant name, for example Garden Restaurant, and choose your own PNG, JPEG or WebP logo (up to 1 MB).", "Restaurant ka naam, jaise Garden Restaurant, bharo aur apna PNG, JPEG ya WebP logo chuno (1 MB tak).")}</li>
              <li>{t("Check the preview and click Save restaurant. Use Remove logo followed by Save to clear it.", "Preview check karke Save restaurant dabao. Logo hatane ke liye Remove logo aur phir Save dabao.")}</li>
              <li>{t("Expected result: the saved name/logo appear in the sidebar, login page and browser tab/favicon across the chain. This is a real global setting, not demo data.", "Result: saved naam/logo sidebar, login aur browser tab/favicon mein saari chain ke liye dikhenge. Yeh real global setting hai, demo data nahi.")}</li>
            </ol>
          </CardContent>
        </Card>
      )}
      {visible.length === 0 && (
        <EmptyState
          icon={Lock}
          title={uiText(" Aapke role mein abhi koi module access nahi hai. Admin se Users & Access mein apna Module Access set karwao. ")}
        />
      )}

      {visibleAll.length > 0 && (
        <div className="mb-4 max-w-md">
          <label className="relative block">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search chapters (title or description)…", "Chapter khojein (title ya description)…")}
              aria-label={t("Search Guide Book chapters", "Guide Book chapters khojein")}
              className="w-full rounded-md border border-input bg-background py-2 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
        </div>
      )}

      {visibleAll.length > 0 && visible.length === 0 && (
        <EmptyState
          icon={Search}
          title={t("No chapters match that search.", "Koi chapter match nahi hua.")}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((m, i) => {
          const Icon = moduleIcon(m);
          return (
            <button
              key={`${m.module}-${m.route}`}
              onClick={() => setOpenKey(i)}
              className={`group relative overflow-hidden rounded-xl border-2 p-4 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg ${CAT_CLASS[m.cat]}`}
            >
              <div className="mb-3 flex items-start justify-between gap-2">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card/80 shadow-xs" aria-hidden="true">
                  <Icon className="size-4.5 text-foreground" />
                </span>
                <Badge variant="outline" className="shrink-0 bg-card/70 text-[10px]">
                  {uiText(CAT_LABEL[m.cat])}
                </Badge>
              </div>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">{m.title}</h3>
                <Badge
                  variant={m.status === "live" ? "success" : m.status === "mixed" ? "warning" : "secondary"}
                  className="text-[9px] uppercase tracking-wide"
                >
                  {m.status === "live" ? uiText("Live DB") : m.status === "mixed" ? t("Partly live", "Kuch hissa real") : t("Demo · not saved", "Demo · save nahi hota")}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{m.short}</p>
              <div className="mt-3 flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                <BookOpenCheck className="size-3.5" /> {uiText(" Click karo pura samajhne ke liye ")}
                <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <p className="mt-6 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" />
          {hiddenCount} {uiText(" aur module hain jo aapke role ke access mein nahi hain, isliye yahan nahi dikhaye gaye. ")}
        </p>
      )}

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpenKey(null)}>
        {open && (
          <DialogContent>
            <DialogHeader>
              <div className="mb-1 inline-block w-fit rounded-md border bg-muted px-2 py-1 font-mono text-[11px] text-cyan-600">
                {open.route}
              </div>
              <DialogTitle className="flex items-center gap-2 text-xl">
                <OpenIcon className="size-5 shrink-0 text-primary" />
                {open.title}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 text-sm leading-relaxed">
              <div>
                <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-orange-500">{uiText("Yeh kya hai?")}</div>
                <p className="text-muted-foreground">{open.what}</p>
              </div>
              {open.tabs && open.tabs.length > 0 && (
                <div>
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-orange-500">{uiText("Tab-by-tab — ek bhi tab miss nahi")}</div>
                  <div className="space-y-2">
                    {open.tabs.map((tab, i) => (
                      <div key={i} className="rounded-lg border border-border/60 bg-muted/30 p-3">
                        <div className="mb-1 font-semibold text-foreground">{tab.label}</div>
                        <p className="text-muted-foreground">{tab.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-orange-500">
                  {uiText(" Process Flow — Kaise use hota hai? ")}</div>
                <ProcessFlowSteps steps={open.how} />
              </div>
              <div>
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-orange-500">
                  <Sparkles className="size-3.5" />
                  {t("Try this example — step by step", "Yeh example try karo — step by step")}
                </div>
                <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-800 dark:text-emerald-200">
                  {walkthrough ? <>
                    <p className="font-medium">{walkthrough.scenario}</p>
                    <ol className="list-decimal space-y-2 pl-5">{walkthrough.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
                    <p className="border-t border-emerald-500/30 pt-2"><strong>{t("Expected result: ", "Result kya hoga: ")}</strong>{walkthrough.result}</p>
                    <p className="text-xs">{t("These are practice instructions, not a button that creates data automatically. Only try real-record steps in a test branch/account.", "Yeh practice instructions hain; data apne aap create nahi hota. Real-record steps sirf test branch/account mein try karo.")}</p>
                  </> : open.example}
                </div>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </AppShell>
  );
}
