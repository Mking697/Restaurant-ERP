// Owner's 8-point real-use-audit spec, point #1 (Nov 2026): Central
// Warehouse vs Base Kitchen as two distinct supply points, with indent/
// dispatch auto-routing by the raw material's own declared source. Real
// HTTP+Postgres proof:
//   - only one BASE_KITCHEN warehouse can ever be created (409 on a 2nd);
//   - Owner can PATCH a raw material's sourceWarehouseType; a non-Owner
//     (even a Central Store Manager) cannot;
//   - GET /api/raw-materials surfaces sourceWarehouseType;
//   - a BASE_KITCHEN-tagged material can ONLY be dispatched from the Base
//     Kitchen warehouse (CENTRAL source rejected 400), and vice versa for a
//     CENTRAL-tagged material (BASE_KITCHEN source rejected 400) — the
//     existing CENTRAL-only dispatch case keeps working unchanged;
//   - a successful Base Kitchen dispatch still receives into the branch
//     exactly like a Central dispatch (same receive route, same journal
//     posting path).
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
  branch: 'qa-bk-branch', owner: 'qa-bk-owner', storeMgr: 'qa-bk-storemgr', manager: 'qa-bk-manager',
  centralMat: 'qa-bk-central-mat', bkMat: 'qa-bk-bk-mat',
  centralWh: 'qa-bk-central-wh', bkWh: 'qa-bk-bk-wh', branchWh: 'qa-bk-branch-wh',
  centralBatch: 'qa-bk-central-batch', bkBatch: 'qa-bk-bk-batch',
};
const ownerToken = crypto.randomBytes(32).toString('hex');
const storeMgrToken = crypto.randomBytes(32).toString('hex');
const managerToken = crypto.randomBytes(32).toString('hex');

// Every real dispatch in this app must be linked to a requisition, indent,
// or an approved ad-hoc request (GAP #7, Nov 2026) — this helper gets a
// fresh approved ad-hoc request id for a (branch, material, qty) so the
// source-type tests below can isolate ONLY the Central-vs-Base-Kitchen
// routing check, not re-prove GAP #7's own guard.
async function approvedAdHoc(rawMaterialId, qty) {
  const propose = await req(storeMgrToken, 'POST', '/api/stock-transfers/ad-hoc-requests', { branchId: ids.branch, rawMaterialId, qty, reasonNote: 'QA base-kitchen routing test' });
  if (propose.status !== 201) throw new Error('could not propose ad-hoc request: ' + JSON.stringify(propose.json));
  const requestId = propose.json.request.id;
  const approve = await req(managerToken, 'POST', `/api/stock-transfers/ad-hoc-requests/${requestId}/decide`, { decision: 'APPROVE' });
  if (approve.status !== 200) throw new Error('could not approve ad-hoc request: ' + JSON.stringify(approve.json));
  return requestId;
}

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from batch_transfer_receipt_lines where allocation_id in (select id from batch_transfer_allocations where transfer_id in (select id from stock_transfers where to_warehouse_id = $1))`, [ids.branchWh]);
  await pool.query(`delete from batch_transfer_allocations where transfer_id in (select id from stock_transfers where to_warehouse_id = $1)`, [ids.branchWh]);
  await pool.query(`delete from batch_transfer_receipts where transfer_id in (select id from stock_transfers where to_warehouse_id = $1)`, [ids.branchWh]);
  await pool.query(`delete from stock_transfers where to_warehouse_id = $1`, [ids.branchWh]);
  await pool.query(`delete from ad_hoc_dispatch_requests where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  // The real stock-in/dispatch/receive API calls above create their OWN
  // real-id batch_movements/stock_batches rows (not just our fixed seed
  // ids) — clean up by actor/location, not only by the two fixed batch ids.
  await pool.query(`delete from batch_movements where actor_id = any($1)`, [[ids.owner, ids.storeMgr, ids.manager]]);
  await pool.query(`delete from stock_batches where warehouse_id = any($1) or branch_id = $2`, [[ids.centralWh, ids.bkWh], ids.branch]);
  await pool.query(`delete from warehouse_stock where warehouse_id = any($1)`, [[ids.centralWh, ids.bkWh]]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.centralWh, ids.bkWh, ids.branchWh]]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.storeMgr, ids.manager]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.storeMgr, ids.manager]]);
  await pool.query(`delete from raw_materials where id = any($1)`, [[ids.centralMat, ids.bkMat]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA BK Branch','QABK','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK Owner','+255****0981','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK Store Mgr','+255****0982','CENTRAL_STORE_MGR',null,'Active','{INVENTORY}')`, [ids.storeMgr]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK Manager','+255****0983','BRANCH_MANAGER',$2,'Active','{INVENTORY}')`, [ids.manager, ids.branch]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(ownerToken), ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(storeMgrToken), ids.storeMgr]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(managerToken), ids.manager]);
  await pool.query(`insert into raw_materials (id, name, unit, source_warehouse_type) values ($1,'QA BK Central Mat','kg','CENTRAL')`, [ids.centralMat]);
  await pool.query(`insert into raw_materials (id, name, unit, source_warehouse_type) values ($1,'QA BK Base Kitchen Mat','kg','BASE_KITCHEN')`, [ids.bkMat]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (1) GET /api/raw-materials surfaces sourceWarehouseType ---
  const list = await req(storeMgrToken, 'GET', '/api/raw-materials');
  const bkRow = (list.json.rawMaterials || []).find((m) => m.id === ids.bkMat);
  check('(1) GET raw-materials surfaces sourceWarehouseType=BASE_KITCHEN', list.status === 200 && bkRow?.sourceWarehouseType === 'BASE_KITCHEN', bkRow);

  // --- (2) non-Owner cannot PATCH a material's source ---
  const nonOwnerPatch = await req(storeMgrToken, 'PATCH', '/api/raw-materials', { id: ids.centralMat, sourceWarehouseType: 'BASE_KITCHEN' });
  check('(2) a Central Store Manager (non-Owner) cannot retag a material (403)', nonOwnerPatch.status === 403, nonOwnerPatch.json);

  // --- (3) Owner CAN patch, then patch it back for the rest of the test ---
  const ownerPatch = await req(ownerToken, 'PATCH', '/api/raw-materials', { id: ids.centralMat, sourceWarehouseType: 'BASE_KITCHEN' });
  check('(3) Owner can retag a material\'s source', ownerPatch.status === 200 && ownerPatch.json.rawMaterial?.sourceWarehouseType === 'BASE_KITCHEN', ownerPatch.json);
  const revertPatch = await req(ownerToken, 'PATCH', '/api/raw-materials', { id: ids.centralMat, sourceWarehouseType: 'CENTRAL' });
  check('(3b) revert leaves it CENTRAL again', revertPatch.status === 200 && revertPatch.json.rawMaterial?.sourceWarehouseType === 'CENTRAL', revertPatch.json);

  // --- (4) create the 3 warehouses: CENTRAL, BASE_KITCHEN, BRANCH ---
  const createCentral = await req(ownerToken, 'POST', '/api/warehouses', { type: 'CENTRAL', name: 'QA BK Central' });
  check('(4) CENTRAL warehouse created', createCentral.status === 201, createCentral.json);
  const createBk = await req(ownerToken, 'POST', '/api/warehouses', { type: 'BASE_KITCHEN', name: 'QA BK Kitchen' });
  check('(4b) BASE_KITCHEN warehouse created', createBk.status === 201, createBk.json);
  const createBranchWh = await req(ownerToken, 'POST', '/api/warehouses', { type: 'BRANCH', name: 'QA BK Branch Store', branchId: ids.branch });
  check('(4c) BRANCH warehouse created', createBranchWh.status === 201, createBranchWh.json);
  // Use fixed ids below for FK-friendly cleanup/seeding instead of the generated ones.
  await pool.query(`update warehouses set id = $2 where id = $1`, [createCentral.json.warehouse.id, ids.centralWh]);
  await pool.query(`update warehouses set id = $2 where id = $1`, [createBk.json.warehouse.id, ids.bkWh]);
  await pool.query(`update warehouses set id = $2 where id = $1`, [createBranchWh.json.warehouse.id, ids.branchWh]);

  // --- (5) only ONE Base Kitchen warehouse is allowed ---
  const secondBk = await req(ownerToken, 'POST', '/api/warehouses', { type: 'BASE_KITCHEN', name: 'QA BK Kitchen 2' });
  check('(5) a second BASE_KITCHEN warehouse is rejected (409)', secondBk.status === 409, secondBk.json);

  // --- seed stock in both warehouses for the dispatch tests ---
  await pool.query(`insert into stock_batches (id, warehouse_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_date, expiry_status) values ($1,$2,$3,'QA-C-1','50','50', now() + interval '30 days', 'DATED')`, [ids.centralBatch, ids.centralWh, ids.centralMat]);
  await pool.query(`insert into warehouse_stock (id, warehouse_id, raw_material_id, qty_on_hand) values ($1,$2,$3,'50')`, [ids.centralBatch + '-wstock', ids.centralWh, ids.centralMat]);
  await pool.query(`insert into stock_batches (id, warehouse_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_date, expiry_status) values ($1,$2,$3,'QA-BK-1','50','50', now() + interval '30 days', 'DATED')`, [ids.bkBatch, ids.bkWh, ids.bkMat]);
  await pool.query(`insert into warehouse_stock (id, warehouse_id, raw_material_id, qty_on_hand) values ($1,$2,$3,'50')`, [ids.bkBatch + '-wstock', ids.bkWh, ids.bkMat]);
  // Give the CENTRAL warehouse some of the BASE_KITCHEN-sourced material too
  // (wrong-source stock, deliberately, to prove the type check — not the
  // quantity check — is what blocks the mismatched dispatch below).
  await pool.query(`insert into warehouse_stock (id, warehouse_id, raw_material_id, qty_on_hand) values ($1,$2,$3,'50')`, [ids.bkBatch + '-wrong-wstock', ids.centralWh, ids.bkMat]);

  // --- (6) a BASE_KITCHEN-tagged material CANNOT dispatch from CENTRAL ---
  const adHoc6 = await approvedAdHoc(ids.bkMat, '5');
  const wrongSource1 = await req(storeMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.centralWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.bkMat, qtyDispatched: '5', adHocRequestId: adHoc6 });
  check('(6) a Base-Kitchen-sourced material cannot dispatch from CENTRAL (400)', wrongSource1.status === 400, wrongSource1.json);

  // --- (7) a BASE_KITCHEN-tagged material CAN dispatch from BASE_KITCHEN ---
  const adHoc7 = await approvedAdHoc(ids.bkMat, '5');
  const rightSource1 = await req(storeMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.bkWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.bkMat, qtyDispatched: '5', adHocRequestId: adHoc7 });
  check('(7) a Base-Kitchen-sourced material DOES dispatch from BASE_KITCHEN (201)', rightSource1.status === 201, rightSource1.json);

  // --- (8) a CENTRAL-tagged material CANNOT dispatch from BASE_KITCHEN ---
  const adHoc8 = await approvedAdHoc(ids.centralMat, '5');
  const wrongSource2 = await req(storeMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.bkWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.centralMat, qtyDispatched: '5', adHocRequestId: adHoc8 });
  check('(8) a CENTRAL-sourced material cannot dispatch from BASE_KITCHEN (400)', wrongSource2.status === 400, wrongSource2.json);

  // --- (9) a CENTRAL-tagged material still dispatches from CENTRAL (unchanged existing behavior) ---
  const adHoc9 = await approvedAdHoc(ids.centralMat, '5');
  const rightSource2 = await req(storeMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.centralWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.centralMat, qtyDispatched: '5', adHocRequestId: adHoc9 });
  check('(9) a CENTRAL-sourced material still dispatches from CENTRAL (201, unchanged)', rightSource2.status === 201, rightSource2.json);

  // --- (10) the Base Kitchen dispatch receives into the branch correctly ---
  const bkTransferId = rightSource1.json?.stockTransfer?.id;
  const receiveBk = await req(storeMgrToken, 'POST', `/api/stock-transfers/${bkTransferId}/receive`, { qtyReceived: '5' });
  check('(10) Base Kitchen dispatch receives into the branch (200)', receiveBk.status === 200 && receiveBk.json.stockTransfer?.status === 'RECEIVED', receiveBk.json);
  const [stockRow] = (await pool.query(`select qty_on_hand from inventory_stock where branch_id = $1 and raw_material_id = $2`, [ids.branch, ids.bkMat])).rows;
  check('(10b) branch inventory_stock actually credited 5.000 from the Base Kitchen receipt', stockRow && Number(stockRow.qty_on_hand) === 5, stockRow);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
