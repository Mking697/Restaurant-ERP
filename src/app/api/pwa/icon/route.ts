import sharp from "sharp";
import { readBrandingValues } from "@/lib/server/branding";
import { HttpError } from "@/lib/server/permissions";
import { api } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 ("App Downloads" installable-PWA fix): the manifest built by
// pwa-manifest.ts used to declare fixed icon sizes (192x192 / 512x512) while
// actually serving /api/branding/logo's raw content -- an SVG with no real
// pixel size when no logo is uploaded, or an uploaded PNG resized only to
// fit INSIDE a 256x256 box (branding-input.ts's normalizeLogo, "withoutEnlargement")
// so a small uploaded logo stays small. A manifest icon that lies about its
// own size is a common real-world cause of "Install this app" never
// appearing, or an installed app showing a blurry/cropped home-screen icon.
// This route always renders a TRUE size=192 or size=512 square PNG, so the
// declared <-> actual size always match exactly, regardless of what the
// Owner uploaded (or didn't).
const FALLBACK_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#b45309"/><path d="M18 14v16m7-16v16m0-16v16q0 8 14 8v14M45 14v38m0-38q-12 10-8 23h8" fill="none" stroke="white" stroke-width="4"/></svg>'
);

// 180 is Apple's recommended apple-touch-icon size (iOS "Add to Home
// Screen" never reads the Web App Manifest's icons -- only this).
const VALID_SIZES = new Set([180, 192, 512]);

export async function GET(request: Request) {
  return api(async () => {
    const url = new URL(request.url);
    const size = Number(url.searchParams.get("size"));
    const purpose = url.searchParams.get("purpose") === "maskable" ? "maskable" : "any";
    if (!VALID_SIZES.has(size)) throw new HttpError(400, "size must be 192 or 512");

    const values = await readBrandingValues();
    const logo = values.RESTAURANT_LOGO;
    const source = logo ? Buffer.from(logo, "base64") : FALLBACK_SVG;

    // Android/other platforms crop a "maskable" icon into a circle/squircle/
    // rounded-square, cutting up to ~20% off every edge -- so maskable
    // content is shrunk into a safe zone, leaving a solid background to
    // absorb whatever the mask crops away. "any" purpose uses the full canvas
    // since it is never cropped.
    const contentSize = purpose === "maskable" ? Math.round(size * 0.7) : size;
    const resized = await sharp(source)
      .resize({ width: contentSize, height: contentSize, fit: "contain", background: "#ffffff" })
      .png()
      .toBuffer();

    const png = await sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } })
      .composite([{ input: resized, gravity: "center" }])
      .png()
      .toBuffer();

    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        // Branding rarely changes; a short cache is enough for installs to
        // read a consistent icon within one session without ever serving a
        // meaningfully stale one for long.
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
