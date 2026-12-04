import { readBranding } from "./branding";

export type PwaAppKey = "waiter" | "kitchen" | "pos";

const APPS: Record<PwaAppKey, { path: string; shortName: string; description: string }> = {
  waiter: { path: "/waiter", shortName: "Waiter", description: "Take table orders and send them straight to the kitchen." },
  kitchen: { path: "/kitchen", shortName: "Kitchen", description: "Live kitchen/bar preparation queue." },
  pos: { path: "/pos", shortName: "POS", description: "Billing, payments and order history." },
};

export async function buildPwaManifest(key: PwaAppKey) {
  const branding = await readBranding();
  const app = APPS[key];
  // Dec 2026 fix: /api/branding/logo serves either a tiny unscaled SVG or a
  // PNG resized only to FIT INSIDE 256x256 (never upscaled) -- so it never
  // reliably IS 192x192 or 512x512. Declaring those exact sizes for content
  // that doesn't match them is a common real cause of a missing "Install
  // this app" prompt (or a blurry/cropped home-screen icon) in Chromium
  // installability checks. /api/pwa/icon always renders a TRUE square PNG
  // at the exact declared size, for both "any" and a safe-zoned "maskable"
  // variant (Android circular/squircle icon masks need the maskable copy
  // or they crop a plain logo's edges off).
  const iconUrl = (size: 192 | 512, purpose: "any" | "maskable") =>
    `/api/pwa/icon?size=${size}&purpose=${purpose}${branding.logoUrl ? `&v=${branding.logoUrl.split("v=")[1]}` : ""}`;
  return {
    name: `${branding.name} — ${app.shortName}`,
    short_name: app.shortName,
    description: app.description,
    id: app.path,
    start_url: app.path,
    scope: app.path,
    display: "standalone" as const,
    orientation: "portrait" as const,
    background_color: "#ffffff",
    theme_color: "#0f172a",
    icons: [
      { src: iconUrl(192, "any"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: iconUrl(512, "any"), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: iconUrl(192, "maskable"), sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: iconUrl(512, "maskable"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
