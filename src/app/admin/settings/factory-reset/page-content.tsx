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
import { AlertTriangle, CheckCircle2, XCircle, ShieldCheck, Trash2, History, DatabaseBackup } from "lucide-react";

const CONFIRMATION_PHRASE = "RESET EVERYTHING";

interface TableCount {
  table: string;
  rows: number;
}
interface ResetHistoryRow {
  id: string;
  performedByName: string;
  reason: string;
  tablesReset: number;
  backupFilePath: string;
  performedAt: string;
}
interface Preview {
  keepTables: string[];
  tables: TableCount[];
  totalRows: number;
  history: ResetHistoryRow[];
}

export default function FactoryResetPage() {
  const uiText = useUiCopy();
  const { confirm, ConfirmHost } = useConfirm();
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [loadError, setLoadError] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [phrase, setPhrase] = React.useState("");
  const [status, setStatus] = React.useState<"idle" | "loading" | "done" | "error">("idle");
  const [errorMessage, setErrorMessage] = React.useState("");
  const [result, setResult] = React.useState<{ tablesReset: number; backupFilePath: string } | null>(null);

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
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                <DatabaseBackup className="h-5 w-5" />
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
                    </div>
                    <p className="mt-1 text-muted-foreground">{h.reason}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{uiText(`${h.tablesReset} tables reset · Backup: ${h.backupFilePath}`, `${h.tablesReset} tables reset · Backup: ${h.backupFilePath}`)}</p>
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
