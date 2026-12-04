const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Dec 2026 (Owner-requested): "isme se kuchh delete karna ho to uska bhi
// option hona chahiye" on the Base Kitchen Semi-FG catalog. This route is a
// direct mirror of DELETE /api/raw-materials/[id] -- Owner-only, relies on
// the database's own FK constraint (no cascade) to fail closed with a 409
// the moment anything still references the item, rather than a hand-written
// per-table check list.
function harness(seed = {}) {
  const state = { baseKitchenMenuItems: [{ id: 'item', name: 'Sauce' }], ...seed };
  const deletes = [];
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  function fkCheck(id) {
    // Simulates Postgres raising foreign_key_violation (23503) when any
    // other seeded table still references this base_kitchen_menu_item_id.
    const referencingTables = ['baseKitchenBomRecipes', 'warehouseSemiFgStock', 'baseKitchenSemiFgProductions', 'baseKitchenMaterialRequests'];
    for (const t of referencingTables) for (const row of state[t] ?? []) if (row.baseKitchenMenuItemId === id) { const e = new Error('violates foreign key'); e.code = '23503'; throw e; }
  }
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const module = { exports: {} }; cache.set(file, module.exports);
    // Minimal tx purpose-built for this route's two calls: select existing (by id), delete (by id).
    const tx = {
      select: proj => ({ from: () => ({ where: pred => ({ limit: n => Promise.resolve(state.baseKitchenMenuItems.filter(pred).slice(0, n).map(r => proj ? Object.fromEntries(Object.entries(proj).map(([k]) => [k, r[k]])) : r)) }) }) }),
      delete: () => ({ where: pred => { const row = state.baseKitchenMenuItems.find(pred); if (row) { fkCheck(row.id); deletes.push(row.id); state.baseKitchenMenuItems = state.baseKitchenMenuItems.filter(r => r.id !== row.id); } return Promise.resolve(); } }),
    };
    const requireLocal = name => {
      if (name === 'drizzle-orm') return { eq: (c, v) => r => r[c.key] === v };
      if (name.includes('/schema/')) return new Proxy({}, { get: () => new Proxy({}, { get: (_, col) => ({ key: col }) }) });
      if (name === '@/lib/server/permissions') return { HttpError, assertOwner: actor => { if (actor.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Owner access required'); } };
      if (name === '@/lib/server/http') return {
        api: async fn => { try { const body = await fn(); return { status: body._status ?? 200, json: async () => body._body ?? body }; } catch (e) { if (e instanceof HttpError) return { status: e.status, json: async () => ({ error: e.message }) }; if (e.code === '23503') return { status: 409, json: async () => ({ error: 'Record has linked data or invalid reference' }) }; throw e; } },
        json: (body, status = 200) => ({ _body: body, _status: status }),
      };
      if (name === '@/lib/server/auth') return { mutate: async (_request, fn) => fn(tx, state.actor) };
      return require(name);
    };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module, exports: module.exports, require: requireLocal, Promise, console });
    return module.exports;
  }
  return { route: load(path.resolve('src/app/api/base-kitchen/menu-items/[id]/route.ts')), state, deletes };
}

test('DELETE Base Kitchen catalog item is Owner-only and fails closed on any real reference', async () => {
  const h = harness({ actor: { id: 'mgr', role: 'BASE_KITCHEN_MGR' } });
  let response = await h.route.DELETE(new Request('http://local/x', { method: 'DELETE' }), { params: Promise.resolve({ id: 'item' }) });
  assert.equal(response.status, 403, 'non-Owner must be rejected');
  assert.equal(h.deletes.length, 0);
});

test('DELETE rejects an unknown id with 404 and never touches the table', async () => {
  const h = harness({ actor: { id: 'owner', role: 'SUPER_ADMIN' } });
  const response = await h.route.DELETE(new Request('http://local/x', { method: 'DELETE' }), { params: Promise.resolve({ id: 'missing' }) });
  assert.equal(response.status, 404);
  assert.equal(h.deletes.length, 0);
});

test('DELETE fails closed with 409 when a recipe/prepared stock/production still references the item', async () => {
  for (const seed of [
    { baseKitchenBomRecipes: [{ baseKitchenMenuItemId: 'item' }] },
    { warehouseSemiFgStock: [{ baseKitchenMenuItemId: 'item' }] },
    { baseKitchenSemiFgProductions: [{ baseKitchenMenuItemId: 'item' }] },
    { baseKitchenMaterialRequests: [{ baseKitchenMenuItemId: 'item' }] },
  ]) {
    const h = harness({ actor: { id: 'owner', role: 'SUPER_ADMIN' }, ...seed });
    const response = await h.route.DELETE(new Request('http://local/x', { method: 'DELETE' }), { params: Promise.resolve({ id: 'item' }) });
    assert.equal(response.status, 409, JSON.stringify(seed));
    assert.ok(h.state.baseKitchenMenuItems.some(r => r.id === 'item'), 'item must survive a rejected delete');
  }
});

test('Owner successfully deletes a genuinely unused Base Kitchen catalog item', async () => {
  const h = harness({ actor: { id: 'owner', role: 'SUPER_ADMIN' } });
  const response = await h.route.DELETE(new Request('http://local/x', { method: 'DELETE' }), { params: Promise.resolve({ id: 'item' }) });
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(await response.json())), { deleted: true });
  assert.equal(h.state.baseKitchenMenuItems.length, 0);
});
