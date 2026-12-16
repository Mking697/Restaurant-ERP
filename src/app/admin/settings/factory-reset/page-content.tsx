"use client";
import { useUiCopy } from "@/lib/ui-copy";

import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/components/confirm-dialog";
import { AlertTriangle, CheckCircle2, XCircle, ShieldCheck, Trash2, History, Flame, ListChecks } from "lucide-react";

const CONFIRMATION_PHRASE = "RESET EVERYTHING";
// Kept in sync by hand with src/lib/server/factory-reset.ts's
// SELECTIVE_CONFIRMATION_PHRASE (no shared module between client and
// server bundle for this one small constant, same convention as
// computeCascadeClosure below) — a distinct, smaller-blast-radius phrase
// so typing it can never be confused with the full wipe above.
const SELECTIVE_CONFIRMATION_PHRASE = "DELETE SELECTED";

interface TableCount {
  table: string;
  rows: number;
}
interface FkEdge {
  child: string;
  parent: string;
}
interface ResetHistoryRow {
  id: string;
  performedByName: string;
  reason: string;
  scope?: string;
  tableNames?: string[];
  tablesReset: number;
  backupFilePath: string;
  performedAt: string;
}
interface Preview {
  keepTables: string[];
  tables: TableCount[];
  totalRows: number;
  fkEdges: FkEdge[];
  history: ResetHistoryRow[];
}

// Same closure logic as src/lib/server/factory-reset.ts's
// computeCascadeClosure — kept in sync by hand (no shared module between
// client and server bundle for this one small function) so the UI can show
// "selecting this also deletes: ..." live, before any network call.
function computeCascadeClosure(edges: FkEdge[], selected: string[]): string[] {
  const closure = new Set(selected);
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of edges) {
      if (closure.has(edge.parent) && !closure.has(edge.child)) {
        closure.add(edge.child);
        grew = true;
      }
    }
  }
  return [...closure];
}

export default function FactoryResetPage() {
  const uiText = useUiCopy();
  const { confirm, ConfirmHost } = useConfirm();
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [loadError, setLoadError] = React.useState(false);

  // Full reset state
  const [reason, setReason] = React.useState("");
  const [phrase, setPhrase] = React.useState("");
  const [status, setStatus] = React.useState<"idle" | "loading" | "done" | "error">("idle");
  const [errorMessage, setErrorMessage] = React.useState("");
  const [result, setResult] = React.useState<{ tablesReset: number; backupFilePath: string } | null>(null);

  // Selective (checkbox) delete state — deliberately SEPARATE inputs from
  // the full-reset card above, so confirming one action can never be
  // mistaken for the other.
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [selReason, setSelReason] = React.useState("");
  const [selPhrase, setSelPhrase] = React.useState("");
  const [selStatus, setSelStatus] = React.useState<"idle" | "loading" | "done" | "error">("idle");
  const [selErrorMessage, setSelErrorMessage] = React.useState("");
  const [selResult, setSelResult] = React.useState<{ tablesReset: number; tableNames: string[]; backupFilePath: string } | null>(null);

  const load = React.useCallback(() => {
    setLoadError(false);
    fetch("/api/admin/factory-reset")
      .then((r) => {
        if (!r.ok) throw new Error("load failed");
        return r.json();
      })
      .then((data) => setPreview(data))
      .catch(() => setLoadError(true));
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const phraseMatches = phrase === CONFIRMATION_PHRASE;
  const reasonValid = reason.trim().length >= 10 && reason.trim().length <= 500;
  const canSubmit = phraseMatches && reasonValid && status !== "loading";

  const closure = React.useMemo(
    () => (preview ? computeCascadeClosure(preview.fkEdges, [...selected]) : [...selected]),
    [preview, selected]
  );
  const extraFromCascade = closure.filter((t) => !selected.has(t));
  const closureRowCount = preview ? preview.tables.filter((t) => closure.includes(t.table)).reduce((sum, t) => sum + t.rows, 0) : 0;
  const selPhraseMatches = selPhrase === SELECTIVE_CONFIRMATION_PHRASE;
  const selReasonValid = selReason.trim().length >= 10 && selReason.trim().length <= 500;
  const canSubmitSelective = selected.size > 0 && selPhraseMatches && selReasonValid && selStatus !== "loading";

  function toggleTable(table: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(table);
      else next.delete(table);
      return next;
    });
  }

  async function runReset() {
    const ok = await confirm({
      title: uiText("Reset EVERYTHING? This cannot be undone.", "SAB kuch reset karna hai? Ye wapas nahi ho sakta."),
      description: uiText(
        "A full backup will be taken first, but every order, stock, accounts, menu, vendor and task record will be permanently wiped. Branches, Users, Shift timing and WhatsApp settings stay safe.",
        "Pehle poora backup banega, lekin har order, stock, accounts, menu, vendor aur task record permanently delete ho jayega. Branches, Users, Shift timing aur WhatsApp settings safe rahenge."
      ),
      confirmLabel: uiText("Yes, reset everything", "Haan, sab reset karo"),
      cancelLabel: uiText("Cancel", "Cancel"),
      destructive: true,
    });
    if (!ok) return;
    setStatus("loading");
    setErrorMessage("");
    try {
      const res = await fetch("/api/admin/factory-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationPhrase: phrase, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reset failed");
      setResult({ tablesReset: data.tablesReset, backupFilePath: data.backupFilePath });
      setStatus("done");
      setPhrase("");
      setReason("");
      load();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Reset failed");
      setStatus("error");
    }
  }

  async function runSelectiveDelete() {
    const ok = await confirm({
      title: uiText(`Delete ${closure.length} selected table(s)? This cannot be undone.`, `${closure.length} selected table(s) delete karni hain? Ye wapas nahi ho sakta.`),
      description: uiText(
        `A full backup will be taken first. ${extraFromCascade.length > 0 ? `Because of linked data, this will ALSO delete: ${extraFromCascade.join(", ")}.` : ""} Everything else stays untouched.`,
        `Pehle poora backup banega. ${extraFromCascade.length > 0 ? `Linked data ki wajah se, ye bhi delete hoga: ${extraFromCascade.join(", ")}.` : ""} Baaki sab kuch untouched rahega.`
      ),
      confirmLabel: uiText("Yes, delete these tables", "Haan, ye tables delete karo"),
      cancelLabel: uiText("Cancel", "Cancel"),
      destructive: true,
    });
    if (!ok) return;
    setSelStatus("loading");
    setSelErrorMessage("");
    try {
      const res = await fetch("/api/admin/factory-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationPhrase: selPhrase, reason: selReason, tables: [...selected] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Delete failed");
      setSelResult({ tablesReset: data.tablesReset, tableNames: data.tableNames ?? [], backupFilePath: data.backupFilePath });
      setSelStatus("done");
      setSelPhrase("");
      setSelReason("");
      setSelected(new Set());
      load();
    } catch (err) {
      setSelErrorMessage(err instanceof Error ? err.message : "Delete failed");
      setSelStatus("error");
    }
  }

  return (
    <AppShell activeHref="/admin/settings/factory-reset">
      <ConfirmHost />
      <PageHeader
        title={uiText("Factory Reset — Fresh Start", "Factory Reset — Fresh Shuruaat")}
        description={uiText(
          "Owner-only. Permanently wipe every real transaction and catalog record — keep only Branches, Users, Shift timing and WhatsApp settings.",
          "Sirf Owner. Har real transaction aur catalog record permanently delete karo — sirf Branches, Users, Shift timing aur WhatsApp settings safe rahenge."
        )}
      />

      <div className="max-w-3xl space-y-6">
        <Card className="border-destructive/40">
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle>{uiText("What stays SAFE", "Kya SAFE rahega")}</CardTitle>
                <CardDescription>
                  {uiText(
                    "Branches, Users (login/role/access), Shift timing windows, and WhatsApp/ChatXFlow settings are never touched.",
                    "Branches, Users (login/role/access), Shift timing windows, aur WhatsApp/ChatXFlow settings kabhi touch nahi hoti."
                  )}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {(preview?.keepTables ?? ["users", "sessions", "login_attempts", "branches", "branch_shifts", "settings", "system_resets"]).map((t) => (
                <Badge key={t} variant="success">{t}</Badge>
              ))}
            </div>
            <p className="text-sm font-medium text-destructive">
              {uiText(
                "EVERYTHING ELSE — menu/recipes, vendors, raw materials, every warehouse's stock, every branch's inventory, every POS order (Fast Food/Dine-in/Bar), every Accounts transaction, tasks, customers — is permanently deleted.",
                "BAAKI SAB KUCH — menu/recipes, vendors, raw materials, har warehouse ka stock, har branch ki inventory, har POS order (Fast Food/Dine-in/Bar), har Accounts transaction, tasks, customers — permanently delete ho jayega."
              )}
            </p>
            {loadError && <p className="text-sm text-destructive">{uiText("Could not load preview — try reloading.", "Preview load nahi hua — reload karein.")}</p>}
            {preview && (
              <div className="rounded-md border border-border/70 p-3">
                <p className="text-sm font-semibold">
                  {uiText(`Total rows that would be deleted right now: ${preview.totalRows}`, `Abhi total rows jo delete hongi: ${preview.totalRows}`)}
                </p>
                <div className="mt-2 max-h-48 overflow-y-auto text-xs text-muted-foreground">
                  {preview.tables.filter((t) => t.rows > 0).map((t) => (
                    <div key={t.table} className="flex justify-between border-b border-border/40 py-0.5">
                      <span>{t.table}</span>
                      <span>{t.rows}</span>
                    </div>
                  ))}
                  {preview.tables.every((t) => t.rows === 0) && <p>{uiText("No data yet — every table is empty.", "Abhi koi data nahi — har table khali hai.")}</p>}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
                <Flame className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle>{uiText("Confirm the reset", "Reset confirm karein")}</CardTitle>
                <CardDescription>
                  {uiText(
                    "A full database backup is taken automatically before anything is deleted. The reset only proceeds if the backup succeeds.",
                    "Kuch bhi delete hone se pehle poora database backup automatically le liya jaata hai. Backup fail hua to reset nahi hoga."
                  )}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("Reason (required, 10-500 characters)", "Reason (zaroori, 10-500 characters)")}</label>
              <textarea
                className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={uiText("e.g. Going live for real — clearing all test data before launch", "jaise: Real mein launch kar rahe hain — launch se pehle saara test data clear kar rahe hain")}
                maxLength={500}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {uiText(`Type the exact phrase to confirm: "${CONFIRMATION_PHRASE}"`, `Confirm karne ke liye exact phrase type karein: "${CONFIRMATION_PHRASE}"`)}
              </label>
              <p className="mb-1.5 text-xs font-medium text-destructive">
                {uiText("This will delete the ENTIRE restaurant's data — every branch, menu, vendor, order, account. Only Branches, Users, Shift timing and WhatsApp settings survive.", "Ye PURE restaurant ka data delete karega — har branch, menu, vendor, order, account. Sirf Branches, Users, Shift timing aur WhatsApp settings bachengi.")}
              </p>
              <Input value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder={CONFIRMATION_PHRASE} />
              {phrase.length > 0 && !phraseMatches && <p className="mt-1 text-xs text-destructive">{uiText("Phrase does not match", "Phrase match nahi karta")}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
              <Button variant="destructive" onClick={runReset} disabled={!canSubmit}>
                <Trash2 /> {uiText("Reset Everything", "Sab Reset Karo")}
              </Button>
              {status === "loading" && <Badge variant="warning">{uiText("Resetting…", "Reset ho raha hai…")}</Badge>}
              {status === "done" && result && (
                <div className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-1.5 text-sm font-medium text-success">
                  <CheckCircle2 className="size-4" />
                  {uiText(`Done — ${result.tablesReset} tables reset. Backup: ${result.backupFilePath}`, `Ho gaya — ${result.tablesReset} tables reset hui. Backup: ${result.backupFilePath}`)}
                </div>
              )}
              {status === "error" && (
                <div className="flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-sm font-medium text-destructive">
                  <XCircle className="size-4" /> {errorMessage || uiText("Reset failed", "Reset fail ho gaya")}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-warning/40">
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-warning/30 bg-warning/10 text-warning">
                <ListChecks className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle>{uiText("Or: delete only selected tables", "Ya: sirf selected tables delete karo")}</CardTitle>
                <CardDescription>
                  {uiText(
                    "Tick the checkbox next to any table(s) below to delete only that data — everything else is left untouched. If a table has linked data (e.g. a menu item's recipe), that linked data is deleted too automatically, shown below before you confirm.",
                    "Neeche kisi bhi table ke saath checkbox tick karo sirf uska data delete karne ke liye — baaki sab untouched rahega. Agar kisi table ka linked data hai (jaise menu item ki recipe), wo bhi automatically delete hoga, confirm karne se pehle neeche dikhega."
                  )}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {preview && (
              <div className="max-h-64 overflow-y-auto rounded-md border border-border/70">
                {preview.tables.map((t) => (
                  <label key={t.table} className="flex items-center justify-between gap-2 border-b border-border/40 px-3 py-1.5 text-sm last:border-b-0 hover:bg-muted/40">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 cursor-pointer rounded border-input accent-destructive"
                        checked={selected.has(t.table)}
                        onChange={(e) => toggleTable(t.table, e.target.checked)}
                      />
                      <span>{t.table}</span>
                      {extraFromCascade.includes(t.table) && <Badge variant="warning">{uiText("auto (linked)", "auto (linked)")}</Badge>}
                    </span>
                    <span className="text-muted-foreground">{t.rows}</span>
                  </label>
                ))}
              </div>
            )}
            {selected.size > 0 && (
              <div className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
                <p className="font-semibold">
                  {uiText(`Selected: ${selected.size} table(s). Total with linked data: ${closure.length} table(s), ${closureRowCount} rows.`, `Select kiye: ${selected.size} table(s). Linked data ke saath total: ${closure.length} table(s), ${closureRowCount} rows.`)}
                </p>
                {extraFromCascade.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    {uiText(`Also deleted automatically (linked data): ${extraFromCascade.join(", ")}`, `Automatically bhi delete hoga (linked data): ${extraFromCascade.join(", ")}`)}
                  </p>
                )}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("Reason (required, 10-500 characters)", "Reason (zaroori, 10-500 characters)")}</label>
              <textarea
                className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
                rows={2}
                value={selReason}
                onChange={(e) => setSelReason(e.target.value)}
                placeholder={uiText("e.g. Re-testing the menu catalog, clearing old test items", "jaise: Menu catalog dobara test kar rahe hain, purane test items clear kar rahe hain")}
                maxLength={500}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {uiText(`Type the exact phrase to confirm: "${SELECTIVE_CONFIRMATION_PHRASE}"`, `Confirm karne ke liye exact phrase type karein: "${SELECTIVE_CONFIRMATION_PHRASE}"`)}
              </label>
              <p className="mb-1.5 text-xs font-medium text-warning">
                {uiText("This will delete ONLY the tables you selected above (plus any linked data shown) — everything else is left untouched.", "Ye SIRF upar selected tables delete karega (aur linked data) — baaki sab untouched rahega.")}
              </p>
              <Input value={selPhrase} onChange={(e) => setSelPhrase(e.target.value)} placeholder={SELECTIVE_CONFIRMATION_PHRASE} />
              {selPhrase.length > 0 && !selPhraseMatches && <p className="mt-1 text-xs text-destructive">{uiText("Phrase does not match", "Phrase match nahi karta")}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
              <Button variant="destructive" onClick={runSelectiveDelete} disabled={!canSubmitSelective}>
                <Trash2 /> {uiText("Delete Selected Tables", "Selected Tables Delete Karo")}
              </Button>
              {selStatus === "loading" && <Badge variant="warning">{uiText("Deleting…", "Delete ho raha hai…")}</Badge>}
              {selStatus === "done" && selResult && (
                <div className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-1.5 text-sm font-medium text-success">
                  <CheckCircle2 className="size-4" />
                  {uiText(`Done — ${selResult.tablesReset} tables deleted (${selResult.tableNames.join(", ")}). Backup: ${selResult.backupFilePath}`, `Ho gaya — ${selResult.tablesReset} tables delete hui (${selResult.tableNames.join(", ")}). Backup: ${selResult.backupFilePath}`)}
                </div>
              )}
              {selStatus === "error" && (
                <div className="flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-sm font-medium text-destructive">
                  <XCircle className="size-4" /> {selErrorMessage || uiText("Delete failed", "Delete fail ho gaya")}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-chart-2/20 bg-chart-2/10 text-chart-2">
                <History className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle>{uiText("Reset history", "Reset history")}</CardTitle>
                <CardDescription>{uiText("Every past reset, kept forever — never wiped by a future reset.", "Har past reset, hamesha ke liye rakha gaya — kisi future reset se nahi mitega.")}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {preview && preview.history.length === 0 && <p className="text-sm text-muted-foreground">{uiText("No resets yet.", "Abhi koi reset nahi hua.")}</p>}
            {preview && preview.history.length > 0 && (
              <div className="space-y-2">
                {preview.history.map((h) => (
                  <div key={h.id} className="rounded-md border border-border/70 p-3 text-sm">
                    <div className="flex items-center gap-2 font-medium">
                      <ShieldCheck className="size-4 text-success" />
                      {h.performedByName} — {new Date(h.performedAt).toLocaleString()}
                      <Badge variant={h.scope === "SELECTIVE" ? "warning" : "destructive"}>{h.scope === "SELECTIVE" ? uiText("Selected tables", "Selected tables") : uiText("Everything", "Everything")}</Badge>
                    </div>
                    <p className="mt-1 text-muted-foreground">{h.reason}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {uiText(`${h.tablesReset} tables reset · Backup: ${h.backupFilePath}`, `${h.tablesReset} tables reset · Backup: ${h.backupFilePath}`)}
                    </p>
                    {h.scope === "SELECTIVE" && h.tableNames && h.tableNames.length > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">{uiText(`Tables: ${h.tableNames.join(", ")}`, `Tables: ${h.tableNames.join(", ")}`)}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
