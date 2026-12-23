"use client";
import { useUiCopy } from "@/lib/ui-copy";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { requestJson, useCurrentUser } from "@/lib/current-user";
import { notifyBranchesChanged, useBranches, type BranchRecord } from "@/lib/current-branch";
import { type LogoUpload } from "@/components/branding-fields";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useConfirm } from "@/components/confirm-dialog";
import { useToast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/dashboard/enhanced-cards";
import { Trash2, Building2, MapPin, Percent, UtensilsCrossed, Store, Crosshair, CheckCircle2, Circle, ListChecks } from "lucide-react";
import Link from "next/link";
export default function BranchesAdminPage() {
  const uiText = useUiCopy();
  const { notify, ToastHost } = useToast();
  const actor = useCurrentUser();
  const { branches, loading, error: loadError } = useBranches();
  const owner = actor.role === "SUPER_ADMIN";
  const allowed = actor.ready && actor.authenticated && actor.status === "Active" && !actor.error && (owner || actor.role === "BRANCH_MANAGER");
  const [editing, setEditing] = React.useState<BranchRecord | null>(null);
  const [logo, setLogo] = React.useState<LogoUpload | null | undefined>(undefined);
  const [logoReading, setLogoReading] = React.useState(false);
  const [error, setError] = React.useState("");
  // Dec 2026: "message" (toast-worthy confirmations: saved/deleted/cloned)
  // is now notify(); this one case stays a persisted on-screen hint because
  // the dialog stays open and the Guided Setup checklist below it needs the
  // context to still be visible, not a 3-second popup that's gone by the
  // time the Owner looks down at the checklist.
  const [justCreatedHint, setJustCreatedHint] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [cloning, setCloning] = React.useState<{ sourceBranchId: string; code: string; name: string; address: string; lat: string; lng: string; geofenceRadiusM: number; operatingConcept: "FAST_FOOD" | "CONVENTIONAL" } | null>(null);
  const [cloneError, setCloneError] = React.useState("");
  const [cloneBusy, setCloneBusy] = React.useState(false);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [locating, setLocating] = React.useState(false);
  const [locateError, setLocateError] = React.useState("");
  const { confirm, ConfirmHost } = useConfirm();
  // Dec 2026 (real-use audit): a non-technical Owner has no practical way
  // to know a branch's own lat/lng — raw numeric inputs defaulting to 0,0
  // looked like real coordinates were already set. Reads the device's own
  // GPS/network location via the standard browser Geolocation API and
  // fills both fields; the Owner can still edit them by hand afterwards.
  function useMyLocation(apply: (lat: string, lng: string) => void) {
    if (!("geolocation" in navigator)) { setLocateError(uiText("Geolocation is not supported by this browser.", "Yeh browser geolocation support nahi karta.")); return; }
    setLocating(true); setLocateError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => { apply(String(pos.coords.latitude), String(pos.coords.longitude)); setLocating(false); },
      (err) => { setLocateError(err.message || uiText("Could not get your current location.", "Current location nahi mil saki.")); setLocating(false); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
  React.useEffect(() => { setEditing(null); setJustCreatedHint(false); setCloning(null); setCloneError(""); }, [actor.id, actor.role, actor.branchId]);
  function create() { setError(""); setJustCreatedHint(false); setLogo(undefined); setEditing({ id: "", code: "", name: "", address: "", lat: "0", lng: "0", geofenceRadiusM: 50, vatRatePercent: null, operatingConcept: "FAST_FOOD", brandName: null, brandLogoUrl: null }); }
  function openClone() { setCloneError(""); setCloning({ sourceBranchId: "", code: "", name: "", address: "", lat: "0", lng: "0", geofenceRadiusM: 50, operatingConcept: "FAST_FOOD" }); }
  async function deleteBranch(branch: BranchRecord) {
    if (!owner || deleteBusy) return;
    setDeleteBusy(true); setError("");
    try {
      const check = await requestJson<{ canDelete: boolean; dependencies: { group: string; count: number }[] }>(`/api/branches/${encodeURIComponent(branch.id)}/deletion-check`);
      if (!check.canDelete) {
        setError(uiText("Cannot delete: ") + check.dependencies.map(d => `${d.group} (${d.count})`).join(", ") + uiText(" still reference this branch. Nothing was deleted.", " ab bhi is branch se jude hain. Kuch delete nahi hua."));
        return;
      }
      const ok = await confirm({
        title: uiText(`Delete branch "${branch.name}"?`),
        description: uiText("This cannot be undone. No linked records were found, so this delete is safe.", "Ise undo nahi kar sakte. Koi linked records nahi mile, isliye yeh delete safe hai."),
        confirmLabel: uiText("Delete"),
        destructive: true,
      });
      if (!ok) return;
      await requestJson(`/api/branches/${encodeURIComponent(branch.id)}`, { method: "DELETE" });
      notifyBranchesChanged(); setEditing(null); notify(uiText("Branch deleted."));
    } catch (err) { setError(err instanceof Error ? err.message : "Delete failed"); }
    finally { setDeleteBusy(false); }
  }
  async function saveClone(event: React.FormEvent) {
    event.preventDefault(); if (!cloning || !allowed || !owner) return;
    setCloneBusy(true); setCloneError("");
    try {
      const { sourceBranchId, ...fields } = cloning;
      const data = await requestJson<{ branch: BranchRecord; copied: { menuItems: number; bomRecipes: number; checklistTemplates: number } }>("/api/branches/clone", { method: "POST", body: JSON.stringify({ sourceBranchId, ...fields }) });
      notifyBranchesChanged(); setCloning(null);
      notify(`${uiText("Branch cloned.", "Branch clone ho gayi.")} ${uiText("Copied", "Copy hua")}: ${data.copied.menuItems} ${uiText("menu items", "menu items")}, ${data.copied.bomRecipes} ${uiText("recipes", "recipes")}, ${data.copied.checklistTemplates} ${uiText("checklist steps", "checklist steps")}.`);
    } catch (err) { setCloneError(err instanceof Error ? err.message : "Clone failed"); }
    finally { setCloneBusy(false); }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!editing || !allowed) return;
    setBusy(true); setError(""); setJustCreatedHint(false);
    try {
      const { id, brandLogoUrl, ...fields } = editing;
      const data = await requestJson<{ branch: BranchRecord }>(id ? `/api/branches/${encodeURIComponent(id)}` : "/api/branches", { method: id ? "PATCH" : "POST", body: JSON.stringify({ ...fields, ...(logo === undefined ? {} : { logo }) }) });
      await requestJson(`/api/branches/${encodeURIComponent(data.branch.id)}`);
      notifyBranchesChanged();
      // Dec 2026 (GAP fix: branch setup used to span 4+ disconnected screens
      // with no guidance). A brand-new branch now stays open on this SAME
      // dialog, switched into "edit" on the just-created branch, so the
      // Guided Setup checklist below shows immediately with direct links to
      // the next real steps — instead of closing and leaving the Owner to
      // remember where to go next.
      setLogo(undefined);
      if (!id) { setEditing({ ...data.branch }); setJustCreatedHint(true); }
      else { setEditing(null); notify(uiText("Branch saved and read back from database.", "Branch save hui aur database se read back hui.")); }
    } catch (err) { setError(err instanceof Error ? err.message : "Save failed"); }
    finally { setBusy(false); }
  }
  return <AppShell activeHref="/admin/branches">
    <ConfirmHost />
    <ToastHost />
    <PageHeader title={uiText("Branches")} description={uiText("Owner creates branches; Branch Admin maintains own branch details. Clone Branch copies menu, recipes and branch checklists from an existing branch into a new one — stock, users, vendor rates, recurring tasks and historical/transactional data are never copied.", "Owner branch banata hai; Branch Admin apni branch ki details badalta hai. Clone Branch kisi existing branch ka menu, recipes aur branch checklists nayi branch mein copy karta hai — stock, users, vendor rates, recurring tasks aur historical/transactional data kabhi copy nahi hote.")}>
      {allowed && owner && <Button variant="outline" size="sm" onClick={openClone}>{uiText("Clone Branch", "Branch clone karein")}</Button>}{allowed && owner && <Button size="sm" onClick={create}>{uiText("New Branch")}</Button>}
    </PageHeader>
    {(error || loadError) && <p role="alert" className="mb-4 text-destructive">{error || loadError}</p>}
    {!loading && !loadError && !!branches.length && <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <StatCard label={uiText("Total branches")} value={String(branches.length)} icon={Building2} accent="primary" />
      <StatCard label={uiText("Fast food")} value={String(branches.filter(branch => branch.operatingConcept === "FAST_FOOD").length)} icon={Store} accent="chart-2" />
      <StatCard label={uiText("Conventional")} value={String(branches.filter(branch => branch.operatingConcept === "CONVENTIONAL").length)} icon={UtensilsCrossed} accent="chart-1" />
    </div>}
    <Card><CardHeader><CardTitle>{uiText("Branch directory", "Branch directory")}</CardTitle></CardHeader><CardContent className="pt-0">{loading ? <TableSkeleton cols={8} /> : <Table><TableHeader><TableRow><TableHead>{uiText("Code")}</TableHead><TableHead>{uiText("Branch")}</TableHead><TableHead>{uiText("Operating concept")}</TableHead><TableHead>{uiText("Address")}</TableHead><TableHead>{uiText("Coordinates")}</TableHead><TableHead>{uiText("Geofence")}</TableHead><TableHead>{uiText("VAT rate", "VAT rate")}</TableHead><TableHead>{uiText("Action")}</TableHead></TableRow></TableHeader><TableBody>
      {branches.map(branch => <TableRow key={branch.id}><TableCell className="font-mono text-xs font-medium">{branch.code}</TableCell><TableCell className="font-medium">{branch.name}</TableCell><TableCell><Badge variant={branch.operatingConcept === "CONVENTIONAL" ? "info" : "success"}>{branch.operatingConcept === "CONVENTIONAL" ? uiText("Conventional") : uiText("Fast food")}</Badge></TableCell><TableCell className="max-w-[16rem] truncate text-muted-foreground">{branch.address ? <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />{branch.address}</span> : "—"}</TableCell><TableCell className="font-mono text-xs text-muted-foreground">{branch.lat}, {branch.lng}</TableCell><TableCell className="text-muted-foreground">{branch.geofenceRadiusM} {uiText(" m")}</TableCell><TableCell className="text-muted-foreground">{branch.vatRatePercent ? <span className="inline-flex items-center gap-1"><Percent className="size-3.5 shrink-0" aria-hidden="true" />{branch.vatRatePercent}%</span> : uiText("Default (18%)", "Default (18%)")}</TableCell><TableCell>{allowed && <Button size="sm" variant="ghost" onClick={() => { setError(""); setJustCreatedHint(false); setLogo(undefined); setEditing({ ...branch }); }}>{uiText("Edit")}</Button>}</TableCell></TableRow>)}
    </TableBody></Table>}{!loading && !loadError && !branches.length && <EmptyState icon={Building2} title={uiText("No branches yet.")} description={uiText("Create the first branch to get started.", "Shuru karne ke liye pehli branch banayein.")} action={allowed && owner ? <Button size="sm" onClick={create}>{uiText("New Branch")}</Button> : undefined} />}</CardContent></Card>
    <Dialog open={!!editing && allowed} onOpenChange={open => { if (!open && !busy) setEditing(null); }}><DialogContent><DialogHeader><DialogTitle>{editing?.id ? uiText("Edit Branch") : uiText("New Branch")}</DialogTitle><DialogDescription>{uiText("Changes are saved to PostgreSQL. New branches start empty.")}</DialogDescription></DialogHeader>
      {editing && <form onSubmit={save}><fieldset disabled={busy} className="space-y-3">
        {error && <p role="alert" className="text-destructive">{uiText(error)}</p>}
        {justCreatedHint && <p role="status" className="text-sm font-medium text-success">{uiText("Branch created — follow Guided setup below for the next steps.", "Branch ban gayi — agle steps ke liye neeche Guided setup dekho.")}</p>}
        <Field label={uiText("Code")}><Input required pattern="[A-Za-z0-9_-]+" maxLength={30} disabled={!owner} value={editing.code} onChange={event => setEditing({ ...editing, code: event.target.value })} /></Field>
        <Field label={uiText("Name")}><Input required value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /></Field>
        <Field label={uiText("Address")}><Input maxLength={1000} value={editing.address} onChange={event => setEditing({ ...editing, address: event.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label={uiText("Latitude")}><Input required type="number" step="any" min={-90} max={90} value={editing.lat} onChange={event => setEditing({ ...editing, lat: event.target.value })} /></Field><Field label={uiText("Longitude")}><Input required type="number" step="any" min={-180} max={180} value={editing.lng} onChange={event => setEditing({ ...editing, lng: event.target.value })} /></Field></div>
        <Field label={uiText("Geofence radius (metres)")}><Input required type="number" step={1} min={1} max={10000} value={editing.geofenceRadiusM} onChange={event => setEditing({ ...editing, geofenceRadiusM: Number(event.target.value) })} /></Field>
        <Field label={uiText("Operating concept")}><Select disabled={!owner} value={editing.operatingConcept} onChange={event => setEditing({ ...editing, operatingConcept: event.target.value as BranchRecord["operatingConcept"] })}><option value="FAST_FOOD">{uiText("Fast food — payment first")}</option><option value="CONVENTIONAL">{uiText("Conventional — dine-in production first")}</option></Select></Field>
        <Field label={uiText("VAT rate override % (optional, blank = default 18%)", "VAT rate override % (optional, blank = default 18%)")}><Input type="number" step="0.01" min={0} max={100} placeholder="18.00" value={editing.vatRatePercent ?? ""} onChange={event => setEditing({ ...editing, vatRatePercent: event.target.value === "" ? null : event.target.value })} /></Field>
        <Field label={uiText("Brand name override (optional, blank = use global Restaurant Branding)", "Brand naam override (optional, khali = global Restaurant Branding use hoga)")}><Input disabled={!owner} maxLength={100} placeholder={uiText("e.g. Flying Elephant", "jaise Flying Elephant")} value={editing.brandName ?? ""} onChange={event => setEditing({ ...editing, brandName: event.target.value === "" ? null : event.target.value })} /></Field>
        {owner && <label className="block space-y-1 text-xs font-medium"><span>{uiText("Brand logo override (optional)", "Brand logo override (optional)")}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={logoReading} onChange={async event => {
            const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
            if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 1048576 || !file.size) { setError(uiText("Choose PNG, JPEG or WebP up to 1 MB. SVG is not allowed.", "PNG, JPEG ya WebP chunein, 1 MB tak. SVG allowed nahi hai.")); return; }
            setLogoReading(true);
            try { const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = () => reject(new Error("read")); reader.readAsDataURL(file); }); setLogo({ type: file.type, data }); }
            catch { setError(uiText("Could not read this image. Choose another file.", "Image padh nahi paaye. Doosri file chunein.")); }
            finally { setLogoReading(false); }
          }} className="block w-full min-w-0 text-sm" /></label>}
        {owner && (() => { const preview = logo ? `data:${logo.type};base64,${logo.data}` : logo === null ? null : editing.brandLogoUrl; return preview ? <div className="flex items-center gap-3"><img src={preview} alt={uiText("Logo preview", "Logo ka preview")} className="size-16 rounded border object-contain" /><button type="button" disabled={logoReading} className="text-sm underline" onClick={() => setLogo(null)}>{uiText("Remove override (use global logo)", "Override hatayein (global logo use hoga)")}</button></div> : null; })()}
        {allowed && owner && editing.id && <GuidedBranchSetup key={editing.id} branchId={editing.id} branchName={editing.name} />}
        {allowed && owner && editing.id && !loading && !loadError && branches.some(branch => branch.id === editing.id) && <DeletionReadiness key={JSON.stringify([actor.id, actor.role, actor.branchId, actor.moduleAccess, editing.id])} branchId={editing.id} />}
        {owner && editing.id && <Button type="button" variant="destructive" disabled={busy || deleteBusy} onClick={() => deleteBranch(editing)}><Trash2 className="size-4" /> {deleteBusy ? uiText("Deleting…") : uiText("Delete branch")}</Button>}
        <div className="flex gap-2"><Button type="submit">{busy ? uiText("Saving…") : uiText("Save")}</Button><Button type="button" variant="outline" onClick={() => setEditing(null)}>{uiText("Cancel")}</Button></div>
      </fieldset></form>}
    </DialogContent></Dialog>
    <Dialog open={!!cloning && allowed && owner} onOpenChange={open => { if (!open && !cloneBusy) setCloning(null); }}><DialogContent><DialogHeader><DialogTitle>{uiText("Clone Branch", "Branch clone karein")}</DialogTitle><DialogDescription>{uiText("Pick a source branch, then enter the new branch's own code/name/address/geofence.", "Pehle source branch chunein, phir nayi branch ka apna code/name/address/geofence bharein.")}</DialogDescription></DialogHeader>
      {cloning && <form onSubmit={saveClone}><fieldset disabled={cloneBusy} className="space-y-3">
        {cloneError && <p role="alert" className="text-destructive">{uiText(cloneError)}</p>}
        <Field label={uiText("Source branch", "Source branch")}><Select required value={cloning.sourceBranchId} onChange={event => setCloning({ ...cloning, sourceBranchId: event.target.value })}>
          <option value="">{uiText("Select branch", "Branch chunein")}</option>
          {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}
        </Select></Field>
        <Field label={uiText("New branch code", "Nayi branch ka code")}><Input required pattern="[A-Za-z0-9_-]+" maxLength={30} value={cloning.code} onChange={event => setCloning({ ...cloning, code: event.target.value })} /></Field>
        <Field label={uiText("New branch name", "Nayi branch ka naam")}><Input required value={cloning.name} onChange={event => setCloning({ ...cloning, name: event.target.value })} /></Field>
        <Field label={uiText("Address")}><Input maxLength={1000} value={cloning.address} onChange={event => setCloning({ ...cloning, address: event.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label={uiText("Latitude")}><Input required type="number" step="any" min={-90} max={90} value={cloning.lat} onChange={event => setCloning({ ...cloning, lat: event.target.value })} /></Field><Field label={uiText("Longitude")}><Input required type="number" step="any" min={-180} max={180} value={cloning.lng} onChange={event => setCloning({ ...cloning, lng: event.target.value })} /></Field></div>
        <Field label={uiText("Geofence radius (metres)")}><Input required type="number" step={1} min={1} max={10000} value={cloning.geofenceRadiusM} onChange={event => setCloning({ ...cloning, geofenceRadiusM: Number(event.target.value) })} /></Field>
        <Field label={uiText("Operating concept")}><Select value={cloning.operatingConcept} onChange={event => setCloning({ ...cloning, operatingConcept: event.target.value as "FAST_FOOD" | "CONVENTIONAL" })}><option value="FAST_FOOD">{uiText("Fast food — payment first")}</option><option value="CONVENTIONAL">{uiText("Conventional — dine-in production first")}</option></Select></Field>
        <p className="text-xs text-muted-foreground">{uiText("Copied from the source branch: menu items, recipes (BOM) with HQ-lock state preserved, and that branch's own checklist templates. Global checklists are already shared and are not duplicated. NOT copied: inventory stock, vendor rates, users, recurring task definitions/instances, POS orders or any other historical/transactional data.", "Source branch se copy hota hai: menu items, recipes (BOM) HQ-lock state ke saath, aur us branch ke apne checklist templates. Global checklists pehle se sabhi branches mein shared hain, isliye duplicate nahi hote. COPY NAHI hota: inventory stock, vendor rates, users, recurring task definitions/instances, POS orders ya koi bhi doosra historical/transactional data.")}</p>
        <div className="flex gap-2"><Button type="submit">{cloneBusy ? uiText("Cloning…", "Clone ho raha hai…") : uiText("Clone Branch", "Branch clone karein")}</Button><Button type="button" variant="outline" onClick={() => setCloning(null)}>{uiText("Cancel")}</Button></div>
      </fieldset></form>}
    </DialogContent></Dialog>
  </AppShell>;
}
type Readiness = { branchId: string; canDelete: boolean; dependencies: { group: string; count: number }[] };
// Dec 2026 (GAP fix: real-use audit — "taking a branch from created to can
// actually take an order spans 4+ disconnected screens with no linear
// guidance"). This is a per-branch counterpart to the Dashboard's own
// GLOBAL "Getting started" checklist (which is already fully done the
// moment branch #1 exists, so it gives zero guidance for branch #2, #3...).
// Every step here is computed from REAL per-branch data via
// /api/onboarding/branch-status — never a client-side guess — and links
// straight to the exact screen that step needs. Vendor rates and chart of
// accounts are deliberately NOT repeated here: they are shared HQ-level
// data, not something that differs per branch.
interface BranchOnboardingStatus { branchId: string; branchName: string; hasMenuItems: boolean; hasStaff: boolean; hasShiftConfig: boolean }
function GuidedBranchSetup({ branchId, branchName }: { branchId: string; branchName: string }) {
  const uiText = useUiCopy();
  const [state, setState] = React.useState<{ status: "idle" | "loading" | "error" | "done"; result?: BranchOnboardingStatus }>({ status: "idle" });
  const lifecycle = React.useRef({ active: true, sequence: 0 });
  React.useEffect(() => { const current = lifecycle.current; current.active = true; return () => { current.active = false; current.sequence++; }; }, []);
  // Dec 2026: deliberately lazy (click-to-check), same convention as
  // DeletionReadiness just below — opening the Edit dialog must never fire
  // a network request by itself.
  async function check() {
    const current = lifecycle.current; if (!current.active) return;
    const sequence = ++current.sequence;
    setState({ status: "loading" });
    try {
      const result = await requestJson<BranchOnboardingStatus>(`/api/onboarding/branch-status?branchId=${encodeURIComponent(branchId)}`);
      if (!current.active || sequence !== current.sequence) return;
      setState({ status: "done", result });
    } catch { if (current.active && sequence === current.sequence) setState({ status: "error" }); }
  }
  const status = state.result;
  const steps: { done: boolean; label: string; hrefLabel: string; href: string }[] = status ? [
    { done: status.hasMenuItems, label: uiText("Add menu items for this branch (or Clone Branch from an existing one)", "Is branch ke liye menu items add karein (ya Clone Branch se ek existing se lein)"), hrefLabel: uiText("Menu"), href: "/menu" },
    { done: status.hasStaff, label: uiText("Add staff accounts for this branch (cashier, waiter, manager...)", "Is branch ke liye staff accounts add karein (cashier, waiter, manager...)"), hrefLabel: uiText("Admin → Users"), href: "/admin/users" },
    { done: status.hasShiftConfig, label: uiText("Configure this branch's shift windows (must cover a full 24h, no gaps)", "Is branch ke shift windows configure karein (pura 24h cover ho, koi gap nahi)"), hrefLabel: uiText("Admin → Settings → Shifts"), href: "/admin/settings/shifts" },
  ] : [];
  const doneCount = steps.filter(s => s.done).length;
  return (
    <section className="space-y-2 rounded-md border p-3 text-sm">
      <p className="flex items-center gap-2 font-medium"><ListChecks className="size-4 shrink-0" aria-hidden="true" />{uiText(`Guided setup for "${branchName}"`, `"${branchName}" ke liye Guided setup`)}{status && <span className="text-xs font-normal text-muted-foreground">({doneCount}/{steps.length})</span>}</p>
      <p className="text-xs text-muted-foreground">{uiText("A read-only snapshot of this branch's own real setup progress — Vendor rates and the chart of accounts are shared across all branches, so they are not repeated here.", "Is branch ki apni real setup progress ka read-only snapshot — Vendor rates aur chart of accounts saari branches mein shared hain, isliye yahan repeat nahi hote.")}</p>
      <Button type="button" variant="outline" size="sm" disabled={state.status === "loading"} onClick={check}>{state.status === "loading" ? uiText("Checking…", "Check ho raha hai…") : state.status === "error" ? uiText("Retry guided setup check", "Guided setup check dobara karein") : uiText("Check guided setup", "Guided setup check karein")}</Button>
      {state.status === "error" && <p role="alert" className="text-destructive text-xs">{uiText("Could not load this branch's setup status. Retry.", "Is branch ka setup status load nahi hua. Dobara try karein.")}</p>}
      {status && <ul className="space-y-1.5">
        {steps.map(step => (
          <li key={step.href} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              {step.done ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" /> : <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className={step.done ? "text-muted-foreground line-through" : ""}>{step.label}</span>
            </span>
            {!step.done && <Link href={step.href} className="shrink-0 text-xs font-medium underline">{step.hrefLabel}</Link>}
          </li>
        ))}
      </ul>}
      {status && doneCount === steps.length && <p className="text-xs font-medium text-success">{uiText("All real setup steps are done for this branch.", "Is branch ke saare real setup steps ho chuke hain.")}</p>}
    </section>
  );
}
function DeletionReadiness({ branchId }: { branchId: string }) {
  const uiText = useUiCopy();
  const [state, setState] = React.useState<{ status: "idle" | "loading" | "error" | "done"; result?: Readiness }>({ status: "idle" });
  const lifecycle = React.useRef({ active: true, sequence: 0, controller: null as AbortController | null });
  React.useEffect(() => {
    const current = lifecycle.current;
    current.active = true;
    return () => { current.active = false; current.sequence++; current.controller?.abort(); };
  }, []);
  async function check() {
    const current = lifecycle.current;
    if (!current.active) return;
    current.controller?.abort();
    const controller = new AbortController(); current.controller = controller;
    const sequence = ++current.sequence;
    setState({ status: "loading" });
    try {
      const result = await requestJson<Readiness>(`/api/branches/${encodeURIComponent(branchId)}/deletion-check`, { method: "GET", signal: controller.signal });
      if (!current.active || sequence !== current.sequence) return;
      const groups = new Set<string>();
      if (result?.branchId !== branchId || typeof result.canDelete !== "boolean" || !Array.isArray(result.dependencies) || result.dependencies.some(row => {
        if (!row || typeof row.group !== "string" || !row.group || groups.has(row.group) || !Number.isSafeInteger(row.count) || row.count <= 0) return true;
        groups.add(row.group); return false;
      }) || result.canDelete !== (result.dependencies.length === 0)) throw new Error("Invalid deletion check");
      setState({ status: "done", result });
    } catch {
      if (current.active && sequence === current.sequence) setState({ status: "error" });
    }
  }
  return <section className="space-y-2 rounded-md border p-3 text-sm">
    <p>{uiText("Read-only snapshot only; the server rechecks linked records on every deletion request. No automatic cleanup or reassignment is performed.", "Yeh sirf read-only snapshot hai; har deletion request par server linked records dobara check karta hai. Koi automatic cleanup ya reassignment nahi hota.")}</p>
    <Button type="button" variant="outline" disabled={state.status === "loading"} onClick={check}>{state.status === "loading" ? uiText("Checking deletion readiness…", "Deletion readiness check ho rahi hai…") : state.status === "error" ? uiText("Retry deletion check", "Dobara deletion check karein") : uiText("Check deletion readiness", "Deletion readiness check karein")}</Button>
    {state.status === "error" && <p role="alert" className="text-destructive">{uiText("Could not verify deletion readiness. No readiness result is available. Retry the check.", "Deletion readiness verify nahi hui. Abhi koi readiness result available nahi hai. Dobara check karein.")}</p>}
    {state.status === "done" && state.result && <div role="status" className="space-y-2">
      <p>{state.result.canDelete ? uiText("No linked records found at check time. This is not permission to delete.", "Check ke waqt koi linked record nahi mila. Yeh delete karne ki permission nahi hai.") : uiText("Linked records prevent deletion. Nothing has been deleted or reassigned.", "Linked records ki wajah se deletion blocked hai. Kuch delete ya reassign nahi hua.")}</p>
      {!!state.result.dependencies.length && <ul className="max-h-40 space-y-1 overflow-y-auto break-words">{state.result.dependencies.map(row => <li key={row.group}>{row.group.replaceAll("_", " ")}: {row.count}</li>)}</ul>}
    </div>}
  </section>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block space-y-1 text-xs font-medium"><span>{label}</span>{children}</label>; }

