"use client";
import { useUiCopy } from "@/lib/ui-copy";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { requestJson, useCurrentUser } from "@/lib/current-user";
import { useBranches } from "@/lib/current-branch";
import { ListChecks } from "lucide-react";

interface AuditLogRow {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  branchId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  createdAt: string;
}

// Only every action this app currently records — kept in sync by hand
// with the `action` strings used at each real call site (branches,
// users, business-policy settings, factory-reset). Not a free-text
// field, so the filter dropdown never lists something that never
// actually happened.
const ACTIONS = [
  "branch.updated",
  "branch.deleted",
  "user.updated",
  "settings.business_policy_updated",
  "factory_reset.full",
  "factory_reset.selective",
];
const ACTION_LABELS: Record<string, string> = {
  "branch.updated": "Branch updated",
  "branch.deleted": "Branch deleted",
  "user.updated": "User updated (role/grants/status/branch)",
  "settings.business_policy_updated": "Business Policy settings changed",
  "factory_reset.full": "Factory Reset — full wipe",
  "factory_reset.selective": "Factory Reset — selective delete",
};

// Date-range presets for the filter row below — mirrors the shared
// `from`/`to` (YYYY-MM-DD) pattern this codebase already uses on other
// history/list pages (see restaurant-erp-feature-development skill's
// DateRangeFilter pitfall note).
const DATE_PRESETS = [
  { value: "", label: "All time" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "custom", label: "Custom range" },
] as const;

function presetToRange(days: number): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { from: fmt(from), to: fmt(to) };
}

// Short, human-readable module names for the diff summary below — a
// trimmed version of the full MODULE_LABELS catalog in
// src/app/admin/users/page-content.tsx (not shared on purpose: this view
// only needs a short noun, not the full description).
const MODULE_SHORT_LABELS: Record<string, string> = {
  DASHBOARD_OWNER: "Dashboard", BRANCH_ADMIN: "Branch Setup", USER_ADMIN: "Users & Access",
  MENU_BOM: "Menu & BOM", VENDOR_RATES: "Vendor Master", INVENTORY: "Inventory",
  WAREHOUSE_TRANSFER: "Warehouse & Transfers", PURCHASE_INDENT: "Indent", PURCHASE_ORDER: "Purchasing",
  TASKS_RECURRING: "Recurring Tasks", TASKS_DELEGATION: "Tasks & Checklists", CHECKLISTS: "Checklists",
  POS_CASHIER: "POS / Cashier", POS_KITCHEN: "Kitchen", POS_WAITER: "Waiter",
  OFFICIAL_SALES_REPORTS: "Official Sales Reports", CASH_DROP: "Cash Drop", PETTY_CASH: "Accounts",
  AGGREGATOR_RECON: "Aggregator Reconciliation", MIS_PERFORMANCE: "MIS Leaderboard", REPORTS: "Reports",
  HO_STOCK_REVIEW: "HO Stock Review", WHATSAPP_LOGS: "WhatsApp Settings", VENDOR_REFUNDS: "Vendor Refunds",
  ACCOUNTS_EXPENSES: "Accounts & Expenses", PAYROLL: "Payroll", ATTENDANCE: "Attendance",
  LEAVE_APPROVAL: "Leave Approval", LEAVE_SELF: "Leave (Self)", SHIFT_MANAGEMENT: "Shifts",
};
function moduleLabel(key: string) { return MODULE_SHORT_LABELS[key] ?? key.replace(/_/g, " "); }
const ROLE_SHORT_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Owner", CENTRAL_STORE_MGR: "Warehouse Manager", BASE_KITCHEN_MGR: "Base Kitchen Manager",
  BRANCH_MANAGER: "Branch Manager", CASHIER: "Cashier", KITCHEN_STAFF: "Kitchen Staff", ACCOUNTANT: "Accountant",
};
function roleLabel(role: string) { return ROLE_SHORT_LABELS[role] ?? role.replace(/_/g, " "); }
const BRANCH_FIELD_LABELS: Record<string, string> = {
  name: "Branch name", address: "Address", geofenceRadiusM: "Branch radius", vatRatePercent: "VAT rate",
  operatingConcept: "Operating concept", brandName: "Brand name", lat: "Latitude", lng: "Longitude",
};
const POLICY_FIELD_LABELS: Record<string, string> = {
  indentValueThresholdTsh: "Indent HO-approval value threshold", costYieldTolerancePercent: "Cost/yield variance tolerance",
  nearExpiryWarningDays: "Near-expiry warning window",
};

// Dec 2026 (UI/UX simplification audit): replace the raw
// JSON.stringify({before, after}) diff dump with a plain-language sentence
// per changed field, for the action types this app actually records. Any
// action/field this mapping does NOT cover falls back to the raw JSON,
// kept behind a "View raw data" toggle — never hidden, just not the
// default lead sentence.
function summarizeDiff(action: string, before: unknown, after: unknown): string[] {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const lines: string[] = [];

  if (action === "user.updated") {
    if (b.role !== undefined && a.role !== undefined && b.role !== a.role) {
      lines.push(`Role changed from ${roleLabel(String(b.role))} to ${roleLabel(String(a.role))}`);
    }
    if (b.status !== undefined && a.status !== undefined && b.status !== a.status) {
      lines.push(`Status changed from ${b.status} to ${a.status}`);
    }
    if (b.branchId !== undefined && a.branchId !== undefined && b.branchId !== a.branchId) {
      lines.push(`Branch changed from ${b.branchId ?? "HQ"} to ${a.branchId ?? "HQ"}`);
    }
    const beforeModules = new Set((Array.isArray(b.moduleAccess) ? b.moduleAccess : []) as string[]);
    const afterModules = new Set((Array.isArray(a.moduleAccess) ? a.moduleAccess : []) as string[]);
    if (beforeModules.size || afterModules.size) {
      const added = [...afterModules].filter((m) => !beforeModules.has(m));
      const removed = [...beforeModules].filter((m) => !afterModules.has(m));
      for (const m of added) lines.push(`Added grant: ${moduleLabel(m)}`);
      for (const m of removed) lines.push(`Removed grant: ${moduleLabel(m)}`);
    }
  } else if (action === "branch.updated") {
    for (const key of Object.keys(BRANCH_FIELD_LABELS)) {
      if (key in b && key in a && String(b[key] ?? "") !== String(a[key] ?? "")) {
        const unit = key === "geofenceRadiusM" ? "m" : key === "vatRatePercent" ? "%" : "";
        lines.push(`${BRANCH_FIELD_LABELS[key]} changed from ${b[key] ?? "—"}${unit} to ${a[key] ?? "—"}${unit}`);
      }
    }
  } else if (action === "settings.business_policy_updated") {
    for (const key of Object.keys(POLICY_FIELD_LABELS)) {
      if (String(b[key] ?? "") !== String(a[key] ?? "")) {
        lines.push(`${POLICY_FIELD_LABELS[key]} changed from ${b[key] ?? "disabled"} to ${a[key] ?? "disabled"}`);
      }
    }
  } else if (action === "factory_reset.full") {
    const tableNames = Array.isArray(a.tableNames) ? (a.tableNames as string[]) : [];
    lines.push(`Reset EVERYTHING — ${a.tablesReset ?? tableNames.length} table(s) wiped (full factory reset)`);
    if (a.reason) lines.push(`Reason given: "${a.reason}"`);
  } else if (action === "factory_reset.selective") {
    const tableNames = Array.isArray(a.tableNames) ? (a.tableNames as string[]) : [];
    lines.push(`Deleted ${a.tablesReset ?? tableNames.length} selected table(s): ${tableNames.join(", ") || "—"}`);
    if (a.reason) lines.push(`Reason given: "${a.reason}"`);
  } else if (action === "branch.deleted") {
    lines.push(`Branch "${b.name ?? a.name ?? "—"}" deleted`);
  }

  return lines;
}

export default function AdminAuditLogPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const { branches } = useBranches();
  const owner = actor.role === "SUPER_ADMIN";
  const allowed = actor.ready && actor.authenticated && actor.status === "Active" && !actor.error && owner;
  const [branchFilter, setBranchFilter] = React.useState("");
  const [actionFilter, setActionFilter] = React.useState("");
  const [datePreset, setDatePreset] = React.useState<string>("");
  const [customFrom, setCustomFrom] = React.useState("");
  const [customTo, setCustomTo] = React.useState("");
  const [state, setState] = React.useState<{ status: "idle" | "loading" | "error" | "done"; rows: AuditLogRow[]; cap: number }>({ status: "idle", rows: [], cap: 0 });
  const lifecycle = React.useRef({ active: true, sequence: 0 });
  React.useEffect(() => { const current = lifecycle.current; current.active = true; return () => { current.active = false; current.sequence++; }; }, []);

  const load = React.useCallback(async () => {
    if (!allowed) return;
    const current = lifecycle.current;
    const sequence = ++current.sequence;
    setState((prev) => ({ ...prev, status: "loading" }));
    try {
      const params = new URLSearchParams();
      if (branchFilter) params.set("branchId", branchFilter);
      if (actionFilter) params.set("action", actionFilter);
      if (datePreset === "custom") {
        if (customFrom) params.set("from", customFrom);
        if (customTo) params.set("to", customTo);
      } else if (datePreset) {
        const { from, to } = presetToRange(Number(datePreset));
        params.set("from", from);
        params.set("to", to);
      }
      const query = params.toString();
      const data = await requestJson<{ rows: AuditLogRow[]; cap: number }>(`/api/admin/audit-log${query ? `?${query}` : ""}`);
      if (!current.active || sequence !== current.sequence) return;
      setState({ status: "done", rows: data.rows, cap: data.cap });
    } catch {
      if (current.active && sequence === current.sequence) setState((prev) => ({ ...prev, status: "error" }));
    }
  }, [allowed, branchFilter, actionFilter, datePreset, customFrom, customTo]);

  React.useEffect(() => { load(); }, [load]);

  function branchName(id: string | null) {
    if (!id) return "—";
    return branches.find((b) => b.id === id)?.name ?? id;
  }

  return (
    <AppShell activeHref="/admin/audit-log">
      <PageHeader
        title={uiText("Admin Audit Log")}
        description={uiText(
          "Every branch edit, user role/grant/status change, Business Policy settings change and Factory Reset action — who, what, when, before/after. Newest first, capped for a manageable view.",
          "Har branch edit, user role/grant/status change, Business Policy settings change aur Factory Reset action — kisne, kya, kab, pehle/baad mein. Sabse naya pehle, aasan dekhne ke liye capped."
        )}
      >
        <Button variant="outline" size="sm" disabled={state.status === "loading"} onClick={load}>
          {state.status === "loading" ? uiText("Refreshing…", "Refresh ho raha hai…") : uiText("Refresh", "Refresh karein")}
        </Button>
      </PageHeader>
      {!allowed && actor.ready && (
        <p role="alert" className="mb-4 text-destructive">
          {uiText("Owner access required.", "Owner access zaroori hai.")}
        </p>
      )}
      {allowed && (
        <>
          <div className="mb-4 flex flex-wrap gap-3">
            <label className="block space-y-1 text-xs font-medium">
              <span>{uiText("Branch")}</span>
              <Select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
                <option value="">{uiText("All branches", "Sabhi branches")}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{uiText("Action")}</span>
              <Select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}>
                <option value="">{uiText("All actions", "Sabhi actions")}</option>
                {ACTIONS.map((action) => (
                  <option key={action} value={action}>
                    {ACTION_LABELS[action] ?? action}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block space-y-1 text-xs font-medium">
              <span>{uiText("Date range")}</span>
              <Select value={datePreset} onChange={(event) => setDatePreset(event.target.value)}>
                {DATE_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>{uiText(preset.label)}</option>
                ))}
              </Select>
            </label>
            {datePreset === "custom" && (
              <>
                <label className="block space-y-1 text-xs font-medium">
                  <span>{uiText("From")}</span>
                  <input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="rounded-md border border-input bg-card px-3 py-2 text-sm" />
                </label>
                <label className="block space-y-1 text-xs font-medium">
                  <span>{uiText("To")}</span>
                  <input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="rounded-md border border-input bg-card px-3 py-2 text-sm" />
                </label>
              </>
            )}
          </div>
          {state.status === "error" && (
            <p role="alert" className="mb-4 text-destructive">
              {uiText("Could not load the audit log. Retry.", "Audit log load nahi hua. Dobara try karein.")}
            </p>
          )}
          <Card>
            <CardHeader>
              <CardTitle>
                {uiText("Audit trail", "Audit trail")}
                {state.status === "done" && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {uiText(`(${state.rows.length} of up to ${state.cap} most recent)`, `(${state.rows.length} dikhaye, max ${state.cap} haal ke)`)}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {state.status === "loading" && !state.rows.length ? (
                <TableSkeleton cols={6} />
              ) : state.rows.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{uiText("When")}</TableHead>
                      <TableHead>{uiText("Who")}</TableHead>
                      <TableHead>{uiText("Action")}</TableHead>
                      <TableHead>{uiText("Entity")}</TableHead>
                      <TableHead>{uiText("Branch")}</TableHead>
                      <TableHead>{uiText("Before / After")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {state.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</TableCell>
                        <TableCell className="font-medium">{row.actorName}</TableCell>
                        <TableCell>
                          <Badge variant={row.action.startsWith("factory_reset") ? "destructive" : "info"}>{ACTION_LABELS[row.action] ?? row.action}</Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {row.entityType}:{row.entityId}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{branchName(row.branchId)}</TableCell>
                        <TableCell className="max-w-[28rem]">
                          {(() => {
                            const summary = summarizeDiff(row.action, row.beforeJson, row.afterJson);
                            return (
                              <>
                                {summary.length > 0 ? (
                                  <ul className="list-disc space-y-0.5 pl-4 text-xs">
                                    {summary.map((line, i) => <li key={i}>{line}</li>)}
                                  </ul>
                                ) : (
                                  <span className="text-xs text-muted-foreground">{uiText("No field-level summary for this action yet — see raw data.", "Is action ke liye summary nahi hai — raw data dekhein.")}</span>
                                )}
                                <details className="mt-1">
                                  <summary className="cursor-pointer text-xs underline">{uiText("View raw data", "Raw data dekhein")}</summary>
                                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 text-[11px]">
                                    {JSON.stringify({ before: row.beforeJson, after: row.afterJson }, null, 2)}
                                  </pre>
                                </details>
                              </>
                            );
                          })()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState icon={ListChecks} title={uiText("No admin actions recorded yet.", "Abhi tak koi admin action record nahi hua.")} description={uiText("Branch edits, user role changes, Business Policy changes and Factory Reset actions will appear here.", "Branch edits, user role changes, Business Policy changes aur Factory Reset actions yahan dikhenge.")} />
              )}
            </CardContent>
          </Card>
        </>
      )}
    </AppShell>
  );
}
