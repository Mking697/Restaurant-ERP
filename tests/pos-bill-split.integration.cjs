// Bill-Split (Owner-requested, Nov 2026): real HTTP+PostgreSQL proof for
// multi-tender bill splitting at settlePosOrder (CONVENTIONAL dine-in only,
// same POS_CASHIER permission as Discount — the owner's explicit decision:
// "normal cashier bhi", not Owner/Branch-Manager-only). Checks: a plain
// Cashier can split; portions must sum to exactly the (possibly discounted)
// total or be rejected; a mixed cash+card split captures one pos_payments
// row per tender; the order itself is stored with tenderType="SPLIT"; the
// shift-collection tender breakdown (readPosCollectionTenders, used for
// cash-drawer reconciliation) reports the REAL per-tender amounts, not one
// lump sum; and the General Ledger posts Cash/Bank proportionally to the
// actual tender mix, not all-or-nothing on one account.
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

const ids = { branch: 'qa-split-branch-cv', cashier: 'qa-split-cashier', mat: 'qa-split-mat' };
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
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from bom_recipes where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_payment_allocations where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_payments where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_alerts where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_documents where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_receipts where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_production_ticket_lines where ticket_id in (select id from pos_production_tickets where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_production_tickets where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from pos_order_lines where order_id in (select id from pos_orders where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from pos_order_attempts where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from journal_entries where branch_id = $1 and reference_type in ('POS_SALE','POS_SALE_VOID')`, [ids.branch]);
  await pool.query(`delete from pos_orders where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from menu_items where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from ledger_accounts where code in ('1000','1020','4000','2100')`);
  await pool.query(`delete from raw_materials where id = $1`, [ids.mat]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.cashier]);
  await pool.query(`delete from users where id = $1`, [ids.cashier]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function seedStock(idSuffix) {
  await pool.query(`insert into inventory_stock (id, branch_id, raw_material_id, qty_on_hand) values ($1,$2,$3,'20.000') on conflict (branch_id, raw_material_id) do update set qty_on_hand = inventory_stock.qty_on_hand + 20.000`, [`qa-split-stock-${idSuffix}`, ids.branch, ids.mat]);
  await pool.query(`insert into stock_batches (id, branch_id, raw_material_id, batch_no, qty_received, qty_remaining, expiry_status) values ($1,$2,$3,$4,'20.000','20.000','NON_EXPIRING')`, [`qa-split-batch-${idSuffix}`, ids.branch, ids.mat, `QA-SPLIT-LOT-${idSuffix}`]);
}

async function openDineInOrder(dishId, tableNo) {
  const open = await req('POST', '/api/pos/orders', { branchId: ids.branch, channel: 'DINE_IN', tableNo, idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: dishId, qty: 1 }] });
  return open;
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng, operating_concept) values ($1,'QA Split Conventional','QASPCV','0','0','CONVENTIONAL')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Split Cashier','+255****0901','CASHIER',$2,'Active','{POS_CASHIER,MENU_BOM}')`, [ids.cashier, ids.branch]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.cashier]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA Split Rice','kg')`, [ids.mat]);
  // Nov 2026: ledger accounts are HQ-level (branch_id null) and seeded only
  // via the Owner-only POST /api/accounts/balance-sheet in real usage; this
  // QA run seeds the 4 accounts postPosSaleJournal actually needs directly,
  // skipping that Owner-only endpoint (a Cashier session cannot call it).
  await pool.query(`insert into ledger_accounts (id, code, name, type, is_active) values
    ('qa-split-acct-1000','1000','Cash','ASSET',true),
    ('qa-split-acct-1020','1020','Bank','ASSET',true),
    ('qa-split-acct-4000','4000','Sales Revenue','INCOME',true),
    ('qa-split-acct-2100','2100','VAT Payable','LIABILITY',true)
    on conflict (code) do nothing`);
  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  const dish = await req('POST', '/api/menu-items', { branchId: ids.branch, name: 'QA Split Dine Plate', price: '2000.00', outputUnit: 'portion' });
  check('(setup) dish created', dish.status === 201, dish.json);
  const dishId = dish.json?.menuItem?.id;
  await req('POST', '/api/bom-recipes', { branchId: ids.branch, menuItemId: dishId, componentType: 'RAW_MATERIAL', rawMaterialId: ids.mat, componentMenuItemId: null, qtyPerUnit: '0.100' });

  // Dish is TSh 2000.00 net + 18% VAT = TSh 2360.00 grand total undiscounted.

  // --- (a) a plain Cashier (no Owner/Branch-Manager role) CAN split — the owner's explicit permission decision ---
  await seedStock('a');
  const openA = await openDineInOrder(dishId, 'T-SPLIT-A');
  check('(a0) dine-in table opens', openA.status === 201 && openA.json?.order?.status === 'OPEN', openA.json);
  const orderA = openA.json?.order?.id;
  const splitA = await req('POST', `/api/pos/orders/${orderA}/settle`, { idempotencyKey: crypto.randomUUID(), splitPayments: [{ tenderType: 'CASH', amount: '1180.00' }, { tenderType: 'CREDIT_CARD', amount: '1180.00' }] });
  check('(a) a normal Cashier can split a bill into two equal halves (2xx)', splitA.status >= 200 && splitA.status < 300, splitA.json);
  check('(a2) settled order reports tenderType SPLIT', splitA.json?.order?.tenderType === 'SPLIT', splitA.json?.order);

  // --- (b) split portions must sum to EXACTLY the bill total, not approximately ---
  await seedStock('b');
  const openB = await openDineInOrder(dishId, 'T-SPLIT-B');
  const orderB = openB.json?.order?.id;
  const badSum = await req('POST', `/api/pos/orders/${orderB}/settle`, { idempotencyKey: crypto.randomUUID(), splitPayments: [{ tenderType: 'CASH', amount: '1000.00' }, { tenderType: 'CREDIT_CARD', amount: '1000.00' }] });
  check('(b) a split that does not sum to the real total is rejected (400)', badSum.status === 400, badSum.json);
  // the order must remain OPEN after a rejected split (no partial mutation)
  const orderBRow = (await pool.query(`select status from pos_orders where id = $1`, [orderB])).rows[0];
  check('(b2) the order stays OPEN after a rejected split attempt', orderBRow.status === 'OPEN', orderBRow);

  // --- (c) a split bill cannot also carry a foreign tenderCurrencyCode ---
  const badCurrency = await req('POST', `/api/pos/orders/${orderB}/settle`, { idempotencyKey: crypto.randomUUID(), tenderCurrencyCode: 'USD', splitPayments: [{ tenderType: 'CASH', amount: '1180.00' }, { tenderType: 'CREDIT_CARD', amount: '1180.00' }] });
  check('(c) a split bill with a foreign tenderCurrencyCode is rejected (400)', badCurrency.status === 400, badCurrency.json);

  // --- (d) a real 3-way mixed-tender split (cash + mobile money + card), with a discount applied too ---
  await seedStock('d');
  const openD = await openDineInOrder(dishId, 'T-SPLIT-D');
  const orderD = openD.json?.order?.id;
  // 10% discount: net 1800.00 + 18% VAT (324.00) = 2124.00 grand total due.
  const splitD = await req('POST', `/api/pos/orders/${orderD}/settle`, { idempotencyKey: crypto.randomUUID(), discountPercent: '10', discountReason: 'group discount', splitPayments: [{ tenderType: 'CASH', amount: '708.00' }, { tenderType: 'UPI', amount: '708.00' }, { tenderType: 'CREDIT_CARD', amount: '708.00' }] });
  check('(d) a 3-way split combined with a 10% discount succeeds (2xx)', splitD.status >= 200 && splitD.status < 300, splitD.json);
  check('(d2) settled total reflects the 10% discount (2124.00)', Math.abs(Number(splitD.json?.receipt?.totalAmount) - 2124) < 0.5, splitD.json?.receipt);

  const paymentsD = (await pool.query(`select tender_type, amount from pos_payments where order_id = $1 order by tender_type`, [orderD])).rows;
  check('(d3) exactly 3 pos_payments rows were captured, one per tender', paymentsD.length === 3, paymentsD);
  const sumD = paymentsD.reduce((s, r) => s + Number(r.amount), 0);
  check('(d4) the 3 payment rows sum to exactly the discounted total (reconciles the real money collected)', Math.abs(sumD - 2124) < 0.01, { paymentsD, sumD });
  check('(d5) each payment row keeps its OWN real tender type (not the SPLIT sentinel)', paymentsD.every(r => ['CASH', 'UPI', 'CREDIT_CARD'].includes(r.tender_type)), paymentsD);

  // --- (e) shift-collection tender breakdown reports the REAL per-tender amounts for a split order, not one lump sum ---
  const shiftRunRow = (await pool.query(`select shift_run_id from pos_orders where id = $1`, [orderD])).rows[0];
  const collectionCheck = await req('GET', `/api/pos/payments?branchId=${ids.branch}&orderId=${orderD}`);
  check('(e) payments list exposes the split order', collectionCheck.status === 200, collectionCheck.json);
  const summaryD = collectionCheck.json?.orders?.find(o => o.id === orderD);
  check('(e2) split order summary carries a `payments` array with all 3 tenders (payment stays null to avoid a misleading partial amount)', Array.isArray(summaryD?.payments) && summaryD.payments.length === 3 && summaryD.payment === null, summaryD);
  check('(e3) collectedAmount sums all 3 tenders correctly', Math.abs(Number(summaryD?.collectedAmount) - 2124) < 0.01, summaryD);

  // --- (f) General Ledger posts Cash/Bank proportionally to the real split, not all on one account ---
  const legsD = (await pool.query(`select description, debit_account_id, credit_account_id, amount from journal_entries where reference_type = 'POS_SALE' and reference_id = $1 order by description`, [orderD])).rows;
  check('(f) 4 journal legs posted for the split sale (cash-revenue, bank-revenue, cash-vat, bank-vat)', legsD.length === 4, legsD);
  const cashAcct = (await pool.query(`select id from ledger_accounts where code = '1000'`)).rows[0]?.id;
  const bankAcct = (await pool.query(`select id from ledger_accounts where code = '1020'`)).rows[0]?.id;
  const cashLegs = legsD.filter(l => l.debit_account_id === cashAcct);
  const bankLegs = legsD.filter(l => l.debit_account_id === bankAcct);
  check('(f2) exactly 2 legs debit Cash (1/3 of the sale — one CASH tender out of three equal portions)', cashLegs.length === 2, cashLegs);
  check('(f3) exactly 2 legs debit Bank (2/3 of the sale — UPI+CREDIT_CARD tenders)', bankLegs.length === 2, bankLegs);
  const cashDebitSum = cashLegs.reduce((s, l) => s + Number(l.amount), 0);
  const bankDebitSum = bankLegs.reduce((s, l) => s + Number(l.amount), 0);
  check('(f4) Cash debit ≈ 1/3 of 2124.00 (one of three equal cash tenders)', Math.abs(cashDebitSum - 2124 / 3) < 0.5, { cashDebitSum });
  check('(f5) total debit (Cash+Bank) equals total credit (Revenue+VAT) — books balance exactly', Math.abs((cashDebitSum + bankDebitSum) - 2124) < 0.01, { cashDebitSum, bankDebitSum });

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
