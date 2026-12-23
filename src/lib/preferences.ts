"use client";

import { useSyncExternalStore } from "react";

// "sw" (Swahili) added for Tanzania branch floor staff, who speak Swahili,
// not Hindi — "hinglish" alone left them with no real local-language option.
export type Language = "en" | "hinglish" | "sw";
export type Theme = "amber" | "dark" | "blue" | "emerald";
// Dec 2026 (usability request): a plain "Larger text" toggle for floor staff
// on a tablet/counter screen (often older eyesight, or just a small POS
// tablet) — scales the html root font-size, which cascades through every
// rem-sized Tailwind class already in use; no per-component change needed.
export type TextSize = "normal" | "large";
export type Preferences = Readonly<{ language: Language; theme: Theme; textSize: TextSize; sidebarCollapsed: boolean }>;
export const PREFERENCES_STORAGE_KEY = "restaurant-erp.preferences.v1";
export const DEFAULT_PREFERENCES: Preferences = Object.freeze({ language: "en", theme: "amber", textSize: "normal", sidebarCollapsed: false });
let current: Preferences = DEFAULT_PREFERENCES;
export const getServerSnapshot = (): Preferences => DEFAULT_PREFERENCES;
export const getPreferences = (): Preferences => current;
const listeners = new Set<() => void>();

export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "hinglish" || value === "sw";
}
export function isTheme(value: unknown): value is Theme {
  return value === "amber" || value === "dark" || value === "blue" || value === "emerald";
}
export function isTextSize(value: unknown): value is TextSize {
  return value === "normal" || value === "large";
}

function readSaved(): Preferences {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "null");
    const value = saved && typeof saved === "object" ? saved as Record<string, unknown> : {};
    return {
      language: isLanguage(value.language) ? value.language : "en",
      theme: isTheme(value.theme) ? value.theme : "amber",
      textSize: isTextSize(value.textSize) ? value.textSize : "normal",
      sidebarCollapsed: typeof value.sidebarCollapsed === "boolean" ? value.sidebarCollapsed : false,
    };
  } catch {
    // A malformed value defaults safely; blocked storage keeps this tab usable.
    return current;
  }
}

function publish(next: Preferences) {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.dataset.theme = next.theme;
    root.dataset.language = next.language;
    root.dataset.textSize = next.textSize;
    root.lang = next.language === "hinglish" ? "en-IN" : next.language === "sw" ? "sw-TZ" : "en";
    root.classList.toggle("dark", next.theme === "dark");
    root.style.colorScheme = next.theme === "dark" ? "dark" : "light";
  }
  if (next.language === current.language && next.theme === current.theme && next.textSize === current.textSize && next.sidebarCollapsed === current.sidebarCollapsed) return;
  current = Object.freeze(next);
  listeners.forEach(listener => listener());
}

function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== PREFERENCES_STORAGE_KEY) return;
  try {
    if (event.storageArea && event.storageArea !== window.localStorage) return;
  } catch { /* Storage may be unavailable in privacy modes. */ }
  publish(readSaved());
}

// React subscribes only after hydration: both SSR and the first hydration render
// use the stable English/amber server snapshot, never localStorage during render.
export function subscribePreferences(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const first = listeners.size === 0;
  listeners.add(listener);
  if (first) {
    window.addEventListener("storage", onStorage);
    publish(readSaved());
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function setPreferences(update: Partial<Preferences>): void {
  if (typeof window === "undefined") return;
  const base = listeners.size ? current : readSaved();
  const next: Preferences = {
    language: isLanguage(update.language) ? update.language : base.language,
    theme: isTheme(update.theme) ? update.theme : base.theme,
    textSize: isTextSize(update.textSize) ? update.textSize : base.textSize,
    sidebarCollapsed: typeof update.sidebarCollapsed === "boolean" ? update.sidebarCollapsed : base.sidebarCollapsed,
  };
  try { window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(next)); }
  catch { /* Persistence is best-effort; still update the current tab. */ }
  publish(next);
}

export function usePreferences() {
  const preferences = useSyncExternalStore(subscribePreferences, getPreferences, getServerSnapshot);
  return { ...preferences, setPreferences };
}
