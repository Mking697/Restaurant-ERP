// Phase 1 + Phase 2 (Owner-requested, Nov 2026): real HTTP+PostgreSQL proof.
//
// Phase 1 — vendor scope split: a STORE-scope vendor cannot be used for
// Central Purchase, and a CENTRAL-scope vendor cannot be used for a branch
// General Purchase request — enforced inside the same locked transaction
// (assertVendorEligible / assertCentralVendorEligible).
//
// Phase 2 — Indent -> Central Warehouse (CENTRAL_STORE_MGR) approval ->
// stock-transfer fulfillment: a branch-manager cannot approve a pending
// indent; a CENTRAL_STORE_MGR can; an approved indent is fulfilled by
// linking a real stock-transfer dispatch to its line (overshoot rejected);
// once fully received, the indent auto-closes to FULFILLED.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1', 'Must target the local Docker Postgres host only');
assert.equal(process.env.PGPORT, '5436', 'Must target the local Docker Postgres port only');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_ffsync_qa_\d{8}$/, 'Disposable QA DB name required, never the shared dev DB');
assert.ok(process.env.BASE_URL, 'Explicit dedicated QA app required');
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:', 'QA app must be loopback-only');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = {
  branch: 'qa-p12-branch', owner: 'qa-p12-owner', mgr: 'qa-p12-wh-mgr', branchMgr: 'qa-p12-branch-mgr',
  central: 'qa-p12-central-wh', destWh: 'qa-p12-dest-wh', mat: 'qa-p12-mat',
  vCentral: 'qa-p12-vendor-central', vStore: 'qa-p12-vendor-store',
};
const tokens = { owner: crypto.randomBytes(32).toString('hex'), mgr: crypto.randomBytes(32).toString('hex'), branchMgr: crypto.randomBytes(32).toString('hex') };
const cookies = { owner: `restaurant_session=${tokens.owner}`, mgr: `restaurant_session=${tokens.mgr}`, branchMgr: `restaurant_session=${tokens.branchMgr}` };

async function req(cookie, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', origin: BASE, cookie }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { nonJson: true, text }; }
  return { status: res.status, data };
}

async function cleanup() {
  await pool.query(`delete from batch_transfer_receipt_lines where allocation_id in (select id from batch_transfer_allocations where transfer_id in (select id from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2))`, [ids.central, ids.destWh]);
  await pool.query(`delete from batch_transfer_allocations where transfer_id in (select id from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2)`, [ids.central, ids.destWh]);
  await pool.query(`delete from batch_transfer_receipts where transfer_id in (select id from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2)`, [ids.central, ids.destWh]);
  await pool.query(`delete from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2`, [ids.central, ids.destWh]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where warehouse_id = any($1) or branch_id = $2)`, [[ids.central, ids.destWh], ids.branch]);
  await pool.query(`delete from stock_batches where warehouse_id = any($1) or branch_id = $2`, [[ids.central, ids.destWh], ids.branch]);
  await pool.query(`delete from warehouse_stock where warehouse_id = $1`, [ids.central]);
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from central_purchase_requests where vendor_id = any($1) or warehouse_id = any($2)`, [[ids.vCentral, ids.vStore], [ids.central, ids.destWh]]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.central, ids.destWh]]);
  await pool.query(`delete from indent_lines where indent_id in (select id from indents where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from indents where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from general_purchase_requests where vendor_id = any($1)`, [[ids.vCentral, ids.vStore]]);
  await pool.query(`delete from vendor_review_events where vendor_id = any($1)`, [[ids.vCentral, ids.vStore]]);
  await pool.query(`delete from vendors where id = any($1)`, [[ids.vCentral, ids.vStore]]);
  await pool.query(`delete from raw_materials where id = $1`, [ids.mat]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.mgr, ids.branchMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.mgr, ids.branchMgr]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function indentStatus(id) {
  const { rows } = await pool.query(`select status from indents where id = $1`, [id]);
  return rows[0]?.status ?? null;
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA P1-2 Branch','QAP12','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values
    ($1,'QA Owner','+255****0801','SUPER_ADMIN',null,'Active','{}'),
    ($2,'QA Warehouse Manager','+255****0802','CENTRAL_STORE_MGR',null,'Active','{PURCHASE_ORDER,INVENTORY}'),
    ($3,'QA Branch Manager','+255****0803','BRANCH_MANAGER',$4,'Active','{PURCHASE_INDENT,INVENTORY,PURCHASE_ORDER}')`,
    [ids.owner, ids.mgr, ids.branchMgr, ids.branch]);
  for (const [id, token] of [[ids.owner, tokens.owner], [ids.mgr, tokens.mgr], [ids.branchMgr, tokens.branchMgr]])
    await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), id]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA P1-2 Rice','kg')`, [ids.mat]);
  await pool.query(`insert into warehouses (id, type, branch_id, name) values ($1,'CENTRAL',null,'QA Central'),($2,'BRANCH',$3,'QA Dest')`, [ids.central, ids.destWh, ids.branch]);
  await pool.query(`insert into vendors (id, name, phone_e164, status, scope) values ($1,'QA Central Vendor','+255700000801','APPROVED','CENTRAL'),($2,'QA Store Vendor','+255700000802','APPROVED','STORE')`, [ids.vCentral, ids.vStore]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // ================= PHASE 1: vendor scope enforcement =================
  const centralWithStoreVendor = await req(cookies.mgr, 'POST', '/api/central-purchase/requests', { warehouseId: ids.central, vendorId: ids.vStore, lines: [{ rawMaterialId: ids.mat, qty: '10', rate: '100' }] });
  check('(1a) Central Purchase request with a STORE-scope vendor is rejected (409)', centralWithStoreVendor.status === 409, centralWithStoreVendor.data);

  const centralWithCentralVendor = await req(cookies.mgr, 'POST', '/api/central-purchase/requests', { warehouseId: ids.central, vendorId: ids.vCentral, lines: [{ rawMaterialId: ids.mat, qty: '10', rate: '100' }] });
  check('(1b) Central Purchase request with a CENTRAL-scope vendor succeeds (201)', centralWithCentralVendor.status === 201, centralWithCentralVendor.data);

  const generalWithCentralVendor = await req(cookies.branchMgr, 'POST', '/api/purchase/general-purchase-requests', { branchId: ids.branch, vendorId: ids.vCentral, lines: [{ itemDescription: 'Office chair', qty: '1', rate: '5000' }] });
  check('(1c) Branch General Purchase request with a CENTRAL-scope vendor is rejected (409)', generalWithCentralVendor.status === 409, generalWithCentralVendor.data);

  const generalWithStoreVendor = await req(cookies.branchMgr, 'POST', '/api/purchase/general-purchase-requests', { branchId: ids.branch, vendorId: ids.vStore, lines: [{ itemDescription: 'Office chair', qty: '1', rate: '5000' }] });
  check('(1d) Branch General Purchase request with a STORE-scope vendor succeeds (201)', generalWithStoreVendor.status === 201, generalWithStoreVendor.data);

  // ================= PHASE 2: Indent -> Central Warehouse approval -> Transfer =================
  const indentCreate = await req(cookies.branchMgr, 'POST', '/api/purchase/indents', { branchId: ids.branch, lines: [{ rawMaterialId: ids.mat, qty: '10' }] });
  check('(2a) Indent created (201)', indentCreate.status === 201, indentCreate.data);
  const indentId = indentCreate.data?.indent?.id;

  const submit = await req(cookies.branchMgr, 'POST', `/api/purchase/indents/${indentId}/submit`, {});
  check('(2b) A brand-new material has no rolling-average history -> routes to PENDING_APPROVAL (fail-safe, not auto-approved)', submit.status === 200 && submit.data?.indent?.status === 'PENDING_APPROVAL', submit.data);

  const approveByBranchMgr = await req(cookies.branchMgr, 'POST', `/api/purchase/indents/${indentId}/approve`, {});
  check('(2c) A branch manager (not Owner/CENTRAL_STORE_MGR) cannot approve the indent (403)', approveByBranchMgr.status === 403, approveByBranchMgr.data);

  const approveByMgr = await req(cookies.mgr, 'POST', `/api/purchase/indents/${indentId}/approve`, {});
  check('(2d) The Warehouse Manager (CENTRAL_STORE_MGR) CAN approve the indent (200, APPROVED)', approveByMgr.status === 200 && approveByMgr.data?.indent?.status === 'APPROVED', approveByMgr.data);

  const { rows: lineRows } = await pool.query(`select id from indent_lines where indent_id = $1`, [indentId]);
  const indentLineId = lineRows[0].id;

  const stockIn = await req(cookies.owner, 'POST', `/api/warehouses/${ids.central}/stock-in`, { rawMaterialId: ids.mat, qty: '50', batchNo: 'QA-P12-LOT', expiryDate: '2099-01-01' });
  check('(2e) Central warehouse stock-in succeeds (201)', stockIn.status === 201, stockIn.data);

  const overshootDispatch = await req(cookies.mgr, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.central, toWarehouseId: ids.destWh, rawMaterialId: ids.mat, qtyDispatched: '15', indentLineId });
  check('(2f) Dispatching MORE than the approved indent qty (15 > 10) is rejected (409) — no overshoot', overshootDispatch.status === 409, overshootDispatch.data);

  const dispatch = await req(cookies.mgr, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.central, toWarehouseId: ids.destWh, rawMaterialId: ids.mat, qtyDispatched: '10', indentLineId });
  check('(2g) Dispatching exactly the approved 10kg, linked to the indent line, succeeds (201)', dispatch.status === 201, dispatch.data);
  const transferId = dispatch.data?.stockTransfer?.id;

  const statusAfterDispatch = await indentStatus(indentId);
  check('(2h) Indent stays APPROVED (not yet FULFILLED) until the transfer is actually RECEIVED', statusAfterDispatch === 'APPROVED', statusAfterDispatch);

  const receive = await req(cookies.branchMgr, 'POST', `/api/stock-transfers/${transferId}/receive`, { qtyReceived: '10' });
  check('(2i) Receiving the full 10kg succeeds (200)', receive.status === 200, receive.data);

  const statusAfterReceive = await indentStatus(indentId);
  check('(2j) Indent auto-closes to FULFILLED once every line has received its full requested qty', statusAfterReceive === 'FULFILLED', statusAfterReceive);

  const branchQty = (await pool.query(`select qty_on_hand from inventory_stock where branch_id = $1 and raw_material_id = $2`, [ids.branch, ids.mat])).rows[0]?.qty_on_hand;
  check('(2k) Branch inventory_stock actually credited 10.000 on receive', branchQty === '10.000', branchQty);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
