const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), test = require('node:test'), ts = require('typescript'), path = require('node:path');
const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
let active;
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const React = {
  useState(v) { const r = active, i = r.cursor++; if (!(i in r.slots)) r.slots[i] = typeof v === 'function' ? v() : v; return [r.slots[i], v => r.slots[i] = typeof v === 'function' ? v(r.slots[i]) : v]; },
  useRef(v) { const r = active, i = r.cursor++; return r.slots[i] ?? (r.slots[i] = { current: v }); },
  useCallback(fn, deps) { const r = active, i = r.cursor++; if (!same(r.slots[i]?.deps, deps)) r.slots[i] = { fn, deps }; return r.slots[i].fn; },
  useMemo(fn, deps) { const r = active, i = r.cursor++; if (!same(r.slots[i]?.deps, deps)) r.slots[i] = { deps, value: fn() }; return r.slots[i].value; },
  useEffect(fn, deps) { const r = active, i = r.cursor++; if (!same(r.slots[i]?.deps, deps)) { const old = r.slots[i]; r.slots[i] = { deps }; r.effects.push(() => { old?.cleanup?.(); r.slots[i].cleanup = fn(); }); } },
};
// Deep-rendering harness (recurses into nested function-component JSX), same
// shape as this codebase's own gap024-kitchen-ui.test.cjs Harness.
class Harness {
  instances = new Map();
  render(fn, props = {}) {
    const used = new Set(), effects = [];
    const visit = (el, p) => {
      if (Array.isArray(el)) return el.map((v, i) => visit(v, p + '.' + i));
      if (!el || typeof el !== 'object') return el;
      if (typeof el.type === 'function') {
        const id = p + ':' + (el.key ?? ''); used.add(id);
        let r = this.instances.get(id); if (!r) { r = { slots: [], effects: [] }; this.instances.set(id, r); }
        active = r; r.cursor = 0;
        const out = el.type(el.props); active = null;
        effects.push(...r.effects.splice(0));
        return visit(out, id + '.child');
      }
      return { ...el, props: { ...el.props, children: visit(el.props.children, p + '.children') } };
    };
    const tree = visit(jsx(fn, props), 'root');
    for (const [id, r] of this.instances) if (!used.has(id)) { r.slots.forEach(s => s?.cleanup?.()); this.instances.delete(id); }
    effects.forEach(f => f());
    return tree;
  }
}
class RequestJsonError extends Error { constructor(message, outcome, status) { super(message); this.outcome = outcome; this.status = status; } }
const nodes = (tree, p) => { const out = []; function walk(x) { if (Array.isArray(x)) return x.forEach(walk); if (!x || typeof x !== 'object') return; if (p(x)) out.push(x); walk(x.props?.children); } walk(tree); return out; };
const text = t => JSON.stringify(t);
const button = (t, label) => { const n = nodes(t, x => (x.type === 'button' || x.type === 'Button') && x.props.children === label)[0]; assert(n, 'missing ' + label); return n; };
const tick = () => new Promise(r => setImmediate(r));
const storage = new Map();
const sessionStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };

// --- Shared ticket-urgency pure module: real logic, no mocks needed. ---
function loadTs(relPath, extraSource = '', extraMocks = {}) {
  const file = path.resolve(__dirname, '..', relPath);
  const mod = {};
  const mocks = { react: React, ...extraMocks };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8') + '\n' + extraSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: mod, require: n => mocks[n] ?? {}, Error, Number, JSON, Date, Math, console });
  return mod;
}
const tu = loadTs('src/lib/ticket-urgency.ts');

test('shared ticket-urgency: amber past 10min, red past/at 15min, consistent badge+card escalation', () => {
  assert.equal(tu.ticketUrgency(0), 'normal');
  assert.equal(tu.ticketUrgency(10), 'normal');
  assert.equal(tu.ticketUrgency(11), 'amber');
  assert.equal(tu.ticketUrgency(14), 'amber');
  assert.equal(tu.ticketUrgency(15), 'red');
  assert.equal(tu.ticketUrgency(30), 'red');
  assert.match(tu.urgencyCardClass('red'), /animate-pulse/);
  assert.match(tu.urgencyCardClass('red'), /border-destructive/);
  assert.match(tu.urgencyCardClass('amber'), /border-warning/);
  assert.equal(tu.urgencyCardClass('normal'), '');
  assert.match(tu.urgencyBadgeClass('red'), /destructive/);
  assert.match(tu.urgencyBadgeClass('amber'), /warning/);
  const now = Date.parse('2026-12-11T12:00:00Z');
  assert.equal(tu.elapsedMinutes('2026-12-11T11:40:00Z', now), 20);
  assert.equal(tu.elapsedMinutes('2026-12-11T12:05:00Z', now), 0, 'future timestamps clamp to 0');
});

// --- Kitchen: Urgent-only filter ---
function kitchenLoad() {
  const file = path.resolve(__dirname, '..', 'src/app/kitchen/page-content.tsx');
  const mod = {};
  let actor, selected, transport;
  const mocks = {
    react: React, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/lib/current-user': { useCurrentUser: () => actor, hasCurrentModule: (_, ...keys) => actor.ready && actor.authenticated && (actor.role === 'SUPER_ADMIN' || keys.some(k => actor.moduleAccess.includes(k))), requestJson: (...a) => transport(...a), RequestJsonError },
    '@/lib/current-branch': { useSelectedBranchId: () => selected },
    '@/components/app-shell': { AppShell: 'AppShell' },
    '@/components/toast': { useToast: () => ({ notify: () => {}, notifyError: () => {}, ToastHost: () => null }) },
    '@/components/pending-work-widget': { PendingWorkWidget: () => null },
    '@/components/pwa-install': { PwaInstall: () => null },
    '@/components/pos-ticket-preview': { PosTicketPreview: 'PosTicketPreview' },
    '@/lib/order-write-guard': loadTs('src/lib/order-write-guard.tsx'),
    '@/lib/ticket-urgency': tu,
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: mod, require: n => mocks[n] ?? new Proxy({}, { get: (_, k) => k === '__esModule' ? true : String(k) }), Error, JSON, Date, Math, Number, String, URLSearchParams, console, setInterval: () => 0, clearInterval: () => {}, sessionStorage });
  return { mod, set(a, s, t) { actor = a; selected = s; transport = t; } };
}
test('kitchen: Urgent-only filter shows only tickets past the amber threshold', async () => {
  const { mod, set } = kitchenLoad();
  const actor = { id: 'u1', role: 'CHEF', branchId: 'A', ready: true, authenticated: true, moduleAccess: ['POS_KITCHEN'] };
  const now = Date.now();
  const queue = { tickets: [
    { id: 'old', branchId: 'A', orderId: 'o1', orderNumber: 'OLD', tableNo: 'T1', station: 'KITCHEN', ticketNumber: 'KOT-1', status: 'SENT', revision: 1, createdAt: new Date(now - 20 * 60000).toISOString(), snapshotAvailable: true, lines: [], history: [], allowedActions: ['START'] },
    { id: 'new', branchId: 'A', orderId: 'o2', orderNumber: 'NEW', tableNo: 'T2', station: 'KITCHEN', ticketNumber: 'KOT-2', status: 'SENT', revision: 1, createdAt: new Date(now - 1 * 60000).toISOString(), snapshotAvailable: true, lines: [], history: [], allowedActions: ['START'] },
  ], limit: 100, truncated: false, capabilities: { canPrepare: true, canCashier: false, canCancel: false } };
  set(actor, 'A', async () => queue);
  const h = new Harness();
  const render = () => h.render(mod.default);
  render(); await tick();
  let tree = render();
  assert.match(text(tree), /OLD/); assert.match(text(tree), /NEW/);
  const checkboxes = nodes(tree, n => n.type === 'input' && n.props.type === 'checkbox');
  assert.equal(checkboxes.length, 2, 'expected Include-served + Urgent-only checkboxes');
  const toggle = checkboxes[1];
  toggle.props.onChange({ target: { checked: true } });
  tree = render();
  assert.match(text(tree), /OLD/);
  assert.doesNotMatch(text(tree), /NEW/);
});

// --- Menu tile picker: 44px stepper touch targets ---
function pickerLoad() {
  const file = path.resolve(__dirname, '..', 'src/app/pos/menu-tile-picker.tsx');
  const mod = {};
  const mocks = { react: React, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, '@/lib/ui-copy': { useUiCopy: () => x => x }, '@/lib/utils': { formatInr: n => 'TSh ' + n }, '@/components/ui/button': { Button: 'Button' } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: mod, require: n => mocks[n] ?? new Proxy({}, { get: (_, k) => k === '__esModule' ? true : String(k) }), Error, Number, JSON, Date, Math, console, Set, Array });
  return mod;
}
test('menu tile picker: qty +/- steppers use >=44px touch targets locally (h-11 w-11)', () => {
  const mod = pickerLoad(), h = new Harness();
  let lines = [{ menuItemId: 'dish-a', qty: 1 }];
  const items = [{ id: 'dish-a', branchId: 'A', name: 'Chicken Biryani', price: '25.00', isActive: true, isSellable: true, category: 'Mains', imageUrl: null }];
  const render = () => h.render(mod.MenuTilePicker, { items, lines, setLines: u => { lines = typeof u === 'function' ? u(lines) : u; }, view: 'tiles', onViewChange: () => {} });
  const tree = render();
  const inc = nodes(tree, n => (n.type === 'button' || n.type === 'Button') && n.props['aria-label']?.startsWith('Increase'))[0];
  const dec = nodes(tree, n => (n.type === 'button' || n.type === 'Button') && n.props['aria-label']?.startsWith('Decrease'))[0];
  assert(inc && dec, 'missing stepper buttons');
  assert.match(inc.props.className, /h-11/); assert.match(inc.props.className, /w-11/);
  assert.match(dec.props.className, /h-11/); assert.match(dec.props.className, /w-11/);
});

// --- Waiter: Clear order button resets lines ---
function waiterLoad() {
  const file = path.resolve(__dirname, '..', 'src/app/waiter/page-content.tsx');
  const mod = {};
  let actor, selected, transport;
  const mocks = {
    react: React, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/lib/current-user': { useCurrentUser: () => actor, hasCurrentModule: () => actor.authenticated, requestJson: (...a) => transport(...a), RequestJsonError },
    '@/lib/current-branch': { useSelectedBranchId: () => selected, useBranches: () => ({ branches: [{ id: 'A', name: 'Branch A', operatingConcept: 'CONVENTIONAL' }] }) },
    '@/lib/ui-copy': { useUiCopy: () => x => x }, '@/lib/utils': { formatInr: n => 'TSh ' + n },
    '@/lib/shift-gate': { useShiftStatus: () => ({ loading: false, error: '', pendingHandover: null }), ShiftHandoverGate: 'ShiftHandoverGate' },
    '@/components/toast': { useToast: () => ({ notify: () => {}, notifyError: () => {}, ToastHost: () => null }) },
    '@/components/pending-work-widget': { PendingWorkWidget: () => null },
    '@/components/pwa-install': { PwaInstall: () => null },
    '@/components/ui/empty-state': { EmptyState: 'EmptyState' },
    '@/lib/order-write-guard': loadTs('src/lib/order-write-guard.tsx'),
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: mod, require: n => mocks[n] ?? new Proxy({}, { get: (_, k) => k === '__esModule' ? true : String(k) }), Error, Number, JSON, Date, Math, URLSearchParams, console, sessionStorage, setTimeout: () => 0, clearTimeout: () => {} });
  return { mod, set(a, s, t) { actor = a; selected = s; transport = t; } };
}
test('waiter: Clear order resets the in-progress cart', async () => {
  const { mod, set } = waiterLoad();
  const actor = { id: 'w1', role: 'WAITER', branchId: 'A', ready: true, authenticated: true, moduleAccess: ['POS_WAITER'] };
  set(actor, 'A', async url => url.includes('menu-items') ? { menuItems: [{ id: 'dish-a', branchId: 'A', name: 'Dish A', isActive: true, isSellable: true, price: '10' }] } : { orders: [] });
  const h = new Harness();
  const render = () => h.render(mod.default);
  render(); await tick(); let tree = render();
  const picker = nodes(tree, n => n.type === 'MenuTilePicker')[0];
  assert(picker, 'missing MenuTilePicker');
  assert(!nodes(tree, n => n.type === 'button' && n.props.children === 'Clear order').length, 'Clear order must stay hidden with an empty cart');
  picker.props.setLines([{ menuItemId: 'dish-a', qty: 2 }]);
  tree = render();
  const clear = button(tree, 'Clear order');
  clear.props.onClick();
  tree = render();
  assert(!nodes(tree, n => n.type === 'button' && n.props.children === 'Clear order').length, 'Clear order hides again once the cart is empty');
  const pickerAfter = nodes(tree, n => n.type === 'MenuTilePicker')[0];
  assert.equal(pickerAfter.props.lines.length, 0);
});

// --- Cash drop: Clear all counts + friendly error text ---
function cashDropLoad() {
  const file = path.resolve(__dirname, '..', 'src/app/cash-drop/page-content.tsx');
  const mod = {};
  let actor, selected, transport, status = { run: { id: 'run-a', label: 'Shift A' }, pendingHandover: null, loading: false, error: '', reload: async () => {} };
  const mocks = {
    react: React, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/lib/current-user': { useCurrentUser: () => actor, hasCurrentModule: () => actor.authenticated, requestJson: (...a) => transport(...a), RequestJsonError },
    '@/lib/current-branch': { useSelectedBranchId: () => selected },
    '@/lib/ui-copy': { useUiCopy: () => x => x }, '@/lib/utils': { formatInr: n => 'TSh ' + n },
    '@/lib/shift-gate': { useShiftStatus: () => status, ShiftHandoverGate: 'ShiftHandoverGate', useShiftWriteGuard: () => ({ ready: true, blocked: false, begin: () => true, finish: () => {} }) },
    '@/components/confirm-dialog': { useConfirm: () => ({ confirm: async () => true, ConfirmHost: () => null }) },
    '@/components/toast': { useToast: () => ({ notify: () => {}, notifyError: () => {}, ToastHost: () => null }) },
    '@/components/pending-work-widget': { PendingWorkWidget: () => null },
    '@/components/app-shell': { AppShell: 'AppShell' },
    '@/components/escalate-to-owner-button': { EscalateToOwnerButton: 'EscalateToOwnerButton', isEscalatableError: msg => /shift close blocked|requires owner reconciliation/i.test(msg || '') },
  };
  const source = fs.readFileSync(file, 'utf8') + '\nexport { ScopedCashDrop };';
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: mod, require: n => mocks[n] ?? new Proxy({}, { get: (_, k) => k === '__esModule' ? true : String(k) }), Error, Number, JSON, Date, Math, console, setTimeout: () => 0, clearTimeout: () => {} });
  return { mod, set(a, s, t) { actor = a; selected = s; transport = t; } };
}
test('cash drop: Clear all counts resets every denomination input to zero', async () => {
  const { mod, set } = cashDropLoad();
  const actor = { id: 'c1', role: 'CASHIER', branchId: 'A', ready: true, authenticated: true, moduleAccess: ['CASH_DROP'] };
  set(actor, 'A', async () => ({}));
  const h = new Harness();
  const render = () => h.render(mod.ScopedCashDrop);
  render(); await tick(); let tree = render();
  const firstInput = nodes(tree, n => n.type === 'Input' && n.props.id === 'note-10000')[0];
  assert(firstInput);
  firstInput.props.onChange({ target: { value: '3' } });
  tree = render();
  assert.equal(nodes(tree, n => n.type === 'Input' && n.props.id === 'note-10000')[0].props.value, 3);
  const clear = button(tree, 'Clear all counts');
  clear.props.onClick();
  tree = render();
  assert.equal(nodes(tree, n => n.type === 'Input' && n.props.id === 'note-10000')[0].props.value, 0);
});

test('cash drop: hard-block error renders plain language with raw text behind Technical details', async () => {
  const { mod, set } = cashDropLoad();
  const actor = { id: 'c1', role: 'CASHIER', branchId: 'A', ready: true, authenticated: true, moduleAccess: ['CASH_DROP'] };
  set(actor, 'A', async () => { throw new Error('Collection evidence missing or inconsistent for order SALE-9; shift close blocked'); });
  const h = new Harness();
  const render = () => h.render(mod.ScopedCashDrop);
  render(); await tick(); let tree = render();
  await button(tree, ' End Shift & Handover ').props.onClick();
  tree = render();
  assert.match(text(tree), /cash records match nahi ho rahe|don't match/i);
  assert.match(text(tree), /shift close blocked/);
});
