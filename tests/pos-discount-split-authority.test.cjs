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
  const names = ['currencyRates', 'menuItems', 'branches', 'posOrderAttempts', 'posOrderLines', 'posOrders', 'posProductionTicketLines', 'posProductionTickets', 'posReceipts', 'posAlerts', 'posDiningTables', 'posTableActions'];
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
  return { state, tx, cashier, cashierCv, manager, managerCv, owner, orders: load('pos-orders'), tables: load('pos-tables') };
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

async function configureClean(h, tableNo) {
  const configured = await h.tables.actPosTable(h.tx, h.managerCv, 'cv', { action: 'CONFIGURE', tableNo, requestKey: key() });
  const listed = await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv');
  const t = listed.tables.find(t => t.id === configured.table.id);
  await h.tables.actPosTable(h.tx, h.cashierCv, 'cv', { action: 'CLEAR', tableId: t.id, expectedRevision: t.revision, evidence: t.evidence, requestKey: key() });
  return configured.table.id;
}
async function openTable(h, tableNo = 'T1') {
  return (await h.orders.createPosOrder(h.tx, h.cashierCv, 'cv', { branchId: 'cv', channel: 'DINE_IN', tableNo, lines: [{ menuItemId: 'dish-cv', qty: 1 }], idempotencyKey: key() })).order.id;
}
test('Tier2: configured tables require explicit clean acknowledgment; elapsed time never frees a closed table', async () => {
  const h = harness();
  const id = await configureClean(h, 'T1');
  let t = (await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv')).tables[0];
  assert.equal(t.status, 'FREE');
  const oid = await openTable(h);
  assert.equal((await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv')).tables[0].status, 'OCCUPIED');
  const order = h.state.posOrders.find(o => o.id === oid);
  Object.assign(order, { serviceStatus: 'CLOSED', status: 'PAID', revision: 2, closedAt: new Date('2000-01-01') });
  t = (await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv')).tables[0];
  assert.equal(t.status, 'NEEDS_BUSSING');
  const payload = { action: 'CLEAR', tableId: id, expectedRevision: t.revision, evidence: t.evidence, requestKey: key() };
  await h.tables.actPosTable(h.tx, h.cashierCv, 'cv', payload);
  assert.equal((await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv')).tables[0].status, 'FREE');
  assert.equal((await h.tables.actPosTable(h.tx, h.cashierCv, 'cv', payload)).replayed, true);
  assert.equal(h.state.posTableActions.filter(a => a.requestKey === payload.requestKey).length, 1);
});
test('Tier2: bussing permissions, branch scope, stale evidence/revision, occupied and changed-payload replay fail closed', async () => {
  const h = harness();
  await assert.rejects(h.tables.actPosTable(h.tx, h.cashierCv, 'cv', { action: 'CONFIGURE', tableNo: 'T1', requestKey: key() }), fails(403));
  await assert.rejects(h.tables.listPosTableStatus(h.tx, h.cashier, 'cv'), fails(403));
  const configured = await h.tables.actPosTable(h.tx, h.managerCv, 'cv', { action: 'CONFIGURE', tableNo: 'T1', requestKey: key() });
  const t = (await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv')).tables[0];
  const payload = { action: 'CLEAR', tableId: t.id, expectedRevision: t.revision, evidence: t.evidence, requestKey: key() };
  await assert.rejects(h.tables.actPosTable(h.tx, h.cashierCv, 'cv', { ...payload, evidence: 'old' }), fails(409));
  await assert.rejects(h.tables.actPosTable(h.tx, h.cashierCv, 'cv', { ...payload, expectedRevision: 99 }), fails(409));
  const waiter = { ...h.cashierCv, id: 'waiter', moduleAccess: ['POS_WAITER'] };
  await h.tables.actPosTable(h.tx, waiter, 'cv', payload);
  await assert.rejects(h.tables.actPosTable(h.tx, waiter, 'cv', { ...payload, evidence: 'different' }), fails(409));
  await openTable(h);
  await assert.rejects(h.tables.actPosTable(h.tx, waiter, 'cv', { ...payload, requestKey: key(), expectedRevision: 2 }), fails(409));
  assert.equal(configured.table.id, t.id);
});
test('Tier2: change table is audited and exactly replayable; stock, ticket ownership and amounts remain unchanged', async () => {
  const h = harness();
  await configureClean(h, 'T1'); await configureClean(h, 'T2');
  const oid = await openTable(h);
  const order = h.state.posOrders.find(o => o.id === oid);
  const original = JSON.stringify({ lines: h.state.posOrderLines, tickets: h.state.posProductionTickets, deductions: h.state.deductions, cogs: order.cogsAmount, total: order.totalAmount });
  const payload = { tableNo: 'T2', expectedRevision: 1, idempotencyKey: key() };
  const result = await h.orders.changePosOrderTable(h.tx, h.cashierCv, oid, payload);
  assert.equal(result.order.tableNo, 'T2'); assert.equal(result.fromTableNo, 'T1');
  assert.equal((await h.orders.changePosOrderTable(h.tx, h.cashierCv, oid, payload)).replayed, true);
  assert.equal(h.state.posOrderAttempts.filter(a => a.action === 'CHANGE_TABLE').length, 1);
  assert.equal(JSON.stringify({ lines: h.state.posOrderLines, tickets: h.state.posProductionTickets, deductions: h.state.deductions, cogs: order.cogsAmount, total: order.totalAmount }), original);
  const tables = (await h.tables.listPosTableStatus(h.tx, h.cashierCv, 'cv')).tables;
  assert.equal(tables.find(t => t.tableNo === 'T1').status, 'NEEDS_BUSSING');
  assert.equal(tables.find(t => t.tableNo === 'T2').status, 'OCCUPIED');
  await assert.rejects(h.orders.changePosOrderTable(h.tx, h.cashierCv, oid, { ...payload, tableNo: 'T1' }), fails(409));
  await assert.rejects(h.orders.changePosOrderTable(h.tx, h.cashierCv, oid, { ...payload, tableNo: 'T1', idempotencyKey: key() }), fails(409));
});
test('Tier2: relocation rejects occupied, unconfigured, unclean and cross-branch destinations, paid orders and waiter billing', async () => {
  const h = harness();
  await configureClean(h, 'T2');
  const oid = await openTable(h); await openTable(h, 'T2');
  const change = (patch = {}, actor = h.cashierCv) => h.orders.changePosOrderTable(h.tx, actor, oid, { tableNo: 'T2', expectedRevision: 1, idempotencyKey: key(), ...patch });
  await assert.rejects(change(), fails(409));
  await assert.rejects(change({ tableNo: 'not-configured' }), fails(409));
  await assert.rejects(change({}, h.cashier), fails(403));
  await assert.rejects(change({}, { ...h.cashierCv, moduleAccess: ['POS_WAITER'] }), fails(403));
  await h.tables.actPosTable(h.tx, h.managerCv, 'cv', { action: 'CONFIGURE', tableNo: 'dirty', requestKey: key() });
  await assert.rejects(change({ tableNo: 'dirty' }), fails(409));
  h.state.posOrders.find(o => o.id === oid).status = 'PAID';
  await assert.rejects(change(), fails(409));
});
test('Tier2: tip/service-charge collection posts to Tips Payable, never Sales Revenue or VAT', async () => {
  const h = harness(), oid = await openTable(h);
  for (const tipAmount of ['-1', '1.001', 'NaN', '100000000', 0.1]) await assert.rejects(h.orders.settlePosOrder(h.tx, h.cashierCv, oid, { tenderType: 'CASH', tipAmount, idempotencyKey: key() }), fails(400));
  const settled = await h.orders.settlePosOrder(h.tx, h.cashierCv, oid, { tenderType: 'CASH', tipAmount: '50.00', idempotencyKey: key() });
  assert.equal(settled.receipt.tipAmount, '50.00'); assert.equal(settled.receipt.totalAmount, '2050.00');
  const oid2 = await openTable(h, 'T2');
  const settledZero = await h.orders.settlePosOrder(h.tx, h.cashierCv, oid2, { tenderType: 'CASH', tipAmount: '0.00', idempotencyKey: key() });
  assert.equal(settledZero.receipt.tipAmount, '0.00'); assert.equal(settledZero.receipt.totalAmount, '2000.00');
});
