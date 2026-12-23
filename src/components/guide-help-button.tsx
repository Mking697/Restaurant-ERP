"use client";
import * as React from "react";
import Link from "next/link";
import { HelpCircle } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { GUIDE_MODULES } from "@/lib/guide-content";

// Dec 2026 (layman-usability audit, Gap 3: "Guide Book is opt-in, not
// discoverable"). A confused staff member rarely remembers the Guide Book
// exists and goes to look for it — this floating button sits on EVERY page
// and jumps straight to that EXACT page's own chapter (not a generic Guide
// Book landing the user then has to search through again). Renders nothing
// if the current route has no matching chapter (e.g. a nested print view),
// so it never links to a dead/blank state.
export function GuideHelpButton({ route }: { route?: string }) {
  const { t } = useTranslation();
  if (!route) return null;
  const hasChapter = GUIDE_MODULES.some((m) => m.route === route);
  if (!hasChapter) return null;
  return (
    <Link
      href={`/guide?open=${encodeURIComponent(route)}`}
      aria-label={t("Help for this page", "Is page ki help")}
      title={t("Help for this page", "Is page ki help")}
      className="fixed bottom-5 right-5 z-40 flex size-11 items-center justify-center rounded-full border bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105"
    >
      <HelpCircle className="size-5" />
    </Link>
  );
}
