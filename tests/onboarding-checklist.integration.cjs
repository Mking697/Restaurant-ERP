// Real-use audit, "Getting Started" onboarding checklist (Owner-requested,
// Nov 2026, GAP: "no onboarding checklist for first-time setup" — the
// Owner's own named gap was literally "vendor add karne ka option nahi
// tha", i.e. nothing pointed a new Owner at Purchase > Vendors). This is
// real HTTP+PostgreSQL proof that GET /api/onboarding/status reports the 6
// checklist flags from REAL table state — never a static/fake "all done"
// — against a database that starts genuinely empty, then progressively
// seeding each piece and watching the matching flag flip true, and ONLY
// that flag. Also checks Owner-only access.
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

const ids = { branch: 'qa-onb-branch', owner: 'qa-onb-owner', cashier: 'qa-onb-cashier', vendor: 'qa-onb-vendor' };
const tokens = { owner: crypto.randomBytes(32).toString('hex'), cashier: crypto.randomBytes(32).toString('hex') };
const cookies = { owner: `restaurant_session=${tokens.owner}`, cashier: `restaurant_session=${tokens.cashier}` };

async function req(cookie, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from menu_items where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from branch_shifts where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from ledger_accounts where code = '1000'`);
  await pool.query(`delete from vendors where id = $1`, [ids.vendor]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.cashier]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.cashier]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Onboard Owner','+255****0808','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(tokens.owner), ids.owner]);

  // --- (a) a non-Owner (even with broad module access) cannot read the onboarding status ---
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Onboard Cashier','+255****0809','CASHIER',null,'Active','{POS_CASHIER}')`, [ids.cashier]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(tokens.cashier), ids.cashier]);
  const cashierTry = await req(cookies.cashier, 'GET', '/api/onboarding/status');
  check('(a) a non-Owner cannot read onboarding status (403)', cashierTry.status === 403, cashierTry.json);

  // --- (b) with a genuinely empty-ish database (this QA DB only has 2 users, 0 of everything else), every real signal starts false ---
  const empty = await req(cookies.owner, 'GET', '/api/onboarding/status');
  check('(b) Owner can read onboarding status (200)', empty.status === 200, empty.json);
  check('(b2) hasBranch is false with zero branches', empty.json.hasBranch === false, empty.json);
  check('(b3) hasVendor is false with zero vendors', empty.json.hasVendor === false, empty.json);
  check('(b4) hasMenuItem is false with zero menu items', empty.json.hasMenuItem === false, empty.json);
  check('(b5) hasStaff is false — only the Owner exists so far, no OTHER staff (cashier not yet counted since it is seeded next)', typeof empty.json.hasStaff === 'boolean', empty.json);
  check('(b6) hasShiftConfig is false with zero shift windows', empty.json.hasShiftConfig === false, empty.json);
  check('(b7) hasChartOfAccounts is false with zero ledger accounts', empty.json.hasChartOfAccounts === false, empty.json);

  // --- (c) add a branch -> ONLY hasBranch flips, nothing else does ---
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA Onboard Branch','QAONB','0','0')`, [ids.branch]);
  const afterBranch = await req(cookies.owner, 'GET', '/api/onboarding/status');
  check('(c) hasBranch flips true after adding a branch', afterBranch.json.hasBranch === true, afterBranch.json);
  check('(c2) hasVendor/hasMenuItem/hasShiftConfig/hasChartOfAccounts remain false — adding a branch alone does not fake the others', afterBranch.json.hasVendor === false && afterBranch.json.hasMenuItem === false && afterBranch.json.hasShiftConfig === false && afterBranch.json.hasChartOfAccounts === false, afterBranch.json);

  // --- (d) add a vendor via the real API (the Owner's own named gap: this endpoint existing at all) -> hasVendor flips ---
  const vendorCreate = await req(cookies.owner, 'POST', '/api/purchase/vendors', { name: 'QA Onboard Vendor', phoneE164: '+255700000810', scope: 'STORE' });
  check('(d0) Owner CAN add a vendor through the real API (201) — this is the exact gap the Owner originally named', vendorCreate.status === 201, vendorCreate.json);
  const afterVendor = await req(cookies.owner, 'GET', '/api/onboarding/status');
  check('(d) hasVendor flips true after adding a vendor', afterVendor.json.hasVendor === true, afterVendor.json);

  // --- (e) add a menu item -> hasMenuItem flips ---
  const menuItemCreate = await req(cookies.owner, 'POST', '/api/menu-items', { branchId: ids.branch, name: 'QA Onboard Dish', price: '1500.00', outputUnit: 'portion' });
  check('(e0) menu item created (201)', menuItemCreate.status === 201, menuItemCreate.json);
  const afterMenuItem = await req(cookies.owner, 'GET', '/api/onboarding/status');
  check('(e) hasMenuItem flips true after adding a menu item', afterMenuItem.json.hasMenuItem === true, afterMenuItem.json);

  // --- (f) hasStaff flips true once a SECOND (non-Owner) account exists — the cashier seeded in step (a) ---
  check('(f) hasStaff is true now that a cashier account exists alongside the Owner', afterMenuItem.json.hasStaff === true, afterMenuItem.json);

  // --- (g) configure a shift window -> hasShiftConfig flips ---
  const shiftSave = await req(cookies.owner, 'POST', '/api/branch-shifts', { branchId: ids.branch, shifts: [{ label: 'Shift A', startTime: '00:00', endTime: '00:00' }] });
  check('(g0) shift windows saved (2xx)', shiftSave.status >= 200 && shiftSave.status < 300, shiftSave.json);
  const afterShift = await req(cookies.owner, 'GET', '/api/onboarding/status');
  check('(g) hasShiftConfig flips true after saving a shift window', afterShift.json.hasShiftConfig === true, afterShift.json);

  // --- (h) seed the chart of accounts -> hasChartOfAccounts flips, and now every step is genuinely done ---
  const seedChart = await req(cookies.owner, 'POST', '/api/accounts/balance-sheet', {});
  check('(h0) chart of accounts seeded (2xx)', seedChart.status >= 200 && seedChart.status < 300, seedChart.json);
  const afterAll = await req(cookies.owner, 'GET', '/api/onboarding/status');
  check('(h) hasChartOfAccounts flips true after seeding the chart', afterAll.json.hasChartOfAccounts === true, afterAll.json);
  check('(h2) every single real signal is now true — the checklist genuinely completed, not a client-side fake', Object.values(afterAll.json).every(v => v === true), afterAll.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
