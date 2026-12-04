// Minimal installability service worker, shared by the Waiter/Kitchen/POS
// installable apps. Each page registers this with its own `scope` (e.g.
// /waiter/), so the browser treats each as a separately installable app.
// Deliberately does not cache API responses — this ERP always needs live,
// server-verified data; a stale cached response is worse than a network error.
const OFFLINE_CACHE = "offline-v1";
self.addEventListener("install", (event) => {
  self.skipWaiting();
  // The ONE thing worth caching: a tiny static "no connection" page, so a
  // staff tablet on dead Wi-Fi/mobile data shows a clear message instead of
  // the browser's own blank error screen. Never cached: anything else.
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.add("/offline.html")));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== OFFLINE_CACHE).map((k) => caches.delete(k)))),
  ]));
});
self.addEventListener("fetch", (event) => {
  // Only full-page navigations get the offline fallback; API/asset fetches
  // stay pure pass-through (no caching, no interception) exactly as before.
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
});
