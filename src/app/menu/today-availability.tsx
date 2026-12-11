"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { requestJson, RequestJsonError } from "@/lib/current-user";
import type { MenuItemRow } from "./menu-ui-helpers";
export function TodayAvailability({ item, onSaved }: { item: MenuItemRow; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = React.useState(false);
  const [unknown, setUnknown] = React.useState(false);
  const [error, setError] = React.useState("");
  const lock = React.useRef(false);
  return <div className="space-y-1"><Button size="sm" variant="outline" disabled={busy || unknown} onClick={async () => {
    if (lock.current || unknown) return; lock.current = true; setBusy(true); setError("");
    try { await requestJson(`/api/menu-items/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ soldOutToday: !item.soldOutToday }) }); await onSaved(); }
    catch (err) { setError(err instanceof Error ? err.message : "Update failed"); if (err instanceof RequestJsonError && err.outcome === "unknown") setUnknown(true); }
    finally { lock.current = false; setBusy(false); }
  }}>{item.soldOutToday ? "Available again today" : "Sold out today (EAT)"}</Button>
    {error && <p role="alert" className="text-xs">{error}</p>}
    {unknown && <Button size="sm" variant="outline" onClick={async () => { try { await onSaved(); setUnknown(false); setError(""); } catch (err) { setError(err instanceof Error ? err.message : "Reload failed"); } }}>Reload availability</Button>}
  </div>;
}
