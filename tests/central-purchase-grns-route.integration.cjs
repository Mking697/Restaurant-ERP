// Real-use bugfix (user-reported, Nov 2026): "Central warehouse aur
// purchase" screen's Vendor dropdown was empty and the page showed
// "Could not confirm the request. Please retry loading records." even
// though the vendor itself was a real, APPROVED, CENTRAL-scope vendor.
// Root cause: GET /api/central-purchase/grns (used by the SAME
// Promise.all the Vendor dropdown is loaded from) was accidentally
// defined inside grns/[id]/quality/route.ts instead of grns/route.ts, so
// the base list path returned a framework 404 (HTML, not JSON) — which
// the frontend's generic error handler surfaced as a confusing message,
// and since it's one failure in a Promise.all, it took the Vendor
// dropdown data down with it even though that part loaded fine.
// This is real HTTP+PostgreSQL proof that GET /api/central-purchase/grns
// now actually resolves at its real path (not a 404), and that the whole
// Central Purchase page's load() — vendors + requests + orders + grns —
// succeeds together exactly like the real page does.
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

const ids = { warehouse: 'qa-grn-warehouse', owner: 'qa-grn-owner', vendor: 'qa-grn-vendor' };
const token = crypto.randomBytes(32).toString('hex');
const cookie = `restaurant_session=${token}`;

async function req(method, path) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE } });
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let json; let parseError = false;
  try { json = JSON.parse(text); } catch { json = text; parseError = true; }
  return { status: res.status, json, contentType, parseError, rawText: text };
}

async function cleanup() {
  await pool.query(`delete from vendors where id = $1`, [ids.vendor]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.owner]);
  await pool.query(`delete from users where id = $1`, [ids.owner]);
  await pool.query(`delete from warehouses where id = $1`, [ids.warehouse]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into warehouses (id, name, type) values ($1,'QA GRN Base Kitchen','CENTRAL')`, [ids.warehouse]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA GRN Owner','+255700000950','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.owner]);
  await pool.query(`insert into vendors (id, name, phone_e164, scope, status) values ($1,'QA GRN Vendor','+255712399999','CENTRAL','APPROVED')`, [ids.vendor]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (a) the ACTUAL user-reported bug: GET /api/central-purchase/grns must resolve at its real path, not 404 ---
  const grns = await req('GET', `/api/central-purchase/grns?warehouseId=${ids.warehouse}`);
  check('(a0) GET /api/central-purchase/grns resolves (200), not a framework 404', grns.status === 200, grns);
  check('(a1) the response is real JSON (never an HTML 404 page body)', !grns.parseError && grns.contentType.includes('application/json'), { contentType: grns.contentType, parseError: grns.parseError });
  check('(a2) an empty warehouse correctly returns an empty list, not an error', Array.isArray(grns.json?.centralGrns) && grns.json.centralGrns.length === 0, grns.json);

  // --- (b) the quality-decision sub-route at grns/[id]/quality must still exist as its OWN separate route (not accidentally deleted in the split) ---
  const qualityProbe = await req('POST', `/api/central-purchase/grns/not-a-real-id/quality`);
  check('(b0) POST .../grns/[id]/quality still resolves as a real route (any non-404 status proves the route exists — expect a body-validation 400, not a framework 404)', qualityProbe.status !== 404 || !qualityProbe.parseError, qualityProbe);

  // --- (c) the EXACT real page load the user hit: vendors + requests + orders + grns, all four together, like the actual Central Purchase screen's Promise.all ---
  const [vendors, requests, orders, grnsAgain] = await Promise.all([
    req('GET', '/api/purchase/vendors?scope=CENTRAL'),
    req('GET', `/api/central-purchase/requests?warehouseId=${ids.warehouse}`),
    req('GET', `/api/central-purchase/orders?warehouseId=${ids.warehouse}`),
    req('GET', `/api/central-purchase/grns?warehouseId=${ids.warehouse}`),
  ]);
  check('(c0) all 4 of the real page-load calls succeed together (this is the exact Promise.all the user hit)', [vendors, requests, orders, grnsAgain].every(r => r.status === 200), { vendors: vendors.status, requests: requests.status, orders: orders.status, grns: grnsAgain.status });
  check('(c1) the Vendor dropdown data includes the real APPROVED CENTRAL vendor — this is what the user actually needed to see', (vendors.json?.vendors || []).some(v => v.id === ids.vendor && v.name === 'QA GRN Vendor'), vendors.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
