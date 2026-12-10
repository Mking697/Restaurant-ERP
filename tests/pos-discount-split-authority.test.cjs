// Dec 2026 (TRUST/FRAUD fix regression): a >15% discount or any
// split-tender bill must require Branch-Manager/Owner authorization on the
// actual actor performing the request — mirrors the existing Void role
// gate (assertVoidAuthority in pos-order-reversals.ts). Previously ANY
// Cashier could apply an unlimited discount or split a bill with only a
// free-text reason, the exact lever a dishonest cashier would use to mask
// till skimming. This proves: a plain Cashier is rejected (403) for a
// high discount and for any split; a Branch-Manager and an Owner both
// succeed; a LOW discount with no split stays unrestricted for a Cashier
// (no new friction for ordinary staff-meal/birthday comps).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function harness() {
  const names = ['currencyRates', 'menuItems', 'branches', 'posOrderAttempts', 'posOrderLines', 'posOrders', 'posProductionTicketLines', 'posProductionTickets', 'posReceipts', 'posAlerts'];
  const tables = Object.fromEntries(names.map(name => [name, new Proxy({ name }, { get: (t, k) => k === '_table' ? name : { table: name, key: k } })]));
  const state = Object.fromEntries(names.map(n => [n, []]));
  Object.assign(state, {
    branches: [
      { id: 'ff', name: 'Branch FF', operatingConcept: 'FAST_FOOD', vatRatePercent: '0.00' },
      { id: 'cv', name: 'Branch CV', operatingConcept: 'CONVENTIONAL', vatRatePercent: '0.00' },
    ],
    menuItems: [{ id: 'dish', branchId: 'ff', name: 'Saved dish', price: '1000.00', isActive: true, isSellable: true, vatRatePercent: '0.00', productCode: 'D', productionStation: 'KITCHEN' }, { id: 'dish-cv', branchId: 'cv', name: 'Dine dish', price: '2000.00', isActive: true, isSellable: true, vatRatePercent: '0.00', productCode: 'D2', productionStation: 'KITCHEN' }],
    deductions: [],
  });
  const op = { isNull: c => r => r[c.key] == null, eq: (c, v) => r => r[c.key] === v, ne: (c, v) => r => r[c.key] !== v, and: (...p) => r => p.filter(Boolean).every(f => f(r)), or: (...p) => r => p.filter(Boolean).some(f => f(r)), inArray: (c, v) => r => v.includes(r[c.key]), asc: c => ({ c, d: 1 }), desc: c => ({ c, d: -1 }) };
  const mocks = {
    'drizzle-orm': op,
    './cogs': { computeOrderCogs: async () => ({ cogsAmount: '2.10', complete: true }) },
    './production': { lockRecipeStock: async () => {}, readStockRecipe: async () => [], deductStock: async (_t, b, r, s) => { state.deductions.push(s); return { inventoryDeducted: [], semiFgDeducted: [] }; } },
    './production-quantity': { directRequirements: (_b, _r, l) => l },
    './shifts': { requireOperableShift: async () => ({ shiftRunId: 'shift' }) },
    './accounts-ledger': { postPosSaleJournal: async () => null },
    './pos-documents': { issueFinalPosDocument: async () => ({ document: null, unavailableReason: 'Isolated harness' }) },
    './pos-payments': { capturePosPayment: async () => ({ payment: null }) },
    './pos-tokens': { allocatePickupToken: async (_t, _b, channel) => channel === 'TAKEAWAY' ? 'T-TEST' : '' },
    './display-sequences': { nextDisplayNumber: async () => '0001' },
    './whatsapp-triggers': { validOptionalPhone: v => v ?? '' },
  };
  const cache = {};
  function load(name) {
    if (cache[name]) return cache[name];
    const filename = path.join(__dirname, '../src/lib/server', `${name}.ts`), module = { exports: {} };
    const req = r => r.includes('/db/schema/') ? tables : Object.hasOwn(mocks, r) ? mocks[r] : r.startsWith('./') ? load(r.slice(2)) : r.startsWith('../') ? load(r) : require(r);
    vm.runInThisContext(`(function(require,module,exports){${ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText}\n})`, { filename })(req, module, module.exports);
    return cache[name] = module.exports;
  }
  const tx = {
    select: projection => ({ from(table) { let pred = () => true, sort = [], max = Infinity, joined = false; const rows = () => { let rows = state[table._table].filter(pred).map(r => joined ? { ...state.menuItems.find(i => i.id === r.menuItemId), ...r } : { ...r }); for (const s of [...sort].reverse()) rows.sort((a, b) => (a[s.c.key] > b[s.c.key] ? 1 : a[s.c.key] < b[s.c.key] ? -1 : 0) * s.d); rows = rows.slice(0, max); return projection ? rows.map(r => Object.fromEntries(Object.entries(projection).map(([k, c]) => [k, r[c.key]]))) : rows; }; const q = { where(p) { pred = p; return q; }, orderBy(...s) { sort = s; return q; }, limit(n) { max = n; return q; }, innerJoin() { joined = true; return q; }, then(a, b) { return Promise.resolve(rows()).then(a, b); } }; return q; } }),
    insert: table => ({ values: async values => { for (const r of Array.isArray(values) ? values : [values]) state[table._table].push({ revision: 1, createdAt: new Date('2026-12-10T00:00:00Z'), updatedAt: new Date(), ownerOnly: false, orderId: null, sentToOwner: false, ...r }); } }),
    update: table => ({ set: values => ({ where(pred) { let done = false, changed = []; const run = () => { if (!done) { changed = state[table._table].filter(pred); for (const r of changed) Object.assign(r, values); done = true; } return changed; }; return { returning: async () => run(), then: (a, b) => Promise.resolve(run()).then(a, b) }; } }) }),
    execute: async () => [],
  };
  const cashier = { id: 'cashier', name: 'Actual cashier', role: 'CASHIER', branchId: 'ff', moduleAccess: ['POS_CASHIER'], status: 'Active' };
  const cashierCv = { ...cashier, id: 'cashier-cv', branchId: 'cv' };
  const manager = { ...cashier, id: 'manager', role: 'BRANCH_MANAGER' };
  const managerCv = { ...manager, id: 'manager-cv', branchId: 'cv' };
  const owner = { id: 'owner', name: 'Owner', role: 'SUPER_ADMIN', branchId: null, moduleAccess: [], status: 'Active' };
  return { state, tx, cashier, cashierCv, manager, managerCv, owner, orders: load('pos-orders') };
}
const fails = status => e => e.status === status;
let n = 0;
const key = () => `k-${++n}`;

test('a plain Cashier is rejected for a >15% discount on create; Branch-Manager and Owner succeed', async () => {
  const h = harness();
  const payload = { branchId: 'ff', channel: 'TAKEAWAY', tenderType: 'CASH', lines: [{ menuItemId: 'dish', qty: 1 }], discountPercent: '25', discountReason: 'complaint comp' };
  await assert.rejects(h.orders.createPosOrder(h.tx, h.cashier, 'ff', { ...payload, idempotencyKey: key() }), fails(403));
  const byManager = await h.orders.createPosOrder(h.tx, h.manager, 'ff', { ...payload, idempotencyKey: key() });
  assert.equal(byManager.order.status, 'PAID');
  const byOwner = await h.orders.createPosOrder(h.tx, h.owner, 'ff', { ...payload, branchId: 'ff', idempotencyKey: key() });
  assert.equal(byOwner.order.status, 'PAID');
});

test('a plain Cashier is NOT blocked by a LOW (<=15%) discount with no split', async () => {
  const h = harness();
  const payload = { branchId: 'ff', channel: 'TAKEAWAY', tenderType: 'CASH', lines: [{ menuItemId: 'dish', qty: 1 }], discountPercent: '10', discountReason: 'staff meal', idempotencyKey: key() };
  const result = await h.orders.createPosOrder(h.tx, h.cashier, 'ff', payload);
  assert.equal(result.order.status, 'PAID');
});

test('a plain Cashier is rejected for any split-tender settle; Branch-Manager and Owner succeed', async () => {
  const h = harness();
  const opened = await h.orders.createPosOrder(h.tx, h.cashierCv, 'cv', { branchId: 'cv', channel: 'DINE_IN', tableNo: 'T1', lines: [{ menuItemId: 'dish-cv', qty: 1 }], idempotencyKey: key() });
  const orderId = opened.order.id;
  const splitPayload = { splitPayments: [{ tenderType: 'CASH', amount: '1000.00' }, { tenderType: 'CREDIT_CARD', amount: '1000.00' }] };
  await assert.rejects(h.orders.settlePosOrder(h.tx, h.cashierCv, orderId, { ...splitPayload, idempotencyKey: key() }), fails(403));
  // Branch-Manager/Owner success on the SAME order is covered by the next test
  // (a fresh order, since this order is now PAID after the manager succeeds).
});

test('a Branch-Manager (own branch) and an Owner can settle a split bill', async () => {
  const h = harness();
  const openedManager = await h.orders.createPosOrder(h.tx, h.cashierCv, 'cv', { branchId: 'cv', channel: 'DINE_IN', tableNo: 'T2', lines: [{ menuItemId: 'dish-cv', qty: 1 }], idempotencyKey: key() });
  const settledByManager = await h.orders.settlePosOrder(h.tx, h.managerCv, openedManager.order.id, { splitPayments: [{ tenderType: 'CASH', amount: '1000.00' }, { tenderType: 'CREDIT_CARD', amount: '1000.00' }], idempotencyKey: key() });
  assert.equal(settledByManager.order.tenderType, 'SPLIT');

  const openedOwner = await h.orders.createPosOrder(h.tx, h.cashierCv, 'cv', { branchId: 'cv', channel: 'DINE_IN', tableNo: 'T3', lines: [{ menuItemId: 'dish-cv', qty: 1 }], idempotencyKey: key() });
  const settledByOwner = await h.orders.settlePosOrder(h.tx, h.owner, openedOwner.order.id, { splitPayments: [{ tenderType: 'CASH', amount: '1000.00' }, { tenderType: 'CREDIT_CARD', amount: '1000.00' }], idempotencyKey: key() });
  assert.equal(settledByOwner.order.tenderType, 'SPLIT');
});

test('a plain Cashier is rejected for a high discount at settle too, but a low discount still passes', async () => {
  const h = harness();
  const opened = await h.orders.createPosOrder(h.tx, h.cashierCv, 'cv', { branchId: 'cv', channel: 'DINE_IN', tableNo: 'T4', lines: [{ menuItemId: 'dish-cv', qty: 1 }], idempotencyKey: key() });
  await assert.rejects(h.orders.settlePosOrder(h.tx, h.cashierCv, opened.order.id, { tenderType: 'CASH', discountPercent: '30', discountReason: 'owner comp', idempotencyKey: key() }), fails(403));
  const settled = await h.orders.settlePosOrder(h.tx, h.cashierCv, opened.order.id, { tenderType: 'CASH', discountPercent: '5', discountReason: 'rounding', idempotencyKey: key() });
  assert.equal(settled.order.status, 'PAID');
});
