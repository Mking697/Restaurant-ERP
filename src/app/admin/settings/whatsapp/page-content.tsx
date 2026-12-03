"use client";
import { useUiCopy } from "@/lib/ui-copy";

import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  XCircle,
  Save,
  MessageCircle,
  KeyRound,
  Phone,
  Globe2,
  Users,
  Link2,
  BellRing,
  AlarmClockCheck,
  CalendarClock,
  ClipboardCheck,
  Heart,
  Settings2,
} from "lucide-react";

const TRIGGER_ICONS: Record<string, typeof BellRing> = {
  taskReminder: BellRing,
  taskEscalation: AlarmClockCheck,
  dailySummary: CalendarClock,
  indentApproval: ClipboardCheck,
  thankYou: Heart,
};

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

  const SaveStatusIndicator = () => (
    <>
      {status === "saved" && (
        <div className="flex items-center gap-1.5 rounded-md border border-success/30 bg-success/10 px-3 py-1.5 text-sm font-medium text-success">
          <CheckCircle2 className="size-4" /> {uiText(" Saved ")}
        </div>
      )}
      {status === "error" && (
        <div className="flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-sm font-medium text-destructive">
          <XCircle className="size-4" /> {uiText("Save failed — DB not connected yet?")}
        </div>
      )}
    </>
  );

  return (
    <AppShell activeHref="/admin/settings/whatsapp">
      <PageHeader
        title={uiText("WhatsApp Settings (ChatXFlow)")}
        description={uiText("ChatXFlow par apna WhatsApp QR scan se connect karein, phir yahan Developer API Token paste karein.")}
      />

      <div className="max-w-2xl space-y-6">
        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle>{uiText("ChatXFlow configuration")}</CardTitle>
                <CardDescription>
                  {uiText(" Base URL sirf https://chatxflow.online ho sakta hai — custom hosts allowed nahi hain (security pin, matches Pro ERP's same restriction). ")}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="mb-1 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
                <span>{uiText(" API Token ")}</span>
                {hasToken && (
                  <Badge variant="success">
                    {uiText("Configured: ")}
                    {tokenMasked}
                  </Badge>
                )}
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="password"
                  placeholder={hasToken ? uiText("Leave blank to keep existing token") : uiText("Paste ChatXFlow Developer API Token")}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("WhatsApp Phone Number")}</label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder={uiText("919876543210")}
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("Base URL")}</label>
              <div className="relative">
                <Globe2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="pl-9" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("WhatsApp Community link (optional)", "WhatsApp Community link (optional)")}</label>
              <div className="relative">
                <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={communityUrl}
                  onChange={(e) => setCommunityUrl(e.target.value)}
                  placeholder={uiText("https://chat.whatsapp.com/...")}
                  className="pl-9"
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{uiText("Only offered voluntarily on the receipt thank-you message — no one is ever auto-added; leave blank to not offer it at all.", "Sirf receipt thank-you message mein voluntarily offer hota hai — koi bhi auto-add nahi hota; khali chhodo to offer bhi nahi hoga.")}</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">{uiText("App public URL (for the opt-out link)", "App public URL (opt-out link ke liye)")}</label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={appPublicUrl}
                  onChange={(e) => setAppPublicUrl(e.target.value)}
                  placeholder={uiText("https://your-restaurant-erp.example.com")}
                  className="pl-9"
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{uiText("Printed on every customer WhatsApp message so they can stop future messages. Leave blank and no opt-out link is included yet.", "Har customer WhatsApp message par print hota hai taaki wo future messages band kar sakein. Khali chhoda to opt-out link include nahi hoga.")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
              <Button onClick={save} disabled={status === "loading"}>
                <Save /> {uiText(" Save Settings ")}
              </Button>
              <SaveStatusIndicator />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-chart-2/20 bg-chart-2/10 text-chart-2">
                <Settings2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <CardTitle>{uiText("Automated WhatsApp messages")}</CardTitle>
                <CardDescription>
                  {uiText("Yeh sab automatically chalte hain — yahan se individually on/off kar sakte hain. Off karne par wo message kabhi nahi jaayega, bas purane behavior se badlav nahi hoga jab tak aap khud toggle na karein.", "These all run automatically — switch each one on/off here. Turning one off means that message will never be sent; nothing changes until you toggle it yourself.")}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {TRIGGER_LABELS.map(({ key, label, help }) => {
              const Icon = TRIGGER_ICONS[key] ?? BellRing;
              const isOn = triggers[key] !== false;
              return (
                <label
                  key={key}
                  className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${isOn ? "border-success/30 bg-success/5" : "border-input"}`}
                >
                  <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${isOn ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`} aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="block text-sm font-medium">{label}</span>
                      <Badge variant={isOn ? "success" : "secondary"}>{isOn ? uiText("Active") : uiText("Paused")}</Badge>
                    </span>
                    <span className="block text-xs text-muted-foreground">{help}</span>
                  </span>
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-input accent-success"
                    checked={isOn}
                    onChange={(e) => setTriggers((prev) => ({ ...prev, [key]: e.target.checked }))}
                  />
                </label>
              );
            })}
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
              <Button onClick={save} disabled={status === "loading"}>
                <Save /> {uiText(" Save Settings ")}
              </Button>
              <SaveStatusIndicator />
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
