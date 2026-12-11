// Unit tests (no DB) for the GAP-007 follow-up: approveStockCount's OPTIONAL
// per-line varianceReason, copied onto the resulting PHYSICAL_COUNT_ADJUST
// stock_movements row's `reason` column. Mirrors the mock-tx/transpile
// harness pattern used by tests/gap027-service.test.cjs — stock-count.ts's
// own DB-backed scenarios (blind cutoff, self-approval, cross-branch) are
// already proven separately by tests/stock-count.integration.cjs against a
// real disposable Postgres DB; this file only exercises the new field.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function harness() {
  const names = ['inventoryStock', 'stockCountLines', 'stockCounts', 'rawMaterials'];
  const tables = Object.fromEntries(names.map((name) => [name, new Proxy({ name }, { get: (t, k) => (k === '_table' ? name : { table: name, key: k }) })]));
  const state = Object.fromEntries(names.map((n) => [n, []]));
  Object.assign(state, { stockMovements: [], consumed: [], credited: [] });

  const op = {
    eq: (c, v) => (r) => r[c.key] === v,
    and: (...p) => (r) => p.filter(Boolean).every((f) => f(r)),
    asc: (c) => ({ c, d: 1 }),
    inArray: (c, v) => (r) => v.includes(r[c.key]),
  };

  const cache = {};
  const mocks = {};
  function load(name) {
    if (cache[name]) return cache[name];
    const filename = path.join(__dirname, '../src/lib/server', `${name}.ts`);
    return (cache[name] = loadFile(filename, name));
  }
  function loadLib(name) {
    const key = `lib:${name}`;
    if (cache[key]) return cache[key];
    const filename = path.join(__dirname, '../src/lib', `${name}.ts`);
    return (cache[key] = loadFile(filename, key));
  }
  function loadFile(filename, cacheKey) {
    const module = { exports: {} };
    const req = (r) => {
      if (r.includes('/db/schema/')) return tables;
      if (r === 'drizzle-orm') return op;
      if (Object.hasOwn(mocks, r)) return mocks[r];
      if (r.startsWith('./')) return load(r.slice(2));
      if (r.startsWith('../')) return loadLib(r.slice(3));
      return require(r);
    };
    const body = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInThisContext('(function(require,module,exports){' + body + '\n})', { filename })(req, module, module.exports);
    return module.exports;
  }
  const permissions = load('permissions');
  const HttpError = permissions.HttpError;
  Object.assign(mocks, {
    './http': { numeric: (value, field, fallback = '0') => { const result = value === undefined ? fallback : String(value); if (!/^\d{1,9}(\.\d{1,3})?$/.test(result)) throw new HttpError(400, `Invalid ${field}`); return result; } },
    './purchase': { allowedFields: (input, allowed) => { if (Object.keys(input).some((k) => !allowed.includes(k))) throw new HttpError(400, 'Unexpected field'); } },
    './stock-ledger': { postStockMovement: async (_tx, input) => { state.stockMovements.push(input); } },
    './stock-batches': {
      allocateConsume: async (_tx, branchId, rawMaterialId, qty, opts) => { state.consumed.push({ branchId, rawMaterialId, qty, opts }); },
      creditBatch: async (_tx, branchId, rawMaterialId, qty, expiryDate, source) => { state.credited.push({ branchId, rawMaterialId, qty, expiryDate, source }); },
    },
    './display-sequences': { nextDisplayNumber: async () => '0001' },
  });

  const tx = {
    select: (projection) => ({
      from(table) {
        let pred = () => true, sort = [], max = Infinity, joined = false;
        const rows = () => {
          let rows = state[table._table].filter(pred).map((r) => (joined ? { ...state.rawMaterials.find((m) => m.id === r.rawMaterialId), ...r } : { ...r }));
          for (const s of [...sort].reverse()) rows.sort((a, b) => (a[s.c.key] > b[s.c.key] ? 1 : a[s.c.key] < b[s.c.key] ? -1 : 0) * s.d);
          rows = rows.slice(0, max);
          return projection ? rows.map((r) => Object.fromEntries(Object.entries(projection).map(([k, c]) => [k, r[c.key]]))) : rows;
        };
        const q = {
          where(p) { pred = p; return q; },
          orderBy(...s) { sort = s; return q; },
          limit(n) { max = n; return q; },
          innerJoin() { joined = true; return q; },
          for() { return q; },
          then(a, b) { return Promise.resolve(rows()).then(a, b); },
        };
        return q;
      },
    }),
    insert: (table) => ({
      values: (values) => {
        let done = false, inserted = [];
        const run = () => { if (!done) { for (const r of Array.isArray(values) ? values : [values]) { state[table._table].push(r); inserted.push(r); } done = true; } return inserted; };
        return { then: (a, b) => Promise.resolve(run()).then(a, b) };
      },
    }),
    update: (table) => ({
      set: (values) => ({
        where(pred) {
          let done = false, changed = [];
          const run = () => { if (!done) { changed = state[table._table].filter(pred); for (const r of changed) Object.assign(r, values); done = true; } return changed; };
          return { then: (a, b) => Promise.resolve(run()).then(a, b) };
        },
      }),
    }),
  };

  const branchId = 'branch-a';
  const manager = { id: 'manager-a', name: 'Manager A', role: 'BRANCH_MANAGER', branchId, moduleAccess: ['INVENTORY'], status: 'Active' };
  const manager2 = { id: 'manager-a2', name: 'Manager A2', role: 'BRANCH_MANAGER', branchId, moduleAccess: ['INVENTORY'], status: 'Active' };

  state.rawMaterials.push({ id: 'rice', name: 'Rice', unit: 'kg' }, { id: 'oil', name: 'Oil', unit: 'l' });
  state.inventoryStock.push({ id: 'stock-rice', branchId, rawMaterialId: 'rice', qtyOnHand: '10.000', minStockLevel: '0', maxStockLevel: '0', updatedAt: new Date() });
  state.inventoryStock.push({ id: 'stock-oil', branchId, rawMaterialId: 'oil', qtyOnHand: '5.000', minStockLevel: '0', maxStockLevel: '0', updatedAt: new Date() });
  const countId = 'count-1';
  state.stockCounts.push({ id: countId, branchId, countNumber: '0001', status: 'SUBMITTED', startedById: manager.id, startedAt: new Date(), submittedById: manager.id, submittedAt: new Date(), approvedById: null, approvedAt: null, reviewNote: '' });
  state.stockCountLines.push({ id: 'line-rice', countId, rawMaterialId: 'rice', expectedQty: '10.000', physicalQty: '5.000', varianceReason: null }); // -5 shortage
  state.stockCountLines.push({ id: 'line-oil', countId, rawMaterialId: 'oil', expectedQty: '5.000', physicalQty: '5.000', varianceReason: null }); // 0 delta, trivial

  return { state, tx, manager, manager2, stockCount: load('stock-count') };
}
const fails = (status) => (e) => e.status === status;

test('approveStockCount with no reason at all (the common/trivial case) still approves, posts movements with reason null', async () => {
  const h = harness();
  const result = await h.stockCount.approveStockCount(h.tx, h.manager2, 'count-1');
  assert.equal(result.status, 'APPROVED');
  const riceMovement = h.state.stockMovements.find((m) => m.rawMaterialId === 'rice');
  assert.ok(riceMovement);
  assert.equal(riceMovement.reason, null);
  // zero-delta oil line never posts a movement at all, with or without a reason.
  assert.equal(h.state.stockMovements.some((m) => m.rawMaterialId === 'oil'), false);
});

test('approveStockCount with a varianceReason on the shortage line persists it on the line AND copies it onto the movement', async () => {
  const h = harness();
  const result = await h.stockCount.approveStockCount(h.tx, h.manager2, 'count-1', { rice: 'Wastage — spillage during prep' });
  assert.equal(result.status, 'APPROVED');
  const line = h.state.stockCountLines.find((l) => l.id === 'line-rice');
  assert.equal(line.varianceReason, 'Wastage — spillage during prep');
  const riceMovement = h.state.stockMovements.find((m) => m.rawMaterialId === 'rice');
  assert.equal(riceMovement.reason, 'Wastage — spillage during prep');
});

test('a reason given for a ZERO-delta line is still saved on the line even though no movement posts (never required either way)', async () => {
  const h = harness();
  await h.stockCount.approveStockCount(h.tx, h.manager2, 'count-1', { oil: 'Recount confirmed exact, no real variance' });
  const line = h.state.stockCountLines.find((l) => l.id === 'line-oil');
  assert.equal(line.varianceReason, 'Recount confirmed exact, no real variance');
  assert.equal(h.state.stockMovements.some((m) => m.rawMaterialId === 'oil'), false);
});

test('parseApproveCountInput: absent/blank/whitespace reasons are dropped, not stored as empty strings; unexpected fields rejected', () => {
  const h = harness();
  assert.deepEqual(h.stockCount.parseApproveCountInput({}), {});
  assert.deepEqual(h.stockCount.parseApproveCountInput({ varianceReasons: {} }), {});
  assert.deepEqual(h.stockCount.parseApproveCountInput({ varianceReasons: { rice: '  ', oil: '' } }), {});
  assert.deepEqual(h.stockCount.parseApproveCountInput({ varianceReasons: { rice: '  Theft suspected  ' } }), { rice: 'Theft suspected' });
  assert.throws(() => h.stockCount.parseApproveCountInput({ varianceReasons: { rice: 'x'.repeat(501) } }), fails(400));
  assert.throws(() => h.stockCount.parseApproveCountInput({ varianceReasons: 'not an object' }), fails(400));
  assert.throws(() => h.stockCount.parseApproveCountInput({ unexpectedField: 1 }), fails(400));
});

test('rejectStockCount is unaffected: its reviewNote is still required (>= 3 chars), no varianceReason coupling', async () => {
  const h = harness();
  await assert.rejects(h.stockCount.rejectStockCount(h.tx, h.manager2, 'count-1', 'ab'), fails(400));
  const result = await h.stockCount.rejectStockCount(h.tx, h.manager2, 'count-1', 'Recount needed');
  assert.equal(result.status, 'REJECTED');
  assert.equal(h.state.stockMovements.length, 0);
});
