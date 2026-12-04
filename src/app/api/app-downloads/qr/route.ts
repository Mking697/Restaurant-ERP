import QRCode from "qrcode";
import { requireIdentity } from "@/lib/server/auth";
import { api } from "@/lib/server/http";
import { assertAnyModule, HttpError } from "@/lib/server/permissions";
import type { ModuleKey } from "@/lib/moduleAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (App Downloads improvement #3): a per-app QR code so staff can
// scan-to-open on their OWN phone/tablet instead of typing a URL -- same
// gated-by-module access as the App Downloads page itself (not public; the
// code only ever encodes an already-protected-login URL, but access to
// generating it still follows the same module grants as the app it points to).
const APPS: Record<string, { path: string; modules: ModuleKey[] }> = {
  waiter: { path: "/waiter", modules: ["POS_WAITER", "POS_CASHIER"] },
  kitchen: { path: "/kitchen", modules: ["POS_KITCHEN", "POS_CASHIER"] },
  pos: { path: "/pos", modules: ["POS_CASHIER"] },
};

export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    const key = new URL(request.url).searchParams.get("app") ?? "";
    const app = APPS[key];
    if (!app) throw new HttpError(400, "Unknown app");
    assertAnyModule(actor, app.modules);

    const origin = process.env.APP_ORIGIN || new URL(request.url).origin;
    const png = await QRCode.toBuffer(`${origin}${app.path}`, { errorCorrectionLevel: "M", margin: 1, width: 240 });
    return new Response(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
    });
  });
}
