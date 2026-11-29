// Real-use audit (Nov 2026, GAP: "USER_ADMIN/BRANCH_ADMIN module revocation
// is cosmetic only — server routes authorize by role, not moduleAccess").
// Real HTTP+PostgreSQL proof that a Branch Manager WITHOUT the USER_ADMIN
// grant can no longer reach /api/users (previously only the nav link was
// hidden, the API itself stayed open to any Branch Manager); same for
// BRANCH_ADMIN and /api/branches/[id]. A Branch Manager WITH the grant
// still works exactly as before — this is a tightening, not a new wall for
// a legitimately-delegated admin.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1', 'Must target the local Docker Postgres host only');
assert.equal(process.env.PGPORT, '5436', 'Must target the local Docker Postgres port only');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_.*qa.*$/, 'Disposable QA DB name required, never the shared dev DB');
assert.ok(process.env.BASE_URL, 'Explicit dedicated QA app required');
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:', 'QA app must be loopback-only');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = { branch: 'qa-sec-branch', noGrantMgr: 'qa-sec-nogrant', grantedMgr: 'qa-sec-granted' };
const tokens = { noGrantMgr: crypto.randomBytes(32).toString('hex'), grantedMgr: crypto.randomBytes(32).toString('hex') };
const cookies = { noGrantMgr: `restaurant_session=${tokens.noGrantMgr}`, grantedMgr: `restaurant_session=${tokens.grantedMgr}` };

async function req(cookie, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.noGrantMgr, ids.grantedMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.noGrantMgr, ids.grantedMgr]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA Sec Branch','QASEC','0','0')`, [ids.branch]);
  // A Branch Manager the Owner has NOT granted USER_ADMIN/BRANCH_ADMIN to — module_access is empty, matching a real Owner unchecking both boxes.
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Sec No-Grant Manager','+255700000960','BRANCH_MANAGER',$2,'Active','{}')`, [ids.noGrantMgr, ids.branch]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(tokens.noGrantMgr), ids.noGrantMgr]);
  // A Branch Manager the Owner HAS explicitly granted both to — must keep working exactly as before.
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Sec Granted Manager','+255700000961','BRANCH_MANAGER',$2,'Active','{USER_ADMIN,BRANCH_ADMIN}')`, [ids.grantedMgr, ids.branch]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(tokens.grantedMgr), ids.grantedMgr]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (a) a Branch Manager WITHOUT the USER_ADMIN grant can no longer read/create users — this is the exact fixed gap ---
  const listUsersNoGrant = await req(cookies.noGrantMgr, 'GET', `/api/users?branchId=${ids.branch}`);
  check('(a0) GET /api/users is rejected (403) for a Branch Manager without the USER_ADMIN grant', listUsersNoGrant.status === 403, listUsersNoGrant.json);
  const createUserNoGrant = await req(cookies.noGrantMgr, 'POST', '/api/users', { name: 'Should Not Be Created', phoneE164: '+255700000962', role: 'CASHIER', branchId: ids.branch, password: 'a-valid-password-123', moduleAccess: [] });
  check('(a1) POST /api/users is rejected (403) for the same Branch Manager', createUserNoGrant.status === 403, createUserNoGrant.json);

  // --- (b) the SAME Branch Manager also cannot edit their own branch without the BRANCH_ADMIN grant ---
  const editBranchNoGrant = await req(cookies.noGrantMgr, 'PATCH', `/api/branches/${ids.branch}`, { name: 'Renamed By No-Grant Manager' });
  check('(b0) PATCH /api/branches/[id] is rejected (403) for a Branch Manager without the BRANCH_ADMIN grant', editBranchNoGrant.status === 403, editBranchNoGrant.json);
  const branchRow = (await pool.query(`select name from branches where id = $1`, [ids.branch])).rows[0];
  check('(b1) the branch name was NOT actually changed by the rejected request', branchRow.name === 'QA Sec Branch', branchRow);

  // --- (c) a Branch Manager WITH the real grants still works exactly as before (this must NOT become a new wall for a legitimately-delegated admin) ---
  const listUsersGranted = await req(cookies.grantedMgr, 'GET', `/api/users?branchId=${ids.branch}`);
  check('(c0) GET /api/users succeeds (200) for a Branch Manager WITH the USER_ADMIN grant', listUsersGranted.status === 200, listUsersGranted.json);
  const editBranchGranted = await req(cookies.grantedMgr, 'PATCH', `/api/branches/${ids.branch}`, { name: 'Renamed By Granted Manager' });
  check('(c1) PATCH /api/branches/[id] succeeds (200) for a Branch Manager WITH the BRANCH_ADMIN grant', editBranchGranted.status === 200, editBranchGranted.json);
  const branchRowAfter = (await pool.query(`select name from branches where id = $1`, [ids.branch])).rows[0];
  check('(c2) the branch name WAS actually changed by the legitimately-granted request', branchRowAfter.name === 'Renamed By Granted Manager', branchRowAfter);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
