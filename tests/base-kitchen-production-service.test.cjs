const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Execute the real service/planner; only database, calendar and IO boundaries are substituted.
function harness(seed = {}) {
  const tables = new Map();
  const table = name => { if (!tables.has(name)) tables.set(name, new Proxy({ _table: name }, { get: (o, k) => k === '_table' ? o._table : { key: k } })); return tables.get(name); };
  const state = structuredClone({ warehouses: [{ id: 'bk', type: 'BASE_KITCHEN' }], baseKitchenMenuItems: [{ id: 'item', name: 'Sauce', outputUnit: 'kg', isActive: true }], baseKitchenBomRecipes: [{ baseKitchenMenuItemId: 'item', rawMaterialId: 'raw', qtyPerUnit: '0.101' }], rawMaterials: [{ id: 'raw', name: 'Oil', unit: 'ltr', sourceWarehouseType: 'CENTRAL' }], warehouseStock: [{ id: 'stock', warehouseId: 'bk', rawMaterialId: 'raw', qtyOnHand: '10.000' }], stockBatches: [{ id: 'lot', warehouseId: 'bk', rawMaterialId: 'raw', batchNo: 'RAW-1', qtyRemaining: '10.000', expiryDate: '2026-12-31', expiryStatus: 'DATED' }], baseKitchenSemiFgProductions: [], warehouseSemiFgStock: [], baseKitchenMaterialRequests: [], ...seed });
  const writes = [], effects = [];
  const op = { eq: (c, v) => r => r[c.key] === v, and: (...xs) => r => xs.every(x => x(r)), or: (...xs) => r => xs.some(x => x(r)), inArray: (c, vs) => r => vs.includes(r[c.key]), desc: c => c };
  const tx = {
    select(projection) { let rows = [], filter = () => true, max = Infinity; const q = { from(t) { rows = state[t._table] ?? []; return q; }, where(p) { filter = p; return q; }, limit(n) { max = n; return q; }, for() { return q; }, orderBy() { return q; }, then(resolve, reject) { return Promise.resolve(rows.filter(filter).slice(0, max).map(r => projection ? Object.fromEntries(Object.entries(projection).map(([k,c]) => [k,r[c.key]])) : r)).then(resolve, reject); } }; return q; },
    insert(t) { return { values(row) { const saved = { ...row }; (state[t._table] ??= []).push(saved); writes.push(['insert', t._table, saved]); return { returning: async () => [saved], then: resolve => Promise.resolve().then(resolve) }; } }; },
    update(t) { return { set(values) { return { where(p) { writes.push(['update',t._table,values]); for (const row of state[t._table] ?? []) if (p(row)) Object.assign(row,values); return Promise.resolve(); } }; } }; },
  };
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const module = { exports: {} }; cache.set(file,module.exports);
    const requireLocal = name => {
      if (name === 'node:crypto') return require(name);
      if (name === 'drizzle-orm') return op;
      if (name.includes('/schema/')) return new Proxy({}, { get: (_,key) => table(key) });
      if (name === './permissions') return { HttpError, assertBaseKitchenAccess: actor => { if (!['OWNER','BASE_KITCHEN_MGR'].includes(actor.role)) throw new HttpError(403,'Forbidden'); }, assertCentralStoreAccess: () => {} };
      if (name === './http') return { string: (v, f) => { if (typeof v !== 'string' || !v.trim()) throw new HttpError(400,`Invalid ${f}`); return v.trim(); }, numeric: (v, f) => { if (!/^\d+(\.\d{1,3})?$/.test(String(v))) throw new HttpError(400,`Invalid ${f}`); return String(v); } };
      if (name === './business-calendar') return { businessDateString: () => '2026-12-02' };
      if (name === './stock-batches') return { allocateLocatedConsume: async (...args) => { effects.push(['consume',...args.slice(1)]); return [{ batchId: 'lot', batchNo: 'RAW-1', qty: args[3], expiryDate: '2026-12-31', expiryStatus: 'DATED', originBatchId: 'lot', unitCostTsh: '2.00' }]; }, creditLocatedBatch: async () => {} };
      if (name === './warehouse-stock') return { debitWarehouseStock: async (...args) => effects.push(['debit',...args.slice(1)]), creditWarehouseStock: async () => {} };
      if (name === './prepared-batches') return { creditPreparedBatch: async (...args) => { effects.push(['prepared',...args.slice(1)]); return { id: 'prepared-lot' }; } };
      if (name === './uom') return { assertValidUom: async () => {} };
      return load(path.resolve(path.dirname(file),name + '.ts'));
    };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{ compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,{ module, exports: module.exports, require: requireLocal, Date, Map, Set });
    return module.exports;
  }
  return { service: load(path.resolve('src/lib/server/base-kitchen.ts')), tx, state, writes, effects };
}
const actor = { id: 'owner', role: 'OWNER' };
const input = { baseKitchenMenuItemId: 'item', quantity: '0.101', batchNo: 'PREP-1', expiryDate: '2026-12-10', idempotencyKey: 'request-1' };

test('preview uses the real BOM, flat/verified minimum and no writes', async () => {
  const h = harness({ warehouseStock: [{ warehouseId: 'bk', rawMaterialId: 'raw', qtyOnHand: '0.005' }] });
  const result = await h.service.previewBaseKitchenProduction(h.tx,actor,{ baseKitchenMenuItemId: 'item', quantity: '0.101' });
  assert.equal(result.warehouseId,'bk');
  assert.equal(result.baseKitchenMenuItemId,'item');
  assert.equal(result.materials[0].requiredQty,'0.011');
  assert.equal(result.materials[0].usableQty,'0.005');
  assert.equal(result.materials[0].shortageQty,'0.006');
  assert.equal(result.materials[0].recommendation,'CENTRAL_REQUEST');
  assert.equal(result.canProduce,false);
  assert.equal(h.writes.length,0);
});

test('manufacture credits a dated prepared lot after audit and snapshots canonical request plus actual allocations', async () => {
  const h = harness();
  const preview = await h.service.previewBaseKitchenProduction(h.tx,actor,input);
  const result = await h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ ...input, batchNo: ' PREP-1 ' });
  assert.equal(result.replayed,false);
  assert.equal(result.production.snapshot.request.quantity,'0.101');
  assert.deepEqual(JSON.parse(JSON.stringify(result.production.snapshot.request)),input);
  assert.equal(result.production.snapshot.inputsConsumed[0].qtyDeducted,preview.materials[0].requiredQty);
  assert.equal(result.production.snapshot.inputsConsumed[0].allocations[0].batchId,'lot');
  assert.equal(result.production.snapshot.inputsConsumed[0].allocations[0].qty,'0.011');
  const credit = h.effects.find(e => e[0] === 'prepared');
  assert.ok(credit);
  assert.equal(credit[2],'0.101');
  assert.equal(credit[3].batchNo,'PREP-1');
  assert.equal(credit[3].expiryDate,'2026-12-10');
  assert.equal(credit[3].productionId,result.production.id);
  assert.equal(credit[4].sourceId,result.production.id);
  assert.equal(h.state.warehouseSemiFgStock[0].qtyOnHand,'0.101');
});

test('modern retry compares every canonical field before mutable recipe, inventory and expiry gates', async () => {
  const request = { ...input, quantity: '1.000', expiryDate: '2026-11-01' };
  const saved = { id: 'historical', warehouseId: 'bk', baseKitchenMenuItemId: 'item', quantity: '1.000', idempotencyKey: input.idempotencyKey, snapshot: { request } };
  const h = harness({ baseKitchenSemiFgProductions: [saved], baseKitchenMenuItems: [], baseKitchenBomRecipes: [], stockBatches: [], warehouseStock: [] });
  const result = await h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ ...request, quantity: '1', batchNo: ' PREP-1 ' });
  assert.equal(result.replayed,true);
  assert.equal(result.production.id,'historical');
  for (const change of [{ batchNo: 'OTHER' }, { expiryDate: '2026-12-10' }, { quantity: '2' }, { baseKitchenMenuItemId: 'other' }]) {
    await assert.rejects(h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ ...request,...change }),e => e.status === 409);
  }
  await assert.rejects(h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ ...request, ignored: true }),e => e.status === 400);
  assert.equal(h.writes.length,0);
  assert.equal(h.effects.length,0);
});

test('legacy retry retains historical item/quantity semantics without new batch or live-state gates', async () => {
  const h = harness({ baseKitchenSemiFgProductions: [{ id: 'old', warehouseId: 'bk', baseKitchenMenuItemId: 'item', quantity: '1.000', idempotencyKey: input.idempotencyKey, snapshot: { quantity: '1.000' } }], baseKitchenMenuItems: [], baseKitchenBomRecipes: [] });
  const result = await h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ baseKitchenMenuItemId: 'item', quantity: '1', idempotencyKey: input.idempotencyKey });
  assert.equal(result.production.id,'old');
  assert.equal(result.replayed,true);
  await assert.rejects(h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ ...input, quantity: '2' }),e => e.status === 409);
  assert.equal(h.writes.length,0);
  assert.equal(h.effects.length,0);
});

test('shortage in a later material rejects before allocating any earlier input', async () => {
  const h = harness({
    baseKitchenBomRecipes: [{ baseKitchenMenuItemId: 'item', rawMaterialId: 'raw', qtyPerUnit: '0.101' }, { baseKitchenMenuItemId: 'item', rawMaterialId: 'missing', qtyPerUnit: '1.000' }],
    rawMaterials: [{ id: 'raw', name: 'Oil', unit: 'ltr', sourceWarehouseType: 'CENTRAL' }, { id: 'missing', name: 'Chicken', unit: 'kg', sourceWarehouseType: 'BASE_KITCHEN' }],
  });
  await assert.rejects(h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,input),e => e.status === 409);
  assert.equal(h.writes.length,0);
  assert.equal(h.effects.length,0);
});

test('output capacity and duplicate balances reject before consuming raw stock', async () => {
  for (const rows of [
    [{ id: 's', warehouseId: 'bk', baseKitchenMenuItemId: 'item', qtyOnHand: '999999999.999' }],
    [{ id: 's1', warehouseId: 'bk', baseKitchenMenuItemId: 'item', qtyOnHand: '1.000' }, { id: 's2', warehouseId: 'bk', baseKitchenMenuItemId: 'item', qtyOnHand: '2.000' }],
  ]) {
    const h = harness({ warehouseSemiFgStock: rows });
    await assert.rejects(h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,input),e => e.status === 409);
    assert.equal(h.writes.length,0);
    assert.equal(h.effects.length,0);
  }
});

test('new manufacture rejects unknown, invalid or expired output before any stock effect', async () => {
  for (const change of [{ batchNo: undefined }, { batchNo: ' ' }, { expiryDate: undefined }, { expiryDate: '2026-02-30' }, { expiryDate: '2026-12-01' }, { extra: true }]) {
    const h = harness();
    await assert.rejects(h.service.produceBaseKitchenSemiFg(h.tx,actor.id,actor,{ ...input,...change }),e => e.status === 400);
    assert.equal(h.writes.length,0);
    assert.equal(h.effects.length,0);
  }
});
