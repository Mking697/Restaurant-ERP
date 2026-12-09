"use client";
import * as React from "react";
import { requestJson } from "@/lib/current-user";

// Dec 2026 (Owner-requested purchase-flow spec: "UOM ... Should be able to
// define this in the masters"). Every form that used to hardcode the same
// 7-unit list now reads it from GET /api/admin/settings/uom instead, so an
// Owner-edited list (Business Policy Settings) shows up everywhere at once.
// DEFAULT_UNITS is the exact historical hardcoded list — used as the initial
// render value (no flash of an empty dropdown) and as the fallback if the
// fetch fails, so every existing form keeps working even if this read errors.
export const DEFAULT_UNITS = ["kg", "g", "ltr", "ml", "pcs", "box", "pack"];

export function useUomUnits(): string[] {
  const [units, setUnits] = React.useState<string[]>(DEFAULT_UNITS);
  React.useEffect(() => {
    let active = true;
    requestJson<{ units: string[] }>("/api/admin/settings/uom")
      .then(data => { if (active && Array.isArray(data.units) && data.units.length) setUnits(data.units); })
      .catch(() => { /* keep the default list on failure — never block a form on this */ });
    return () => { active = false; };
  }, []);
  return units;
}
