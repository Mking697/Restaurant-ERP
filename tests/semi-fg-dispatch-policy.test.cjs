const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const file = 'src/lib/server/semi-fg-dispatch-policy.ts';
test('prepared dispatch requires an exact bounded intent key and one demand line; quantities normalize', () => {
  assert.ok(fs.existsSync(file), 'prepared dispatch normalization policy must exist');
  const { preparedDispatchInput } = require('../' + file);
  const raw = { fromWarehouseId: 'bk', toBranchId: 'branch', sourceBaseKitchenMenuItemId: 'gravy', qtyDispatched: '2', indentLineId: 'line', idempotencyKey: 'intent-1' };
  assert.deepEqual(preparedDispatchInput(raw), { ...raw, qtyDispatched: '2.000' });
  for (const change of [{ idempotencyKey: undefined }, { idempotencyKey: ' x ' }, { idempotencyKey: 'x'.repeat(129) }, { requisitionLineId: 'other' }, { indentLineId: undefined }, { qtyDispatched: '0' }, { qtyDispatched: '1.0001' }, { unknown: true }]) assert.throws(() => preparedDispatchInput({ ...raw, ...change }));
});
