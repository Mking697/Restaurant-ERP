const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { module, exports: module.exports, Buffer, URL, Date, require: name => {
    assert.ok(name in dependencies, `Unexpected import: ${name}`);
    return dependencies[name];
  } }, { filename: file });
  return module.exports;
}
function table(name, columns) {
  return Object.fromEntries([['_table', name], ...columns.map(key => [key, { table: name, key }])]);
}
const stockBatches = table('batches', ['id', 'branchId', 'warehouseId', 'rawMaterialId', 'batchNo', 'qtyReceived', 'qtyRemaining', 'expiryDate', 'expiryStatus', 'receivedAt']);
const inventoryStock = table('branchStock', ['branchId', 'rawMaterialId', 'qtyOnHand']);
const warehouseStock = table('warehouseStock', ['warehouseId', 'rawMaterialId', 'qtyOnHand']);
const rawMaterials = table('materials', ['id', 'name', 'unit']);
const warehouses = table('warehouses', ['id', 'type']);
const eq = (column, value) => row => row[column.table]?.[column.key] === (value?.table ? row[value.table]?.[value.key] : value);
const and = (...predicates) => row => predicates.filter(Boolean).every(predicate => predicate(row));
const orm = { eq, and, asc: column => column };
const moduleAccess = load('src/lib/moduleAccess.ts', {});
const permissions = load('src/lib/server/permissions.ts', { '../moduleAccess': moduleAccess });
const http = load('src/lib/server/http.ts', { 'next/server': require('next/server'), './permissions': permissions });
const quantity = load('src/lib/server/production-quantity.ts', { './permissions': permissions });
const batchPolicy = load('src/lib/server/batch-policy.ts', { './permissions': permissions, './production-quantity': quantity });
function harness() {
  const actor = { id: 'manager', name: 'QA', role: 'BASE_KITCHEN_MGR', branchId: null, moduleAccess: ['WAREHOUSE_TRANSFER'], status: 'Active' };
  const rows = {
    warehouses: [{ id: 'central', type: 'CENTRAL' }, { id: 'kitchen', type: 'BASE_KITCHEN' }, { id: 'store', type: 'BRANCH' }],
    materials: [{ id: 'raw', name: 'QA RAW', unit: 'kg' }],
    batches: [
      { id: 'central-lot', warehouseId: 'central', branchId: null, rawMaterialId: 'raw', qtyRemaining: '2.000', expiryDate: '2030-01-01', expiryStatus: 'DATED' },
      { id: 'kitchen-lot', warehouseId: 'kitchen', branchId: null, rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: '2030-01-01', expiryStatus: 'DATED' },
      { id: 'branch-lot', warehouseId: null, branchId: 'branch-a', rawMaterialId: 'raw', qtyRemaining: '5.000', expiryDate: '2030-01-01', expiryStatus: 'DATED' },
    ],
    warehouseStock: [{ warehouseId: 'central', rawMaterialId: 'raw', qtyOnHand: '2.000' }, { warehouseId: 'kitchen', rawMaterialId: 'raw', qtyOnHand: '3.000' }],
    branchStock: [{ branchId: 'branch-a', rawMaterialId: 'raw', qtyOnHand: '5.000' }],
  };
  const db = { select(shape) {
    let data = [], source;
    const query = {
      from(t) { source = t; data = rows[t._table].map(row => ({ [t._table]: row })); return query; },
      innerJoin(t, predicate) { data = data.flatMap(row => rows[t._table].map(joined => ({ ...row, [t._table]: joined })).filter(predicate)); return query; },
      where(predicate) { data = data.filter(predicate || (() => true)); return query; },
      orderBy() { return query; },
      limit(n) { data = data.slice(0, n); return query; },
      then(resolve, reject) { return Promise.resolve(data.map(row => shape ? Object.fromEntries(Object.entries(shape).map(([key, col]) => [key, row[col.table]?.[col.key]])) : row[source._table])).then(resolve, reject); },
    };
    return query;
  } };
  const route = load('src/app/api/inventory/batches/route.ts', {
    'drizzle-orm': orm, '@/db/client': { db }, '@/db/schema/inventory': { stockBatches, inventoryStock },
    '@/db/schema/warehouse-stock': { warehouseStock }, '@/db/schema/menu': { rawMaterials }, '@/db/schema/warehouses': { warehouses },
    '@/lib/server/auth': { requireIdentity: async () => { if (!actor.id) throw new permissions.HttpError(401, 'Authentication required'); return actor; } },
    '@/lib/server/http': http, '@/lib/server/permissions': permissions,
    '@/lib/server/business-policy': { readBusinessPolicy: async () => ({ nearExpiryWarningDays: '7' }) },
    '@/lib/server/business-calendar': { businessDateString: () => '2026-12-03' }, '@/lib/server/batch-policy': batchPolicy,
  });
  return { actor, async get(query = '') { const response = await route.GET(new Request('http://localhost/api/inventory/batches' + query)); return { status: response.status, body: await response.json() }; } };
}

test('warehouse managers can read RAW lots only for their dedicated warehouse type', async () => {
  const h = harness();
  const kitchen = await h.get('?warehouseId=kitchen');
  assert.equal(kitchen.status, 200);
  assert.deepEqual(kitchen.body.batches.map(row => row.id), ['kitchen-lot']);
  assert.equal((await h.get('?warehouseId=central')).status, 403);
  assert.equal((await h.get('?warehouseId=store')).status, 403);
  h.actor.role = 'CENTRAL_STORE_MGR';
  const central = await h.get('?warehouseId=central');
  assert.equal(central.status, 200);
  assert.deepEqual(central.body.batches.map(row => row.id), ['central-lot']);
  assert.equal((await h.get('?warehouseId=kitchen')).status, 403);
});

test('warehouse reads require inventory access, an explicit warehouse and a real permitted target', async () => {
  const h = harness();
  h.actor.moduleAccess = [];
  assert.equal((await h.get('?warehouseId=kitchen')).status, 403);
  h.actor.moduleAccess = ['WAREHOUSE_TRANSFER'];
  assert.equal((await h.get()).status, 403);
  assert.equal((await h.get('?branchId=branch-a')).status, 403);
  assert.equal((await h.get('?warehouseId=missing')).status, 404);
  assert.equal((await h.get('?warehouseId=kitchen&branchId=branch-a')).status, 400);
});

test('Owner visibility and ordinary branch isolation remain intact', async () => {
  const h = harness();
  h.actor.role = 'SUPER_ADMIN';
  h.actor.moduleAccess = [];
  assert.equal((await h.get('?warehouseId=kitchen')).status, 200);
  assert.equal((await h.get('?warehouseId=central')).status, 200);
  assert.equal((await h.get()).body.batches.length, 3);
  h.actor.role = 'BRANCH_MANAGER';
  h.actor.branchId = 'branch-a';
  h.actor.moduleAccess = ['INVENTORY'];
  assert.deepEqual((await h.get('?branchId=branch-a')).body.batches.map(row => row.id), ['branch-lot']);
  assert.equal((await h.get('?branchId=other')).status, 403);
  assert.equal((await h.get('?warehouseId=kitchen')).status, 403);
  h.actor.id = '';
  assert.equal((await h.get('?warehouseId=kitchen')).status, 401);
});
