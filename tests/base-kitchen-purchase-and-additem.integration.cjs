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
  bkWh: 'qa-bkp-bkwh', centralWh: 'qa-bkp-centralwh',
  owner: 'qa-bkp-owner', bkMgr: 'qa-bkp-bkmgr', centralMgr: 'qa-bkp-centralmgr',
  vendor: 'qa-bkp-vendor',
};
const ownerToken = crypto.randomBytes(32).toString('hex');
const bkMgrToken = crypto.randomBytes(32).toString('hex');
const centralMgrToken = crypto.randomBytes(32).toString('hex');
let newMaterialId = '';

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  if (newMaterialId) {
    await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where raw_material_id = $1)`, [newMaterialId]);
    await pool.query(`delete from stock_batches where raw_material_id = $1`, [newMaterialId]);
    await pool.query(`delete from warehouse_stock where raw_material_id = $1`, [newMaterialId]);
    await pool.query(`delete from central_grn_lines where raw_material_id = $1`, [newMaterialId]);
    await pool.query(`delete from central_purchase_order_lines where raw_material_id = $1`, [newMaterialId]);
    await pool.query(`delete from raw_materials where id = $1`, [newMaterialId]);
  }
  await pool.query(`delete from central_three_way_match where warehouse_id = $1`, [ids.bkWh]);
  await pool.query(`delete from central_vendor_invoices where warehouse_id = $1`, [ids.bkWh]);
  await pool.query(`delete from central_grns where warehouse_id = $1`, [ids.bkWh]);
  await pool.query(`delete from central_purchase_order_lines where po_id in (select id from central_purchase_orders where warehouse_id = $1)`, [ids.bkWh]);
  await pool.query(`delete from central_purchase_orders where warehouse_id = $1`, [ids.bkWh]);
  await pool.query(`delete from central_purchase_requests where warehouse_id = $1`, [ids.bkWh]);
  await pool.query(`delete from vendors where id = $1`, [ids.vendor]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.bkMgr, ids.centralMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.bkMgr, ids.centralMgr]]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.bkWh, ids.centralWh]]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into warehouses (id, type, name) values ($1,'BASE_KITCHEN','QA BKP Base Kitchen')`, [ids.bkWh]);
  await pool.query(`insert into warehouses (id, type, name) values ($1,'CENTRAL','QA BKP Central')`, [ids.centralWh]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BKP Owner','+255****2001','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BKP BK Mgr','+255****2002','BASE_KITCHEN_MGR',null,'Active','{INVENTORY,PURCHASE_ORDER,ACCOUNTS_EXPENSES}')`, [ids.bkMgr]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA BKP Central Mgr','+255****2003','CENTRAL_STORE_MGR',null,'Active','{INVENTORY,PURCHASE_ORDER,ACCOUNTS_EXPENSES}')`, [ids.centralMgr]);
  for (const [token, uid] of [[ownerToken, ids.owner], [bkMgrToken, ids.bkMgr], [centralMgrToken, ids.centralMgr]]) {
    await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), uid]);
  }
  await pool.query(`insert into vendors (id, name, phone_e164, status, scope) values ($1,'QA BKP Vendor','+255****2099','APPROVED','CENTRAL')`, [ids.vendor]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- Part A: "Add Item" ---------------------------------------------
  const crossTypeAddItem = await req(centralMgrToken, 'POST', `/api/warehouses/${ids.bkWh}/stock-in`, { name: 'QA New Masala Mix', unit: 'kg', qty: '5', batchNo: 'QA-NEW-1', expiryDate: '2027-06-01' });
  check('(1) a Central Store Mgr cannot Add Item into Base Kitchen (403)', crossTypeAddItem.status === 403, crossTypeAddItem.json);

  const addItem = await req(bkMgrToken, 'POST', `/api/warehouses/${ids.bkWh}/stock-in`, { name: 'QA New Masala Mix', unit: 'kg', qty: '5', batchNo: 'QA-NEW-1', expiryDate: '2027-06-01' });
  check('(2) Base Kitchen Mgr can Add a brand-new Item into their own Base Kitchen', addItem.status === 201, addItem.json);
  newMaterialId = addItem.json?.rawMaterialId;
  check('(2b) a real new raw_materials row was created, tagged BASE_KITCHEN', !!newMaterialId, addItem.json);
  const materialRow = newMaterialId ? (await pool.query(`select name, unit, source_warehouse_type from raw_materials where id = $1`, [newMaterialId])).rows[0] : null;
  check('(3) new material defaults sourceWarehouseType to the warehouse it was added into', materialRow && materialRow.source_warehouse_type === 'BASE_KITCHEN' && materialRow.name === 'QA New Masala Mix', materialRow);
  const stockRow = newMaterialId ? (await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id = $1 and raw_material_id = $2`, [ids.bkWh, newMaterialId])).rows[0] : null;
  check('(4) opening stock (5kg) actually credited to Base Kitchen', stockRow && Number(stockRow.qty_on_hand) === 5, stockRow);

  // reusing the same name again (by its own manager) must reuse, not duplicate
  const reuse = await req(bkMgrToken, 'POST', `/api/warehouses/${ids.bkWh}/stock-in`, { name: 'QA New Masala Mix', unit: 'kg', qty: '2' });
  check('(5) re-adding the same name+unit reuses the catalog row (no duplicate)', reuse.status === 201 && reuse.json?.rawMaterialId === newMaterialId, reuse.json);
  const stockRowAfter = newMaterialId ? (await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id = $1 and raw_material_id = $2`, [ids.bkWh, newMaterialId])).rows[0] : null;
  check('(6) stock accumulated to 7kg (5+2), not reset', stockRowAfter && Number(stockRowAfter.qty_on_hand) === 7, stockRowAfter);

  // --- Part B: Base Kitchen vendor Purchase pipeline -------------------
  const crossTypeRequest = await req(centralMgrToken, 'POST', '/api/central-purchase/requests', { warehouseId: ids.bkWh, vendorId: ids.vendor, lines: [{ rawMaterialId: newMaterialId, qty: '10', rate: '2500' }] });
  check('(7) a Central Store Mgr cannot raise a purchase request for Base Kitchen (403)', crossTypeRequest.status === 403, crossTypeRequest.json);

  const bkRequest = await req(bkMgrToken, 'POST', '/api/central-purchase/requests', { warehouseId: ids.bkWh, vendorId: ids.vendor, lines: [{ rawMaterialId: newMaterialId, qty: '10', rate: '2500' }] });
  check('(8) Base Kitchen Mgr can raise a purchase request for their own Base Kitchen', bkRequest.status === 201, bkRequest.json);
  const requestId = bkRequest.json?.request?.id;
  const requestStatus = bkRequest.json?.request?.status;
  check('(8b) a real request row exists with an id', !!requestId, bkRequest.json);

  // No value threshold configured in this fresh QA DB -> auto-approved (not gated).
  check('(9) with no value threshold configured, request auto-approves', requestStatus === 'APPROVED', bkRequest.json);

  const crossTypePo = await req(centralMgrToken, 'POST', '/api/central-purchase/orders', { warehouseId: ids.bkWh, vendorId: ids.vendor, requestId, lines: [{ rawMaterialId: newMaterialId, qty: '10', rate: '2500' }] });
  check('(10) a Central Store Mgr cannot create a PO for Base Kitchen (403)', crossTypePo.status === 403, crossTypePo.json);

  const po = await req(bkMgrToken, 'POST', '/api/central-purchase/orders', { warehouseId: ids.bkWh, vendorId: ids.vendor, requestId, lines: [{ rawMaterialId: newMaterialId, qty: '10', rate: '2500' }] });
  check('(11) Base Kitchen Mgr creates the PO against their approved request', po.status === 201, po.json);
  const poId = po.json?.purchaseOrder?.id;
  check('(11b) PO id returned', !!poId, po.json);

  const receive = await req(bkMgrToken, 'POST', `/api/central-purchase/orders/${poId}/receive`, {});
  check('(12) Base Kitchen Mgr records Material Receive (creates GRN)', receive.status === 201, receive.json);
  const grnId = receive.json?.grn?.id;
  check('(12b) GRN id returned', !!grnId, receive.json);

  const crossTypeQuality = await req(centralMgrToken, 'POST', `/api/central-purchase/grns/${grnId}/quality`, { result: 'PASS', note: '', failedLines: [] });
  check('(13) a Central Store Mgr cannot record quality for a Base Kitchen GRN (403)', crossTypeQuality.status === 403, crossTypeQuality.json);

  const quality = await req(bkMgrToken, 'POST', `/api/central-purchase/grns/${grnId}/quality`, { result: 'PASS', note: '', failedLines: [] });
  check('(14) Base Kitchen Mgr records PASS quality -> credits Base Kitchen stock', quality.status === 200, quality.json);
  const stockRowAfterPurchase = (await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id = $1 and raw_material_id = $2`, [ids.bkWh, newMaterialId])).rows[0];
  check('(15) Base Kitchen warehouse_stock now has 17kg (7 opening + 10 purchased)', stockRowAfterPurchase && Number(stockRowAfterPurchase.qty_on_hand) === 17, stockRowAfterPurchase);

  const invoiceForm = new FormData();
  invoiceForm.append('invoiceNumber', 'QA-INV-1');
  invoiceForm.append('amount', '25000');
  const invoiceRes = await fetch(`${BASE}/api/central-purchase/orders/${poId}/invoice`, { method: 'POST', headers: { cookie: `restaurant_session=${bkMgrToken}`, origin: BASE }, body: invoiceForm });
  const invoiceJson = await invoiceRes.json().catch(() => ({}));
  check('(16) Base Kitchen Mgr records the vendor invoice (3-way match)', invoiceRes.status === 201, invoiceJson);
  check('(16b) invoice matches PO/GRN exactly -> payment PENDING', invoiceJson?.match?.paymentStatus === 'PENDING' && invoiceJson?.match?.matched === true, invoiceJson);

  const approvePay = await req(bkMgrToken, 'POST', `/api/central-purchase/orders/${poId}/three-way/approve`, {});
  check('(17) Base Kitchen Mgr (with ACCOUNTS_EXPENSES) approves payment', approvePay.status === 200 && approvePay.json?.match?.paymentStatus === 'APPROVED', approvePay.json);
  const markPaid = await req(bkMgrToken, 'POST', `/api/central-purchase/orders/${poId}/three-way/paid`, {});
  check('(18) Base Kitchen Mgr marks it paid', markPaid.status === 200 && markPaid.json?.match?.paymentStatus === 'PAID', markPaid.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
