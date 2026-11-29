// Real-use audit (Owner-requested, Nov 2026): Swiggy/Zomato are India-only
// food-delivery aggregators that never operated in Tanzania; this is real
// HTTP+PostgreSQL proof that they have been replaced by the 4 real
// Tanzania aggregators (Piki, Bolt Food, Selcom Duka, Kukurico) for all NEW
// writes, while legacy enum values stay valid for backward compatibility.
// Checks: (a) a new POS order can use a Tanzania aggregator channel; (b) the
// Aggregator Recon endpoint accepts a Tanzania channel but REJECTS a
// legacy SWIGGY/ZOMATO channel for a brand-new settlement; (c) a POS order
// tendered with a Tanzania aggregator channel correctly SKIPS the General
// Ledger POS-sale posting (same as the old Swiggy/Zomato skip, now
// generalized) so Accounts' separate Aggregator Recon stays the single
// source of truth for that sale, with no double-posting.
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

const ids = { branch: 'qa-agg-branch', owner: 'qa-agg-owner', mat: 'qa-agg-mat' };
const token = crypto.randomBytes(32).toString('hex');
const cookie = `restaurant_session=${token}`;

async function req(method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from pos_token_sequences where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from stock_movements where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from stock_batches where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from bom_recipes where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from journal_entries where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from aggregator_orders where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_payment_allocations where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_payments where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_documents where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_receipts where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_production_ticket_lines where ticket_id in (select id from pos_production_tickets where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_production_tickets where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_order_lines where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_order_attempts where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_orders where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from menu_items where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from ledger_accounts where code in ('1000','1020','4000','2100','5400')`);
  await pool.query(`delete from raw_materials where id = $1`, [ids.mat]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.owner]);
  await pool.query(`delete from users where id = $1`, [ids.owner]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng, operating_concept) values ($1,'QA Agg Branch','QAAGG','0','0','FAST_FOOD')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Agg Owner','+255****0807','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.owner]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA Agg Rice','kg')`, [ids.mat]);
  await pool.query(`insert into ledger_accounts (id, code, name, type, is_active) values
    ('qa-agg-acct-1000','1000','Cash','ASSET',true),
    ('qa-agg-acct-1020','1020','Bank','ASSET',true),
    ('qa-agg-acct-4000','4000','Sales Revenue','INCOME',true),
    ('qa-agg-acct-2100','2100','VAT Payable','LIABILITY',true),
    ('qa-agg-acct-5400','5400','Other Expense','EXPENSE',true)
    on conflict (code) do nothing`);
  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  const dish = await req('POST', '/api/menu-items', { branchId: ids.branch, name: 'QA Agg Dish', price: '1000.00', outputUnit: 'portion' });
  check('(setup) dish created', dish.status === 201, dish.json);
  const dishId = dish.json?.menuItem?.id;
  await req('POST', '/api/bom-recipes', { branchId: ids.branch, menuItemId: dishId, componentType: 'RAW_MATERIAL', rawMaterialId: ids.mat, componentMenuItemId: null, qtyPerUnit: '0.100' });
  await pool.query(`insert into inventory_stock (id, branch_id, raw_material_id, qty_on_hand) values ('qa-agg-stock-1',$1,$2,'10.000')`, [ids.branch, ids.mat]);
  await pool.query(`insert into stock_batches (id, branch_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_status) values ('qa-agg-batch-1',$1,$2,'QA-AGG-LOT','10.000','10.000','NON_EXPIRING')`, [ids.branch, ids.mat]);

  // --- (a) a new order CAN use a real Tanzania aggregator channel (Piki) ---
  const pikiOrder = await req('POST', '/api/pos/orders', { branchId: ids.branch, channel: 'PIKI', tenderType: 'PIKI', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }] });
  check('(a) a new order on the Piki channel succeeds (201)', pikiOrder.status === 201, pikiOrder.json);
  const pikiOrderId = pikiOrder.json?.order?.id;
  const channelRow = (await pool.query(`select channel from pos_orders where id = $1`, [pikiOrderId])).rows[0];
  check('(a2) the order is really stored with channel = PIKI', channelRow.channel === 'PIKI', channelRow);

  // --- (b) Aggregator Recon rejects a legacy India-only channel for a NEW settlement ---
  const legacyReject = await req('POST', '/api/accounts/aggregator-orders', { branchId: ids.branch, channel: 'SWIGGY', orderValue: '500.00', orderDate: '2026-11-01' });
  check('(b) logging a NEW settlement with the legacy SWIGGY channel is rejected (400) — Swiggy never operated in Tanzania', legacyReject.status === 400, legacyReject.json);

  const zomatoReject = await req('POST', '/api/accounts/aggregator-orders', { branchId: ids.branch, channel: 'ZOMATO', orderValue: '500.00', orderDate: '2026-11-01' });
  check('(b2) logging a NEW settlement with the legacy ZOMATO channel is rejected (400)', zomatoReject.status === 400, zomatoReject.json);

  // --- (c) Aggregator Recon ACCEPTS all 4 real Tanzania aggregator channels ---
  for (const channel of ['PIKI', 'BOLT_FOOD', 'SELCOM_DUKA', 'KUKURICO']) {
    const settle = await req('POST', '/api/accounts/aggregator-orders', { branchId: ids.branch, channel, orderValue: '200.00', commissionAmount: '30.00', orderDate: '2026-11-02' });
    check(`(c) a new settlement on channel ${channel} succeeds (201)`, settle.status === 201, settle.json);
  }

  // --- (d) a POS order tendered with a Tanzania aggregator channel SKIPS the POS-sale GL posting (Aggregator Recon owns it instead) ---
  const pikiJournalRows = (await pool.query(`select * from journal_entries where reference_type = 'POS_SALE' and reference_id = $1`, [pikiOrderId])).rows;
  check('(d) the Piki-tendered order posted ZERO journal_entries rows under POS_SALE (skip is generalized beyond just Swiggy/Zomato)', pikiJournalRows.length === 0, pikiJournalRows);

  // --- (e) meanwhile a normal CASH-tendered order on the same branch DOES post to the GL, proving the skip is channel-specific, not global ---
  await pool.query(`update inventory_stock set qty_on_hand = qty_on_hand + 5 where branch_id = $1 and raw_material_id = $2`, [ids.branch, ids.mat]);
  await pool.query(`update stock_batches set qty_remaining = qty_remaining + 5 where branch_id = $1 and raw_material_id = $2`, [ids.branch, ids.mat]);
  const cashOrder = await req('POST', '/api/pos/orders', { branchId: ids.branch, channel: 'TAKEAWAY', tenderType: 'CASH', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }] });
  check('(e0) a normal cash takeaway order succeeds (201)', cashOrder.status === 201, cashOrder.json);
  const cashJournalRows = (await pool.query(`select * from journal_entries where reference_type = 'POS_SALE' and reference_id = $1`, [cashOrder.json?.order?.id])).rows;
  check('(e) the CASH-tendered order DOES post 2 journal_entries rows — the aggregator skip never silently swallows a normal sale', cashJournalRows.length === 2, cashJournalRows);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
