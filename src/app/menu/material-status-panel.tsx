"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { requestJson, RequestJsonError } from "@/lib/current-user";
import type { RawMaterialRow } from "./menu-ui-helpers";

export function MaterialStatusPanel({ materials, onSaved }: { materials: RawMaterialRow[]; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const [unknown, setUnknown] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const lock = React.useRef(false);
  async function toggle(material: RawMaterialRow) {
    if (lock.current || unknown) return;
    lock.current = true; setBusy(material.id); setError("");
    try {
      await requestJson("/api/raw-materials", { method: "PATCH", body: JSON.stringify({ id: material.id, isActive: material.isActive === false }) });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
      if (err instanceof RequestJsonError && err.outcome === "unknown") setUnknown(true);
    } finally { lock.current = false; setBusy(""); }
  }
  return <details className="mt-4 rounded-lg border p-4"><summary className="cursor-pointer font-semibold">Raw material availability (Owner)</summary>
    <p className="my-2 text-xs text-muted-foreground">Inactive materials are hidden from new selections. Existing recipes, stock and history remain readable.</p>
    {error && <p role="alert">{error}</p>}
    {unknown && <Button type="button" onClick={async () => { try { await onSaved(); setUnknown(false); setError(""); } catch (err) { setError(err instanceof Error ? err.message : "Reload failed"); } }}>Reload saved status before editing</Button>}
    <input className="my-2 rounded border p-2" aria-label="Search raw materials" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="max-h-80 overflow-auto space-y-2">{materials.filter(m => m.name.toLowerCase().includes(search.toLowerCase())).map(material => <div key={material.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm"><span>{material.name} ({material.unit}) · {material.isActive === false ? "Inactive" : "Active"}</span><Button type="button" size="sm" variant="outline" disabled={!!busy || unknown} onClick={() => toggle(material)}>{busy === material.id ? "Saving…" : material.isActive === false ? "Reactivate" : "Mark inactive"}</Button></div>)}</div>
  </details>;
}
