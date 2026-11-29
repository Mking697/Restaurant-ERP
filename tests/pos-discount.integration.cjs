// Phase 3 (Owner-requested, Nov 2026): real HTTP+PostgreSQL proof for POS
// discounts (applyOrderDiscount in pos-orders.ts) — a staff-meal/birthday/
// complaint comp applied at the moment money is actually collected. Checks:
// discount reduces subtotal+tax+total proportionally (pre-tax discount,
// standard VAT treatment), a reason is mandatory, percent/amount are
// mutually exclusive, an over-large flat discount is capped at the bill
// itself (never negative), a >15% discount raises a HIGH_DISCOUNT posAlerts
// row, and the amount actually captured in pos_payments (what reconciles
// against the shift's cash drawer) matches the discounted total exactly —
// both for createPosOrder (PAYMENT_FIRST/FAST_FOOD) and settlePosOrder
// (PRODUCTION_FIRST/CONVENTIONAL dine-in).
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
  branchFF: 'qa-disc-branch-ff', branchCv: 'qa-disc-branch-cv', cashier: 'qa-disc-cashier', mat: 'qa-disc-mat',
};
const token = crypto.randomBytes(32).toString('hex');
const cookie = `restaurant_session=${token}`;

async function req(method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from pos_token_sequences where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from stock_movements where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where branch_id = any($1))`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from stock_batches where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from inventory_stock where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from bom_recipes where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_payment_allocations where order_id in (select id from pos_orders where branch_id = any($1))`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_payments where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_alerts where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_documents where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_receipts where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_production_ticket_lines where ticket_id in (select id from pos_production_tickets where branch_id = any($1))`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_production_tickets where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_order_lines where order_id in (select id from pos_orders where branch_id = any($1))`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_order_attempts where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from pos_orders where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from inventory_stock where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from menu_items where branch_id = any($1)`, [[ids.branchFF, ids.branchCv]]);
  await pool.query(`delete from raw_materials where id = $1`, [ids.mat]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.cashier]);
  await pool.query(`delete from users where id = $1`, [ids.cashier]);
  await pool.query(`delete from branches where id = any($1)`, [[ids.branchFF, ids.branchCv]]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng, operating_concept) values ($1,'QA Disc FF','QADFF','0','0','FAST_FOOD'),($2,'QA Disc Conventional','QADCV','0','0','CONVENTIONAL')`, [ids.branchFF, ids.branchCv]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Discount Cashier','+255700000900','CASHIER',$2,'Active','{POS_CASHIER,MENU_BOM}')`, [ids.cashier, ids.branchFF]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.cashier]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA Disc Rice','kg')`, [ids.mat]);
  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- Setup: a FAST_FOOD-branch dish, TSh 1000, no tax complications beyond branch default VAT ---
  const dish = await req('POST', '/api/menu-items', { branchId: ids.branchFF, name: 'QA Disc Plate', price: '1000.00', outputUnit: 'portion' });
  check('(setup) dish created', dish.status === 201, dish.json);
  const dishId = dish.json?.menuItem?.id;
  await req('POST', '/api/bom-recipes', { branchId: ids.branchFF, menuItemId: dishId, componentType: 'RAW_MATERIAL', rawMaterialId: ids.mat, componentMenuItemId: null, qtyPerUnit: '0.100' });
  await pool.query(`insert into inventory_stock (id, branch_id, raw_material_id, qty_on_hand) values ('qa-disc-s1',$1,$2,'10.000')`, [ids.branchFF, ids.mat]);
  await pool.query(`insert into stock_batches (id, branch_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_status) values ('qa-disc-batch-1',$1,$2,'QA-DISC-LOT-1','10.000','10.000','NON_EXPIRING')`, [ids.branchFF, ids.mat]);

  // --- (a) no discount at all: baseline sanity ---
  const baseline = await req('POST', '/api/pos/orders', { branchId: ids.branchFF, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }] });
  check('(a) baseline order (no discount) succeeds', baseline.status === 201, baseline.json);
  const baselineSubtotal = Number(baseline.json?.receipt?.subtotal), baselineTax = Number(baseline.json?.receipt?.taxAmount), baselineTotal = Number(baseline.json?.receipt?.totalAmount);
  check('(a2) baseline totalAmount = subtotal + tax (sanity before comparing discounted runs)', Math.abs(baselineTotal - (baselineSubtotal + baselineTax)) < 0.01, { baselineSubtotal, baselineTax, baselineTotal });

  // --- (b) discount requires a reason ---
  const noReason = await req('POST', '/api/pos/orders', { branchId: ids.branchFF, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }], discountPercent: '10' });
  check('(b) discount without a reason is rejected (400)', noReason.status === 400, noReason.json);

  // --- (c) percent AND amount together is rejected ---
  const both = await req('POST', '/api/pos/orders', { branchId: ids.branchFF, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }], discountPercent: '10', discountAmount: '50', discountReason: 'test' });
  check('(c) providing both discountPercent and discountAmount is rejected (400)', both.status === 400, both.json);

  // --- (d) a real 10% discount: subtotal/tax/total all reduced proportionally, reconciles exactly ---
  const disc10 = await req('POST', '/api/pos/orders', { branchId: ids.branchFF, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }], discountPercent: '10', discountReason: 'staff meal' });
  check('(d) 10% discount order succeeds (201)', disc10.status === 201, disc10.json);
  const d10Subtotal = Number(disc10.json?.receipt?.subtotal), d10Tax = Number(disc10.json?.receipt?.taxAmount), d10Total = Number(disc10.json?.receipt?.totalAmount);
  check('(d2) discounted subtotal = baseline subtotal * 0.90', Math.abs(d10Subtotal - baselineSubtotal * 0.9) < 0.02, { d10Subtotal, expected: baselineSubtotal * 0.9 });
  check('(d3) discounted tax scaled down proportionally too (pre-tax discount)', Math.abs(d10Tax - baselineTax * 0.9) < 0.02, { d10Tax, expected: baselineTax * 0.9 });
  check('(d4) discounted total = discounted subtotal + discounted tax exactly', Math.abs(d10Total - (d10Subtotal + d10Tax)) < 0.01, { d10Subtotal, d10Tax, d10Total });
  check('(d5) receipt reports discountAmount > 0', Number(disc10.json?.receipt?.discountAmount) > 0, disc10.json?.receipt);

  const disc10OrderId = disc10.json?.order?.id;
  const dbRow = (await pool.query(`select discount_percent, discount_amount, discount_reason, subtotal, tax_amount, total_amount from pos_orders where id = $1`, [disc10OrderId])).rows[0];
  check('(d6) real DB row persists discountPercent/discountAmount/discountReason', dbRow.discount_reason === 'staff meal' && Number(dbRow.discount_percent) === 10, dbRow);
  check('(d7) real DB row\'s own subtotal/tax/total match what was returned (single source of truth)', Math.abs(Number(dbRow.subtotal) - d10Subtotal) < 0.01 && Math.abs(Number(dbRow.total_amount) - d10Total) < 0.01, dbRow);

  const paymentRow = (await pool.query(`select amount from pos_payments where order_id = $1`, [disc10OrderId])).rows[0];
  check('(d8) the ACTUAL captured payment (what reconciles the cash drawer) equals the discounted total, not the original', Math.abs(Number(paymentRow.amount) - d10Total) < 0.01, paymentRow);

  const alertsAfter10 = (await pool.query(`select * from pos_alerts where order_id = $1`, [disc10OrderId])).rows;
  check('(d9) a 10% discount (below the 15% threshold) does NOT raise a HIGH_DISCOUNT alert', alertsAfter10.length === 0, alertsAfter10);

  // --- (e) a 25% discount DOES raise a HIGH_DISCOUNT alert, with the reason carried through ---
  const disc25 = await req('POST', '/api/pos/orders', { branchId: ids.branchFF, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }], discountPercent: '25', discountReason: 'complaint comp - cold food' });
  check('(e) 25% discount order succeeds (201)', disc25.status === 201, disc25.json);
  const alertsAfter25 = (await pool.query(`select alert_type, reason, sent_to_owner from pos_alerts where order_id = $1`, [disc25.json?.order?.id])).rows;
  check('(e2) a 25% discount (above the 15% threshold) DOES raise exactly one HIGH_DISCOUNT alert with the reason', alertsAfter25.length === 1 && alertsAfter25[0].alert_type === 'HIGH_DISCOUNT' && alertsAfter25[0].reason === 'complaint comp - cold food', alertsAfter25);

  // --- (f) an oversized flat discount is capped at the subtotal, never goes negative ---
  const hugeFlat = await req('POST', '/api/pos/orders', { branchId: ids.branchFF, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }], discountAmount: '999999.00', discountReason: 'owner comp - full waive' });
  check('(f) an oversized flat discount still succeeds (capped, not rejected)', hugeFlat.status === 201, hugeFlat.json);
  check('(f2) capped discount never pushes totalAmount below zero', Number(hugeFlat.json?.receipt?.totalAmount) >= 0, hugeFlat.json?.receipt);
  check('(f3) capped discount amount never exceeds the original subtotal', Number(hugeFlat.json?.receipt?.discountAmount) <= baselineSubtotal + 0.01, hugeFlat.json?.receipt);

  // --- (g) settlePosOrder (CONVENTIONAL dine-in) supports the same discount, proving both call-sites are wired ---
  await pool.query(`update users set branch_id = $1 where id = $2`, [ids.branchCv, ids.cashier]);
  const dineDish = await req('POST', '/api/menu-items', { branchId: ids.branchCv, name: 'QA Disc Dine Plate', price: '2000.00', outputUnit: 'portion' });
  check('(g0) dine-in dish created', dineDish.status === 201, dineDish.json);
  const dineDishId = dineDish.json?.menuItem?.id;
  await req('POST', '/api/bom-recipes', { branchId: ids.branchCv, menuItemId: dineDishId, componentType: 'RAW_MATERIAL', rawMaterialId: ids.mat, componentMenuItemId: null, qtyPerUnit: '0.100' });
  await pool.query(`insert into inventory_stock (id, branch_id, raw_material_id, qty_on_hand) values ('qa-disc-s2',$1,$2,'10.000')`, [ids.branchCv, ids.mat]);
  await pool.query(`insert into stock_batches (id, branch_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_status) values ('qa-disc-batch-2',$1,$2,'QA-DISC-LOT-2','10.000','10.000','NON_EXPIRING')`, [ids.branchCv, ids.mat]);
  const dineOpen = await req('POST', '/api/pos/orders', { branchId: ids.branchCv, channel: 'DINE_IN', tableNo: 'T-DISC-1', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dineDishId, qty: 1 }] });
  check('(g) dine-in table order opens (OPEN status, no payment yet)', dineOpen.status === 201 && dineOpen.json?.order?.status === 'OPEN', dineOpen.json);
  const dineOrderId = dineOpen.json?.order?.id;
  const settle = await req('POST', `/api/pos/orders/${dineOrderId}/settle`, { tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), discountPercent: '20', discountReason: 'birthday treat' });
  check('(g2) settling the table with a 20% discount succeeds (2xx)', settle.status >= 200 && settle.status < 300, settle.json);
  // Dine plate is 2000.00 net + 18% VAT = 2360.00 undiscounted grand total.
  // A 20% discount applies pre-tax: net 1600.00 + 18% VAT (288.00) = 1888.00.
  check('(g3) settle receipt total = 20% off pre-tax, VAT recomputed on the discounted net (1888.00)', Math.abs(Number(settle.json?.receipt?.totalAmount) - 1888) < 0.5, settle.json?.receipt);
  const settlePaymentRow = (await pool.query(`select amount from pos_payments where order_id = $1`, [dineOrderId])).rows[0];
  check('(g4) settle path also captures the DISCOUNTED amount as the real payment (reconciles the drawer)', Math.abs(Number(settlePaymentRow.amount) - Number(settle.json?.receipt?.totalAmount)) < 0.01, settlePaymentRow);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
