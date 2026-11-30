require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1');
assert.equal(process.env.PGPORT, '5436');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_.*qa.*$/);
assert.ok(process.env.BASE_URL);
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = {
  branch: 'qa-pr-branch', branchWh: 'qa-pr-branchwh', bkWh: 'qa-pr-bkwh',
  owner: 'qa-pr-owner', bkMgr: 'qa-pr-bkmgr', branchMgr: 'qa-pr-branchmgr',
  material: 'qa-pr-chicken',
};
const ownerToken = crypto.randomBytes(32).toString('hex');
const bkMgrToken = crypto.randomBytes(32).toString('hex');
const branchMgrToken = crypto.randomBytes(32).toString('hex');

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from batch_transfer_receipt_lines where receipt_id in (select id from batch_transfer_receipts where transfer_id in (select id from stock_transfers where raw_material_id = $1))`, [ids.material]);
  await pool.query(`delete from batch_transfer_receipts where transfer_id in (select id from stock_transfers where raw_material_id = $1)`, [ids.material]);
  await pool.query(`delete from batch_transfer_allocations where transfer_id in (select id from stock_transfers where raw_material_id = $1)`, [ids.material]);
  await pool.query(`delete from stock_transfers where raw_material_id = $1`, [ids.material]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where raw_material_id = $1)`, [ids.material]);
  await pool.query(`delete from stock_batches where raw_material_id = $1`, [ids.material]);
  await pool.query(`delete from warehouse_stock where raw_material_id = $1`, [ids.material]);
  await pool.query(`delete from inventory_stock where raw_material_id = $1`, [ids.material]);
  await pool.query(`delete from indent_lines where raw_material_id = $1`, [ids.material]);
  await pool.query(`delete from indents where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from raw_materials where id = $1`, [ids.material]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.bkMgr, ids.branchMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.bkMgr, ids.branchMgr]]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.branchWh, ids.bkWh]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA PendReq Branch','QAPR1','0','0')`, [ids.branch]);
  await pool.query(`insert into warehouses (id, type, name, branch_id) values ($1,'BRANCH','QA PendReq Branch Store',$2)`, [ids.branchWh, ids.branch]);
  await pool.query(`insert into warehouses (id, type, name) values ($1,'BASE_KITCHEN','QA PendReq Base Kitchen')`, [ids.bkWh]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA PR Owner','+255****1001','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA PR BK Mgr','+255****1002','BASE_KITCHEN_MGR',null,'Active','{INVENTORY}')`, [ids.bkMgr]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA PR Branch Mgr','+255****1003','BRANCH_MANAGER',$2,'Active','{INVENTORY,PURCHASE_INDENT}')`, [ids.branchMgr, ids.branch]);
  for (const [token, uid] of [[ownerToken, ids.owner], [bkMgrToken, ids.bkMgr], [branchMgrToken, ids.branchMgr]]) {
    await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), uid]);
  }
  await pool.query(`insert into raw_materials (id, name, unit, source_warehouse_type) values ($1,'QA Spicy Chicken Pcs','pcs','CENTRAL')`, [ids.material]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // Stock the Base Kitchen warehouse with 50 pcs (Owner, with a real lot).
  const stockIn = await req(ownerToken, 'POST', `/api/warehouses/${ids.bkWh}/stock-in`, { rawMaterialId: ids.material, qty: '50', batchNo: 'QA-LOT-1', expiryDate: '2027-06-01' });
  check('(0) Base Kitchen stocked with 50 pcs', stockIn.status === 201, stockIn.json);

  // (1) Branch Manager raises + submits + Owner approves an Indent for a
  // material still tagged CENTRAL -- should show up under CENTRAL, not Base Kitchen.
  const createIndent = await req(branchMgrToken, 'POST', '/api/purchase/indents', { branchId: ids.branch, lines: [{ rawMaterialId: ids.material, qty: '10' }] });
  check('(1) indent created (DRAFT)', createIndent.status === 201, createIndent.json);
  const indentId = createIndent.json?.indent?.id;
  const submitIndent = await req(branchMgrToken, 'POST', `/api/purchase/indents/${indentId}/submit`, {});
  check('(2) indent submitted', submitIndent.status === 200, submitIndent.json);
  const approveIndent = await req(ownerToken, 'POST', `/api/purchase/indents/${indentId}/approve`, {});
  check('(3) indent approved by Owner', approveIndent.status === 200 && approveIndent.json?.indent?.status === 'APPROVED', approveIndent.json);

  const beforeRetag = await req(bkMgrToken, 'GET', '/api/warehouses/pending-requirements?type=BASE_KITCHEN');
  check('(4) before retag: does NOT show under Base Kitchen', beforeRetag.status === 200 && !beforeRetag.json.requirements.some((r) => r.materialName === 'QA Spicy Chicken Pcs'), beforeRetag.json);
  const centralBefore = await req(ownerToken, 'GET', '/api/warehouses/pending-requirements?type=CENTRAL');
  check('(5) before retag: DOES show under Central', centralBefore.status === 200 && centralBefore.json.requirements.some((r) => r.materialName === 'QA Spicy Chicken Pcs' && r.qtyRemaining === '10.000'), centralBefore.json);

  // (2) Owner retags the material to Base Kitchen -> same indent now
  // appears under Base Kitchen instead, not Central.
  const retag = await req(ownerToken, 'PATCH', `/api/raw-materials`, { id: ids.material, sourceWarehouseType: 'BASE_KITCHEN' });
  check('(6) Owner retags material to BASE_KITCHEN', retag.status === 200 && retag.json?.rawMaterial?.sourceWarehouseType === 'BASE_KITCHEN', retag.json);
  const afterRetag = await req(bkMgrToken, 'GET', '/api/warehouses/pending-requirements?type=BASE_KITCHEN');
  const line = afterRetag.json?.requirements?.find((r) => r.materialName === 'QA Spicy Chicken Pcs');
  check('(7) after retag: shows under Base Kitchen with correct qty/branch/source', afterRetag.status === 200 && !!line && line.qtyRequested === '10.000' && line.qtyRemaining === '10.000' && line.branchName === 'QA PendReq Branch' && line.kind === 'INDENT', afterRetag.json);
  const centralAfter = await req(ownerToken, 'GET', '/api/warehouses/pending-requirements?type=CENTRAL');
  check('(8) after retag: no longer shows under Central', centralAfter.status === 200 && !centralAfter.json.requirements.some((r) => r.materialName === 'QA Spicy Chicken Pcs'), centralAfter.json);

  // (3) Base Kitchen Manager dispatches a PARTIAL qty (7 of 10) against this
  // indent line, tied to the Base Kitchen warehouse as the source.
  const dispatch = await req(bkMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.bkWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.material, qtyDispatched: '7', indentLineId: line?.lineId });
  check('(9) Base Kitchen Mgr dispatches 7/10 against the indent line', dispatch.status === 201, dispatch.json);
  const transferId = dispatch.json?.stockTransfer?.id;
  check('(9b) transfer id returned', !!transferId, dispatch.json);

  const afterPartial = await req(bkMgrToken, 'GET', '/api/warehouses/pending-requirements?type=BASE_KITCHEN');
  const lineAfterPartial = afterPartial.json?.requirements?.find((r) => r.materialName === 'QA Spicy Chicken Pcs');
  check('(10) remaining requirement now shows 3 left (10 - 7 issued)', !!lineAfterPartial && lineAfterPartial.qtyIssued === '7.000' && lineAfterPartial.qtyRemaining === '3.000', afterPartial.json);

  // (4) Branch receives + verifies the dispatched qty -> credited to branch inventory.
  const receive = await req(branchMgrToken, 'POST', `/api/stock-transfers/${transferId}/receive`, { qtyReceived: '7' });
  check('(11) branch marks received with verified qty', receive.status === 200, receive.json);
  const stockRow = (await pool.query(`select qty_on_hand from inventory_stock where branch_id = $1 and raw_material_id = $2`, [ids.branch, ids.material])).rows[0];
  check('(12) branch inventory actually credited with received qty (7)', stockRow && Number(stockRow.qty_on_hand) === 7, stockRow);

  // (5) dispatch the remaining 3 pcs against the SAME indent line -> fully fulfilled.
  const dispatch2 = await req(bkMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.bkWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.material, qtyDispatched: '3', indentLineId: line?.lineId });
  check('(13) second dispatch of remaining 3 pcs against same indent line', dispatch2.status === 201, dispatch2.json);
  const transferId2 = dispatch2.json?.stockTransfer?.id;
  const receive2 = await req(branchMgrToken, 'POST', `/api/stock-transfers/${transferId2}/receive`, { qtyReceived: '3' });
  check('(14) branch receives the second batch', receive2.status === 200, receive2.json);

  const finalReq = await req(bkMgrToken, 'GET', '/api/warehouses/pending-requirements?type=BASE_KITCHEN');
  check('(15) indent now fully dispatched: no longer a pending requirement', finalReq.status === 200 && !finalReq.json.requirements.some((r) => r.materialName === 'QA Spicy Chicken Pcs'), finalReq.json);
  const stockRowFinal = (await pool.query(`select qty_on_hand from inventory_stock where branch_id = $1 and raw_material_id = $2`, [ids.branch, ids.material])).rows[0];
  check('(16) branch inventory now has the full 10 pcs (7+3)', stockRowFinal && Number(stockRowFinal.qty_on_hand) === 10, stockRowFinal);

  // (6) dispatching against an already-fulfilled indent line must be rejected.
  const overDispatch = await req(bkMgrToken, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.bkWh, toWarehouseId: ids.branchWh, rawMaterialId: ids.material, qtyDispatched: '1', indentLineId: line?.lineId });
  check('(17) dispatching against an already-fulfilled indent line is rejected', overDispatch.status >= 400, overDispatch.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
