const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// ---------------------------------------------------------------------------
// Dec 2026 (Owner-requested): Dashboard "Goods Receive" quick-link — deep
// links a Branch Manager straight to /warehouse?view=branch-stores instead
// of making them manually find Warehouse & Transfers > Branch Stores >
// Incoming Deliveries. Gated on WAREHOUSE_TRANSFER module access AND at
// least one real DISPATCHED stock transfer waiting (count comes from the
// same /api/stock-transfers data the Warehouse page itself uses).
// ---------------------------------------------------------------------------

const tick = () => new Promise((resolve) => setImmediate(resolve));
function nodes(tree) { return !tree || typeof tree !== 'object' ? [] : [tree, ...[].concat(tree.props?.children || []).flatMap(nodes)]; }
function text(tree) { return tree === null || tree === undefined || typeof tree === 'boolean' ? '' : typeof tree !== 'object' ? String(tree) : [].concat(tree.props?.children || []).map(text).join(' '); }

class RequestJsonError extends Error { constructor(message, outcome) { super(message); this.outcome = outcome; } }

function harness(requestJson, options = {}) {
  const slots = []; let cursor = 0; const effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (value) => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useEffect(effect, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; }); },
  };
  const actor = { id: 'branch-mgr', role: 'BRANCH_MGR', ready: true, authenticated: true, branchId: 'branch-a', moduleAccess: options.moduleAccess ?? ['WAREHOUSE_TRANSFER'], status: 'Active' };
  const module = { exports: {} }, jsx = (type, props) => ({ type, props: props || {} });
  const file = 'src/app/dashboard/page-content.tsx';
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    module, exports: module.exports, Error, URL, AbortController, require: (name) => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (name === '@/lib/ui-copy') return { useUiCopy: () => (en, hi) => (options.language === 'hi' && hi ? hi : en) };
      if (name === '@/lib/current-branch') return { useSelectedBranchId: () => options.selectedBranchId ?? 'branch-a' };
      if (name === '@/lib/current-user') return { requestJson, RequestJsonError, useCurrentUser: () => actor, hasCurrentModule: (user, grant) => user.ready && user.authenticated && user.moduleAccess.includes(grant) };
      if (name === '@/lib/utils') return { formatInr: (n) => 'TSh ' + n, formatPercent: (n) => n + '%' };
      return new Proxy({}, { get: (_, key) => (key === '__esModule' ? true : String(key)) });
    },
  }, { filename: file });
  const h = {
    render() { cursor = 0; const tree = module.exports.DashboardContent({}); while (effects.length) effects.shift()(); return tree; },
    async settle() { for (let i = 0; i < 6; i++) { h.render(); await tick(); } return h.render(); },
    setActor(values) { Object.assign(actor, values); },
  };
  return h;
}

const emptyKpis = { branches: [], channelSplit: [], compiled: true, asOf: '2026-01-01' };
function routedResponses({ transfers = [] } = {}) {
  return async (url) => {
    if (url.includes('/api/dashboard/kpis')) return emptyKpis;
    if (url.includes('/api/dashboard/activity')) return { events: [] };
    if (url.includes('/api/stock-transfers')) return { stockTransfers: transfers };
    return {};
  };
}

test('Goods Receive quick-link is hidden with zero incoming deliveries, even with module access', async () => {
  const h = harness(routedResponses({ transfers: [] }));
  const content = text(await h.settle());
  assert.doesNotMatch(content, /Goods Receive/);
});

test('Goods Receive quick-link is hidden without WAREHOUSE_TRANSFER module access, even with dispatches pending', async () => {
  const h = harness(routedResponses({ transfers: [{ id: 't1', toWarehouseId: 'wh-a', status: 'DISPATCHED' }] }), { moduleAccess: [] });
  const content = text(await h.settle());
  assert.doesNotMatch(content, /Goods Receive/);
});

test('Goods Receive quick-link shows with a real waiting-count badge and links to the Branch Stores deep link', async () => {
  const h = harness(routedResponses({ transfers: [
    { id: 't1', toWarehouseId: 'wh-a', status: 'DISPATCHED' },
    { id: 't2', toWarehouseId: 'wh-a', status: 'DISPATCHED' },
    { id: 't3', toWarehouseId: 'wh-a', status: 'RECEIVED' }, // already received — must not count
  ] }));
  const tree = await h.settle();
  const content = text(tree);
  assert.match(content, /Goods Receive/);
  assert.match(content, /Aane wali delivery confirm karein/);
  const link = nodes(tree).find((n) => n.type === 'a' && n.props.href === '/warehouse?view=branch-stores');
  assert(link, 'missing deep link to /warehouse?view=branch-stores');
  assert.match(text(link), /\b2\b/); // exactly the 2 real DISPATCHED transfers, not the RECEIVED one
});
