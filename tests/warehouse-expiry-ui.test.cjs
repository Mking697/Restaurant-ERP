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
    useCallback(fn) { return fn; },
  };
  let selected = 'a';
  const actor = { id: 'kitchen-manager', role: 'BASE_KITCHEN_MGR', ready: true, authenticated: true, branchId: null, moduleAccess: ['WAREHOUSE_TRANSFER', 'INVENTORY'], status: 'Active' };
  const module = { exports: {} }, jsx = (type, props) => ({ type, props: props || {} });
  const file = options.file || 'src/app/warehouse/central-stock-panel.tsx';
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    module, exports: module.exports, Error, URLSearchParams, require: name => {
      if (name === '@/lib/raw-expiry-summary') {
        const helper = { exports: {} };
        vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/raw-expiry-summary.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: helper, exports: helper.exports });
        return helper.exports;
      }
      if (name === '@/lib/current-branch') return { useSelectedBranchId: () => selected, useBranches: () => ({ branches: [{ id: 'a', name: 'Branch A' }, { id: 'b', name: 'Branch B' }] }) };
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (name === '@/lib/ui-copy') return { useUiCopy: () => (en, hi) => options.language === 'hi' && hi ? hi : en };
      if (name === '@/lib/current-user') return { requestJson, useCurrentUser: () => actor, hasCurrentModule: (user, grant) => user.ready && user.authenticated && user.moduleAccess.includes(grant) };
      if (name === '@/components/toast') return { useToast: () => ({ notify: () => {}, notifyError: () => {}, ToastHost: () => null }) };
      return new Proxy({}, { get: (_, key) => key });
    },
  }, { filename: file });
  const h = { render() { cursor = 0; const tree = module.exports[options.exportName || 'CentralStockPanel'](props); while (effects.length) effects.shift()(); return tree; }, async settle() { for (let i = 0; i < 5; i++) { h.render(); await tick(); } return h.render(); }, setActor(values) { Object.assign(actor, values); }, changeBranch(value) { selected = value; }, changeWarehouse(value) { nodes(h.render()).find(node => node.props['aria-label'] === 'Central stock warehouse').props.onChange({ target: { value } }); }, unmount() { for (const slot of slots) slot?.cleanup?.(); } };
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

test('expired-only warehouse stock is not described as having no batch', async () => {
  const h = harness(async url => url.includes('/stock-in') ? balances : { batches: [{ rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: '2020-01-20', expiryStatus: 'DATED', expired: true, held: true }] }, props);
  const content = text(await h.settle());
  assert.match(content, /Expired stock/);
  assert.doesNotMatch(content, /No batch yet/);
  h.unmount();
});

test('verified non-expiring warehouse stock is not shown as unknown held', async () => {
  const h = harness(async url => url.includes('/stock-in') ? balances : { batches: [{ rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: null, expiryStatus: 'NON_EXPIRING', expired: false, held: false }] }, props);
  const table = nodes(await h.settle()).find(node => node.type === 'Table');
  assert.match(text(table), /Verified non-expiring/);
  assert.doesNotMatch(text(table), /Unknown \(HELD\)/);
  h.unmount();
});

test('branch inventory also identifies expired-only lots', async () => {
  const h = harness(async url => url.includes('/batches') ? { batches: [{ branchId: 'a', rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: '2020-01-20', expiryStatus: 'DATED', expired: true, held: true }] } : { inventory: [{ ...balances.warehouseStock[0], id: 'stock-a', branchId: 'a', name: 'QA RAW', unit: 'kg' }] }, {}, { file: 'src/app/inventory/page-content.tsx', exportName: 'default' });
  assert.match(text(await h.settle()), /Expired stock/);
  h.unmount();
});

test('an unknown-held lot outranks an expired-only lot of the same material when no eligible lot exists', async () => {
  const h = harness(async url => url.includes('/stock-in') ? balances : { batches: [
    { rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: '2020-01-20', expiryStatus: 'DATED', expired: true, held: true },
    { rawMaterialId: 'raw', qtyRemaining: '2.000', expiryDate: null, expiryStatus: 'UNKNOWN', expired: false, held: true },
  ] }, props);
  const content = text(await h.settle());
  assert.match(content, /Unknown \(HELD\)/);
  assert.doesNotMatch(content, /Expired stock/);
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

const inventoryOptions = { file: 'src/app/inventory/page-content.tsx', exportName: 'default' };
const inventoryRows = branchId => ({ inventory: [{ ...balances.warehouseStock[0], id: `stock-${branchId}`, branchId, name: `RAW-${branchId}`, unit: 'kg' }] });
const datedBatch = date => ({ rawMaterialId: 'raw', qtyRemaining: '3.000', expiryDate: date, expiryStatus: 'DATED', expired: false, held: false });

test('branch change cannot show the previous branch expiry while its new read is pending', async () => {
  let release;
  const h = harness(url => url.includes('/batches') ? url.includes('branchId=a') ? Promise.resolve({ batches: [{ ...datedBatch('2030-01-20'), branchId: 'a' }] }) : new Promise(resolve => { release = resolve; }) : Promise.resolve(inventoryRows(url.includes('branchId=a') ? 'a' : 'b')), {}, inventoryOptions);
  await h.settle(); h.changeBranch('b');
  const pending = text(await h.settle());
  assert.match(pending, /Loading expiry/);
  assert.doesNotMatch(pending, /2030-01-20|No batch yet/);
  release({ batches: [] });
  assert.match(text(await h.settle()), /No batch yet/);
  h.unmount();
});

test('branch expiry failures are unavailable rather than a false empty result', async () => {
  const h = harness(async url => { if (url.includes('/batches')) throw new Error('Branch expiry failed'); return inventoryRows('a'); }, {}, inventoryOptions);
  const content = text(await h.settle());
  assert.match(content, /Expiry unavailable/);
  assert.doesNotMatch(content, /No batch yet/);
  h.unmount();
});

test('late old warehouse success cannot replace either current balance or expiry', async () => {
  const pending = [];
  const h = harness(url => url.includes('/old/') || url.includes('warehouseId=old') ? new Promise(resolve => pending.push({ url, resolve })) : Promise.resolve(url.includes('/stock-in') ? balances : { batches: [datedBatch('2031-01-20')] }), { ...props, warehouses: [{ id: 'old', name: 'Old' }, { id: 'current', name: 'Current' }] });
  h.changeWarehouse('old'); await h.settle(); h.changeWarehouse('current'); await h.settle();
  for (const request of pending) request.resolve(request.url.includes('/stock-in') ? { warehouseStock: [{ ...balances.warehouseStock[0], qtyOnHand: '999.000' }] } : { batches: [datedBatch('2099-12-31')] });
  const content = text(await h.settle());
  assert.match(content, /2031-01-20/);
  assert.doesNotMatch(content, /2099-12-31|999\.000/);
  h.unmount();
});

for (const panel of ['warehouse', 'branch', 'batch']) test(`${panel} grant revocation discards pending successes and does not resurrect them on regrant`, async () => {
  const pending = [];
  const options = panel === 'branch' ? inventoryOptions : panel === 'batch' ? { file: 'src/app/inventory/batch-panel.tsx', exportName: 'BatchPanel' } : {};
  const h = harness(url => new Promise(resolve => pending.push({ url, resolve })), panel === 'warehouse' ? props : { branchId: 'a' }, options);
  await h.settle(); h.setActor({ moduleAccess: [] }); h.render();
  for (const request of pending.splice(0)) request.resolve(request.url.includes('/stock-in') ? { warehouseStock: [{ ...balances.warehouseStock[0], qtyOnHand: '999.000' }] } : request.url.includes('/batches') ? { batches: [{ ...datedBatch('2099-12-31'), branchId: 'a', name: 'PRIVATE OLD LOT' }], reconciliation: [], policy: { nearExpiryWarningDays: '77' } } : inventoryRows('a'));
  assert.doesNotMatch(text(await h.settle()), /2099-12-31|999\.000|PRIVATE OLD LOT/);
  h.setActor({ moduleAccess: panel === 'branch' ? ['INVENTORY'] : ['WAREHOUSE_TRANSFER'] });
  assert.doesNotMatch(text(await h.settle()), /2099-12-31|999\.000|PRIVATE OLD LOT/);
  for (const request of pending.splice(0)) request.resolve(request.url.includes('/stock-in') ? balances : request.url.includes('/batches') ? { batches: [], reconciliation: [], policy: { nearExpiryWarningDays: null } } : inventoryRows('a'));
  await h.settle(); h.unmount();
});

test('batch-panel read failures do not stay loading or invent a disabled warning policy', async () => {
  const h = harness(async () => { throw new Error('Batch read unavailable'); }, { warehouseId: 'kitchen' }, { file: 'src/app/inventory/batch-panel.tsx', exportName: 'BatchPanel' });
  const content = text(await h.settle());
  assert.match(content, /Batches unavailable/);
  assert.doesNotMatch(content, /Loading batches|Owner has not configured/);
  h.unmount();
});

for (const language of ['en', 'hi']) {
  for (const [label, batches] of [
    ['Verified non-expiring', [{ ...datedBatch(null), expiryStatus: 'NON_EXPIRING' }]],
    ['Unknown (HELD)', [{ ...datedBatch(null), expiryStatus: 'UNKNOWN', held: true }]],
    ['2030-01-20', [datedBatch('2030-02-20'), datedBatch('2030-01-20'), { ...datedBatch('2020-01-20'), expired: true, held: true }, { ...datedBatch(null), expiryStatus: 'NON_EXPIRING' }]],
    ['Verified non-expiring', [{ ...datedBatch('2020-01-20'), expired: true, held: true }, { ...datedBatch(null), expiryStatus: 'NON_EXPIRING' }]],
    ['No batch yet', [{ ...datedBatch('2020-01-20'), qtyRemaining: '0.000', expired: true, held: true }]],
  ]) test(`branch summary ${label} in ${language} uses actual remaining lot disposition`, async () => {
    const h = harness(async url => url.includes('/batches') ? { batches: batches.map(batch => ({ ...batch, branchId: 'a' })) } : inventoryRows('a'), {}, { ...inventoryOptions, language });
    const table = nodes(await h.settle()).find(node => node.type === 'Table');
    assert.ok(text(table).includes(label), text(table));
    h.unmount();
  });
}

test('compiled Inventory keeps the same material separate for every branch', async () => {
  const h = harness(async url => url.includes('/batches') ? { batches: [{ ...datedBatch('2030-01-20'), branchId: 'a' }, { ...datedBatch(null), branchId: 'b', expiryStatus: 'NON_EXPIRING' }] } : { inventory: [...inventoryRows('a').inventory, ...inventoryRows('b').inventory] }, {}, inventoryOptions);
  h.changeBranch('all');
  const rows = nodes(await h.settle()).filter(node => node.type === 'TableRow');
  assert.match(text(rows.find(row => text(row).includes('RAW-a'))), /2030-01-20/);
  assert.match(text(rows.find(row => text(row).includes('RAW-b'))), /Verified non-expiring/);
  assert.doesNotMatch(text(rows.find(row => text(row).includes('RAW-b'))), /2030-01-20/);
  h.unmount();
});

for (const language of ['en', 'hi']) test(`prepared thresholds point to the real expiry panel in ${language}`, async () => {
  const h = harness(async () => ({ status: [] }), { branchId: 'branch-a', items: [] }, { file: 'src/app/menu/prepared-stock-thresholds-panel.tsx', exportName: 'PreparedStockThresholdsPanel', language });
  const content = text(await h.settle());
  assert.match(content, /Prepared lots, expiry & reconciliation/);
  assert.doesNotMatch(content, /future gap|alag future|expiry tracking alag/i);
  h.unmount();
});
