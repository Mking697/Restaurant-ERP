// NEEDS UPDATE: legacy branch-manufacture/request fixtures predate the Base Kitchen-only dated-lot cutover.
// Current guarded acceptance: tests/base-kitchen-prepared-flow.integration.cjs. Convert old fixtures before rerunning; do not count this file as current acceptance.
// Owner's 8-point real-use-audit spec, point #2 (Nov 2026). Base Kitchen's
// own production/material-request lifecycle, and the branch-side block.
// Real HTTP+Postgres proof:
//   - a branch can no longer produce Semi-FG at all (Fixed-Recipe 403,
//     Actual Cutting 403) — unconditional, regardless of Base Kitchen
//     configuration;
//   - Base Kitchen's own catalog/recipe/production is independent of any
//     branch's existing BOM (never copied);
//   - only Owner/BASE_KITCHEN_MGR can produce; a Central Store Manager
//     cannot;
//   - Base Kitchen dispatch to a branch REQUIRES that branch's own
//     approved PREPARED requisition line (never ad-hoc);
//   - the legacy branch-to-branch fromBranchId shape is rejected outright;
//   - Base Kitchen's raw-material request to Central: propose -> only
//     Central/Owner can decide (not the Base Kitchen Mgr themselves) ->
//     approve -> fulfill (atomic CENTRAL debit / BASE_KITCHEN credit) ->
//     a second fulfill attempt is rejected (already consumed).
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
  branch: 'qa-bk2-branch', owner: 'qa-bk2-owner', bkMgr: 'qa-bk2-bkmgr', storeMgr: 'qa-bk2-storemgr', branchMgr: 'qa-bk2-branchmgr',
  centralWh: 'qa-bk2-central-wh', bkWh: 'qa-bk2-bk-wh', branchWh: 'qa-bk2-branch-wh',
  chickenMat: 'qa-bk2-chicken', oilMat: 'qa-bk2-oil',
  bkItem: 'qa-bk2-item', branchItem: 'qa-bk2-branch-item',
  requisition: 'qa-bk2-requisition', requisitionLine: 'qa-bk2-requisition-line',
};
const ownerToken = crypto.randomBytes(32).toString('hex');
const bkMgrToken = crypto.randomBytes(32).toString('hex');
const storeMgrToken = crypto.randomBytes(32).toString('hex');
const branchMgrToken = crypto.randomBytes(32).toString('hex');

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from semi_fg_transfer_receipts where transfer_id in (select id from semi_fg_transfers where to_branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from semi_fg_transfers where to_branch_id = $1 or from_warehouse_id = any($2)`, [ids.branch, [ids.centralWh, ids.bkWh]]);
  await pool.query(`delete from semi_fg_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from internal_requisition_lines where requisition_id = $1`, [ids.requisition]);
  await pool.query(`delete from internal_requisitions where id = $1`, [ids.requisition]);
  await pool.query(`delete from base_kitchen_material_requests where raw_material_id = any($1)`, [[ids.chickenMat, ids.oilMat]]);
  await pool.query(`delete from base_kitchen_semi_fg_productions where base_kitchen_menu_item_id = $1`, [ids.bkItem]);
  await pool.query(`delete from warehouse_semi_fg_stock where base_kitchen_menu_item_id = $1`, [ids.bkItem]);
  await pool.query(`delete from base_kitchen_bom_recipes where base_kitchen_menu_item_id = $1`, [ids.bkItem]);
  await pool.query(`delete from base_kitchen_menu_items where id = $1`, [ids.bkItem]);
  await pool.query(`delete from menu_items where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from batch_movements where actor_id = any($1)`, [[ids.owner, ids.bkMgr, ids.storeMgr, ids.branchMgr]]);
  await pool.query(`delete from stock_batches where warehouse_id = any($1)`, [[ids.centralWh, ids.bkWh]]);
  await pool.query(`delete from warehouse_stock where warehouse_id = any($1)`, [[ids.centralWh, ids.bkWh]]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.centralWh, ids.bkWh, ids.branchWh]]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.bkMgr, ids.storeMgr, ids.branchMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.bkMgr, ids.storeMgr, ids.branchMgr]]);
  await pool.query(`delete from raw_materials where id = any($1)`, [[ids.chickenMat, ids.oilMat]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA BK2 Branch','QABK2','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK2 Owner','+255****0991','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK2 BK Mgr','+255****0992','BASE_KITCHEN_MGR',null,'Active','{MENU_BOM}')`, [ids.bkMgr]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK2 Store Mgr','+255****0993','CENTRAL_STORE_MGR',null,'Active','{INVENTORY}')`, [ids.storeMgr]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BK2 Branch Mgr','+255****0994','BRANCH_MANAGER',$2,'Active','{MENU_BOM,INVENTORY}')`, [ids.branchMgr, ids.branch]);
  for (const [token, userId] of [[ownerToken, ids.owner], [bkMgrToken, ids.bkMgr], [storeMgrToken, ids.storeMgr], [branchMgrToken, ids.branchMgr]]) {
    await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), userId]);
  }
  await pool.query(`insert into raw_materials (id, name, unit, source_warehouse_type) values ($1,'QA BK2 Fresh Chicken','kg','BASE_KITCHEN')`, [ids.chickenMat]);
  await pool.query(`insert into raw_materials (id, name, unit, source_warehouse_type) values ($1,'QA BK2 Cooking Oil','ltr','CENTRAL')`, [ids.oilMat]);

  const results = []; const check = (label, cond, extra) => { results.push({ label, pass: !!cond, extra }); if (!cond) console.log('FAIL ' + label, JSON.stringify(extra)); };

  // --- warehouses ---
  const createCentral = await req(ownerToken, 'POST', '/api/warehouses', { type: 'CENTRAL', name: 'QA BK2 Central' });
  check('(setup) CENTRAL warehouse created', createCentral.status === 201, createCentral.json);
  const createBk = await req(ownerToken, 'POST', '/api/warehouses', { type: 'BASE_KITCHEN', name: 'QA BK2 Kitchen' });
  check('(setup) BASE_KITCHEN warehouse created', createBk.status === 201, createBk.json);
  const createBranchWh = await req(ownerToken, 'POST', '/api/warehouses', { type: 'BRANCH', name: 'QA BK2 Branch Store', branchId: ids.branch });
  check('(setup) BRANCH warehouse created', createBranchWh.status === 201, createBranchWh.json);
  await pool.query(`update warehouses set id = $2 where id = $1`, [createCentral.json.warehouse.id, ids.centralWh]);
  await pool.query(`update warehouses set id = $2 where id = $1`, [createBk.json.warehouse.id, ids.bkWh]);
  await pool.query(`update warehouses set id = $2 where id = $1`, [createBranchWh.json.warehouse.id, ids.branchWh]);

  // seed Base Kitchen's own raw stock (chicken) and Central's own stock (oil)
  await pool.query(`insert into stock_batches (id, warehouse_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_date, expiry_status) values ('qa-bk2-chicken-batch',$1,$2,'QA-CH-1','100','100', now() + interval '10 days', 'DATED')`, [ids.bkWh, ids.chickenMat]);
  await pool.query(`insert into warehouse_stock (id, warehouse_id, raw_material_id, qty_on_hand) values ('qa-bk2-chicken-wstock',$1,$2,'100')`, [ids.bkWh, ids.chickenMat]);
  await pool.query(`insert into stock_batches (id, warehouse_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_date, expiry_status) values ('qa-bk2-oil-batch',$1,$2,'QA-OIL-1','60','60', now() + interval '60 days', 'DATED')`, [ids.centralWh, ids.oilMat]);
  await pool.query(`insert into warehouse_stock (id, warehouse_id, raw_material_id, qty_on_hand) values ('qa-bk2-oil-wstock',$1,$2,'60')`, [ids.centralWh, ids.oilMat]);

  // --- (1) a branch can no longer produce Semi-FG at all ---
  const branchProd = await req(branchMgrToken, 'POST', '/api/semi-fg/production', { branchId: ids.branch, menuItemId: 'does-not-matter', quantity: '1', idempotencyKey: 'qa-bk2-blocked-1' });
  check('(1) branch Fixed-Recipe Semi-FG production is blocked (403)', branchProd.status === 403, branchProd.json);
  const branchCut = await req(branchMgrToken, 'POST', '/api/semi-fg/cutting', { branchId: ids.branch, menuItemId: 'does-not-matter', inputs: [{ rawMaterialId: ids.chickenMat, qtyKg: '1' }], outputQty: '1', wasteQtyKg: '0', idempotencyKey: 'qa-bk2-blocked-2' });
  check('(1b) branch Actual Cutting is blocked (403)', branchCut.status === 403, branchCut.json);

  // --- (2) Base Kitchen's own catalog + recipe (never copied from a branch) ---
  const createItem = await req(bkMgrToken, 'POST', '/api/base-kitchen/menu-items', { name: 'QA BK2 Cut Chicken', outputUnit: 'kg' });
  check('(2) Base Kitchen Manager creates its own catalog item (201)', createItem.status === 201, createItem.json);
  await pool.query(`update base_kitchen_menu_items set id = $2 where id = $1`, [createItem.json.item.id, ids.bkItem]);
  const centralCannotCreateItem = await req(storeMgrToken, 'POST', '/api/base-kitchen/menu-items', { name: 'QA BK2 Should Fail', outputUnit: 'kg' });
  check('(2b) a Central Store Manager cannot create a Base Kitchen item (403)', centralCannotCreateItem.status === 403, centralCannotCreateItem.json);

  const saveRecipe = await req(ownerToken, 'POST', '/api/base-kitchen/recipes', { baseKitchenMenuItemId: ids.bkItem, lines: [{ rawMaterialId: ids.chickenMat, qtyPerUnit: '1.200' }] });
  check('(3) Owner sets Base Kitchen\'s own independent recipe (200)', saveRecipe.status === 200 && saveRecipe.json.recipe?.length === 1, saveRecipe.json);

  // --- (4) production: only Owner/BASE_KITCHEN_MGR can produce ---
  const centralCannotProduce = await req(storeMgrToken, 'POST', '/api/base-kitchen/production', { baseKitchenMenuItemId: ids.bkItem, quantity: '10', idempotencyKey: 'qa-bk2-prod-blocked' });
  check('(4) a Central Store Manager cannot produce Base Kitchen Semi-FG (403)', centralCannotProduce.status === 403, centralCannotProduce.json);

  const produce = await req(bkMgrToken, 'POST', '/api/base-kitchen/production', { baseKitchenMenuItemId: ids.bkItem, quantity: '10', idempotencyKey: 'qa-bk2-prod-1' });
  check('(4b) Base Kitchen Manager produces 10kg (201), consuming 12kg chicken (1.2/unit)', produce.status === 201, produce.json);
  const stockAfterProd = (await pool.query(`select qty_on_hand from warehouse_semi_fg_stock where warehouse_id=$1 and base_kitchen_menu_item_id=$2`, [ids.bkWh, ids.bkItem])).rows[0];
  check('(4c) Base Kitchen\'s own flat Semi-FG balance credited 10.000', stockAfterProd && Number(stockAfterProd.qty_on_hand) === 10, stockAfterProd);
  const chickenAfterProd = (await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id=$1 and raw_material_id=$2`, [ids.bkWh, ids.chickenMat])).rows[0];
  check('(4d) Base Kitchen\'s own chicken stock debited to 88.000 (100 - 12)', chickenAfterProd && Number(chickenAfterProd.qty_on_hand) === 88, chickenAfterProd);

  // replay with same idempotency key does not double-credit
  const replayProd = await req(bkMgrToken, 'POST', '/api/base-kitchen/production', { baseKitchenMenuItemId: ids.bkItem, quantity: '10', idempotencyKey: 'qa-bk2-prod-1' });
  check('(4e) replaying the same idempotencyKey does not double-produce (200, replayed:true)', replayProd.status === 200 && replayProd.json.replayed === true, replayProd.json);
  const stockAfterReplay = (await pool.query(`select qty_on_hand from warehouse_semi_fg_stock where warehouse_id=$1 and base_kitchen_menu_item_id=$2`, [ids.bkWh, ids.bkItem])).rows[0];
  check('(4f) stock unchanged by the replay (still 10.000)', stockAfterReplay && Number(stockAfterReplay.qty_on_hand) === 10, stockAfterReplay);

  // --- (5) dispatch to the branch REQUIRES that branch's own approved PREPARED requisition line ---
  await pool.query(`insert into menu_items(id,branch_id,name,output_unit,price,is_semi_fg,is_sellable) values($1,$2,'QA BK2 Cut Chicken','kg','0',true,false)`, [ids.branchItem, ids.branch]);
  await pool.query(`insert into internal_requisitions(id,branch_id,requested_by_id,status) values($1,$2,$3,'APPROVED')`, [ids.requisition, ids.branch, ids.branchMgr]);
  await pool.query(`insert into internal_requisition_lines(id,requisition_id,line_type,menu_item_id,qty_requested,qty_approved,status) values($1,$2,'PREPARED',$3,'6','6','APPROVED')`, [ids.requisitionLine, ids.requisition, ids.branchItem]);

  const legacyDispatch = await req(bkMgrToken, 'POST', '/api/semi-fg-transfers', { fromBranchId: ids.branch, toBranchId: ids.branch, sourceMenuItemId: ids.branchItem, qtyDispatched: '1' });
  check('(5) the legacy branch-to-branch fromBranchId shape is rejected outright (403)', legacyDispatch.status === 403, legacyDispatch.json);

  const noRequisitionDispatch = await req(bkMgrToken, 'POST', '/api/semi-fg-transfers', { fromWarehouseId: ids.bkWh, toBranchId: ids.branch, sourceBaseKitchenMenuItemId: ids.bkItem, qtyDispatched: '6' });
  check('(5b) a Base Kitchen dispatch with no requisitionLineId is rejected (400, required)', noRequisitionDispatch.status === 400, noRequisitionDispatch.json);

  const dispatch = await req(bkMgrToken, 'POST', '/api/semi-fg-transfers', { fromWarehouseId: ids.bkWh, toBranchId: ids.branch, sourceBaseKitchenMenuItemId: ids.bkItem, qtyDispatched: '6', requisitionLineId: ids.requisitionLine });
  check('(6) a real Base Kitchen -> branch dispatch against the approved requisition line succeeds (201)', dispatch.status === 201 && dispatch.json.semiFgTransfer?.destMenuItemId === ids.branchItem, dispatch.json);
  const stockAfterDispatch = (await pool.query(`select qty_on_hand from warehouse_semi_fg_stock where warehouse_id=$1 and base_kitchen_menu_item_id=$2`, [ids.bkWh, ids.bkItem])).rows[0];
  check('(6b) Base Kitchen\'s own Semi-FG balance debited to 4.000 (10 - 6)', stockAfterDispatch && Number(stockAfterDispatch.qty_on_hand) === 4, stockAfterDispatch);

  const transferId = dispatch.json.semiFgTransfer?.id;
  const receive = await req(branchMgrToken, 'POST', `/api/semi-fg-transfers/${transferId}/receive`, { qtyReceived: '6' });
  check('(7) the destination branch receives it normally, unchanged receive flow (200)', receive.status === 200 && receive.json.transfer?.status === 'RECEIVED', receive.json);
  const branchStock = (await pool.query(`select qty_on_hand from semi_fg_stock where branch_id=$1 and menu_item_id=$2`, [ids.branch, ids.branchItem])).rows[0];
  check('(7b) branch Semi-FG stock credited exactly 6.000', branchStock && Number(branchStock.qty_on_hand) === 6, branchStock);

  // --- (8) Base Kitchen's raw-material request to Central ---
  const propose = await req(bkMgrToken, 'POST', '/api/base-kitchen/material-requests', { rawMaterialId: ids.oilMat, qty: '20', reasonNote: 'QA shortfall test' });
  check('(8) Base Kitchen proposes a material request to Central (201)', propose.status === 201, propose.json);
  const requestId = propose.json.request?.id;

  const selfDecide = await req(bkMgrToken, 'POST', `/api/base-kitchen/material-requests/${requestId}/decide`, { decision: 'APPROVE' });
  check('(8b) Base Kitchen Manager cannot decide their own request (403, Central/Owner only)', selfDecide.status === 403, selfDecide.json);

  const decide = await req(storeMgrToken, 'POST', `/api/base-kitchen/material-requests/${requestId}/decide`, { decision: 'APPROVE' });
  check('(9) Central Store Manager approves the request (200)', decide.status === 200 && decide.json.request?.status === 'APPROVED', decide.json);

  const fulfill = await req(storeMgrToken, 'POST', `/api/base-kitchen/material-requests/${requestId}/fulfill`, { fromWarehouseId: ids.centralWh });
  check('(10) Central fulfils the approved request (200, atomic debit/credit)', fulfill.status === 200 && fulfill.json.request?.status === 'CONSUMED', fulfill.json);
  const centralOilAfter = (await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id=$1 and raw_material_id=$2`, [ids.centralWh, ids.oilMat])).rows[0];
  check('(10b) CENTRAL oil stock debited to 40.000 (60 - 20)', centralOilAfter && Number(centralOilAfter.qty_on_hand) === 40, centralOilAfter);
  const bkOilAfter = (await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id=$1 and raw_material_id=$2`, [ids.bkWh, ids.oilMat])).rows[0];
  check('(10c) BASE_KITCHEN oil stock credited to 20.000', bkOilAfter && Number(bkOilAfter.qty_on_hand) === 20, bkOilAfter);

  const secondFulfill = await req(storeMgrToken, 'POST', `/api/base-kitchen/material-requests/${requestId}/fulfill`, { fromWarehouseId: ids.centralWh });
  check('(11) a second fulfill attempt on an already-CONSUMED request is rejected (409)', secondFulfill.status === 409, secondFulfill.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail.map((f) => f.label) }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
