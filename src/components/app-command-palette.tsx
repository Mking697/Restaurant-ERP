"use client";
// Dec 2026 frontend enhancement (21st.dev-inspired): Ctrl/Cmd+K quick
// navigation across the whole app -- the sidebar has 20+ links and an Owner
// or Manager otherwise has to scroll and click every time. Reuses the exact
// same canNavigate() module-gating the sidebar already applies, so the
// palette never offers a page the signed-in user can't actually open.
import * as React from "react";
import { useRouter } from "next/navigation";
import { CommandPalette, type CommandItem } from "@/components/ui/command-palette";
import { NAV_ITEMS } from "@/lib/nav";
import { canNavigate } from "@/components/app-shell";
import { useCurrentUser, type CurrentUser } from "@/lib/current-user";
import { useTranslation } from "@/lib/i18n";

const NAV_HINGLISH: Record<string, string> = {
  "/dashboard": "Owner ka Dashboard", "/reports": "Reports", "/ho-stock-review": "HO Stock Review", "/performance": "MIS Ranking",
  "/tasks": "Kaam aur Checklists", "/inventory": "Stock", "/purchase": "Kharid aur GRN", "/menu": "Menu aur BOM", "/warehouse": "Warehouse aur Transfer",
  "/workforce": "Staff, Attendance aur Salary", "/pos": "POS / Cashier", "/kitchen": "Kitchen / Bar Queue", "/waiter": "Waiter — Order Lo",
  "/cash-drop": "Blind Cash Jama", "/accounts": "Hisaab", "/admin/settings/restaurant": "Restaurant ki Settings", "/admin/users": "Users aur Permissions",
  "/admin/branches": "Branch Setup", "/admin/settings/whatsapp": "WhatsApp Settings", "/admin/settings/business-policy": "Business Policy Settings",
  "/admin/settings/factory-reset": "Factory Reset",
  "/guide": "Guide Book", "/app-downloads": "App Downloads", "/customers": "Customers aur Rewards", "/admin/settings/shifts": "Shifts",
};

function buildItems(user: CurrentUser, t: (en: string, hi?: string) => string): CommandItem[] {
  const extra = [
    { href: "/app-downloads", label: "App Downloads", module: "" },
    { href: "/guide", label: "Guide Book", module: "" },
  ];
  return [...NAV_ITEMS, ...extra]
    .filter((item) => canNavigate(user, item.href, item.module))
    .map((item) => ({ id: item.href, label: t(item.label, NAV_HINGLISH[item.href]) }));
}

export function AppCommandPalette() {
  const router = useRouter();
  const user = useCurrentUser();
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!user.ready || !user.authenticated) return null;
  const items = buildItems(user, t);

  return <CommandPalette
    open={open}
    items={items}
    label={t("Quick navigation", "Jaldi navigate karein")}
    placeholder={t("Jump to a page… (type to search)", "Kisi page par jao… (type karke search karein)")}
    emptyLabel={t("No matching page", "Koi matching page nahi mila")}
    onDismiss={() => setOpen(false)}
    onSelect={(item) => { setOpen(false); router.push(item.id); }}
  />;
}
