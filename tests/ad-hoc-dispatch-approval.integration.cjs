// Real-use audit (Nov 2026, GAP #7 of the Owner's 8-point spec): a Central
// Warehouse dispatch with NO linked requisition/indent at all had no
// guard whatsoever. Real HTTP+Postgres proof for POST /api/stock-transfers:
//   - dispatching with neither indentLineId nor adHocRequestId is refused;
//   - a PENDING ad-hoc request cannot be used to dispatch;
//   - a Central Store Manager cannot approve their OWN ad-hoc proposal
//     (separation of duty — only the destination branch's own manager,
//     or Owner, may decide it);
//   - once the destination branch's Branch Manager approves it, the
//     dispatch succeeds and the approval is CONSUMED — a second dispatch
//     against the same (now-consumed) approval is refused;
//   - a dispatch that IS linked to a real indent line still works exactly
//     as before, with no ad-hoc approval required at all.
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

const ids = {
  branch: 'qa-adhoc-branch', otherBranch: 'qa-adhoc-other-branch', manager: 'qa-adhoc-manager', storeManager: 'qa-adhoc-store-mgr',
  mat: 'qa-adhoc-mat', centralWh: 'qa-adhoc-central-wh', branchWh: 'qa-adhoc-branch-wh', batch: 'qa-adhoc-batch',
};
const managerToken = crypto.randomBytes(32).toString('hex');
const storeMgrToken = crypto.randomBytes(32).toString('hex');

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from batch_transfer_allocations where transfer_id in (select id from stock_transfers where to_warehouse_id = $1 or from_warehouse_id = $1)`, [ids.branchWh]);
  await pool.query(`delete from stock_transfers where to_warehouse_id = $1 or from_warehouse_id = $1`, [ids.branchWh]);
  await pool.query(`delete from ad_hoc_dispatch_requests where branch_id = any($1)`, [[ids.branch, ids.otherBranch]]);
  await pool.query(`delete from indent_lines where indent_id = 'qa-adhoc-indent'`);
  await pool.query(`delete from indents where id = 'qa-adhoc-indent'`);
  await pool.query(`delete from batch_movements where batch_id = $1`, [ids.batch]);
  await pool.query(`delete from stock_batches where id = $1`, [ids.batch]);
  await pool.query(`delete from warehouse_stock where warehouse_id = $1`, [ids.centralWh]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.centralWh, ids.branchWh]]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.manager, ids.storeManager, ids.manager + '-other']]);
  await pool.query(`delete from users where id = any($1)`, [[ids.manager, ids.storeManager, ids.manager + '-other']]);
  await pool.query(`delete from branches where id = any($1)`, [[ids.branch, ids.otherBranch]]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA Adhoc Branch','QAADH','0','0'), ($2,'QA Adhoc Other Branch','QAADH2','0','0')`, [ids.branch, ids.otherBranch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Adhoc Manager','+255700000992','BRANCH_MANAGER',$2,'Active','{INVENTORY}')`, [ids.manager, ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Adhoc Store Mgr','+255700000993','CENTRAL_STORE_MGR',null,'Active','{INVENTORY}')`, [ids.storeManager]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(managerToken), ids.manager]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(storeMgrToken), ids.storeManager]);
  await pool.query(`insert into warehouses (id, type, branch_id, name) values ($1,'CENTRAL',null,'QA Adhoc Central')`, [ids.centralWh]);
  await pool.query(`insert into warehouses (id, type, branch_id, name) values ($1,'BRANCH',$2,'QA Adhoc Branch Store')`, [ids.branchWh, ids.branch]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA Adhoc Flour','kg') on conflict (id) do nothing`, [ids.mat]);
  await pool.query(`insert into stock_batches (id, warehouse_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_date, expiry_status) values ($1,$2,$3,'QA-BATCH-1','50','50', now() + interval '30 days', 'DATED')`, [ids.batch, ids.centralWh, ids.mat]);
  await pool.query(`insert into warehouse_stock (id, warehouse_id, raw_material_id, qty_on_hand) values ($1,$2,$3,'50')`, [ids.batch + '-wstock', ids.centralWh, ids.mat]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (1) dispatch with neither indent nor ad-hoc approval is refused ---
  const bareDispatch = { fromWarehouseId: ids.centralWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.mat, qtyDispatched: '5' };
  const bare = await req(storeMgrToken, 'POST', '/api/stock-transfers', bareDispatch);
  check('(1) bare dispatch (no indent, no ad-hoc approval) is refused (400)', bare.status === 400, bare.json);

  // --- (2) Store Manager proposes an ad-hoc request ---
  const propose = await req(storeMgrToken, 'POST', '/api/stock-transfers/ad-hoc-requests', { branchId: ids.branch, rawMaterialId: ids.mat, qty: '5', reasonNote: 'QA surplus push' });
  check('(2) ad-hoc request created as PENDING_APPROVAL', propose.status === 201 && propose.json.request?.status === 'PENDING_APPROVAL', propose.json);
  const requestId = propose.json.request?.id;

  // --- (3) dispatching against a still-PENDING request is refused ---
  const stillPending = await req(storeMgrToken, 'POST', '/api/stock-transfers', { ...bareDispatch, adHocRequestId: requestId });
  check('(3) dispatch against a PENDING (not yet approved) request is refused (409)', stillPending.status === 409, stillPending.json);

  // --- (4) the Store Manager cannot approve their OWN proposal ---
  const selfApprove = await req(storeMgrToken, 'POST', `/api/stock-transfers/ad-hoc-requests/${requestId}/decide`, { decision: 'APPROVE' });
  check('(4) the proposing Store Manager cannot approve their own request (403)', selfApprove.status === 403, selfApprove.json);

  // --- (5) a DIFFERENT branch's manager cannot approve this branch's request ---
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Adhoc Other Manager','+255700000994','BRANCH_MANAGER',$2,'Active','{INVENTORY}')`, [ids.manager + '-other', ids.otherBranch]);
  const otherToken = crypto.randomBytes(32).toString('hex');
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(otherToken), ids.manager + '-other']);
  const wrongBranchApprove = await req(otherToken, 'POST', `/api/stock-transfers/ad-hoc-requests/${requestId}/decide`, { decision: 'APPROVE' });
  check('(5) a different branch\'s manager cannot approve this request (403)', wrongBranchApprove.status === 403, wrongBranchApprove.json);
  await pool.query(`delete from sessions where user_id = $1`, [ids.manager + '-other']);
  await pool.query(`delete from users where id = $1`, [ids.manager + '-other']);

  // --- (6) the destination branch's OWN manager approves it ---
  const approve = await req(managerToken, 'POST', `/api/stock-transfers/ad-hoc-requests/${requestId}/decide`, { decision: 'APPROVE' });
  check('(6) the destination branch\'s own manager can approve it', approve.status === 200 && approve.json.request?.status === 'APPROVED', approve.json);

  // --- (7) the dispatch now succeeds, referencing the approved request ---
  const dispatch = await req(storeMgrToken, 'POST', '/api/stock-transfers', { ...bareDispatch, adHocRequestId: requestId });
  check('(7) dispatch succeeds once the ad-hoc request is approved', dispatch.status === 201, dispatch.json);

  // --- (8) the approval is CONSUMED — cannot be reused for a 2nd dispatch ---
  const reuse = await req(storeMgrToken, 'POST', '/api/stock-transfers', { ...bareDispatch, qtyDispatched: '1', adHocRequestId: requestId });
  check('(8) a consumed ad-hoc approval cannot authorize a second dispatch (409)', reuse.status === 409, reuse.json);

  // --- (9) a real indent-linked dispatch still needs no ad-hoc approval at all ---
  const indentId = 'qa-adhoc-indent'; const indentLineId = 'qa-adhoc-indent-line';
  await pool.query(`insert into indents (id, branch_id, status, raised_by_id, approved_by_id) values ($1,$2,'APPROVED',$3,$3)`, [indentId, ids.branch, ids.manager]);
  await pool.query(`insert into indent_lines (id, indent_id, raw_material_id, qty) values ($1,$2,$3,'3')`, [indentLineId, indentId, ids.mat]);
  const indentDispatch = await req(storeMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.centralWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.mat, qtyDispatched: '3', indentLineId });
  check('(9) an indent-linked dispatch still needs no ad-hoc approval (201)', indentDispatch.status === 201, indentDispatch.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
