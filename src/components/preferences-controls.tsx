"use client";

import { usePreferences, isLanguage, isTheme, isTextSize } from "@/lib/preferences";
import { useTranslation } from "@/lib/i18n";

/** Self-contained header controls. Mount once; no provider or layout script needed. */
export function PreferencesControls({ className = "" }: { className?: string }) {
  const { language, theme, textSize, setPreferences } = usePreferences();
  const { t } = useTranslation();
  const selectClass = "min-h-11 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className={`flex max-w-full flex-wrap items-center gap-2 ${className}`} role="group" aria-label={t("Display preferences", "Display ki pasand", "Mapendeleo ya skrini")}>
      <label className="grid min-w-24 gap-0.5 text-xs text-muted-foreground">
        <span>{t("Language", "Bhasha", "Lugha")}</span>
        <select
          aria-label={t("Language", "Bhasha", "Lugha")}
          className={selectClass}
          value={language}
          onChange={event => { if (isLanguage(event.target.value)) setPreferences({ language: event.target.value }); }}
        >
          <option value="en">English</option>
          <option value="hinglish">Hinglish</option>
          <option value="sw">Kiswahili</option>
        </select>
      </label>
      <label className="grid min-w-24 gap-0.5 text-xs text-muted-foreground">
        <span>{t("Theme", "Rang theme", "Mandhari")}</span>
        <select
          aria-label={t("Theme", "Rang theme", "Mandhari")}
          className={selectClass}
          value={theme}
          onChange={event => { if (isTheme(event.target.value)) setPreferences({ theme: event.target.value }); }}
        >
          <option value="amber">{t("Amber", "Amber", "Rangi ya Dhahabu")}</option>
          <option value="dark">{t("Dark", "Dark", "Giza")}</option>
          <option value="blue">{t("Blue", "Neela", "Bluu")}</option>
          <option value="emerald">{t("Emerald", "Hara", "Kijani")}</option>
        </select>
      </label>
      <label className="grid min-w-24 gap-0.5 text-xs text-muted-foreground">
        <span>{t("Text size", "Text size", "Ukubwa wa maandishi")}</span>
        <select
          aria-label={t("Text size", "Text size", "Ukubwa wa maandishi")}
          className={selectClass}
          value={textSize}
          onChange={event => { if (isTextSize(event.target.value)) setPreferences({ textSize: event.target.value }); }}
        >
          <option value="normal">{t("Normal", "Normal", "Kawaida")}</option>
          <option value="large">{t("Larger", "Bada text", "Kubwa")}</option>
        </select>
      </label>
    </div>
  );
}
