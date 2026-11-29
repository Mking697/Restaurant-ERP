// Real-use audit (Nov 2026, GAP: Password recovery). Real Postgres proof for
// scripts/reset-password.cjs — the server-shell CLI that replaces the old
// "developer hand-writes raw SQL" recovery path for a locked-out SUPER_ADMIN.
// Not an HTTP test (this is a CLI script, not a route) — spawns the real
// script as a child process against a real disposable QA database and reads
// back real DB state, exactly as a human operator would run it.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1', 'Must target the local Docker Postgres host only');
assert.equal(process.env.PGPORT, '5436', 'Must target the local Docker Postgres port only');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_.*qa.*$/, 'Disposable QA DB name required, never the shared dev DB');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const SCRIPT = path.join(__dirname, '..', 'scripts', 'reset-password.cjs');

function run(args) {
  try {
    const out = execFileSync('node', [SCRIPT, ...args], { encoding: 'utf8', env: process.env });
    return { status: 0, out };
  } catch (e) {
    return { status: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') };
  }
}

async function cleanup() {
  await pool.query(`delete from sessions where user_id = 'qa-pwdscript-owner'`);
  await pool.query(`delete from users where id = 'qa-pwdscript-owner'`);
}

async function main() {
  await cleanup();
  const oldHash = `scrypt$${crypto.randomBytes(16).toString('hex')}$${crypto.randomBytes(64).toString('hex')}`;
  await pool.query(`insert into users (id, name, email, role, status, module_access, password_hash, token_version) values ('qa-pwdscript-owner','QA PwdScript Owner','qapwdscript@example.com','SUPER_ADMIN','Active','{}',$1,'5')`, [oldHash]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ('qa-pwdscript-session','qa-pwdscript-owner','5', now() + interval '1 hour')`);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  const tooShort = run(['--email=qapwdscript@example.com', '--password=short']);
  check('(1) a password under 12 chars is refused, nothing changed', tooShort.status !== 0, tooShort.out);

  const unknown = run(['--email=nobody-qapwdscript@example.com', '--password=A Real Strong Password 2026']);
  check('(2) an unknown email is refused, nothing changed', unknown.status !== 0, unknown.out);

  const after1 = await pool.query(`select password_hash, token_version from users where id = 'qa-pwdscript-owner'`);
  check('(3) the two refused attempts above changed nothing in the DB', after1.rows[0].password_hash === oldHash && after1.rows[0].token_version === '5', after1.rows[0]);

  const ok = run(['--email=qapwdscript@example.com', '--password=A Real Strong Password 2026']);
  check('(4) a valid reset for a real account succeeds', ok.status === 0, ok.out);

  const after2 = await pool.query(`select password_hash, token_version from users where id = 'qa-pwdscript-owner'`);
  check('(5) the password hash actually changed', after2.rows[0].password_hash !== oldHash, after2.rows[0].password_hash);
  check('(6) token_version was bumped, revoking every prior session', Number(after2.rows[0].token_version) === 6, after2.rows[0]);

  const sessionRow = await pool.query(`select token_version from sessions where token_hash = 'qa-pwdscript-session'`);
  check('(7) the pre-existing session row is now stale (its stored token_version no longer matches the user)', Number(sessionRow.rows[0].token_version) !== Number(after2.rows[0].token_version), { session: sessionRow.rows[0], user: after2.rows[0] });

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
