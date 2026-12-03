const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const tick = () => new Promise(resolve => setImmediate(resolve));
function nodes(tree) { return !tree || typeof tree !== 'object' ? [] : [tree, ...[].concat(tree.props?.children || []).flatMap(nodes)]; }
function text(tree) { return tree === null || tree === undefined || typeof tree === 'boolean' ? '' : typeof tree !== 'object' ? String(tree) : [].concat(tree.props?.children || []).map(text).join(' '); }
function harness(requestJson, props, options = {}) {
  const slots = []; let cursor = 0; const effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(effect, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; }); },
  };
  const actor = { id: 'kitchen-manager', role: 'BASE_KITCHEN_MGR', ready: true, authenticated: true, branchId: null, moduleAccess: ['INVENTORY'], status: 'Active' };
  const module = { exports: {} }, jsx = (type, props) => ({ type, props: props || {} });
  const file = options.file || 'src/app/warehouse/central-stock-panel.tsx';
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    module, exports: module.exports, Error, URLSearchParams, require: name => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (name === '@/lib/ui-copy') return { useUiCopy: () => (en, hi) => options.language === 'hi' && hi ? hi : en };
      if (name === '@/lib/current-user') return { requestJson, useCurrentUser: () => actor, hasCurrentModule: (user, grant) => user.ready && user.authenticated && user.moduleAccess.includes(grant) };
      return new Proxy({}, { get: (_, key) => key });
    },
  }, { filename: file });
  const h = { render() { cursor = 0; const tree = module.exports[options.exportName || 'CentralStockPanel'](props); while (effects.length) effects.shift()(); return tree; }, async settle() { for (let i = 0; i < 5; i++) { h.render(); await tick(); } return h.render(); }, changeWarehouse(value) { nodes(h.render()).find(node => node.props['aria-label'] === 'Central stock warehouse').props.onChange({ target: { value } }); }, unmount() { for (const slot of slots) slot?.cleanup?.(); } };
  return h;
}
const balances = { warehouseStock: [{ rawMaterialId: 'raw', qtyOnHand: '3.000', minStockLevel: '0.000', maxStockLevel: '0.000' }] };
const props = { warehouses: [{ id: 'kitchen', name: 'QA Kitchen' }], materials: [{ id: 'raw', name: 'QA RAW', unit: 'kg' }] };

test('a failed expiry read is unavailable, never a false claim that no batch exists', async () => {
  const h = harness(async url => { if (url.includes('/stock-in')) return balances; throw new Error('Expiry service unavailable'); }, props);
  const content = text(await h.settle());
  assert.match(content, /Expiry unavailable/);
  assert.doesNotMatch(content, /No batch yet/);
  assert.match(content, /Expiry service unavailable/);
  h.unmount();
});

test('expiry loading is distinct from a successful empty lot list', async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const h = harness(url => url.includes('/stock-in') ? Promise.resolve(balances) : pending, props);
  const loading = text(await h.settle());
  assert.match(loading, /Loading expiry/);
  assert.doesNotMatch(loading, /No batch yet/);
  resolve({ batches: [] });
  const empty = text(await h.settle());
  assert.match(empty, /No batch yet/);
  assert.doesNotMatch(empty, /Loading expiry|Expiry unavailable/);
  h.unmount();
});

test('a successful dated lot shows its actual expiry', async () => {
  const h = harness(async url => url.includes('/stock-in') ? balances : { batches: [{ rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: '2030-01-20', expiryStatus: 'DATED', expired: false, held: false }] }, props);
  const content = text(await h.settle());
  assert.match(content, /2030-01-20/);
  assert.doesNotMatch(content, /No batch yet|Expiry unavailable/);
  h.unmount();
});

test('a late old-warehouse expiry error cannot replace the current warehouse result', async () => {
  let rejectOld;
  const old = new Promise((_, reject) => { rejectOld = reject; });
  const h = harness(url => url.includes('/stock-in') ? Promise.resolve(balances) : url.includes('warehouseId=old') ? old : Promise.resolve({ batches: [{ rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: '2031-01-20', expired: false, held: false }] }), { ...props, warehouses: [{ id: 'old', name: 'Old' }, { id: 'current', name: 'Current' }] });
  h.changeWarehouse('old'); await h.settle();
  h.changeWarehouse('current'); await h.settle();
  rejectOld(new Error('PRIVATE OLD WAREHOUSE ERROR'));
  const content = text(await h.settle());
  assert.match(content, /2031-01-20/);
  assert.doesNotMatch(content, /PRIVATE OLD WAREHOUSE|Expiry unavailable/);
  h.unmount();
});

test('batch-panel read failures do not stay loading or invent a disabled warning policy', async () => {
  const h = harness(async () => { throw new Error('Batch read unavailable'); }, { warehouseId: 'kitchen' }, { file: 'src/app/inventory/batch-panel.tsx', exportName: 'BatchPanel' });
  const content = text(await h.settle());
  assert.match(content, /Batches unavailable/);
  assert.doesNotMatch(content, /Loading batches|Owner has not configured/);
  h.unmount();
});

for (const language of ['en', 'hi']) test(`prepared thresholds point to the real expiry panel in ${language}`, async () => {
  const h = harness(async () => ({ status: [] }), { branchId: 'branch-a', items: [] }, { file: 'src/app/menu/prepared-stock-thresholds-panel.tsx', exportName: 'PreparedStockThresholdsPanel', language });
  const content = text(await h.settle());
  assert.match(content, /Prepared lots, expiry & reconciliation/);
  assert.doesNotMatch(content, /future gap|alag future|expiry tracking alag/i);
  h.unmount();
});
