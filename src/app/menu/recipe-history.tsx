"use client";
import * as React from "react";
import { requestJson } from "@/lib/current-user";
import type { BomRow, MenuItemRow, RawMaterialRow } from "./menu-ui-helpers";
interface Revision { id: string; actorName: string | null; actorId: string; createdAt: string; componentsSnapshot: BomRow[]; }
export function RecipeHistory({ itemId, materials, items }: { itemId: string; materials: RawMaterialRow[]; items: MenuItemRow[] }) {
  const [history, setHistory] = React.useState<Revision[]>([]);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    let active = true; setHistory([]); setError(""); setLoading(true);
    requestJson<{ history: Revision[] }>(`/api/bom-recipes/history?menuItemId=${encodeURIComponent(itemId)}`).then(data => { if (active) setHistory(data.history); }).catch(err => { if (active) setError(err instanceof Error ? err.message : "History load failed"); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [itemId]);
  return <details className="rounded border p-3"><summary className="cursor-pointer font-semibold">Recipe history (pre-edit snapshots)</summary>
    {loading && <p>Loading history…</p>}{error && <p role="alert">{error}</p>}
    {!loading && !error && !history.length && <p>No recipe edits recorded yet.</p>}
    <div className="max-h-96 overflow-auto">{history.map(entry => <section key={entry.id} className="my-3 border-t pt-2 text-sm"><p>{new Date(entry.createdAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })} EAT · {entry.actorName ?? entry.actorId}</p>
      {!entry.componentsSnapshot.length ? <p>Before first recipe save (empty recipe).</p> : <table className="w-full text-left"><thead><tr><th>Component</th><th>Type</th><th>Quantity per output</th></tr></thead><tbody>{entry.componentsSnapshot.map(row => <tr key={row.id}><td>{row.componentType === "RAW_MATERIAL" ? materials.find(m => m.id === row.rawMaterialId)?.name ?? row.rawMaterialId : items.find(i => i.id === row.componentMenuItemId)?.name ?? row.componentMenuItemId}</td><td>{row.componentType}</td><td>{row.qtyPerUnit}</td></tr>)}</tbody></table>}
    </section>)}</div>
  </details>;
}
