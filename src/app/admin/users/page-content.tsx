"use client";
import { useUiCopy } from "@/lib/ui-copy";
import { useTranslation } from "@/lib/i18n";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/dashboard/enhanced-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { MODULE_KEYS, type ModuleKey } from "@/lib/moduleAccess";
import { refreshCurrentUser, requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { PasswordField } from "@/components/password-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { UserPlus, UserCog, Users, UserCheck, UserX, ShieldCheck, KeyRound, Pencil } from "lucide-react";
interface UserRow { id: string; name: string; email: string; phoneE164: string; role: string; branchId: string | null; moduleAccess: ModuleKey[]; status: "Active" | "Inactive"; }
const ROLES = ["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR", "BRANCH_MANAGER", "CASHIER", "KITCHEN_STAFF", "ACCOUNTANT"];
// Nov 2026 (real-use audit): raw role/module enum codes meant nothing to a
// non-technical owner setting up staff permissions — the only human-readable
// text lived in source comments, invisible in the actual UI. Surface plain
// labels/descriptions here instead of `.replace(/_/g," ")`-ing the raw code.
const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Owner (all branches, everything)",
  CENTRAL_STORE_MGR: "Warehouse Manager (Central Warehouse, all branches)",
  BASE_KITCHEN_MGR: "Base Kitchen Manager (Base Kitchen production/dispatch)",
  BRANCH_MANAGER: "Branch Manager (one branch)",
  CASHIER: "Cashier (till/POS)",
  KITCHEN_STAFF: "Kitchen Staff (preparation queue)",
  ACCOUNTANT: "Accountant",
};
const MODULE_LABELS: Record<ModuleKey, string> = {
  DASHBOARD_OWNER: "Dashboard — company-wide + per-branch view",
  BRANCH_ADMIN: "Create/edit branches",
  USER_ADMIN: "Create users, assign roles & permissions",
  MENU_BOM: "Menu items & recipes",
  VENDOR_RATES: "Vendor master & agreed rates",
  INVENTORY: "Branch: stock, batches, wastage, stock counts (the Inventory page)",
  WAREHOUSE_TRANSFER: "Central Warehouse / Base Kitchen: stock, dispatch & transfers, vendor purchase pipeline (the Warehouse & Transfers page)",
  PURCHASE_INDENT: "Raise/approve material indents",
  PURCHASE_ORDER: "Purchase orders, GRN & bill matching",
  TASKS_RECURRING: "Recurring task checklists (setup)",
  TASKS_DELEGATION: "One-time task delegation",
  CHECKLISTS: "Opening/closing & audit checklists",
  POS_CASHIER: "POS billing (take payment)",
  POS_KITCHEN: "Kitchen prep queue only — no billing",
  POS_WAITER: "Table order-taking only — no billing",
  OFFICIAL_SALES_REPORTS: "Official VAT/accounting sales exports",
  CASH_DROP: "Cash drop entry (till reconciliation)",
  PETTY_CASH: "Petty cash ledger",
  AGGREGATOR_RECON: "Delivery-partner payout reconciliation",
  MIS_PERFORMANCE: "Performance scorecards",
  REPORTS: "Reports module",
  HO_STOCK_REVIEW: "Head-office stock review queue",
  WHATSAPP_LOGS: "WhatsApp message log viewer",
  VENDOR_REFUNDS: "Vendor refund claims (view only)",
  ACCOUNTS_EXPENSES: "Branch expenses & profit/loss",
  PAYROLL: "Employee pay & monthly payroll",
  ATTENDANCE: "Daily attendance marking",
  LEAVE_APPROVAL: "Approve staff leave requests",
  LEAVE_SELF: "Apply for own leave",
  SHIFT_MANAGEMENT: "Cash shift windows & handover",
};
// Dec 2026 (real-use audit): a brand-new staff member picked from a raw
// 30-item checklist with zero guidance on what their own role actually
// needs on-screen. These are sensible STARTING defaults per role, read off
// what each role's own screens require (e.g. Cashier needs POS billing +
// the blind cash drop entry it immediately triggers) — applied only once,
// the moment a NEW user's Role is picked; the Owner can still tick/untick
// any box afterwards, this never locks anything.
const ROLE_MODULE_PRESETS: Record<string, ModuleKey[]> = {
  SUPER_ADMIN: [...MODULE_KEYS],
  CENTRAL_STORE_MGR: ["WAREHOUSE_TRANSFER", "PURCHASE_ORDER", "VENDOR_RATES", "PURCHASE_INDENT", "HO_STOCK_REVIEW", "REPORTS"],
  BASE_KITCHEN_MGR: ["WAREHOUSE_TRANSFER", "PURCHASE_ORDER", "MENU_BOM", "PURCHASE_INDENT"],
  BRANCH_MANAGER: ["DASHBOARD_OWNER", "INVENTORY", "PURCHASE_INDENT", "TASKS_RECURRING", "TASKS_DELEGATION", "CHECKLISTS", "REPORTS", "MIS_PERFORMANCE", "ATTENDANCE", "LEAVE_APPROVAL", "SHIFT_MANAGEMENT", "ACCOUNTS_EXPENSES", "PETTY_CASH"],
  CASHIER: ["POS_CASHIER", "CASH_DROP"],
  KITCHEN_STAFF: ["POS_KITCHEN"],
  ACCOUNTANT: ["ACCOUNTS_EXPENSES", "PAYROLL", "OFFICIAL_SALES_REPORTS", "REPORTS", "VENDOR_REFUNDS"],
};
// Dec 2026 (real-use audit, demo-user session): ROLE_MODULE_PRESETS above only
// covers the 7 fixed role enum values — a real staff title like "Purchaser"
// or "HR/Payroll Admin" doesn't match any role cleanly, so the Admin had to
// remember the right module combination by hand. This is a NON-destructive
// keyword->module SUGGESTION layer keyed off the typed Name field: it only
// ever offers a dismissible "Apply suggestion" banner, never auto-applies
// anything. Edit/extend this list to add more keyword->module mappings.
export const KEYWORD_MODULE_SUGGESTIONS: Array<{
  id: string;
  label: string;
  match: (lowerName: string) => boolean;
  modules: (role: string) => ModuleKey[];
  // modules listed here are removed from moduleAccess when the suggestion is
  // applied (e.g. a "Waiter" should not also keep KITCHEN_STAFF's POS_KITCHEN).
  removeOnApply?: ModuleKey[];
}> = [
  {
    id: "purchaser",
    label: "Purchaser",
    match: name => name.includes("purchas"),
    modules: role => (role === "CENTRAL_STORE_MGR" || role === "BASE_KITCHEN_MGR")
      ? ["PURCHASE_INDENT", "PURCHASE_ORDER", "VENDOR_RATES"]
      : ["PURCHASE_INDENT", "INVENTORY"],
  },
  {
    id: "waiter",
    label: "Waiter",
    match: name => name.includes("waiter"),
    modules: () => ["POS_WAITER"],
    removeOnApply: ["POS_KITCHEN"],
  },
  {
    id: "cashier",
    label: "Cashier/Billing",
    match: name => name.includes("cashier") || name.includes("billing"),
    modules: () => ["POS_CASHIER", "CASH_DROP"],
  },
  {
    id: "kitchen",
    label: "Kitchen Staff",
    match: name => name.includes("kitchen") && !name.includes("waiter"),
    modules: () => ["POS_KITCHEN"],
  },
  {
    id: "hr-payroll",
    label: "HR/Payroll Admin",
    match: name => ["hr", "payroll", "attendance", "salary"].some(keyword => name.includes(keyword)),
    modules: () => ["ATTENDANCE", "LEAVE_APPROVAL", "SHIFT_MANAGEMENT", "PAYROLL"],
  },
  {
    id: "accountant",
    label: "Accountant",
    match: name => name.includes("account"),
    modules: () => ["ACCOUNTS_EXPENSES", "PAYROLL", "OFFICIAL_SALES_REPORTS", "REPORTS", "VENDOR_REFUNDS"],
  },
  {
    id: "warehouse",
    label: "Warehouse/Store Keeper",
    match: name => name.includes("warehouse") || name.includes("store keeper") || name.includes("receiv"),
    modules: () => ["WAREHOUSE_TRANSFER"],
  },
];
const UNUSUAL_MODULES_FOR_NON_MANAGERIAL = new Set<ModuleKey>(["ACCOUNTS_EXPENSES", "PAYROLL", "USER_ADMIN", "BRANCH_ADMIN", "VENDOR_RATES"]);
// Roles expected to legitimately hold finance/admin modules as part of
// their normal job (Accountant genuinely needs ACCOUNTS_EXPENSES/PAYROLL,
// managers run their own warehouse/branch). Anyone else (Cashier, Kitchen
// Staff) holding one of the modules above is flagged as unusual in the
// confirm-before-save step.
const MANAGERIAL_ROLES = new Set(["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR", "BRANCH_MANAGER", "ACCOUNTANT"]);
const inputClass = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
function statusPill(label: string, active: boolean) {
  return <Badge variant={active ? "success" : "secondary"}>{label}</Badge>;
}
export default function UsersAdminPage() {
  const uiText = useUiCopy();
  const { t } = useTranslation();
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const { branches, error: branchError } = useBranches();
  const owner = actor.role === "SUPER_ADMIN";
  const allowed = actor.authenticated && (owner || actor.role === "BRANCH_MANAGER");
  const [users, setUsers] = React.useState<UserRow[]>([]);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [dismissedSuggestion, setDismissedSuggestion] = React.useState<string | null>(null);
  // Dec 2026 (UI/UX simplification audit): confirm-before-save step — the
  // first "Save" click only reveals a summary of exactly what's about to
  // be granted (with any unusual financial/admin module highlighted); the
  // actual POST/PATCH only happens on the explicit "Confirm & Save" click.
  const [confirmStep, setConfirmStep] = React.useState(false);
  const scopeKey = `${actor.id}:${selected}:${actor.moduleAccess.join(",")}`;
  const [loadedScope, setLoadedScope] = React.useState("");
  const url = "/api/users" + (selected !== "all" ? `?branchId=${encodeURIComponent(selected)}` : "");
  React.useEffect(() => {
    setUsers([]); setEditing(null); setPassword(""); setMessage("");
    if (!allowed) return;
    let active = true; setLoading(true); setError("");
    requestJson<{ users: UserRow[] }>(url).then(data => { if (active) { setUsers(data.users); setLoadedScope(scopeKey); } }).catch(err => { if (active) setError(err.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [allowed, url, scopeKey]);
  function canEdit(user: UserRow) { return owner || (user.id !== actor.id && user.branchId === actor.branchId && ["BRANCH_MANAGER", "CASHIER", "KITCHEN_STAFF", "ACCOUNTANT"].includes(user.role) && user.moduleAccess.every(key => actor.moduleAccess.includes(key))); }
  function open(user?: UserRow) {
    setError(""); setMessage(""); setPassword(""); setDismissedSuggestion(null); setConfirmStep(false);
    setEditing(user ? { ...user, phoneE164: user.phoneE164 ? user.phoneE164.replace(/^\+255(?=\d{9}$)/, "") : "", moduleAccess: [...user.moduleAccess] } : { id: "", name: "", email: "", phoneE164: "", role: "KITCHEN_STAFF", branchId: owner ? (selected === "all" ? "" : selected) : actor.branchId, moduleAccess: [], status: "Active" });
  }
  async function performSave() {
    if (!editing || !allowed) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { id, ...fields } = editing;
      const result = await requestJson<{ user: UserRow }>(id ? `/api/users/${encodeURIComponent(id)}` : "/api/users", { method: id ? "PATCH" : "POST", body: JSON.stringify({ ...fields, ...(password ? { password } : {}) }) });
      await requestJson(`/api/users/${encodeURIComponent(result.user.id)}`);
      setPassword(""); setEditing(null); setConfirmStep(false);
      if (result.user.id === actor.id) { await refreshCurrentUser(); return; }
      const data = await requestJson<{ users: UserRow[] }>(url); setUsers(data.users); setLoadedScope(scopeKey);
      setMessage("User saved and reloaded from database.");
    } catch (err) { setError(err instanceof Error ? err.message : "Save failed"); }
    finally { setBusy(false); }
  }
  // First Save click (not yet confirmed) only advances to the confirm
  // summary — no network call. The second click, once the form already
  // shows "Confirm & Save", performs the real submit.
  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!confirmStep) { setConfirmStep(true); return; }
    void performSave();
  }
  const hq = editing && ["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR"].includes(editing.role);
  const grants = owner ? MODULE_KEYS : MODULE_KEYS.filter(key => actor.moduleAccess.includes(key));
  const nameSuggestion = editing && !editing.id ? KEYWORD_MODULE_SUGGESTIONS.find(rule => rule.match(editing.name.toLowerCase())) : undefined;
  const suggestedModules = nameSuggestion ? nameSuggestion.modules(editing!.role).filter(key => grants.includes(key)) : [];
  const showSuggestion = !!nameSuggestion && suggestedModules.length > 0 && dismissedSuggestion !== nameSuggestion.id;
  function applySuggestion() {
    if (!editing || !nameSuggestion) return;
    const remove = nameSuggestion.removeOnApply ?? [];
    const add = nameSuggestion.modules(editing.role).filter(key => grants.includes(key));
    const next = Array.from(new Set([...editing.moduleAccess.filter(key => !remove.includes(key)), ...add]));
    setEditing({ ...editing, moduleAccess: next });
    setDismissedSuggestion(nameSuggestion.id);
  }
  const scopeLoaded = loadedScope === scopeKey;
  const activeCount = scopeLoaded ? users.filter(user => user.status === "Active").length : 0;
  const inactiveCount = scopeLoaded ? users.length - activeCount : 0;
  return <AppShell activeHref="/admin/users">
    <PageHeader title={uiText("Users & Access")} description={uiText("Owner: all branches. Branch Admin: own branch, only grants they hold.")}>{allowed && <Button size="sm" onClick={() => open()}><UserPlus className="h-4 w-4" />{uiText("New User")}</Button>}</PageHeader>
    {!allowed ? <p role="alert">{uiText("User administration requires Owner or Branch Admin access.")}</p> : <>
      {(error || branchError) && <p role="alert" className="mb-4 text-destructive">{uiText(error || branchError)}</p>}
      {message && <p role="status" className="mb-4">{uiText(message)}</p>}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={uiText("Users in scope")} value={String(users.length)} icon={Users} accent="primary" loading={loading || !scopeLoaded} />
        <StatCard label={uiText("Active")} value={String(activeCount)} icon={UserCheck} accent="chart-2" loading={loading || !scopeLoaded} />
        <StatCard label={uiText("Inactive")} value={String(inactiveCount)} icon={UserX} accent="chart-4" loading={loading || !scopeLoaded} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0"><CardContent className="pt-5">
          {loading ? <TableSkeleton cols={7} /> : <Table><TableHeader><TableRow><TableHead>{uiText("Name")}</TableHead><TableHead>{t("Email", "Email")}</TableHead><TableHead>{uiText("Role")}</TableHead><TableHead>{uiText("Branch")}</TableHead><TableHead>{uiText("Grants")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead>{uiText("Action")}</TableHead></TableRow></TableHeader><TableBody>
            {(loadedScope === scopeKey ? users : []).map(user => <TableRow key={user.id}><TableCell className="font-medium">{user.name}</TableCell><TableCell className="text-muted-foreground">{user.email}</TableCell><TableCell><Badge variant="outline">{ROLE_LABELS[user.role] ?? user.role.replace(/_/g, " ")}</Badge></TableCell><TableCell>{branches.find(branch => branch.id === user.branchId)?.name ?? (user.branchId ? uiText("Own branch") : uiText("HQ"))}</TableCell><TableCell><Badge variant="info"><KeyRound className="h-3 w-3" />{user.moduleAccess.length}</Badge></TableCell><TableCell>{statusPill(user.status, user.status === "Active")}</TableCell><TableCell><Button size="sm" variant="ghost" disabled={!canEdit(user) || busy} onClick={() => open(user)}><Pencil className="h-3.5 w-3.5" />{uiText("Edit")}</Button></TableCell></TableRow>)}
          </TableBody></Table>}
          {!loading && !error && !users.length && <EmptyState icon={Users} title={uiText("No users in this scope.")} />}
        </CardContent></Card>
        {editing && <Card><CardHeader><CardTitle className="flex items-center gap-2 text-foreground text-base font-semibold">{editing.id ? <UserCog className="h-4 w-4 text-primary" /> : <UserPlus className="h-4 w-4 text-primary" />}{editing.id ? uiText("Edit User") : uiText("New User")}</CardTitle><CardDescription>{uiText("Saved changes revoke this user’s existing sessions. Password is never stored in browser storage.")}</CardDescription></CardHeader><CardContent>
          <form onSubmit={handleSubmit} className="space-y-3"><fieldset disabled={busy} className="space-y-3">
            <Field label={uiText("Name")}><Input required value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /></Field>
            <Field label={t("Email (used to sign in)", "Email (login ke liye)")}><Input required type="email" maxLength={254} value={editing.email} onChange={event => setEditing({ ...editing, email: event.target.value })} /></Field>
            <Field label={t("Mobile number (optional — WhatsApp reminders only, not used to sign in)", "Mobile number (optional — sirf WhatsApp reminders ke liye, login ke liye nahi)")}><Input type="tel" pattern="([67][0-9]{8})|(0[67][0-9]{8})|(\+[1-9][0-9]{7,14})" minLength={9} maxLength={16} value={editing.phoneE164} onChange={event => setEditing({ ...editing, phoneE164: event.target.value })} /></Field>
            <Field label={editing.id ? uiText("New password (blank keeps existing)") : uiText("Password (at least 12 characters)")}><PasswordField autoComplete="new-password" required={!editing.id} minLength={12} className={inputClass} value={password} onChange={event => setPassword(event.target.value)} /></Field>
            <Field label={uiText("Role")}><Select value={editing.role} onChange={event => { const role = event.target.value; const isNew = !editing.id; setEditing({ ...editing, role, branchId: ["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR"].includes(role) ? null : owner ? "" : actor.branchId, moduleAccess: isNew && ROLE_MODULE_PRESETS[role] ? ROLE_MODULE_PRESETS[role].filter(key => grants.includes(key)) : editing.moduleAccess }); }}>{ROLES.filter(role => owner || !["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR"].includes(role)).map(role => <option key={role} value={role}>{ROLE_LABELS[role] ?? role}</option>)}</Select>{!editing.id && <p className="mt-1 text-[11px] text-muted-foreground">{uiText("Picking a Role auto-checks a sensible starting set of grants below for that role — tick/untick to fine-tune.")}</p>}</Field>
            <Field label={uiText("Branch")}><Select required={!hq} disabled={!!hq || !owner} value={editing.branchId ?? ""} onChange={event => setEditing({ ...editing, branchId: event.target.value })}><option value="">{hq ? uiText("HQ — no branch") : uiText("Select branch")}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}</Select></Field>
            <Field label={uiText("Module grants")} icon={ShieldCheck}>{showSuggestion && nameSuggestion && <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-primary/40 bg-primary/5 px-2 py-1.5 text-[11px]"><span>{uiText(`This name looks like a ${nameSuggestion.label} — suggested modules: ${suggestedModules.map(key => (MODULE_LABELS[key] ?? key).split(" — ")[0]).join(", ")}`)}</span><span className="flex shrink-0 items-center gap-1"><Button type="button" size="sm" variant="outline" onClick={applySuggestion}>{uiText("Apply suggestion")}</Button><button type="button" aria-label="Dismiss suggestion" onClick={() => setDismissedSuggestion(nameSuggestion.id)} className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">×</button></span></div>}<div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border bg-muted/30 p-2">{grants.map(key => <React.Fragment key={key}><label className="flex items-center gap-2 rounded-sm px-1.5 py-1 text-xs transition-colors hover:bg-muted"><input type="checkbox" checked={editing.moduleAccess.includes(key)} onChange={event => setEditing({ ...editing, moduleAccess: event.target.checked ? [...editing.moduleAccess, key] : editing.moduleAccess.filter(grant => grant !== key) })} />{MODULE_LABELS[key] ?? key.replace(/_/g, " ")}</label>{key === "REPORTS" && <p className="ml-6 text-[11px] text-muted-foreground">{uiText("Unlocks the Reports page and most report cards. 5 of 9 report cards need a SEPARATE grant too: Performance scorecards (MIS_PERFORMANCE), Inventory Variance & End-of-Day Stock (INVENTORY), Aggregator Reconciliation (AGGREGATOR_RECON), Indent Status (PURCHASE_INDENT), Warehouse/Base Kitchen Purchase Status (PURCHASE_ORDER).")}</p>}</React.Fragment>)}</div></Field>
            <Field label={uiText("Status")}><Select value={editing.status} onChange={event => setEditing({ ...editing, status: event.target.value as UserRow["status"] })}><option value="Active">{uiText("Active")}</option><option value="Inactive">{uiText("Inactive")}</option></Select></Field>
            {confirmStep && (
              <div className="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-xs">
                <p className="font-semibold">{uiText("Confirm before saving — modules about to be granted:", "Save karne se pehle confirm karein — ye modules grant honge:")}</p>
                {editing.moduleAccess.length === 0 ? (
                  <p className="text-muted-foreground">{uiText("No modules selected.", "Koi module select nahi hua.")}</p>
                ) : (
                  <ul className="list-disc space-y-0.5 pl-4">
                    {editing.moduleAccess.map(key => {
                      const unusual = UNUSUAL_MODULES_FOR_NON_MANAGERIAL.has(key) && !MANAGERIAL_ROLES.has(editing.role);
                      return (
                        <li key={key} className={unusual ? "font-semibold text-destructive" : undefined}>
                          {(MODULE_LABELS[key] ?? key).split(" — ")[0]}
                          {unusual && <Badge variant="destructive" className="ml-1.5">{uiText("Unusual for this role", "Is role ke liye unusual")}</Badge>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            <div className="flex gap-2">
              {!confirmStep ? (
                <Button type="submit" disabled={busy}>{uiText("Save")}</Button>
              ) : (
                <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmStep(false)}>{uiText("Back")}</Button>
                  <Button type="submit" disabled={busy}>{busy ? uiText("Saving…") : uiText("Confirm & Save")}</Button>
                </>
              )}
              <Button type="button" variant="outline" onClick={() => { setEditing(null); setPassword(""); setConfirmStep(false); }}>{uiText("Cancel")}</Button>
            </div>
          </fieldset></form>
        </CardContent></Card>}
      </div>
    </>}
  </AppShell>;
}
function Field({ label, children, icon: Icon }: { label: string; children: React.ReactNode; icon?: React.ComponentType<{ className?: string }> }) { return <label className="block space-y-1 text-xs font-medium"><span className="flex items-center gap-1.5">{Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" />}{label}</span>{children}</label>; }

