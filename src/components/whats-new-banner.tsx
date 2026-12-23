"use client";
import * as React from "react";
import { X, Sparkles } from "lucide-react";
import { useTranslation } from "@/lib/i18n";

// Dec 2026 (usability request): non-technical staff had no way to learn
// about a shipped change except being told in person — this is a small,
// dismissible "what's new" banner so a login after an update surfaces the
// recent real changes once, without anyone having to explain it manually.
// WHATS_NEW is a short, honest list of actually-shipped items (newest
// first) -- add one line here per real user-facing change, never a
// marketing/aspirational entry for something not actually live yet.
const WHATS_NEW: { id: string; en: string; hinglish?: string; sw?: string }[] = [
  { id: "2026-12-text-size", en: "New: a \"Larger\" text-size option next to Language/Theme, for a small POS tablet or anyone who wants bigger text.", hinglish: "Naya: Language/Theme ke paas ab \"Larger\" text-size option bhi hai.", sw: "Mpya: chaguo la \"Larger\" la ukubwa wa maandishi karibu na Language/Theme." },
  { id: "2026-12-role-landing", en: "Cashier and Kitchen Staff now land straight on their own work screen after login, instead of the Guide Book.", hinglish: "Cashier aur Kitchen Staff ab login ke baad seedha apni work screen par jaate hain, Guide Book par nahi.", sw: "Cashier na Kitchen Staff sasa wanafika moja kwa moja kwenye skrini yao ya kazi baada ya kuingia." },
  { id: "2026-12-swahili", en: "New: Kiswahili is now a Language option (sidebar, search, and the Kitchen/POS/Waiter/Cash Drop Guide Book chapters).", hinglish: "Naya: Language option mein ab Kiswahili bhi hai (sidebar, search, aur Guide Book ke kuch chapters).", sw: "Mpya: Kiswahili sasa ni chaguo la Lugha (menyu, utafutaji, na sura za Kitabu cha Mwongozo)." },
  { id: "2026-12-pos-type-add", en: "POS New Order: type an item's name in the search box and press Enter to add it instantly — no need to tap the tile.", hinglish: "POS New Order: item ka naam type karo aur Enter dabao, turant add ho jaata hai — tile tap karna zaroori nahi.", sw: "POS New Order: andika jina la bidhaa na bonyeza Enter kuiongeza papo hapo." },
];

const STORAGE_KEY = "restaurant-erp.whats-new-dismissed-id";

export function WhatsNewBanner() {
  const { t } = useTranslation();
  const [dismissedId, setDismissedId] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    try { setDismissedId(window.localStorage.getItem(STORAGE_KEY)); }
    catch { setDismissedId(null); }
  }, []);
  const latest = WHATS_NEW[0]?.id;
  // undefined = not hydrated yet (never render on the server/first paint to
  // avoid a flash); null or an older id than the newest entry = show it.
  if (dismissedId === undefined || !latest || dismissedId === latest) return null;
  const unseen = WHATS_NEW.filter((entry, index) => index < 3 && entry.id !== dismissedId).slice(0, 3);
  function dismiss() {
    try { window.localStorage.setItem(STORAGE_KEY, latest!); } catch { /* best-effort only */ }
    setDismissedId(latest);
  }
  return (
    <div role="status" className="flex items-start gap-2 border-b border-info/30 bg-info/10 px-3 py-2 text-sm text-foreground sm:px-6">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-info" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t("What's new", "Naya kya hai", "Mapya")}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
          {unseen.map(entry => <li key={entry.id}>{t(entry.en, entry.hinglish, entry.sw)}</li>)}
        </ul>
      </div>
      <button type="button" onClick={dismiss} aria-label={t("Dismiss", "Band karein", "Funga")} className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-info/20 hover:text-foreground">
        <X className="size-4" />
      </button>
    </div>
  );
}
