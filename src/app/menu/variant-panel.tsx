"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { requestJson, RequestJsonError } from "@/lib/current-user";
import type { MenuItemRow } from "./menu-ui-helpers";
export function VariantPanel({ item, onSaved }: { item: MenuItemRow; onSaved: () => Promise<void> }) {
  const [label, setLabel] = React.useState("");
  const [price, setPrice] = React.useState(item.price);
  const [multiplier, setMultiplier] = React.useState("1");
  const [busy, setBusy] = React.useState(false);
  const [unknown, setUnknown] = React.useState(false);
  const [error, setError] = React.useState("");
  const lock = React.useRef(false);
  return <form className="space-y-3 rounded border p-3" onSubmit={async event => {
    event.preventDefault(); if (lock.current || unknown) return; lock.current = true; setBusy(true); setError("");
    try { await requestJson(`/api/menu-items/${encodeURIComponent(item.id)}/variants`, { method: "POST", body: JSON.stringify({ label, price, qtyMultiplier: multiplier }) }); await onSaved(); setLabel(""); }
    catch (err) { setError(err instanceof Error ? err.message : "Create failed"); if (err instanceof RequestJsonError && err.outcome === "unknown") setUnknown(true); }
    finally { lock.current = false; setBusy(false); }
  }}><h3 className="font-semibold">Create sellable variant</h3><p className="text-xs text-muted-foreground">Creates a separate dish with its own price and recipe. The multiplier copies this recipe once; later edit the child dish to change ingredients. Parent edits never silently change a variant.</p>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy || unknown} className="flex flex-wrap items-end gap-3">
      <label className="text-xs">Variant label<input className="block rounded border p-2" required maxLength={40} value={label} onChange={e => setLabel(e.target.value)} placeholder="Half / Full / Extra spicy" /></label>
      <label className="text-xs">Variant price (TSh)<input className="block rounded border p-2" required type="number" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} /></label>
      <label className="text-xs">Initial recipe multiplier<input className="block rounded border p-2" required type="number" min="0.001" step="0.001" value={multiplier} onChange={e => setMultiplier(e.target.value)} /></label>
      <Button type="submit" size="sm">{busy ? "Creating…" : "Create variant dish"}</Button>
    </fieldset>{unknown && <Button type="button" variant="outline" onClick={async () => { try { await onSaved(); setUnknown(false); setLabel(""); setError("Reloaded. Check the dish list before creating again."); } catch (err) { setError(err instanceof Error ? err.message : "Reload failed"); } }}>Reload saved dishes</Button>}
  </form>;
}
