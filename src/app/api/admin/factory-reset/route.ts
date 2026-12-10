import { requireIdentity, mutate } from "@/lib/server/auth";
import { db } from "@/db/client";
import { assertOwner } from "@/lib/server/permissions";
import { api, body, json } from "@/lib/server/http";
import {
  previewFactoryReset,
  performFactoryReset,
  performSelectiveReset,
  takeBackup,
  validateFactoryResetInput,
  CONFIRMATION_PHRASE,
  SELECTIVE_CONFIRMATION_PHRASE,
} from "@/lib/server/factory-reset";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: preview — real row counts per table that WOULD be wiped, the kept
// tables list, FK edges (so the UI can show "selecting this also deletes:
// ..." live), and the reset history. Owner-only, read-only, no side effect
// — plain `db`, not `mutate()` (that helper's same-origin check and global
// advisory lock are for mutations, not a read-only preview).
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertOwner(actor);
    const preview = await previewFactoryReset(db, actor);
    return json(preview);
  });
}

// POST: the real, irreversible action. A body WITH a `tables` array runs a
// SELECTIVE delete (only those tables + their FK-cascade dependents); a
// body with no `tables` field runs the original FULL reset (everything
// except the keep list) — same confirmation phrase + reason + backup
// discipline either way. Takes a full pg_dump backup FIRST (outside the DB
// transaction — a failed backup must never be followed by a truncate),
// then wipes inside one locked transaction, then records the result in
// system_resets.
export async function POST(request: Request) {
  return api(async () => {
    const actor = await requireIdentity(request);
    assertOwner(actor);
    const payload = await body(request);
    // Validate the confirmation phrase + reason BEFORE taking a real
    // pg_dump backup — a typo'd phrase or too-short reason should never
    // cost a full database dump, only a genuinely confirmed reset does.
    // Selective delete (a `tables` array present) uses its OWN, smaller-
    // blast-radius confirmation phrase — never the full-wipe one.
    const isSelective = Array.isArray(payload.tables);
    validateFactoryResetInput({ confirmationPhrase: payload.confirmationPhrase, reason: payload.reason }, isSelective ? SELECTIVE_CONFIRMATION_PHRASE : CONFIRMATION_PHRASE);
    const backupFilePath = await takeBackup();
    const result = await mutate(request, async (tx, who) =>
      isSelective
        ? performSelectiveReset(
            tx,
            who,
            { confirmationPhrase: payload.confirmationPhrase, reason: payload.reason, tables: payload.tables },
            backupFilePath
          )
        : performFactoryReset(tx, who, { confirmationPhrase: payload.confirmationPhrase, reason: payload.reason }, backupFilePath)
    );
    return json({ ok: true, ...result });
  });
}
