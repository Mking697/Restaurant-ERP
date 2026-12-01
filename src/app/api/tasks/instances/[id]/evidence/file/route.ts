import { db } from "@/db/client";
import { requireIdentity } from "@/lib/server/auth";
import { api } from "@/lib/server/http";
import { HttpError } from "@/lib/server/permissions";
import { getTaskProof, loadInstanceForEvidence } from "@/lib/server/tasks";
import { contentTypeFromExt, readPrivateFile } from "@/lib/server/local-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dec 2026 (Owner decision: "VPS pr sab kuchh karo, Vercel nahi use karna
// hai") — replaces the Vercel Blob signed-URL step with this app's own
// session auth: re-runs the EXACT SAME read-authorization check the
// metadata GET (../route.ts) already performs, then streams the photo
// bytes straight from local disk. No caching headers beyond private, since
// this is access-controlled evidence, not a public asset.
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await context.params;
    const actor = await requireIdentity(request);
    await loadInstanceForEvidence(db, actor, id, "read");
    const proof = await getTaskProof(db, id);
    if (!proof) throw new HttpError(404, "No evidence uploaded for this task");
    const buffer = await readPrivateFile(proof.photoUrl);
    return new Response(new Uint8Array(buffer), { status: 200, headers: { "Content-Type": contentTypeFromExt(proof.photoUrl), "Cache-Control": "private, no-store" } });
  });
}
