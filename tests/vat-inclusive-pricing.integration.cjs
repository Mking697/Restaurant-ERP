// Owner's 8-point real-use-audit spec, point #4 (Nov 2026): real
// HTTP+Postgres proof that the customer-facing total NEVER changes
// because of VAT (price is already tax-inclusive — the Owner's own
// words), while the internal VAT breakdown used for TRA reporting is
// still correctly extracted and reported.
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

const ids = { branch: 'qa-vat4-branch', cashier: 'qa-vat4-cashier', dish: 'qa-vat4-dish', rice: 'qa-vat4-rice', filler: 'qa-vat4-filler' };
const token = crypto.randomBytes(32).toString('hex');
async function req(method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from pos_order_lines where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_receipts where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_documents where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_orders where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from stock_batches where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from bom_recipes where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from stock_movements where raw_material_id = $1`, [ids.filler]);
  await pool.query(`delete from menu_items where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from raw_materials where id = $1`, [ids.filler]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.cashier]);
  await pool.query(`delete from users where id = $1`, [ids.cashier]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng, vat_rate_percent) values ($1,'QA VAT4 Branch','QAVAT4','0','0','18.00')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA VAT4 Cashier','+255****0995','CASHIER',$2,'Active','{POS_CASHIER,MENU_BOM,OFFICIAL_SALES_REPORTS}')`, [ids.cashier, ids.branch]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.cashier]);

  const results = []; const check = (label, cond, extra) => { results.push({ label, pass: !!cond, extra }); if (!cond) console.log('FAIL ' + label, JSON.stringify(extra)); };

  const dish = await req('POST', '/api/menu-items', { branchId: ids.branch, name: 'QA VAT4 Dish', price: '118.00', isSemiFg: false, outputUnit: 'portion' });
  check('(setup) dish created at a round VAT-inclusive price of 118.00', dish.status === 201, dish.json);
  const rice = await req('POST', '/api/menu-items', { branchId: ids.branch, name: 'QA VAT4 Rice', price: '59.00', isSemiFg: false, outputUnit: 'portion' });
  check('(setup) second item created at 59.00', rice.status === 201, rice.json);
  const dishId = dish.json?.menuItem?.id, riceId = rice.json?.menuItem?.id;

  // Trivial recipes (every sellable item needs one) + ample stock — the
  // recipe cost/stock side is irrelevant to this VAT-pricing proof.
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA VAT4 Filler','kg')`, [ids.filler]);
  await pool.query(`insert into inventory_stock (id, branch_id, raw_material_id, qty_on_hand) values ('qa-vat4-stock',$1,$2,'1000.000')`, [ids.branch, ids.filler]);
  await pool.query(`insert into stock_batches (id, branch_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_date, expiry_status) values ('qa-vat4-batch',$1,$2,'QA-F-1','1000','1000', now() + interval '30 days', 'DATED')`, [ids.branch, ids.filler]);
  await req('POST', '/api/bom-recipes', { branchId: ids.branch, menuItemId: dishId, componentType: 'RAW_MATERIAL', rawMaterialId: ids.filler, componentMenuItemId: null, qtyPerUnit: '0.001' });
  await req('POST', '/api/bom-recipes', { branchId: ids.branch, menuItemId: riceId, componentType: 'RAW_MATERIAL', rawMaterialId: ids.filler, componentMenuItemId: null, qtyPerUnit: '0.001' });

  const order = await req('POST', '/api/pos/orders', { branchId: ids.branch, channel: 'DINE_IN', tableNo: 'T1', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }, { menuItemId: riceId, qty: 1 }] });
  check('(1) order succeeds (201)', order.status === 201, order.json);

  // The customer's charged total is EXACTLY the sum of the configured
  // prices (118.00 + 59.00 = 177.00) — VAT is never added on top.
  check('(2) receipt totalAmount is exactly the sum of configured prices, no VAT added on top (177.00)', order.json?.receipt?.totalAmount === '177.00', order.json?.receipt);

  // The internal breakdown still correctly EXTRACTS the VAT already
  // sitting inside that same 177.00 (18% of the net, not of the gross):
  // 177.00 / 1.18 = 150.00 net exactly, 27.00 VAT exactly, both round
  // numbers precisely because 118 and 59 were chosen as 118%/59% of 100/50.
  check('(3) receipt.subtotal (net) is correctly extracted, not the gross (150.00)', order.json?.receipt?.subtotal === '150.00', order.json?.receipt);
  check('(4) receipt.taxAmount (internal VAT) is correctly extracted (27.00)', order.json?.receipt?.taxAmount === '27.00', order.json?.receipt);
  check('(5) subtotal + taxAmount reconstructs the gross total exactly (150.00 + 27.00 = 177.00)', order.json?.receipt && (Number(order.json.receipt.subtotal) + Number(order.json.receipt.taxAmount)).toFixed(2) === '177.00', order.json?.receipt);

  const dbOrder = (await pool.query(`select subtotal, tax_amount, total_amount from pos_orders where branch_id = $1`, [ids.branch])).rows[0];
  check('(6) the persisted order row matches: total 177.00, subtotal 150.00, VAT 27.00', dbOrder && dbOrder.total_amount === '177.00' && dbOrder.subtotal === '150.00' && dbOrder.tax_amount === '27.00', dbOrder);

  // The /api/vat/vat-summary export (Owner's own confirmation: TRA report
  // breakdown must stay) reports the SAME extracted figures for this sale.
  const today = new Date().toISOString().slice(0, 10);
  const summary = await req('GET', `/api/vat/vat-summary?from=${today}&to=${today}&branchId=${ids.branch}`);
  check('(7) VAT summary export succeeds (200)', summary.status === 200, summary.json);
  check('(8) VAT summary grandTaxableValue matches the net 150.00', summary.json?.grandTaxableValue === '150.00', summary.json);
  check('(9) VAT summary grandTotalTax matches the extracted VAT 27.00', summary.json?.grandTotalTax === '27.00', summary.json);
  check('(10) VAT summary grandTotalValue matches the real gross sales total 177.00 (never inflated)', summary.json?.grandTotalValue === '177.00', summary.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail.map((f) => f.label) }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
