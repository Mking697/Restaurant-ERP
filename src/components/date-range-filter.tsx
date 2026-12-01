"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { inputBaseClass } from "@/components/ui/input";

// Dec 2026 (Owner-requested: "sirf current date dikhna chahiye, date range
// filter daalo" — history lists were unbounded and the page kept growing).
// Shared by every POS history tab (Documents / Payments & Void / Today's
// Sales): shows nothing by default (= server defaults to TODAY only);
// picking From/To and clicking Apply asks the server for that range instead.
export function todayInBusinessTimezone(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });
}

export function DateRangeFilter({ from, to, onApply, disabled, labelToday = "Today only" }: {
  from: string | null; to: string | null; disabled?: boolean; labelToday?: string;
  onApply: (range: { from: string; to: string } | null) => void;
}) {
  const today = todayInBusinessTimezone();
  const [draftFrom, setDraftFrom] = useState(from ?? today);
  const [draftTo, setDraftTo] = useState(to ?? today);
  const active = !!from && !!to;
  return (
    <div className="mb-4 flex flex-wrap items-end gap-2 rounded-md border bg-muted/30 p-2">
      <label className="space-y-1 text-xs">
        <span className="block text-muted-foreground">From</span>
        <input type="date" className={inputBaseClass} disabled={disabled} value={draftFrom} max={draftTo} onChange={(e) => setDraftFrom(e.target.value)} />
      </label>
      <label className="space-y-1 text-xs">
        <span className="block text-muted-foreground">To</span>
        <input type="date" className={inputBaseClass} disabled={disabled} value={draftTo} min={draftFrom} onChange={(e) => setDraftTo(e.target.value)} />
      </label>
      <Button type="button" size="sm" disabled={disabled || !draftFrom || !draftTo} onClick={() => onApply({ from: draftFrom, to: draftTo })}>Apply range</Button>
      {active && <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => { setDraftFrom(today); setDraftTo(today); onApply(null); }}>{labelToday}</Button>}
      <span className="text-xs text-muted-foreground">{active ? `Showing ${from} to ${to}` : `Showing today (${today}) only — pick a range above for older records`}</span>
    </div>
  );
}
