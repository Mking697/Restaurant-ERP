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
import { Button } from "@/components/ui/button";
import { requestJson, useCurrentUser } from "@/lib/current-user";
import { useToast } from "@/components/toast";
import { AlertTriangle } from "lucide-react";

interface EscalationRow {
  id: string;
  actorName: string;
  branchId: string | null;
  screen: string;
  errorMessage: string;
  contextNote: string | null;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  createdAt: string;
  resolvedAt: string | null;
}

export default function AdminStaffEscalationsPage() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const owner = actor.role === "SUPER_ADMIN";
  const allowed = actor.ready && actor.authenticated && actor.status === "Active" && !actor.error && owner;
  const { notify, notifyError, ToastHost } = useToast();
  const [state, setState] = React.useState<{ status: "idle" | "loading" | "error" | "done"; rows: EscalationRow[] }>({ status: "idle", rows: [] });
  const [resolvingId, setResolvingId] = React.useState<string | null>(null);
  const lifecycle = React.useRef({ active: true, sequence: 0 });
  React.useEffect(() => { const current = lifecycle.current; current.active = true; return () => { current.active = false; current.sequence++; }; }, []);

  const load = React.useCallback(async () => {
    if (!allowed) return;
    const current = lifecycle.current;
    const sequence = ++current.sequence;
    setState((prev) => ({ ...prev, status: "loading" }));
    try {
      const data = await requestJson<{ rows: EscalationRow[] }>("/api/staff-escalations");
      if (!current.active || sequence !== current.sequence) return;
      setState({ status: "done", rows: data.rows });
    } catch {
      if (current.active && sequence === current.sequence) setState((prev) => ({ ...prev, status: "error" }));
    }
  }, [allowed]);

  React.useEffect(() => { load(); }, [load]);

  async function resolve(id: string) {
    setResolvingId(id);
    try {
      await requestJson(`/api/staff-escalations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({}) });
      notify("Escalation marked resolved.");
      await load();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Could not mark resolved.");
    } finally {
      setResolvingId(null);
    }
  }

  const openCount = state.rows.filter((row) => row.status === "OPEN").length;

  return (
    <AppShell activeHref="/admin/staff-escalations">
      <ToastHost />
      <PageHeader
        title={uiText("Staff Escalations", "Staff Escalations")}
        description={uiText(
          "Hard safety-block errors (insufficient verified stock, shift-close evidence missing, etc.) that staff sent straight to you with one tap. Newest first.",
          "Hard safety-block errors (insufficient verified stock, shift-close evidence missing, waghera) jo staff ne aapko ek tap mein bheje hain. Sabse naya pehle."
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
          {state.status === "error" && (
            <p role="alert" className="mb-4 text-destructive">
              {uiText("Could not load escalations. Retry.", "Escalations load nahi hue. Dobara try karein.")}
            </p>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="size-4 text-destructive" />
                {uiText("Escalations", "Escalations")}
                {state.status === "done" && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {uiText(`(${openCount} open of ${state.rows.length})`, `(${openCount} open, ${state.rows.length} mein se)`)}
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
                      <TableHead>{uiText("Screen")}</TableHead>
                      <TableHead>{uiText("Error")}</TableHead>
                      <TableHead>{uiText("Status")}</TableHead>
                      <TableHead>{uiText("Action")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {state.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</TableCell>
                        <TableCell className="font-medium">{row.actorName}</TableCell>
                        <TableCell><Badge variant="info">{row.screen}</Badge></TableCell>
                        <TableCell className="max-w-[28rem]">
                          <p className="text-xs">{row.errorMessage}</p>
                          {row.contextNote && <p className="mt-1 text-xs italic text-muted-foreground">{row.contextNote}</p>}
                        </TableCell>
                        <TableCell>
                          <Badge variant={row.status === "OPEN" ? "destructive" : row.status === "RESOLVED" ? "secondary" : "warning"}>{row.status}</Badge>
                        </TableCell>
                        <TableCell>
                          {row.status === "OPEN" ? (
                            <Button size="sm" variant="outline" disabled={resolvingId === row.id} onClick={() => resolve(row.id)}>
                              {resolvingId === row.id ? uiText("Saving…", "Save ho raha hai…") : uiText("Mark resolved", "Resolved karein")}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState icon={AlertTriangle} title={uiText("No escalations yet.", "Abhi tak koi escalation nahi.")} description={uiText("Staff-raised hard-block errors from POS/Cash Drop will appear here.", "POS/Cash Drop ke staff-raised hard-block errors yahan dikhenge.")} />
              )}
            </CardContent>
          </Card>
        </>
      )}
    </AppShell>
  );
}
