import { readFile } from "node:fs/promises";
import path from "node:path";
import { contentTypeFromExt } from "@/lib/server/local-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_UPLOADS_ROOT = path.join(process.cwd(), "public", "uploads");

// Dec 2026 (Owner decision: "VPS pr sab kuchh karo, Vercel nahi use karna
// hai") — dish photos are written to public/uploads/ at RUNTIME (after the
// app was built/started), but this Next.js build's own static file server
// only serves files that existed in public/ at build time; anything added
// later silently falls through to page routing instead of being served,
// which (with no matching route) redirected to /login. This route serves
// the exact same files directly and intentionally has NO auth check — dish
// photos are decorative/customer-facing, same trust level public/ itself
// would have given them.
export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await context.params;
  const relative = segments.join("/");
  if (relative.includes("..") || path.isAbsolute(relative)) return new Response("Not found", { status: 404 });
  try {
    const buffer = await readFile(path.join(PUBLIC_UPLOADS_ROOT, relative));
    return new Response(new Uint8Array(buffer), { status: 200, headers: { "Content-Type": contentTypeFromExt(relative), "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
