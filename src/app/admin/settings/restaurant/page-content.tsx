"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BrandingFields, useBrandingError, type LogoUpload } from "@/components/branding-fields";
import { useBranding } from "@/components/branding-provider";
import { useTranslation } from "@/lib/i18n";
import { requestJson } from "@/lib/current-user";
import type { Branding } from "@/lib/branding";
export default function PageContent({initial}: {initial: Branding}) {
 const {t} = useTranslation(); const translateError = useBrandingError();
 const {setBranding} = useBranding(); const router = useRouter();
 const [name,setName] = useState(initial.name); const [logo,setLogo] = useState<LogoUpload | null>();
 const [saved,setSaved] = useState(initial); const [busy,setBusy] = useState(false); const [reading,setReading] = useState(false);
 const [error,setError] = useState(""); const [success,setSuccess] = useState(false);
 async function submit(event: FormEvent) {
  event.preventDefault(); if (busy || reading) return; setBusy(true); setError(""); setSuccess(false);
  try { const value = await requestJson<Branding>("/api/admin/settings/restaurant", {method:"POST",body:JSON.stringify({restaurantName:name,...(logo === undefined ? {} : {logo})})}); setSaved(value); setName(value.name); setLogo(undefined); setBranding(value); setSuccess(true); router.refresh(); }
  catch(error) { setError(error instanceof Error ? error.message : ""); }
  finally { setBusy(false); }
 }
 return <AppShell activeHref="/admin/settings/restaurant"><h1 className="text-2xl font-semibold">{t("Restaurant Settings", "Restaurant ki Settings")}</h1><p className="mt-2 text-sm text-muted-foreground">{t("Owner only. This name and logo appear for all branches, on sign-in and in the browser tab.", "Sirf Owner. Yeh naam aur logo saari branches, login aur browser tab par dikhenge.")}</p>
 <form onSubmit={submit} className="mt-6 max-w-lg space-y-4 rounded-xl border bg-card p-5"><BrandingFields name={name} onName={setName} logoUrl={saved.logoUrl} logo={logo} onLogo={setLogo} onBusy={setReading} disabled={busy}/>
 {error && <p role="alert" className="text-sm text-destructive">{translateError(error)}</p>}{success && <p role="status" className="rounded-md bg-success/10 px-3 py-2 text-sm text-success">{t("Restaurant branding saved.", "Restaurant ka naam aur logo save ho gaye.")}</p>}
 <button disabled={busy || reading} className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">{busy ? t("Saving…", "Save ho raha hai…") : t("Save restaurant", "Restaurant save karein")}</button></form>
 {/* Dec 2026 (App Downloads improvement #4): preview exactly what the Waiter/Kitchen/POS
     installable-app home-screen icon will look like, BEFORE/AFTER a logo change --
     these images are the real /api/pwa/icon output, not a mockup. */}
 <div className="mt-6 max-w-lg rounded-xl border bg-card p-5">
   <h2 className="text-sm font-medium">{t("App icon preview", "App Icon Preview")}</h2>
   <p className="mt-1 text-xs text-muted-foreground">{t("This is the icon staff will see on their phone's home screen after installing Waiter/Kitchen/POS.", "Waiter/Kitchen/POS install karne ke baad staff ke phone ke home screen par yahi icon dikhega.")}</p>
   <div className="mt-3 flex items-end gap-4">
     <div className="text-center">
       <img src={`/api/pwa/icon?size=192&purpose=any&v=${encodeURIComponent(saved.logoUrl ?? "default")}`} alt="" width={64} height={64} className="rounded-lg border bg-white" />
       <p className="mt-1 text-[11px] text-muted-foreground">{t("Normal", "Normal")}</p>
     </div>
     <div className="text-center">
       <img src={`/api/pwa/icon?size=192&purpose=maskable&v=${encodeURIComponent(saved.logoUrl ?? "default")}`} alt="" width={64} height={64} className="rounded-full border bg-white" />
       <p className="mt-1 text-[11px] text-muted-foreground">{t("Android (circular)", "Android (circular)")}</p>
     </div>
   </div>
 </div>
 </AppShell>;
}
