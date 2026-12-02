"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { requestJson, useCurrentUser, hasCurrentModule } from "@/lib/current-user";
import { useUiCopy } from "@/lib/ui-copy";
import { PreparedBatchPanel } from "../warehouse/prepared-batch-panel";
import type { MenuItemRow } from "./menu-ui-helpers";
interface ProductionData { stock: { menuItemId: string; name: string; unit: string; qtyOnHand: string | number }[]; productions: { id: string; menuItemId: string; name?: string; quantity: string; unit?: string; createdAt?: string }[]; }
/** Branch stock and legacy history only; manufacture belongs to Base Kitchen. */
export function ProductionPanel({ branchId, identity, items }: { branchId: string; identity: string; items: MenuItemRow[] }) {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "MENU_BOM");
  const scope = JSON.stringify([identity, branchId, actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.error, actor.moduleAccess]);
  const live = React.useRef(scope); live.current = scope;
  const version = React.useRef(0);
  const [result, setResult] = React.useState<{ scope: string; data: ProductionData } | null>(null);
  const [error, setError] = React.useState("");
  async function load() {
    if (!allowed || live.current !== scope) return;
    const token = ++version.current;
    try {
      const data = await requestJson<ProductionData>(`/api/semi-fg/production?branchId=${encodeURIComponent(branchId)}`);
      if (live.current === scope && token === version.current) { setResult({ scope, data }); setError(""); }
    } catch (err) { if (live.current === scope && token === version.current) setError(err instanceof Error ? err.message : uiText("Load failed", "Load nahi hua")); }
  }
  React.useEffect(() => { if (allowed) void load(); return () => { version.current++; }; }, [scope, allowed]);
  if (!allowed) return null;
  const data = result?.scope === scope ? result.data : null;
  return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
    <h3 className="font-semibold">{uiText("Prepared stock & historical production (read only)", "Taiyar stock aur purani production (sirf dekhein)")}</h3>
    <p className="text-xs text-muted-foreground">{uiText("Only Base Kitchen manufactures. Branch stock arrives through approved demand and receipt; old records remain below.", "Sirf Base Kitchen production karti hai. Branch stock approved demand aur receipt se aata hai; purane records neeche hain.")}</p>
    {error && <p role="alert">{error}</p>}
    <Button variant="outline" onClick={load}>{uiText("Reload stock & history", "Stock aur history reload karein")}</Button>
    {!data ? <p>{uiText("Loading stock…", "Stock load ho raha hai…")}</p> : <div className="grid gap-4 lg:grid-cols-2"><div><h4>{uiText("Stock on hand", "Maujooda stock")}</h4>{data.stock.map(row => <p key={row.menuItemId}>{row.name}: {row.qtyOnHand} {row.unit}</p>)}{!data.stock.length && <p>{uiText("No prepared stock.", "Taiyar stock nahi hai.")}</p>}</div><div><h4>{uiText("Saved production history", "Purani production history")}</h4>{data.productions.map(row => <p key={row.id}>{row.name ?? items.find(i => i.id === row.menuItemId)?.name ?? row.menuItemId}: {row.quantity} {row.unit} · {row.createdAt} · {row.id}</p>)}</div></div>}
    <PreparedBatchPanel location={{ branchId }} />
  </section>;
}
