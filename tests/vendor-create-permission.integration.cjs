// Real-use audit (Nov 2026, GAP: Vendor add was Owner-only, no inline PO
// path). Real HTTP+Postgres proof for POST /api/purchase/vendors:
//   - a Branch Manager (no USER_ADMIN/BRANCH_ADMIN, just PURCHASE_ORDER)
//     can now create a STORE-scope vendor directly (was 403 before);
//   - that same Branch Manager is still refused a CENTRAL-scope vendor
//     (requires Owner/CENTRAL_STORE_MGR, same as every other
//     central-purchase route) — widening who can propose a vendor never
//     widened who can touch Central Warehouse purchasing;
//   - the new vendor lands as DRAFT and a real PO submit against it is
//     still rejected until an Owner approves it (assertVendorEligible is
//     untouched) — widening creation never widened who can actually buy.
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

const ids = { branch: 'qa-vendor-branch', manager: 'qa-vendor-manager', owner: 'qa-vendor-owner' };
const managerToken = crypto.randomBytes(32).toString('hex');
const ownerToken = crypto.randomBytes(32).toString('hex');

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from vendors where phone_e164 = any($1)`, [['+255712340001', '+255712340002']]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.manager, ids.owner]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.manager, ids.owner]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA Vendor Branch','QAVND','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Vendor Manager','+255700000990','BRANCH_MANAGER',$2,'Active','{PURCHASE_ORDER}')`, [ids.manager, ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Vendor Owner','+255700000991','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(managerToken), ids.manager]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(ownerToken), ids.owner]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (1) Branch Manager creates a STORE-scope vendor — previously 403 ---
  const create = await req(managerToken, 'POST', '/api/purchase/vendors', { name: 'QA Vendor Co', phoneE164: '+255712340001', scope: 'STORE' });
  check('(1) Branch Manager vendor create returns 201 (was 403 before this fix)', create.status === 201, create.json);
  check('(2) created vendor is STORE-scoped', create.json.vendor?.scope === 'STORE', create.json.vendor);
  check('(3) created vendor starts DRAFT (not auto-approved by widening)', create.json.vendor?.status === 'DRAFT', create.json.vendor);

  // --- (4) same Branch Manager is REFUSED a CENTRAL-scope vendor ---
  const centralAttempt = await req(managerToken, 'POST', '/api/purchase/vendors', { name: 'QA Central Vendor', phoneE164: '+255712340002', scope: 'CENTRAL' });
  check('(5) Branch Manager cannot create a CENTRAL-scope vendor (403)', centralAttempt.status === 403, centralAttempt.json);
  const centralRow = await pool.query(`select id from vendors where phone_e164 = '+255712340002'`);
  check('(6) no CENTRAL vendor row was created by the refused attempt', centralRow.rows.length === 0, centralRow.rows);

  // --- (7) Owner CAN create a CENTRAL-scope vendor (authority unchanged for the Owner) ---
  const ownerCentral = await req(ownerToken, 'POST', '/api/purchase/vendors', { name: 'QA Central Vendor', phoneE164: '+255712340002', scope: 'CENTRAL' });
  check('(8) Owner CENTRAL-scope vendor create still works', ownerCentral.status === 201 && ownerCentral.json.vendor?.scope === 'CENTRAL', ownerCentral.json);

  // --- (9) the DRAFT vendor from step 1 is NOT yet real-purchasable (assertVendorEligible untouched) ---
  const poAttempt = await req(managerToken, 'POST', '/api/purchase/general-purchase-requests', { branchId: ids.branch, vendorId: create.json.vendor.id, lines: [{ itemDescription: 'QA test item', qty: '1', rate: '10.00' }] });
  check('(10) a real purchase request against the still-DRAFT vendor is rejected (409)', poAttempt.status === 409, poAttempt.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
