"use client";
import * as React from "react";
import Link from "next/link";
import { Sparkles, X } from "lucide-react";
import { useCurrentUser } from "@/lib/current-user";
import { useTranslation } from "@/lib/i18n";

interface Tip {
  en: string;
  hi: string;
  hrefLabel: string;
  href: string;
}
interface TipGroup {
  key: string;
  titleEn: string;
  titleHi: string;
  tips: Tip[];
}

// Dec 2026 (layman-usability audit, Gap 2: "onboarding checklist is
// Owner-only"). The Owner's own "Getting started" card on Dashboard checks
// REAL business-setup data (hasBranch, hasVendor, ...) — that makes no
// sense for a Cashier or Kitchen Staff, whose job is one screen, not
// business setup. This is a lighter, honest alternative for every other
// role: a one-time (dismiss-once, localStorage) list of real, actionable
// "here's what you'll actually do here" tips pointing at real screens —
// never a fake progress checkmark, since there's no real per-task
// completion data to check for these roles.
const ROLE_TIPS: Record<string, TipGroup> = {
  CASHIER: {
    key: "cashier",
    titleEn: "Quick start for Cashier",
    titleHi: "Cashier ke liye quick start",
    tips: [
      { en: "Take an order: New Order → add items → Confirm Order → Payment Received.", hi: "Order lo: New Order → items add karo → Confirm Order → Payment Received.", hrefLabel: "POS / Cashier", href: "/pos" },
      { en: "Typing an item name and pressing Enter adds it instantly once only one dish matches.", hi: "Item ka naam type karke Enter dabane se wo turant add ho jaata hai (jab exactly ek hi match bache).", hrefLabel: "POS / Cashier", href: "/pos" },
      { en: "Tapped Clear by mistake? An 'Undo clear' button appears for 6 seconds.", hi: "Galti se Clear tap ho gaya? 6 second tak 'Undo clear' button milta hai.", hrefLabel: "POS / Cashier", href: "/pos" },
      { en: "End of shift: count the drawer honestly BEFORE the screen shows the expected amount.", hi: "Shift ke end mein: screen expected amount dikhaye usse PEHLE drawer honestly gino.", hrefLabel: "Blind Cash Drop", href: "/cash-drop" },
    ],
  },
  KITCHEN_STAFF: {
    key: "kitchen",
    titleEn: "Quick start for Kitchen Staff",
    titleHi: "Kitchen Staff ke liye quick start",
    tips: [
      { en: "Every ticket: click Start preparation, then Mark ready once the dish is done.", hi: "Har ticket par: Start preparation click karo, dish taiyar hote hi Mark ready karo.", hrefLabel: "Kitchen / Bar Queue", href: "/kitchen" },
      { en: "The 'X min ago' badge turns amber past 10 minutes, red past 15-20 — the oldest ticket always sits on top.", hi: "'X min ago' badge 10 minute baad amber, 15-20 minute baad red ho jaata hai — sabse purana ticket hamesha sabse upar rehta hai.", hrefLabel: "Kitchen / Bar Queue", href: "/kitchen" },
      { en: "Price is never shown here — this screen is only about food, never money.", hi: "Yahan kabhi price nahi dikhta — ye screen sirf khane ke baare mein hai, paise ke baare mein nahi.", hrefLabel: "Kitchen / Bar Queue", href: "/kitchen" },
    ],
  },
  ACCOUNTANT: {
    key: "accountant",
    titleEn: "Quick start for Accounts",
    titleHi: "Accounts ke liye quick start",
    tips: [
      { en: "Log a day-to-day branch expense under the Expenses tab.", hi: "Roz ka branch expense Expenses tab mein daalo.", hrefLabel: "Accounts", href: "/accounts" },
      { en: "Match the bank statement against recorded transactions under Bank Reconciliation.", hi: "Bank statement ko recorded transactions se Bank Reconciliation mein match karo.", hrefLabel: "Accounts", href: "/accounts" },
      { en: "Tax filing: VAT Summary Export produces a government-ready file in one click.", hi: "Tax filing ke liye: VAT Summary Export ek click mein government-ready file banata hai.", hrefLabel: "Accounts", href: "/accounts" },
    ],
  },
  BRANCH_MANAGER: {
    key: "branch-manager",
    titleEn: "Quick start for Branch Manager",
    titleHi: "Branch Manager ke liye quick start",
    tips: [
      { en: "Check 'Today's attention needed' on the Dashboard first — it flags zero-sales or overdue cash-drop before you have to go looking.", hi: "Pehle Dashboard ka 'Today's attention needed' dekho — zero-sales ya overdue cash-drop khud dikh jaata hai, dhoondhna nahi padta.", hrefLabel: "Dashboard", href: "/dashboard" },
      { en: "Low stock or an overdue stock count shows up on Inventory.", hi: "Low stock ya overdue stock count Inventory par dikhta hai.", hrefLabel: "Inventory", href: "/inventory" },
      { en: "Assign a recurring checklist or a one-time task to staff under Tasks & Checklists.", hi: "Staff ko recurring checklist ya one-time task Tasks & Checklists mein assign karo.", hrefLabel: "Tasks & Checklists", href: "/tasks" },
    ],
  },
};
// Grant-based groups for roles that have no single fixed name in this
// system (HR and Purchaser are real jobs the Owner creates as a custom
// user with specific module grants, not a dedicated role enum value).
const GRANT_TIP_GROUPS: { test: (modules: string[]) => boolean; group: TipGroup }[] = [
  {
    test: (m) => m.includes("ATTENDANCE") || m.includes("LEAVE_APPROVAL") || m.includes("PAYROLL"),
    group: {
      key: "hr",
      titleEn: "Quick start for HR / Payroll",
      titleHi: "HR / Payroll ke liye quick start",
      tips: [
        { en: "Mark daily attendance (present/absent) under the Attendance tab.", hi: "Roz ki attendance (present/absent) Attendance tab mein mark karo.", hrefLabel: "Staff, Attendance & Payroll", href: "/workforce" },
        { en: "A pending leave request waits for you under the Leave tab until you Approve or Reject it.", hi: "Pending leave request Leave tab mein wait karti hai jab tak tum Approve ya Reject na karo.", hrefLabel: "Staff, Attendance & Payroll", href: "/workforce" },
        { en: "End of month: Finalize Payroll calculates pay automatically from the real attendance/leave records.", hi: "Mahine ke end mein: Finalize Payroll real attendance/leave records se khud pay calculate karta hai.", hrefLabel: "Staff, Attendance & Payroll", href: "/workforce" },
      ],
    },
  },
  {
    test: (m) => m.includes("PURCHASE_ORDER") || m.includes("PURCHASE_INDENT") || m.includes("VENDOR_RATES"),
    group: {
      key: "purchaser",
      titleEn: "Quick start for Purchasing",
      titleHi: "Purchasing ke liye quick start",
      tips: [
        { en: "Add a new supplier under Vendor Master before you can order from them.", hi: "Naye supplier se order karne se pehle use Vendor Master mein add karo.", hrefLabel: "Vendor Master", href: "/vendor-master" },
        { en: "A branch's 'Create reviewed requests' button raises the exact material shortfall for you — you don't have to calculate it by hand.", hi: "Branch ka 'Create reviewed requests' button exact material shortfall khud raise karta hai — haath se calculate nahi karna padta.", hrefLabel: "Warehouse & Transfers", href: "/warehouse" },
        { en: "Place and track real vendor orders (PO, Bill, Receive, Payment) under Purchasing.", hi: "Real vendor orders (PO, Bill, Receive, Payment) Purchasing mein place/track karo.", hrefLabel: "Purchasing", href: "/purchasing" },
      ],
    },
  },
];

export function RoleQuickStartBanner() {
  const user = useCurrentUser();
  const { t } = useTranslation();
  const [dismissed, setDismissed] = React.useState(true); // default hidden until localStorage is read, same pattern as WhatsNewBanner/onboarding
  const group: TipGroup | undefined = user.role === "SUPER_ADMIN"
    ? undefined // Owner already has the real-data "Getting started" checklist on Dashboard
    : ROLE_TIPS[user.role] ?? GRANT_TIP_GROUPS.find((g) => g.test(user.moduleAccess))?.group;
  const storageKey = group ? `restaurant-erp.role-quick-start-dismissed.v1.${group.key}` : "";
  React.useEffect(() => {
    if (!storageKey) return;
    try { setDismissed(window.localStorage.getItem(storageKey) === "1"); } catch { /* best-effort */ }
  }, [storageKey]);
  if (!user.ready || !user.authenticated || !group || dismissed) return null;
  function dismiss() {
    try { window.localStorage.setItem(storageKey, "1"); } catch { /* best-effort */ }
    setDismissed(true);
  }
  return (
    <div className="mx-3 mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm sm:mx-4 md:mx-6" role="status">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {t(group.titleEn, group.titleHi)}
        </div>
        <button type="button" onClick={dismiss} aria-label={t("Dismiss", "Band karo")} className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>
      <ul className="space-y-1.5">
        {group.tips.map((tip, i) => (
          <li key={i} className="flex items-start gap-1.5 text-muted-foreground">
            <span className="mt-0.5 shrink-0 text-primary">•</span>
            <span>
              {t(tip.en, tip.hi)}{" "}
              <Link href={tip.href} className="font-medium text-primary underline underline-offset-2">
                {tip.hrefLabel}
              </Link>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
