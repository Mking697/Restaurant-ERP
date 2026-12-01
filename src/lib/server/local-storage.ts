import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

// Dec 2026 (Owner decision: "VPS pr sab kuchh karo, Vercel nahi use karna
// hai") — this app runs entirely on its own self-hosted VPS (Hostinger),
// not Vercel, so @vercel/blob's hosted object storage never actually
// applied here (it requires a Vercel-managed Blob store, which this
// deployment never had — hence the long-standing "Cannot use public access
// on a private store" upload failure). Replaced with plain local-disk
// storage under this app's own directory tree:
//   - PUBLIC_ROOT  (public/uploads/...) — served automatically by Next.js's
//     own static file handling, no extra route needed. Only for genuinely
//     non-sensitive, customer-facing assets (dish photos).
//   - PRIVATE_ROOT (private-uploads/..., a sibling of public/, never inside
//     it) — NEVER web-served directly. Each private asset (task evidence,
//     purchase bill/invoice) has its own small authenticated "/file"
//     sub-route that re-runs that resource's own existing read-authorization
//     check before streaming bytes back — the same access control these
//     files already had via Vercel's signed-URL step, just backed by this
//     app's own session auth instead of a second token system.
const PUBLIC_ROOT = path.join(process.cwd(), "public", "uploads");
const PRIVATE_ROOT = path.join(process.cwd(), "private-uploads");

/** Rejects any pathname that could escape its storage root. Server-generated pathnames never contain "..", but a stored DB value is defense-in-depth-checked before every read/delete. */
function safePathname(pathname: string): string {
  const normalized = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  if (normalized.startsWith("..") || path.isAbsolute(normalized)) throw new Error("Invalid storage pathname");
  return normalized;
}

export async function writePublicFile(pathname: string, buffer: Buffer): Promise<string> {
  const safe = safePathname(pathname);
  const full = path.join(PUBLIC_ROOT, safe);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer);
  // Served via /api/uploads/... (see src/app/api/uploads/[...path]/route.ts),
  // NOT a bare /uploads/... path: this Next.js build's own public/ static
  // file server only serves files present at BUILD time, so anything
  // written here at runtime (every real upload) needs its own route.
  return `/api/uploads/${safe.split(path.sep).join("/")}`;
}

/** Accepts either a bare pathname or the "/api/uploads/..." URL writePublicFile returned — best-effort, never throws. */
export async function deletePublicFile(target: string): Promise<void> {
  try {
    const pathname = target.startsWith("/api/uploads/") ? target.slice("/api/uploads/".length) : target.startsWith("/uploads/") ? target.slice("/uploads/".length) : target;
    await unlink(path.join(PUBLIC_ROOT, safePathname(pathname)));
  } catch { /* best-effort cleanup only */ }
}

export async function writePrivateFile(pathname: string, buffer: Buffer): Promise<string> {
  const safe = safePathname(pathname);
  const full = path.join(PRIVATE_ROOT, safe);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer);
  return safe;
}

export async function readPrivateFile(pathname: string): Promise<Buffer> {
  return readFile(path.join(PRIVATE_ROOT, safePathname(pathname)));
}

/** Best-effort cleanup only — never throws. */
export async function deletePrivateFile(pathname: string): Promise<void> {
  try { await unlink(path.join(PRIVATE_ROOT, safePathname(pathname))); } catch { /* best-effort cleanup only */ }
}

const EXT_CONTENT_TYPE: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf" };
/** Fallback content-type guess from a stored pathname's extension, for private assets that don't persist their own contentType column. */
export function contentTypeFromExt(pathname: string): string {
  const ext = pathname.split(".").pop()?.toLowerCase() ?? "";
  return EXT_CONTENT_TYPE[ext] ?? "application/octet-stream";
}
