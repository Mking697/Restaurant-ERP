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

export default function AdminAuditLogPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const { branches } = useBranches();
  const owner = actor.role === "SUPER_ADMIN";
  const allowed = actor.ready && actor.authenticated && actor.status === "Active" && !actor.error && owner;
  const [branchFilter, setBranchFilter] = React.useState("");
  const [actionFilter, setActionFilter] = React.useState("");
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
      const query = params.toString();
      const data = await requestJson<{ rows: AuditLogRow[]; cap: number }>(`/api/admin/audit-log${query ? `?${query}` : ""}`);
      if (!current.active || sequence !== current.sequence) return;
      setState({ status: "done", rows: data.rows, cap: data.cap });
    } catch {
      if (current.active && sequence === current.sequence) setState((prev) => ({ ...prev, status: "error" }));
    }
  }, [allowed, branchFilter, actionFilter]);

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
                          <details>
                            <summary className="cursor-pointer text-xs underline">{uiText("View diff", "Diff dekhein")}</summary>
                            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 text-[11px]">
                              {JSON.stringify({ before: row.beforeJson, after: row.afterJson }, null, 2)}
                            </pre>
                          </details>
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
