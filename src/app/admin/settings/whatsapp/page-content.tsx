"use client";
import { useUiCopy } from "@/lib/ui-copy";

import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Save } from "lucide-react";

export default function WhatsAppSettingsPage() {
  const uiText = useUiCopy();
  const [token, setToken] = React.useState("");
  const [phoneNumber, setPhoneNumber] = React.useState("");
  const [baseUrl, setBaseUrl] = React.useState("https://chatxflow.online");
  const [communityUrl, setCommunityUrl] = React.useState("");
  const [appPublicUrl, setAppPublicUrl] = React.useState("");
  const [hasToken, setHasToken] = React.useState(false);
  const [tokenMasked, setTokenMasked] = React.useState("");
  const [triggers, setTriggers] = React.useState<Record<string, boolean>>({});
  const [status, setStatus] = React.useState<"idle" | "loading" | "saved" | "error">("idle");

  const TRIGGER_LABELS: { key: string; label: string; help: string }[] = [
    { key: "taskReminder", label: uiText("Task reminders"), help: uiText("Staff ko unka recurring task due hone par WhatsApp reminder.") },
    { key: "taskEscalation", label: uiText("Overdue task escalation"), help: uiText("Branch Manager/Owner ko alert jab koi task 30+ minute se overdue ho.") },
    { key: "dailySummary", label: uiText("Daily ~8AM summary"), help: uiText("Har branch ke Manager/Owner ko roz subah sales/stock/overdue ka summary.") },
    { key: "indentApproval", label: uiText("Indent approval ping"), help: uiText("Jab koi indent unusual spike ki wajah se approval me ruke, Owner/approver ko alert.") },
    { key: "thankYou", label: uiText("Customer order thank-you"), help: uiText("Har paid order ke baad customer ko thank-you WhatsApp (phone capture hone par).") },
  ];

  React.useEffect(() => {
    fetch("/api/admin/settings/whatsapp")
      .then((r) => r.json())
      .then((data) => {
        setHasToken(data.hasToken);
        setTokenMasked(data.tokenMasked);
        setPhoneNumber(data.phoneNumber);
        setBaseUrl(data.baseUrl);
        setCommunityUrl(data.communityUrl ?? "");
        setAppPublicUrl(data.appPublicUrl ?? "");
        setTriggers(data.triggers ?? {});
      })
      .catch(() => undefined);
  }, []);

  async function save() {
    setStatus("loading");
    const res = await fetch("/api/admin/settings/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, phoneNumber, baseUrl, communityUrl, appPublicUrl, triggers }),
    });
    setStatus(res.ok ? "saved" : "error");
  }

  return (
    <AppShell activeHref="/admin/settings/whatsapp">
      <PageHeader
        title={uiText("WhatsApp Settings (ChatXFlow)")}
        description={uiText("ChatXFlow par apna WhatsApp QR scan se connect karein, phir yahan Developer API Token paste karein.")}
      />

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>{uiText("ChatXFlow configuration")}</CardTitle>
          <CardDescription>
            {uiText(" Base URL sirf https://chatxflow.online ho sakta hai — custom hosts allowed nahi hain (security pin, matches Pro ERP's same restriction). ")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {uiText(" API Token ")}{hasToken && <Badge variant="success" className="ml-2">{uiText("Configured: ")}{tokenMasked}</Badge>}
            </label>
            <input
              type="password"
              placeholder={hasToken ? uiText("Leave blank to keep existing token") : uiText("Paste ChatXFlow Developer API Token")}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("WhatsApp Phone Number")}</label>
            <input
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder={uiText("919876543210")}
              className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("Base URL")}</label>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("WhatsApp Community link (optional)", "WhatsApp Community link (optional)")}</label>
            <input
              value={communityUrl}
              onChange={(e) => setCommunityUrl(e.target.value)}
              placeholder={uiText("https://chat.whatsapp.com/...")}
              className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">{uiText("Only offered voluntarily on the receipt thank-you message — no one is ever auto-added; leave blank to not offer it at all.", "Sirf receipt thank-you message mein voluntarily offer hota hai — koi bhi auto-add nahi hota; khali chhodo to offer bhi nahi hoga.")}</p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("App public URL (for the opt-out link)", "App public URL (opt-out link ke liye)")}</label>
            <input
              value={appPublicUrl}
              onChange={(e) => setAppPublicUrl(e.target.value)}
              placeholder={uiText("https://your-restaurant-erp.example.com")}
              className="w-full rounded-md border border-input bg-card px-3 py-1.5 text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">{uiText("Printed on every customer WhatsApp message so they can stop future messages. Leave blank and no opt-out link is included yet.", "Har customer WhatsApp message par print hota hai taaki wo future messages band kar sakein. Khali chhoda to opt-out link include nahi hoga.")}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={save} disabled={status === "loading"}>
              <Save /> {uiText(" Save Settings ")}</Button>
            {status === "saved" && (
              <span className="flex items-center gap-1 text-sm text-success">
                <CheckCircle2 className="size-4" /> {uiText(" Saved ")}</span>
            )}
            {status === "error" && <span className="text-sm text-destructive">{uiText("Save failed — DB not connected yet?")}</span>}
          </div>
        </CardContent>
      </Card>

      <Card className="max-w-xl mt-4">
        <CardHeader>
          <CardTitle>{uiText("Automated WhatsApp messages")}</CardTitle>
          <CardDescription>
            {uiText("Yeh sab automatically chalte hain — yahan se individually on/off kar sakte hain. Off karne par wo message kabhi nahi jaayega, bas purane behavior se badlav nahi hoga jab tak aap khud toggle na karein.", "These all run automatically — switch each one on/off here. Turning one off means that message will never be sent; nothing changes until you toggle it yourself.")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {TRIGGER_LABELS.map(({ key, label, help }) => (
            <label key={key} className={`flex items-start gap-2 rounded-md border p-2 transition-colors ${triggers[key] !== false ? "border-success/30 bg-success/5" : "border-input"}`}>
              <input
                type="checkbox"
                className="mt-0.5"
                checked={triggers[key] !== false}
                onChange={(e) => setTriggers((prev) => ({ ...prev, [key]: e.target.checked }))}
              />
              <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{help}</span>
              </span>
            </label>
          ))}
          <div className="flex items-center gap-2 pt-1">
            <Button onClick={save} disabled={status === "loading"}>
              <Save /> {uiText(" Save Settings ")}</Button>
            {status === "saved" && (
              <span className="flex items-center gap-1 text-sm text-success">
                <CheckCircle2 className="size-4" /> {uiText(" Saved ")}</span>
            )}
          </div>
        </CardContent>
      </Card>
    </AppShell>
  );
}
