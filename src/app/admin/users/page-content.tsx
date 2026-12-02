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
import { MODULE_KEYS, type ModuleKey } from "@/lib/moduleAccess";
import { refreshCurrentUser, requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { PasswordField } from "@/components/password-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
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
  INVENTORY: "Stock, batches, wastage, stock counts",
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
const inputClass = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
function statusPill(label: string, active: boolean) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${active ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{label}</span>;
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
    setError(""); setMessage(""); setPassword("");
    setEditing(user ? { ...user, phoneE164: user.phoneE164 ? user.phoneE164.replace(/^\+255(?=\d{9}$)/, "") : "", moduleAccess: [...user.moduleAccess] } : { id: "", name: "", email: "", phoneE164: "", role: "KITCHEN_STAFF", branchId: owner ? (selected === "all" ? "" : selected) : actor.branchId, moduleAccess: [], status: "Active" });
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!editing || !allowed) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { id, ...fields } = editing;
      const result = await requestJson<{ user: UserRow }>(id ? `/api/users/${encodeURIComponent(id)}` : "/api/users", { method: id ? "PATCH" : "POST", body: JSON.stringify({ ...fields, ...(password ? { password } : {}) }) });
      await requestJson(`/api/users/${encodeURIComponent(result.user.id)}`);
      setPassword(""); setEditing(null);
      if (result.user.id === actor.id) { await refreshCurrentUser(); return; }
      const data = await requestJson<{ users: UserRow[] }>(url); setUsers(data.users); setLoadedScope(scopeKey);
      setMessage("User saved and reloaded from database.");
    } catch (err) { setError(err instanceof Error ? err.message : "Save failed"); }
    finally { setBusy(false); }
  }
  const hq = editing && ["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR"].includes(editing.role);
  const grants = owner ? MODULE_KEYS : MODULE_KEYS.filter(key => actor.moduleAccess.includes(key));
  return <AppShell activeHref="/admin/users">
    <PageHeader title={uiText("Users & Access")} description={uiText("Owner: all branches. Branch Admin: own branch, only grants they hold.")}>{allowed && <Button size="sm" onClick={() => open()}>{uiText("New User")}</Button>}</PageHeader>
    {!allowed ? <p role="alert">{uiText("User administration requires Owner or Branch Admin access.")}</p> : <>
      {(error || branchError) && <p role="alert" className="mb-4 text-destructive">{uiText(error || branchError)}</p>}
      {message && <p role="status" className="mb-4">{uiText(message)}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0"><CardContent className="pt-5">
          {loading ? <TableSkeleton cols={7} /> : <Table><TableHeader><TableRow><TableHead>{uiText("Name")}</TableHead><TableHead>{t("Email", "Email")}</TableHead><TableHead>{uiText("Role")}</TableHead><TableHead>{uiText("Branch")}</TableHead><TableHead>{uiText("Grants")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead>{uiText("Action")}</TableHead></TableRow></TableHeader><TableBody>
            {(loadedScope === scopeKey ? users : []).map(user => <TableRow key={user.id}><TableCell>{user.name}</TableCell><TableCell>{user.email}</TableCell><TableCell>{ROLE_LABELS[user.role] ?? user.role.replace(/_/g, " ")}</TableCell><TableCell>{branches.find(branch => branch.id === user.branchId)?.name ?? (user.branchId ? uiText("Own branch") : uiText("HQ"))}</TableCell><TableCell>{user.moduleAccess.length}</TableCell><TableCell>{statusPill(user.status, user.status === "Active")}</TableCell><TableCell><Button size="sm" variant="ghost" disabled={!canEdit(user) || busy} onClick={() => open(user)}>{uiText("Edit")}</Button></TableCell></TableRow>)}
          </TableBody></Table>}
          {!loading && !error && !users.length && <p>{uiText("No users in this scope.")}</p>}
        </CardContent></Card>
        {editing && <Card><CardHeader><CardTitle>{editing.id ? uiText("Edit User") : uiText("New User")}</CardTitle><CardDescription>{uiText("Saved changes revoke this user’s existing sessions. Password is never stored in browser storage.")}</CardDescription></CardHeader><CardContent>
          <form onSubmit={save} className="space-y-3"><fieldset disabled={busy} className="space-y-3">
            <Field label={uiText("Name")}><Input required value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /></Field>
            <Field label={t("Email (used to sign in)", "Email (login ke liye)")}><Input required type="email" maxLength={254} value={editing.email} onChange={event => setEditing({ ...editing, email: event.target.value })} /></Field>
            <Field label={t("Mobile number (optional — WhatsApp reminders only, not used to sign in)", "Mobile number (optional — sirf WhatsApp reminders ke liye, login ke liye nahi)")}><Input type="tel" pattern="([67][0-9]{8})|(0[67][0-9]{8})|(\+[1-9][0-9]{7,14})" minLength={9} maxLength={16} value={editing.phoneE164} onChange={event => setEditing({ ...editing, phoneE164: event.target.value })} /></Field>
            <Field label={editing.id ? uiText("New password (blank keeps existing)") : uiText("Password (at least 12 characters)")}><PasswordField autoComplete="new-password" required={!editing.id} minLength={12} className={inputClass} value={password} onChange={event => setPassword(event.target.value)} /></Field>
            <Field label={uiText("Role")}><Select value={editing.role} onChange={event => { const role = event.target.value; setEditing({ ...editing, role, branchId: ["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR"].includes(role) ? null : owner ? "" : actor.branchId }); }}>{ROLES.filter(role => owner || !["SUPER_ADMIN", "CENTRAL_STORE_MGR", "BASE_KITCHEN_MGR"].includes(role)).map(role => <option key={role} value={role}>{ROLE_LABELS[role] ?? role}</option>)}</Select></Field>
            <Field label={uiText("Branch")}><Select required={!hq} disabled={!!hq || !owner} value={editing.branchId ?? ""} onChange={event => setEditing({ ...editing, branchId: event.target.value })}><option value="">{hq ? uiText("HQ — no branch") : uiText("Select branch")}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.code} — {branch.name}</option>)}</Select></Field>
            <Field label={uiText("Module grants")}><div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border p-2">{grants.map(key => <label key={key} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={editing.moduleAccess.includes(key)} onChange={event => setEditing({ ...editing, moduleAccess: event.target.checked ? [...editing.moduleAccess, key] : editing.moduleAccess.filter(grant => grant !== key) })} />{MODULE_LABELS[key] ?? key.replace(/_/g, " ")}</label>)}</div></Field>
            <Field label={uiText("Status")}><Select value={editing.status} onChange={event => setEditing({ ...editing, status: event.target.value as UserRow["status"] })}><option value="Active">{uiText("Active")}</option><option value="Inactive">{uiText("Inactive")}</option></Select></Field>
            <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy ? uiText("Saving…") : uiText("Save")}</Button><Button type="button" variant="outline" onClick={() => { setEditing(null); setPassword(""); }}>{uiText("Cancel")}</Button></div>
          </fieldset></form>
        </CardContent></Card>}
      </div>
    </>}
  </AppShell>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block space-y-1 text-xs font-medium"><span>{label}</span>{children}</label>; }

