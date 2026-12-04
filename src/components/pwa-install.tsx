"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useUiCopy } from "@/lib/ui-copy";

/** Registers the shared service worker scoped to this one route and offers an
 * install button where the browser supports it (Chrome/Edge/Android). Safari/
 * iOS never fires beforeinstallprompt — those users get manual instructions
 * instead, surfaced by the App Downloads page, not here.
 *
 * Dec 2026: also detects when a NEWER build has taken over this tab's
 * service-worker control while the page was open (a new deploy landed) and
 * shows a plain "Update available" banner with a refresh button — an
 * installed PWA on a tablet can otherwise sit open for days running old
 * JS/CSS from before the last deploy, with no other way for staff to know a
 * refresh would fix it. Checks for an update whenever the tab regains focus
 * (registration.update()), the standard way to catch an update without
 * waiting for the browser's own ~24h background check. */
export function PwaInstall({ scope }: { scope: string }) {
  const uiText = useUiCopy();
  const [installEvent, setInstallEvent] = React.useState<Event & { prompt?: () => void } | null>(null);
  const [installed, setInstalled] = React.useState(false);
  const [updateAvailable, setUpdateAvailable] = React.useState(false);

  React.useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let registration: ServiceWorkerRegistration | undefined;
    navigator.serviceWorker.register("/sw.js", { scope }).then((reg) => { registration = reg; }).catch(() => {});

    // sw.js calls skipWaiting()+clients.claim() unconditionally, so a new SW
    // version always takes over immediately once installed — "controllerchange"
    // firing (while this page already had a controller, i.e. not the very
    // first install) means a newer deploy just activated under this tab.
    let hadController = Boolean(navigator.serviceWorker.controller);
    function onControllerChange() {
      if (hadController) setUpdateAvailable(true);
      hadController = true;
    }
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    function onVisible() { if (document.visibilityState === "visible") registration?.update().catch(() => {}); }
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [scope]);

  React.useEffect(() => {
    function onPrompt(event: Event) { event.preventDefault(); setInstallEvent(event); }
    function onInstalled() { setInstalled(true); setInstallEvent(null); }
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  return <>
    {updateAvailable && <div role="status" className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
      <span>{uiText("A newer version is ready.", "Ek naya version taiyaar hai.")}</span>
      <Button size="sm" onClick={() => window.location.reload()}>{uiText("Refresh", "Refresh karein")}</Button>
    </div>}
    {!installed && installEvent && <Button
      size="sm"
      variant="outline"
      onClick={() => { (installEvent as unknown as { prompt: () => void }).prompt(); }}
    >{uiText("Install this app", "Ye app install karein")}</Button>}
  </>;
}
