// Real-use audit (Nov 2026, GAP: Reports' aggregator-recon showed a raw
// branch UUID instead of a name and discarded its own computed month
// totals; inventory-variance discarded the already-available branchName,
// the wastage log list, and its own computed variance/pilferage summary).
// Real HTTP+PostgreSQL proof that GET /api/accounts/aggregator-orders now
// returns a real branchName per row AND the month totals it always
// computed but never exposed before, and that GET /api/inventory/variance's
// branchName/wastage/summary all reach the caller intact.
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

const ids = { branch: 'qa-rpt-branch', owner: 'qa-rpt-owner', mat: 'qa-rpt-mat', chef: 'qa-rpt-chef', vendor: 'qa-rpt-vendor' };
const token = crypto.randomBytes(32).toString('hex');
const cookie = `restaurant_session=${token}`;
const month = '2026-11';

async function req(method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from journal_entries where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from aggregator_orders where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from wastage_logs where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from night_variance_entries where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from stock_movements where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from stock_batches where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from vendor_rates where vendor_id = $1`, [ids.vendor]);
  await pool.query(`delete from vendors where id = $1`, [ids.vendor]);
  await pool.query(`delete from raw_materials where id = $1`, [ids.mat]);
  await pool.query(`delete from ledger_accounts where code in ('4000','2100','2500')`);
  await pool.query(`delete from sessions where user_id = $1`, [ids.owner]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.chef]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA Report Branch','QARPT','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Report Owner','+255700000970','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Report Chef','+255700000971','CASHIER',$2,'Active','{}')`, [ids.chef, ids.branch]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA Report Rice','kg')`, [ids.mat]);
  await pool.query(`insert into inventory_stock (id, branch_id, raw_material_id, qty_on_hand) values ('qa-rpt-stock-1',$1,$2,'50.000')`, [ids.branch, ids.mat]);
  await pool.query(`insert into stock_batches (id, branch_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_status) values ('qa-rpt-batch-1',$1,$2,'QA-RPT-LOT','50.000','50.000','NON_EXPIRING')`, [ids.branch, ids.mat]);
  await pool.query(`insert into vendors (id, name, phone_e164, scope, status) values ($1,'QA Report Vendor','+255712388888','STORE','APPROVED')`, [ids.vendor]);
  await pool.query(`insert into vendor_rates (id, vendor_id, raw_material_id, rate, locked_by_user_id) values ('qa-rpt-rate-1',$1,$2,'20.00',$3)`, [ids.vendor, ids.mat, ids.owner]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (setup) the chart of accounts must be seeded before an aggregator settlement's GL posting can succeed ---
  const seedChart = await req('POST', '/api/accounts/balance-sheet', {});
  check('(setup) chart of accounts seeded (2xx)', seedChart.status >= 200 && seedChart.status < 300, seedChart.json);

  // --- (a) aggregator-recon: a real settlement shows the branch NAME (not a raw UUID) and the month totals this report always computed but never exposed ---
  const agg1 = await req('POST', '/api/accounts/aggregator-orders', { branchId: ids.branch, channel: 'PIKI', orderValue: '1000.00', commissionAmount: '150.00', adsAmount: '0.00', refundPenalty: '0.00', orderDate: `${month}-05` });
  const agg2 = await req('POST', '/api/accounts/aggregator-orders', { branchId: ids.branch, channel: 'BOLT_FOOD', orderValue: '2000.00', commissionAmount: '300.00', adsAmount: '0.00', refundPenalty: '0.00', orderDate: `${month}-10` });
  check('(a0) 2 aggregator settlements posted (201 each)', agg1.status === 201 && agg2.status === 201, { agg1: agg1.status, agg2: agg2.status, agg1Body: agg1.json, agg2Body: agg2.json });
  const aggList = await req('GET', `/api/accounts/aggregator-orders?branchId=${ids.branch}&month=${month}`);
  check('(a1) GET returns 200', aggList.status === 200, aggList.json);
  check('(a2) every order row carries the REAL branch name, not just a branchId', aggList.json.orders.every(o => o.branchName === 'QA Report Branch'), aggList.json.orders);
  check('(a3) the GET response now exposes the totals this report always computed (month net payout) — previously silently discarded by the UI', aggList.json.totals && aggList.json.totals.netPayout === '2550.00', aggList.json.totals);

  // --- (b) inventory-variance: branchName was already available but dropped; wastage + summary were computed but never surfaced ---
  const varianceSubmit = await req('POST', '/api/inventory/variance', { branchId: ids.branch, rawMaterialId: ids.mat, physicalQty: '45.000', shiftDate: `${month}-12`, flaggedPilferage: true });
  check('(b0) a physical stock count submits (201)', varianceSubmit.status === 201, varianceSubmit.json);
  const varianceList = await req('GET', `/api/inventory/variance?branchId=${ids.branch}&from=${month}-01&to=${month}-28`);
  check('(b1) GET returns 200', varianceList.status === 200, varianceList.json);
  check('(b2) the variance entry carries the REAL branch name', (varianceList.json.entries || []).every(e => e.branchName === 'QA Report Branch'), varianceList.json.entries);
  check('(b3) the pilferage flag count in the real summary is 1 (matches the one flagged entry just submitted)', varianceList.json.summary?.pilferageFlagCount === 1, varianceList.json.summary);
  check('(b4) the summary explains WHY wastage value is unavailable rather than silently showing zero', typeof varianceList.json.summary?.wastageValueReason === 'string' && varianceList.json.summary.wastageValueReason.length > 0, varianceList.json.summary);
  check('(b5) the wastage array (even if empty) reaches the response — never silently dropped', Array.isArray(varianceList.json.wastage), varianceList.json.wastage);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
