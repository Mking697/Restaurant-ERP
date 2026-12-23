"use client";

import { useCallback } from "react";
import { usePreferences, type Language } from "./preferences";

// Call sites own the copy: English must be the first argument. Hinglish is
// second, Swahili third — both optional; a call site that only ever supplies
// Hinglish degrades safely to English under Swahili (and vice versa) rather
// than throwing or showing "undefined". No document scanning/replacement, so
// React, accessible names and dynamic text stay in sync.
export type Translate = (english: string, hinglish?: string, swahili?: string) => string;

function translate(language: Language, english: string, hinglish?: string, swahili?: string): string {
  if (language === "hinglish" && hinglish) return hinglish;
  if (language === "sw" && swahili) return swahili;
  return english;
}

export function createTranslator(language: Language): Translate {
  return (english, hinglish, swahili) => translate(language, english, hinglish, swahili);
}

export function useTranslation(): { language: Language; t: Translate } {
  const { language } = usePreferences();
  const t = useCallback<Translate>(
    (english, hinglish, swahili) => translate(language, english, hinglish, swahili),
    [language],
  );
  return { language, t };
}
