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

const { adminAuditLog } = require('../src/db/schema/admin-audit-log.ts');
const { branches } = require('../src/db/schema/platform.ts');
const { users } = require('../src/db/schema/auth.ts');
const owner = { id: 'o1', name: 'Owner One', role: 'SUPER_ADMIN', branchId: null, moduleAccess: [], status: 'Active' };

// Generic fake transaction: tracks every insert per-table (by table object
// identity, same convention used by branch-deletion.test.cjs's own
// executor()) and lets each test seed what select()/update()/delete()
// should resolve to. Enough surface for the three real route/helper call
// sites under test — not a general-purpose DB mock.
function fakeTx({ selectRows = {}, updateRows = {} } = {}) {
  const inserted = [];
  return {
    inserted,
    insertedInto(table) { return inserted.filter(i => i.table === table).map(i => i.values); },
    select() { return { from(table) { return { where() { const rows = selectRows[tableName(table)] ?? []; const p = Promise.resolve(rows); p.limit = async () => rows; return p; } }; } }; },
    update(table) { return { set(values) { return { where() { return { returning: async () => (updateRows[tableName(table)] ?? []).map(row => ({ ...row, ...values })) }; } }; } }; },
    delete(table) { return { where() { return { returning: async () => updateRows[tableName(table)] ?? [] }; } }; },
    insert(table) { return { values(values) { inserted.push({ table, values }); return { returning: async () => [{ id: 'audit-' + inserted.length, ...values }] }; } }; },
  };
}
function tableName(table) { return [adminAuditLog, branches, users].find(t => t === table) === adminAuditLog ? 'adminAuditLog' : table === branches ? 'branches' : 'users'; }

function loadRoute(relPath, deps) {
  const filename = path.join(__dirname, '..', relPath);
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { module, exports: module.exports, require: name => { assert.ok(name in deps, name); return deps[name]; }, URL }
  );
  return module.exports;
}

test('PATCH /api/branches/[id] writes exactly one adminAuditLog row with the right action/entityId and a before/after diff', async () => {
  const existingBranch = { id: 'b1', code: 'B1', name: 'Branch One', address: '', lat: '1', lng: '2', geofenceRadiusM: 50, vatRatePercent: null, operatingConcept: 'FAST_FOOD', brandName: null, brandLogo: null };
  const tx = fakeTx({ selectRows: { branches: [existingBranch] }, updateRows: { branches: [{ ...existingBranch, name: 'Branch One Renamed' }] } });
  const routeExports = loadRoute('src/app/api/branches/[id]/route.ts', {
    'drizzle-orm': require('drizzle-orm'),
    '@/db/client': { db: tx },
    '@/db/schema/platform': { branches },
    '@/lib/server/auth': { requireIdentity: async () => owner, mutate: async (request, action) => action(tx, owner) },
    '@/lib/server/branches': { branchInput: (input) => ({ ...existingBranch, ...input, id: undefined }), branchLogoInput: async () => undefined },
    '@/lib/server/branch-deletion': { checkBranchDeletion: async () => ({ canDelete: true }) },
    '@/lib/server/http': require('../src/lib/server/http.ts'),
    '@/lib/server/permissions': require('../src/lib/server/permissions.ts'),
    '@/lib/server/branches-branding': require('../src/lib/server/branches-branding.ts'),
    '@/lib/server/admin-audit-log': require('../src/lib/server/admin-audit-log.ts'),
  });
  const response = await routeExports.PATCH(new Request('http://localhost/api/branches/b1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Branch One Renamed' }) }), { params: Promise.resolve({ id: 'b1' }) });
  assert.equal(response.status, 200);
  const rows = tx.insertedInto(adminAuditLog);
  assert.equal(rows.length, 1, 'exactly one adminAuditLog row for a branch update');
  const row = rows[0];
  assert.equal(row.action, 'branch.updated');
  assert.equal(row.entityId, 'b1');
  assert.equal(row.entityType, 'branch');
  assert.equal(row.branchId, 'b1');
  assert.equal(row.actorId, owner.id);
  assert.equal(row.beforeJson.name, 'Branch One');
  assert.equal(row.afterJson.name, 'Branch One Renamed');
});

test("PATCH /api/users/[id] changing role writes exactly one adminAuditLog row with before/after role diff, never passwordHash", async () => {
  const existingUser = { id: 'u1', name: 'Staffer', email: 'staffer@example.com', phoneE164: null, role: 'CASHIER', branchId: 'b1', passwordHash: 'SECRET_HASH', status: 'Active', moduleAccess: ['POS_CASHIER'], reportingManagerId: '', tokenVersion: '0' };
  const updatedUser = { ...existingUser, role: 'BRANCH_MANAGER', moduleAccess: ['POS_CASHIER', 'BRANCH_ADMIN'] };
  const tx = fakeTx({ selectRows: { users: [existingUser] }, updateRows: { users: [updatedUser] } });
  const routeExports = loadRoute('src/app/api/users/[id]/route.ts', {
    'drizzle-orm': require('drizzle-orm'),
    '@/db/client': { db: tx },
    '@/db/schema/auth': { users, sessions: { userId: 'sessions.user_id' } },
    '@/lib/server/auth': { requireIdentity: async () => owner, mutate: async (request, action) => action(tx, owner) },
    '@/lib/server/http': require('../src/lib/server/http.ts'),
    '@/lib/server/permissions': require('../src/lib/server/permissions.ts'),
    '@/lib/server/users': { userInput: async (tx2, actor, input, existing) => ({ ...existing, role: input.role ?? existing.role, moduleAccess: input.moduleAccess ?? existing.moduleAccess }) },
    '@/lib/server/admin-audit-log': require('../src/lib/server/admin-audit-log.ts'),
  });
  const response = await routeExports.PATCH(new Request('http://localhost/api/users/u1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'BRANCH_MANAGER', moduleAccess: ['POS_CASHIER', 'BRANCH_ADMIN'] }) }), { params: Promise.resolve({ id: 'u1' }) });
  assert.equal(response.status, 200);
  const rows = tx.insertedInto(adminAuditLog);
  assert.equal(rows.length, 1, 'exactly one adminAuditLog row for a user role change');
  const row = rows[0];
  assert.equal(row.action, 'user.updated');
  assert.equal(row.entityId, 'u1');
  assert.equal(row.entityType, 'user');
  assert.equal(row.beforeJson.role, 'CASHIER');
  assert.equal(row.afterJson.role, 'BRANCH_MANAGER');
  assert.deepEqual(row.afterJson.moduleAccess, ['POS_CASHIER', 'BRANCH_ADMIN']);
  assert.equal(row.beforeJson.passwordHash, undefined, 'passwordHash must never be logged');
  assert.equal(row.afterJson.passwordHash, undefined, 'passwordHash must never be logged');
});

test('performSelectiveReset writes exactly one adminAuditLog row (factory_reset.selective) alongside its system_resets row', async () => {
  const { performSelectiveReset, SELECTIVE_CONFIRMATION_PHRASE } = require('../src/lib/server/factory-reset.ts');
  const { PgDialect } = require('drizzle-orm/pg-core');
  const dialect = new PgDialect();
  const inserted = [];
  const tx = {
    execute: async (query) => {
      const sqlText = dialect.sqlToQuery(query).sql;
      if (sqlText.includes('pg_tables')) return { rows: [{ tablename: 'customers' }] };
      if (sqlText.includes('pg_constraint')) return { rows: [] };
      return { rows: [] }; // truncate statement
    },
    insert(table) { return { values(values) { inserted.push({ table, values }); return { returning: async () => [{ id: 'reset-' + inserted.length, ...values }] }; } }; },
  };
  const result = await performSelectiveReset(tx, owner, { confirmationPhrase: SELECTIVE_CONFIRMATION_PHRASE, reason: 'Regression test selective reset', tables: ['customers'] }, '/tmp/backup.sql');
  assert.equal(result.tablesReset, 1);
  const auditRows = inserted.filter(i => i.table === adminAuditLog).map(i => i.values);
  assert.equal(auditRows.length, 1, 'exactly one adminAuditLog row for a selective factory reset');
  assert.equal(auditRows[0].action, 'factory_reset.selective');
  assert.equal(auditRows[0].entityType, 'system_reset');
  assert.equal(auditRows[0].afterJson.tableNames.includes('customers'), true);
  const resetRows = inserted.filter(i => i.table !== adminAuditLog).map(i => i.values);
  assert.equal(resetRows.length, 1, 'exactly one system_resets row too');
  assert.equal(resetRows[0].scope, 'SELECTIVE');
});
