"use client";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { useUiCopy } from "@/lib/ui-copy";
import { PackageSearch } from "lucide-react";

// Dec 2026 (Owner-requested purchase-flow spec: "ye Audit kro ki kitne same
// feature 2 jagah hai ... Item Master Type: Raw/Semi-Finished/Menu Item").
// Owner's decision on the resulting audit question: keep Raw Material /
// Base Kitchen Semi-FG / Menu Item as the three separate catalogs they
// already are (each has a genuinely different owner, lifecycle and
// branch-scoping — Menu Items are per-branch, the other two are global),
// but add ONE combined READ-ONLY view here with a Type badge so Owner can
// see everything at a glance instead of hopping between three screens.
// This page never writes — editing still happens on each catalog's own
// screen (Warehouse > Item Master for Raw Material, Warehouse > Base
// Kitchen > Catalog & Production for Semi-FG, Menu > BOM for Menu Item).
// Menu Items are branch-scoped (not a single global list) and already
// shown per-branch on the Menu page, so they are intentionally NOT merged
// into this global list — doing so would require picking one branch
// arbitrarily or conflating six different catalogs under one row, which
// would be misleading rather than simplifying.
interface Row { id: string; name: string; unit: string; type: "Raw / Input" | "Semi Finished"; brand?: string; price?: string | null; description?: string; }

export default function ItemMasterPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "WAREHOUSE_TRANSFER");
  const [rows, setRows] = React.useState<Row[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [note, setNote] = React.useState("");
  React.useEffect(() => {
    if (!allowed) { setLoading(false); return; }
    let active = true;
    (async () => {
      const out: Row[] = [];
      try {
        const raw = await requestJson<{ rawMaterials: { id: string; name: string; unit: string; brand?: string; price?: string | null; description?: string }[] }>("/api/raw-materials");
        out.push(...raw.rawMaterials.map(m => ({ ...m, type: "Raw / Input" as const })));
      } catch { /* module access or network — show whatever else loads */ }
      let semiFgBlocked = false;
      try {
        const semi = await requestJson<{ items: { id: string; name: string; outputUnit: string }[] }>("/api/base-kitchen/menu-items");
        out.push(...semi.items.map(m => ({ id: m.id, name: m.name, unit: m.outputUnit, type: "Semi Finished" as const })));
      } catch { semiFgBlocked = true; }
      if (active) {
        setRows(out.sort((a, b) => a.name.localeCompare(b.name)));
        setNote(semiFgBlocked ? uiText("Semi Finished items not shown — your role does not have Base Kitchen access.", "Semi Finished items nahi dikh rahe — aapke role ke paas Base Kitchen access nahi hai.") : "");
        setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [allowed, uiText]);

  return (
    <AppShell activeHref="/item-master">
      <PageHeader
        title={uiText("Item Catalog (All) — Read-Only", "Item Catalog (All) — Read-Only")}
        description={uiText(
          "Read-only combined list of Raw Material and Base Kitchen Semi-Finished catalog items, for reference only — this page cannot create or edit anything. Menu Items are branch-specific and are not merged here — see them on the Menu page. To create or edit an item, go to its own screen (Warehouse > Item Master, or Warehouse > Base Kitchen > Catalog & Production).",
          "Raw Material aur Base Kitchen Semi-Finished items ki read-only combined list, sirf dekhne ke liye — is page se kuch bhi create ya edit nahi hota. Menu Items branch-specific hain isliye yahan shaamil nahi — unhe Menu page par dekhein. Item create ya edit karne ke liye uski apni screen par jaayein (Warehouse > Item Master, ya Warehouse > Base Kitchen > Catalog & Production).",
        )}
      />
      {!allowed ? <p role="alert">{uiText("Warehouse & Transfers access required.", "Warehouse & Transfers access chahiye.")}</p> : loading ? <p role="status">{uiText("Loading…", "Load ho raha hai…")}</p> : <>
        {note && <p className="text-xs text-muted-foreground mb-2">{note}</p>}
        <Table><TableHeader><TableRow><TableHead>{uiText("Item")}</TableHead><TableHead>{uiText("Type")}</TableHead><TableHead>{uiText("Unit")}</TableHead><TableHead>{uiText("Brand")}</TableHead><TableHead>{uiText("Price")}</TableHead></TableRow></TableHeader><TableBody>
          {rows.map(r => <TableRow key={`${r.type}-${r.id}`}>
            <TableCell>{r.name}</TableCell>
            <TableCell><Badge variant={r.type === "Raw / Input" ? "secondary" : "default"}>{uiText(r.type)}</Badge></TableCell>
            <TableCell>{r.unit}</TableCell>
            <TableCell>{r.brand || (r.type === "Raw / Input" ? "Generic" : "—")}</TableCell>
            <TableCell>{r.price != null && r.price !== "" ? r.price : "—"}</TableCell>
          </TableRow>)}
        </TableBody></Table>
        {!rows.length && <EmptyState icon={PackageSearch} title={uiText("No items in the catalog yet.", "Catalog mein abhi koi item nahi hai.")} />}
      </>}
    </AppShell>
  );
}
