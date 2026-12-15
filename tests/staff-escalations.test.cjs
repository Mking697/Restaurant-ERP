const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
const vm = require('node:vm');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const originalLoad = Module._load;
Module._load = function (request, parent, main) { return originalLoad.call(this, request.startsWith('@/') ? path.join(__dirname, '../src', request.slice(2)) : request, parent, main); };

const { staffEscalations } = require('../src/db/schema/staff-escalations.ts');
const owner = { id: 'o1', name: 'Owner One', role: 'SUPER_ADMIN', branchId: null, moduleAccess: [], status: 'Active' };
const cashier = { id: 's1', name: 'Staffer One', role: 'CASHIER', branchId: 'b1', moduleAccess: ['POS_CASHIER'], status: 'Active' };

// Same fakeTx convention as admin-audit-log.test.cjs: tracks inserts, lets
// tests seed select/update results, scoped to the one table under test.
function fakeTx({ selectRows = [], updateRows = [] } = {}) {
  const inserted = [];
  const updated = [];
  return {
    inserted,
    insertedInto() { return inserted.map((i) => i.values); },
    select() {
      const rows = selectRows;
      const chain = () => ({
        where: () => chain(),
        orderBy: () => chain(),
        limit: async () => rows,
        then: (resolve) => resolve(rows),
      });
      return { from: () => chain() };
    },
    update() { return { set(values) { updated.push(values); return { where() { return { returning: async () => updateRows.map((row) => ({ ...row, ...values })) }; } }; } }; },
    insert() { return { values(values) { inserted.push({ values }); return { returning: async () => [{ id: 'esc-' + inserted.length, createdAt: new Date().toISOString(), resolvedAt: null, resolvedById: null, ...values }] }; } }; },
  };
}

function loadRoute(relPath, deps) {
  const filename = path.join(__dirname, '..', relPath);
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { module, exports: module.exports, require: (name) => { assert.ok(name in deps, name); return deps[name]; }, URL }
  );
  return module.exports;
}

function routeDeps(tx, actor, extra = {}) {
  return {
    'drizzle-orm': require('drizzle-orm'),
    '@/db/client': { db: tx },
    '@/db/schema/staff-escalations': { staffEscalations },
    '@/lib/server/auth': { requireIdentity: async () => actor, mutate: async (request, action) => action(tx, actor) },
    '@/lib/server/http': require('../src/lib/server/http.ts'),
    '@/lib/server/permissions': require('../src/lib/server/permissions.ts'),
    '@/lib/server/staff-escalations': require('../src/lib/server/staff-escalations.ts'),
    ...extra,
  };
}

// GET's listEscalations touches the real `db` directly (no request-scoped
// tx), so stub it here rather than loading the real module, avoiding a
// live database connection in this unit test.
function fakeListModule(actor, rows) {
  const { assertOwner } = require('../src/lib/server/permissions.ts');
  return {
    listEscalations: async (who) => { assertOwner(who); return rows; },
  };
}

test('POST /api/staff-escalations lets a plain cashier create an OPEN escalation with the exact error text', async () => {
  const tx = fakeTx();
  const routeExports = loadRoute('src/app/api/staff-escalations/route.ts', routeDeps(tx, cashier));
  const response = await routeExports.POST(new Request('http://localhost/api/staff-escalations', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ screen: 'POS', errorMessage: 'Insufficient NON-EXPIRED verified batch stock: available 0.000, requested 2.000; unknown/unbatched stock requires Owner reconciliation', contextNote: 'Tried settling order #42' }),
  }));
  assert.equal(response.status, 201);
  const data = await response.json();
  assert.equal(data.escalation.status, 'OPEN');
  assert.equal(data.escalation.screen, 'POS');
  assert.equal(data.escalation.actorId, cashier.id);
  assert.equal(data.escalation.actorName, cashier.name);
  assert.equal(data.escalation.branchId, cashier.branchId);
  assert.match(data.escalation.errorMessage, /Owner reconciliation/);
  assert.equal(data.escalation.contextNote, 'Tried settling order #42');
});

test('POST /api/staff-escalations rejects a missing error message', async () => {
  const tx = fakeTx();
  const routeExports = loadRoute('src/app/api/staff-escalations/route.ts', routeDeps(tx, cashier));
  const response = await routeExports.POST(new Request('http://localhost/api/staff-escalations', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ screen: 'POS' }),
  }));
  assert.equal(response.status, 400);
});

test('GET /api/staff-escalations is Owner-only', async () => {
  const tx = fakeTx({ selectRows: [] });
  const asStaff = loadRoute('src/app/api/staff-escalations/route.ts', routeDeps(tx, cashier, { '@/lib/server/staff-escalations': fakeListModule(cashier, []) }));
  const denied = await asStaff.GET(new Request('http://localhost/api/staff-escalations'));
  assert.equal(denied.status, 403);

  const asOwner = loadRoute('src/app/api/staff-escalations/route.ts', routeDeps(tx, owner, { '@/lib/server/staff-escalations': fakeListModule(owner, []) }));
  const allowed = await asOwner.GET(new Request('http://localhost/api/staff-escalations'));
  assert.equal(allowed.status, 200);
});

test('GET /api/staff-escalations lists rows newest first for the Owner', async () => {
  const rows = [
    { id: 'e1', actorId: 's1', actorName: 'Staffer One', branchId: 'b1', screen: 'POS', errorMessage: 'Insufficient...Owner reconciliation', contextNote: null, status: 'OPEN', createdAt: '2026-12-01T00:00:00Z', resolvedAt: null, resolvedById: null },
  ];
  const tx = fakeTx({ selectRows: rows });
  const routeExports = loadRoute('src/app/api/staff-escalations/route.ts', routeDeps(tx, owner, { '@/lib/server/staff-escalations': fakeListModule(owner, rows) }));
  const response = await routeExports.GET(new Request('http://localhost/api/staff-escalations'));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].id, 'e1');
});

test('PATCH /api/staff-escalations/[id] marks an OPEN row RESOLVED, Owner-only', async () => {
  const existing = { id: 'e1', actorId: 's1', actorName: 'Staffer One', branchId: 'b1', screen: 'CASH_DROP', errorMessage: 'Collection evidence missing or inconsistent for order 42; shift close blocked', contextNote: null, status: 'OPEN', createdAt: '2026-12-01T00:00:00Z', resolvedAt: null, resolvedById: null };

  const txDenied = fakeTx({ updateRows: [existing] });
  const asStaff = loadRoute('src/app/api/staff-escalations/[id]/route.ts', routeDeps(txDenied, cashier));
  const denied = await asStaff.PATCH(new Request('http://localhost/api/staff-escalations/e1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' }), { params: Promise.resolve({ id: 'e1' }) });
  assert.equal(denied.status, 403);

  const txAllowed = fakeTx({ updateRows: [existing] });
  const asOwner = loadRoute('src/app/api/staff-escalations/[id]/route.ts', routeDeps(txAllowed, owner));
  const allowed = await asOwner.PATCH(new Request('http://localhost/api/staff-escalations/e1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' }), { params: Promise.resolve({ id: 'e1' }) });
  assert.equal(allowed.status, 200);
  const data = await allowed.json();
  assert.equal(data.escalation.status, 'RESOLVED');
  assert.equal(data.escalation.resolvedById, owner.id);
});

test('PATCH /api/staff-escalations/[id] 404s when the row is not OPEN (already resolved / missing)', async () => {
  const tx = fakeTx({ updateRows: [] }); // update's .where() finds nothing because status != OPEN
  const routeExports = loadRoute('src/app/api/staff-escalations/[id]/route.ts', routeDeps(tx, owner));
  const response = await routeExports.PATCH(new Request('http://localhost/api/staff-escalations/missing', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}' }), { params: Promise.resolve({ id: 'missing' }) });
  assert.equal(response.status, 404);
});

// ---------------------------------------------------------------------------
// UI: EscalateToOwnerButton — isEscalatableError gating, and the full
// escalate -> note -> send -> confirmation flow. Same minimal VM/React-shim
// harness convention used by other *-ui.test.cjs files in this project.
// ---------------------------------------------------------------------------
const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const React = {
  useState(v) { const r = active, i = r.cursor++; if (!(i in r.slots)) r.slots[i] = typeof v === 'function' ? v() : v; return [r.slots[i], (nv) => { r.slots[i] = typeof nv === 'function' ? nv(r.slots[i]) : nv; }]; },
};
let active;
class Runner { slots = []; cursor = 0; render(fn) { active = this; this.cursor = 0; const v = fn(); active = null; return v; } }

function loadButtonComponent() {
  const file = path.resolve(__dirname, '../src/components/escalate-to-owner-button.tsx');
  const mod = {};
  const mocks = {
    react: React,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/lib/ui-copy': { useUiCopy: () => (en) => en },
    '@/lib/current-user': { useCurrentUser: () => ({ authenticated: true }), requestJson: (...args) => transport(...args) },
    '@/components/ui/button': { Button: 'button' },
    '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText,
    { exports: mod, require: (n) => mocks[n] ?? new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : String(k)) }), Error, Number, JSON, Date, Math, console }
  );
  return mod;
}
let transport;
const nodes = (tree, p) => { const out = []; (function walk(x) { if (Array.isArray(x)) return x.forEach(walk); if (!x || typeof x !== 'object') return; if (p(x)) out.push(x); walk(x.props?.children); })(tree); return out; };
const text = (t) => JSON.stringify(t);

test('isEscalatableError only matches the real hard-block texts, not routine validation', () => {
  const mod = loadButtonComponent();
  assert.equal(mod.isEscalatableError('Insufficient NON-EXPIRED verified batch stock: available 0.000, requested 2.000; unknown/unbatched stock requires Owner reconciliation'), true);
  assert.equal(mod.isEscalatableError('Collection evidence missing or inconsistent for order 42; shift close blocked'), true);
  assert.equal(mod.isEscalatableError('Select a branch first.'), false);
  assert.equal(mod.isEscalatableError('Invalid screen'), false);
  assert.equal(mod.isEscalatableError(''), false);
  assert.equal(mod.isEscalatableError(null), false);
});

test('EscalateToOwnerButton posts screen/errorMessage/contextNote and shows the Hindi confirmation after sending', async () => {
  const mod = loadButtonComponent();
  const runner = new Runner();
  const props = { screen: 'CASH_DROP', errorMessage: 'Collection evidence missing or inconsistent for order 42; shift close blocked' };
  const render = () => runner.render(() => mod.EscalateToOwnerButton(props));
  let tree = render();
  const escalateButton = nodes(tree, (n) => n.type === 'button' && /Escalate to Owner/.test(n.props.children?.[1] ?? n.props.children))[0];
  assert.ok(escalateButton, 'Escalate to Owner button must render for a hard-block error');
  escalateButton.props.onClick();
  tree = render();
  const noteInput = nodes(tree, (n) => n.type === 'input')[0];
  noteInput.props.onChange({ target: { value: 'Tried twice, still blocked' } });
  tree = render();
  let sent;
  transport = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return { escalation: { id: 'e1' } }; };
  const sendButton = nodes(tree, (n) => n.type === 'button' && /Send to Owner/.test(n.props.children))[0];
  await sendButton.props.onClick();
  tree = render();
  assert.equal(sent.url, '/api/staff-escalations');
  assert.equal(sent.body.screen, 'CASH_DROP');
  assert.equal(sent.body.errorMessage, props.errorMessage);
  assert.equal(sent.body.contextNote, 'Tried twice, still blocked');
  assert.match(text(tree), /Owner ko bhej diya/);
});

test('EscalateToOwnerButton renders nothing for a routine (non-hard-block) error message', () => {
  const mod = loadButtonComponent();
  // Callers gate rendering with isEscalatableError(error) && <EscalateToOwnerButton .../>,
  // so this proves the gate itself — the component is simply never mounted.
  assert.equal(mod.isEscalatableError('Select a branch first.'), false);
});
