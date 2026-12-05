import { randomUUID } from "crypto";
import { exec } from "child_process";
import { mkdir } from "fs/promises";
import path from "path";
import { desc, sql } from "drizzle-orm";
import { systemResets } from "@/db/schema/factory-reset";
import type { Executor } from "./auth";
import { assertOwner, HttpError, type Identity } from "./permissions";

// Owner-only "Factory Reset / Fresh Start" (Dec 2026 Owner request): wipe
// every real transaction/catalog table in one irreversible action while
// keeping a small, explicitly-named set of setup/identity tables intact.
// Owner's exact scope decision this session: Branches, Users (+ sessions,
// so nobody is logged out by their own reset), Shift window configuration
// (branch_shifts — NOT shift_runs/shift_handovers, those are real history),
// and WhatsApp/ChatXFlow settings (the whole `settings` table — confirmed
// it holds ONLY WhatsApp/ChatXFlow keys, nothing else) all stay SAFE.
// Everything else — menu/recipes, vendors, raw materials, every
// warehouse's stock/transactions, every branch's inventory, every POS
// order (Fast Food/Dine-in/Bar), every Accounts transaction, tasks,
// customers — is wiped, confirmed explicitly across 3 separate `clarify`
// rounds. `system_resets` itself is always kept so a reset can never erase
// the record that a reset happened.
export const KEEP_TABLES = [
  "users",
  "sessions",
  "login_attempts",
  "branches",
  "branch_shifts",
  "settings",
  "system_resets",
] as const;

export const CONFIRMATION_PHRASE = "RESET EVERYTHING";

export async function listResettableTables(tx: Executor): Promise<string[]> {
  const result = await tx.execute(
    sql`select tablename from pg_tables where schemaname = 'public' order by tablename`
  );
  const rows = result.rows as Array<{ tablename: string }>;
  return rows.map((r) => r.tablename).filter((name) => !(KEEP_TABLES as readonly string[]).includes(name));
}

// Preview: how many rows currently sit in every table that WOULD be wiped,
// so the Owner sees a real number before typing the confirmation phrase —
// never let them confirm a count they can't see first.
export async function previewFactoryReset(tx: Executor, actor: Identity) {
  assertOwner(actor);
  const tables = await listResettableTables(tx);
  const counts = await Promise.all(
    tables.map(async (name) => {
      const result = await tx.execute(sql.raw(`select count(*)::int as count from "${name}"`));
      const row = (result.rows as Array<{ count: number }>)[0];
      return { table: name, rows: row?.count ?? 0 };
    })
  );
  const totalRows = counts.reduce((sum, c) => sum + c.rows, 0);
  const history = await tx
    .select()
    .from(systemResets)
    .orderBy(desc(systemResets.performedAt))
    .limit(20);
  return { keepTables: [...KEEP_TABLES], tables: counts, totalRows, history };
}

// Takes a real `pg_dump` snapshot of the WHOLE database (every table,
// including the ones about to be kept) before anything is deleted — the
// one safety net the Owner explicitly asked for. Writes outside `public/`
// and outside git (see `.gitignore`'s `factory-reset-backups/` entry).
// Throws (never swallows) if pg_dump isn't installed or fails — a reset
// NEVER proceeds without a successful backup first.
async function takeBackup(): Promise<string> {
  const dir = path.join(process.cwd(), "factory-reset-backups");
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `factory-reset-${stamp}.sql`);
  const { PGHOST = "localhost", PGPORT = "5432", PGUSER = "postgres", PGPASSWORD = "", PGDATABASE = "restaurant_erp" } = process.env;
  // PGDUMP_BIN lets a local/QA environment point at a non-PATH pg_dump
  // (e.g. a Docker-container wrapper script on a dev machine with no
  // native Postgres client installed) without affecting production,
  // which always has a real `pg_dump` on PATH and never sets this.
  const pgDumpBin = process.env.PGDUMP_BIN || "pg_dump";
  // `exec` (not `execFile`) with manually-quoted args: on Windows, a
  // `.cmd`/`.bat` PGDUMP_BIN override cannot be spawned directly without
  // a shell (Node's own Windows security fix), and every argument here —
  // including the file path, which legitimately contains a space on this
  // project's own Windows dev box ("E:\restaurant erp\...") — must be
  // quoted by hand since shell-mode does no escaping of its own. On the
  // real Linux VPS, `pgDumpBin` is a bare `pg_dump` with no spaces in any
  // argument, so this exact same code path behaves identically to a
  // plain unquoted exec.
  const quote = (value: string) => (/\s/.test(value) ? `"${value}"` : value);
  const args = ["-h", PGHOST, "-p", PGPORT, "-U", PGUSER, "-d", PGDATABASE, "-f", file, "--no-owner", "--no-privileges"];
  const command = [quote(pgDumpBin), ...args.map(quote)].join(" ");
  await new Promise<void>((resolve, reject) => {
    exec(
      command,
      { env: { ...process.env, PGPASSWORD }, timeout: 10 * 60 * 1000 },
      (error) => {
        if (error) reject(error);
        else resolve();
      }
    );
  });
  return file;
}

export interface FactoryResetInput {
  confirmationPhrase: unknown;
  reason: unknown;
}

export function validateFactoryResetInput(input: FactoryResetInput): { reason: string } {
  if (input.confirmationPhrase !== CONFIRMATION_PHRASE) {
    throw new HttpError(400, `Type the exact phrase "${CONFIRMATION_PHRASE}" to confirm`);
  }
  if (typeof input.reason !== "string" || input.reason.trim().length < 10 || input.reason.trim().length > 500) {
    throw new HttpError(400, "Reason must be 10-500 characters — explain why this reset is happening");
  }
  return { reason: input.reason.trim() };
}

// The real, irreversible action. MUST be called from inside `mutate()`'s
// transaction (same advisory-lock discipline as every other foundation
// mutation in this app) so no concurrent write can land between the
// backup and the truncate. The backup itself runs BEFORE this function is
// even called (it is not transactional — it's an external pg_dump process
// — see the route handler), so a failed backup never leaves a half-done
// reset.
export async function performFactoryReset(
  tx: Executor,
  actor: Identity,
  input: FactoryResetInput,
  backupFilePath: string
) {
  assertOwner(actor);
  const { reason } = validateFactoryResetInput(input);
  const tables = await listResettableTables(tx);
  if (tables.length === 0) throw new HttpError(409, "Nothing to reset — every table is already on the keep list");
  // One statement, not a loop: TRUNCATE ... CASCADE resolves every foreign
  // key relationship among the listed tables itself, so there is no
  // dependency-ordering problem to get wrong by hand.
  const tableList = tables.map((name) => `"${name}"`).join(", ");
  await tx.execute(sql.raw(`truncate table ${tableList} restart identity cascade`));
  const [row] = await tx
    .insert(systemResets)
    .values({
      id: randomUUID(),
      performedBy: actor.id,
      performedByName: actor.name,
      reason,
      tablesReset: tables.length,
      backupFilePath,
    })
    .returning();
  return { resetId: row.id, tablesReset: tables.length, backupFilePath };
}

export { takeBackup };
