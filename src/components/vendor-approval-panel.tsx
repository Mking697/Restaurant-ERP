"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches } from "@/lib/current-branch";
import { useUiCopy } from "@/lib/ui-copy";

const inputClass = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block space-y-1 text-xs font-medium"><span>{label}</span>{children}</label>; }

interface VendorRow { id: string; name: string; phoneE164: string; tin: string; status: "DRAFT" | "APPROVED" | "SUSPENDED"; approvedBranchId: string | null; approvedCategory: string | null; scope: "CENTRAL" | "STORE"; }
const blankVendor = { name: "", phoneE164: "", tin: "", scope: "STORE" as "CENTRAL" | "STORE" };

// GAP-015 — approved vendor onboarding and enforcement. This panel is
// purely a review UI: the REAL enforcement happens server-side inside the
// Purchase Order creation transaction (src/lib/server/vendor-approval.ts,
// assertVendorEligible) — this panel can never be bypassed by a client
// that skips it, since the gate lives in the mutation itself.
//
// Nov 2026: a vendor is either CENTRAL (bulk raw-material supplier, usable
// only from Warehouse & Transfers → Central Purchase) or STORE (branch-level
// General Purchase only — no raw material). Scope is set at creation and can
// be changed later from here; every existing vendor was backfilled to STORE.
export function VendorApprovalPanel() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const { branches } = useBranches();
  const owner = actor.role === "SUPER_ADMIN";
  const [vendors, setVendors] = React.useState<VendorRow[]>([]);
  const [scopeDrafts, setScopeDrafts] = React.useState<Record<string, { branchId: string; category: string; reason: string }>>({});
  const [newVendor, setNewVendor] = React.useState(blankVendor);
  const [creating, setCreating] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  async function load() {
    const res = await requestJson<{ vendors: VendorRow[] }>("/api/purchase/vendors");
    setVendors(res.vendors);
  }
  React.useEffect(() => { void load().catch(() => {}); }, []);

  const draftFor = (id: string) => scopeDrafts[id] ?? { branchId: "", category: "", reason: "" };
  const setDraft = (id: string, patch: Partial<{ branchId: string; category: string; reason: string }>) =>
    setScopeDrafts((prev) => ({ ...prev, [id]: { ...draftFor(id), ...patch } }));

  async function createVendor(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true); setError("");
    try {
      await requestJson("/api/purchase/vendors", { method: "POST", body: JSON.stringify(newVendor) });
      setNewVendor(blankVendor);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create vendor."); }
    finally { setCreating(false); }
  }

  async function approve(id: string) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const draft = draftFor(id);
      await requestJson(`/api/purchase/vendors/${id}/approve`, { method: "POST", body: JSON.stringify({ branchId: draft.branchId || null, category: draft.category || null, reason: draft.reason }) });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not approve."); }
    finally { setBusy(false); }
  }

  async function suspend(id: string) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const draft = draftFor(id);
      await requestJson(`/api/purchase/vendors/${id}/suspend`, { method: "POST", body: JSON.stringify({ reason: draft.reason }) });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not suspend."); }
    finally { setBusy(false); }
  }

  async function rescope(id: string, scope: "CENTRAL" | "STORE") {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await requestJson(`/api/purchase/vendors/${id}/rescope`, { method: "POST", body: JSON.stringify({ scope }) });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not change scope."); }
    finally { setBusy(false); }
  }

  const branchName = (id: string | null) => id ? branches.find((b) => b.id === id)?.name ?? id : uiText("All branches", "Sab branches");
  const badgeVariant = (status: VendorRow["status"]) => status === "APPROVED" ? "default" : status === "SUSPENDED" ? "destructive" : "secondary";

  return <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
    <div><h3 className="font-semibold">{uiText("Vendor approval (GAP-015)", "Vendor approval (GAP-015)")}</h3>
      <p className="mt-1 text-xs text-muted-foreground">{uiText("A DRAFT or SUSPENDED vendor cannot be used on a new Purchase Order — the server enforces this, not just this screen. CENTRAL vendors are bulk raw-material suppliers, usable only from Central Purchase; STORE vendors are for branch-level General Purchase only — no raw material.", "DRAFT ya SUSPENDED vendor se nayi Purchase Order nahi ban sakti — yeh server enforce karta hai. CENTRAL vendor sirf Central Purchase ke liye; STORE vendor sirf branch ke General Purchase ke liye — raw material nahi.")}</p></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

    {owner && <form onSubmit={createVendor} className="rounded border p-3">
      <h4 className="mb-2 text-sm font-medium">{uiText("Add vendor", "Vendor add karein")}</h4>
      <fieldset disabled={creating} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[160px]"><Field label={uiText("Name", "Naam")}><input required className={inputClass} value={newVendor.name} onChange={(e) => setNewVendor((v) => ({ ...v, name: e.target.value }))} /></Field></div>
        <div className="min-w-[160px]"><Field label={uiText("Phone (+255...)", "Phone (+255...)")}><input required placeholder="+255712345678" className={inputClass} value={newVendor.phoneE164} onChange={(e) => setNewVendor((v) => ({ ...v, phoneE164: e.target.value }))} /></Field></div>
        <div className="min-w-[120px]"><Field label={uiText("TIN (optional)", "TIN (optional)")}><input className={inputClass} value={newVendor.tin} onChange={(e) => setNewVendor((v) => ({ ...v, tin: e.target.value }))} /></Field></div>
        <div className="min-w-[140px]"><Field label={uiText("Scope", "Scope")}><select className={inputClass} value={newVendor.scope} onChange={(e) => setNewVendor((v) => ({ ...v, scope: e.target.value as "CENTRAL" | "STORE" }))}><option value="STORE">{uiText("Store (General Purchase)", "Store (General Purchase)")}</option><option value="CENTRAL">{uiText("Central (bulk raw material)", "Central (bulk raw material)")}</option></select></Field></div>
        <Button type="submit" disabled={creating}>{creating ? uiText("Saving…", "Save ho raha hai…") : uiText("Add vendor", "Vendor add karein")}</Button>
      </fieldset>
    </form>}

    <div className="space-y-2">
      {vendors.map((v) => <div key={v.id} className="rounded border p-3 text-xs space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">{v.name} — {v.phoneE164}</span>
          <div className="flex gap-1"><Badge variant={v.scope === "CENTRAL" ? "default" : "outline"}>{v.scope}</Badge><Badge variant={badgeVariant(v.status)}>{v.status}</Badge></div>
        </div>
        <p className="text-muted-foreground">{uiText("Scope", "Scope")}: {branchName(v.approvedBranchId)}{v.approvedCategory ? `, ${v.approvedCategory}` : `, ${uiText("all categories", "sab categories")}`}</p>
        {owner && <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[140px]"><Field label={uiText("Restrict to branch (optional)", "Branch tak seemit (optional)")}><select className={inputClass} value={draftFor(v.id).branchId} onChange={(e) => setDraft(v.id, { branchId: e.target.value })}><option value="">{uiText("All branches", "Sab branches")}</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field></div>
          <div className="min-w-[120px]"><Field label={uiText("Restrict to category (optional)", "Category tak seemit (optional)")}><input className={inputClass} value={draftFor(v.id).category} onChange={(e) => setDraft(v.id, { category: e.target.value })} placeholder={uiText("e.g. Vegetables", "jaise Vegetables")} /></Field></div>
          <div className="min-w-[140px]"><Field label={uiText("Reason (optional)", "Reason (optional)")}><input className={inputClass} value={draftFor(v.id).reason} onChange={(e) => setDraft(v.id, { reason: e.target.value })} /></Field></div>
          <Button type="button" disabled={busy} onClick={() => approve(v.id)}>{uiText("Approve", "Approve karein")}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => suspend(v.id)}>{uiText("Suspend", "Suspend karein")}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => rescope(v.id, v.scope === "CENTRAL" ? "STORE" : "CENTRAL")}>{v.scope === "CENTRAL" ? uiText("Move to Store", "Store me move karein") : uiText("Move to Central", "Central me move karein")}</Button>
        </div>}
      </div>)}
      {!vendors.length && <p className="text-xs text-muted-foreground">{uiText("No vendors yet.", "Abhi koi vendor nahi hai.")}</p>}
    </div>
  </section>;
}
