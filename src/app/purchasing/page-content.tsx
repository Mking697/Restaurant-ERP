"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { CentralPurchasePanel } from "../warehouse/central-purchase-panel";
import { ShoppingCart } from "lucide-react";

interface WarehouseRow { id: string; type: "CENTRAL" | "BRANCH" | "BASE_KITCHEN"; name: string; address?: string }
interface MaterialRow { id: string; name: string; unit: string }
type PurchaseWarehouseRow = { id: string; name: string; address?: string; type: "CENTRAL" | "BASE_KITCHEN" };

// Dec 2026 (Owner-requested purchase-flow consolidation): "Central
// Warehouse or Base Kitchen ki purchasing ko bhi sidebar me rakho. Sirf ek
// purchasing rehni chahiye. Purchasing me decide ho sake ki ye item
// Central Warehouse ya Base Kitchen ke liye hai." Before this there were
// TWO separate "Purchase" tabs buried inside Warehouse & Transfers — one
// under the Central Warehouse workspace, one under the Base Kitchen
// workspace, each only ever showing that one type's own warehouses. This
// page is the single replacement: one sidebar entry, one CentralPurchasePanel,
// fed BOTH Central and Base Kitchen warehouses in one combined list — the
// existing warehouse picker inside the panel is how you choose which one
// this particular purchase is for. The old per-type Purchase tabs were
// removed from src/app/warehouse/page-content.tsx so there is exactly one
// purchasing entry point end to end, nothing duplicated.
export default function PurchasingPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "PURCHASE_ORDER");
  const [warehouses, setWarehouses] = React.useState<PurchaseWarehouseRow[]>([]);
  const [materials, setMaterials] = React.useState<MaterialRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!allowed) { setLoading(false); return; }
    let active = true;
    (async () => {
      try {
        const [wh, mat] = await Promise.all([
          requestJson<{ warehouses: WarehouseRow[] }>("/api/warehouses"),
          requestJson<{ rawMaterials: MaterialRow[] }>("/api/raw-materials"),
        ]);
        if (!active) return;
        setWarehouses(wh.warehouses.filter((w): w is WarehouseRow & { type: "CENTRAL" | "BASE_KITCHEN" } => w.type === "CENTRAL" || w.type === "BASE_KITCHEN"));
        setMaterials(mat.rawMaterials);
      } catch (err) { if (active) setError(err instanceof Error ? err.message : "Load failed"); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [allowed]);

  return <AppShell activeHref="/purchasing">
    <PageHeader
      title={uiText("Purchasing")}
      description={uiText(
        "One purchasing screen for both Central Warehouse and Base Kitchen — pick the warehouse below to decide which one this purchase is for.",
        "Central Warehouse aur Base Kitchen, dono ke liye ek hi purchasing screen — neeche warehouse chun ke decide karein ye purchase kiske liye hai.",
      )}
    />
    {!allowed ? <EmptyState icon={ShoppingCart} title={uiText("Purchase Order access required.", "Purchase Order access chahiye.")} />
      : loading ? <p role="status">{uiText("Loading…", "Load ho raha hai…")}</p>
      : error ? <p role="alert" className="text-sm text-destructive">{error}</p>
      : <CentralPurchasePanel warehouses={warehouses} materials={materials} warehouseTypeLabel={uiText("Central or Base Kitchen", "Central ya Base Kitchen")} />}
  </AppShell>;
}
