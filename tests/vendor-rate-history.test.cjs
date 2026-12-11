const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const test = require('node:test');
const assert = require('node:assert/strict');

// Dec 2026 — regression tests for append-only vendor rate history
// (Owner-requested trust/accountability fix: "updating a vendor rate
// silently overwrites the old value — nobody can see the rate trend or
// notice a vendor quietly raising prices"). Mirrors the in-memory,
// predicate-based fake-db convention tests/warehouse-batch-access.test.cjs
// already uses — no live Postgres needed, no innerJoin involved.

function load(file, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    module, exports: module.exports, Buffer, URL, Date, console,
    require: name => {
      assert.ok(name in dependencies, `Unexpected import: ${name}`);
      return dependencies[name];
    },
  }, { filename: file });
  return module.exports;
}

function table(name, columns) {
  return Object.fromEntries([['_table', name], ...columns.map(key => [key, { table: name, key }])]);
}
const vendorRatesTbl = table('vendor_rates', ['id', 'vendorId', 'rawMaterialId', 'rate', 'lockedByUserId', 'lockedAt', 'isActive']);
const vendorsTbl = table('vendors', ['id']);
const rawMaterialsTbl = table('raw_materials', ['id']);

const eq = (column, value) => row => row[column.table]?.[column.key] === (value && value.table ? row[value.table]?.[value.key] : value);
const and = (...predicates) => row => predicates.filter(Boolean).every(predicate => predicate(row));
const desc = (column) => ({ __sort: 'desc', column });

function makeDb(seed) {
  const store = { vendor_rates: [...seed.vendor_rates], vendors: [...seed.vendors], raw_materials: [...seed.raw_materials] };
  function view(tableName, row) { return { [tableName]: row }; }
  function project(proj, row, tableName) {
    if (!proj) return row;
    return Object.fromEntries(Object.entries(proj).map(([k, col]) => [k, row[col.key]]));
  }
  const db = {
    select(proj) {
      return {
        from(tbl) {
          const name = tbl._table;
          let rows = store[name].map(r => view(name, r));
          let sorts = [];
          const q = {
            where(pred) { if (pred) rows = rows.filter(pred); return q; },
            orderBy(...specs) { sorts = specs; return q; },
            limit(n) { return finish().then(rows2 => rows2.slice(0, n)); },
            then(resolve, reject) { return finish().then(resolve, reject); },
          };
          function finish() {
            let sorted = [...rows];
            for (const s of [...sorts].reverse()) {
              const col = s.column ?? s;
              const descFlag = !!s.__sort;
              sorted.sort((a, b) => {
                const av = a[col.table][col.key], bv = b[col.table][col.key];
                if (av < bv) return descFlag ? 1 : -1;
                if (av > bv) return descFlag ? -1 : 1;
                return 0;
              });
            }
            return Promise.resolve(sorted.map(r => project(proj, r[name], name)));
          }
          return q;
        },
      };
    },
    insert(tbl) {
      const name = tbl._table;
      return {
        values(vals) {
          // Simulate the schema's `defaultNow()` for lockedAt — the real
          // production code (like most "append a new row" inserts in this
          // codebase) deliberately leaves it to the DB default rather than
          // setting it itself.
          const arr = (Array.isArray(vals) ? vals : [vals]).map(v => ({ lockedAt: new Date(), ...v }));
          store[name].push(...arr);
          return { returning: async () => arr.map(v => ({ ...v })) };
        },
      };
    },
    update(tbl) {
      const name = tbl._table;
      return {
        set(patch) {
          return {
            where: async (pred) => {
              store[name] = store[name].map(r => (pred(view(name, r)) ? { ...r, ...patch } : r));
            },
          };
        },
      };
    },
  };
  return { db, store };
}

const permissions = load(path.join(__dirname, '../src/lib/server/permissions.ts'), {
  '../moduleAccess': load(path.join(__dirname, '../src/lib/moduleAccess.ts'), {}),
});
const vendorRatesModule = load(path.join(__dirname, '../src/lib/server/vendor-rates.ts'), {
  'node:crypto': require('node:crypto'),
  'drizzle-orm': { and, desc, eq },
  '../../db/schema/vendors': { vendorRates: vendorRatesTbl, vendors: vendorsTbl },
  '../../db/schema/menu': { rawMaterials: rawMaterialsTbl },
  './permissions': permissions,
});

const owner = { id: 'owner1', name: 'Owner', email: '', phoneE164: '', role: 'SUPER_ADMIN', branchId: null, moduleAccess: [], status: 'Active' };
const branchMgr = { id: 'bm1', name: 'Branch Mgr', email: '', phoneE164: '', role: 'BRANCH_MANAGER', branchId: 'b1', moduleAccess: [], status: 'Active' };

function seedDb() {
  return makeDb({
    vendor_rates: [],
    vendors: [{ id: 'v1' }, { id: 'v2' }],
    raw_materials: [{ id: 'm1' }],
  });
}

test('setVendorRate: Owner-only', async () => {
  const { db } = seedDb();
  await assert.rejects(() => vendorRatesModule.setVendorRate(db, branchMgr, 'v1', 'm1', '100.00'), (e) => e.status === 403);
});

test('setVendorRate: updating a rate twice is append-only — leaves 2 rows, only the latest is isActive=true', async () => {
  const { db, store } = seedDb();
  const first = await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '100.00');
  assert.equal(first.isActive, true);
  const second = await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '120.00');
  assert.equal(second.isActive, true);

  assert.equal(store.vendor_rates.length, 2);
  const active = store.vendor_rates.filter(r => r.isActive);
  assert.equal(active.length, 1);
  assert.equal(active[0].rate, '120.00');
  const superseded = store.vendor_rates.find(r => r.id === first.id);
  assert.equal(superseded.isActive, false);
  assert.equal(superseded.rate, '100.00');
});

test('setVendorRate: a third update leaves 3 rows total, still exactly one active', async () => {
  const { db, store } = seedDb();
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '100.00');
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '120.00');
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '90.00');
  assert.equal(store.vendor_rates.length, 3);
  const active = store.vendor_rates.filter(r => r.isActive);
  assert.equal(active.length, 1);
  assert.equal(active[0].rate, '90.00');
});

test('currentVendorRate: resolves to exactly the single active row per (vendorId, rawMaterialId)', async () => {
  const { db } = seedDb();
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '100.00');
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '120.00');
  const current = await vendorRatesModule.currentVendorRate(db, 'v1', 'm1');
  assert.equal(current.rate, '120.00');
  assert.equal(current.isActive, true);
});

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

test('listVendorRateHistory: returns ALL rows (active + superseded) in chronological (oldest-first) order', async () => {
  const { db } = seedDb();
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '100.00');
  await sleep(5);
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '120.00');
  await sleep(5);
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '90.00');
  const history = await vendorRatesModule.listVendorRateHistory(db, 'v1', 'm1');
  assert.equal(history.length, 3);
  assert.deepEqual(history.map(r => r.rate), ['100.00', '120.00', '90.00']);
  assert.deepEqual(history.map(r => r.isActive), [false, false, true]);
});

test('listVendorRateHistory: never mixes in a different vendor\'s or different material\'s rows', async () => {
  const { db } = seedDb();
  await vendorRatesModule.setVendorRate(db, owner, 'v1', 'm1', '100.00');
  await vendorRatesModule.setVendorRate(db, owner, 'v2', 'm1', '999.00');
  const history = await vendorRatesModule.listVendorRateHistory(db, 'v1', 'm1');
  assert.equal(history.length, 1);
  assert.equal(history[0].rate, '100.00');
});
