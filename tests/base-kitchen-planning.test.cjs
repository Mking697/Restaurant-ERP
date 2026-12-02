const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function load(file) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    module, exports: module.exports, require: name => {
      if (name === './permissions') return { HttpError: class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } } };
      return load(path.resolve(path.dirname(file), name + '.ts'));
    },
  });
  return module.exports;
}
const file = path.resolve('src/lib/server/base-kitchen-planning.ts');
test('Base Kitchen preview excludes expired/unknown raw lots and routes the exact shortage by material source', () => {
  assert.ok(fs.existsSync(file), 'Base Kitchen production shortage planner must exist');
  const { planBaseKitchenProduction } = load(file);
  const result = planBaseKitchenProduction('10', [
    { rawMaterialId: 'chicken', qtyPerUnit: '1.200', name: 'Chicken', unit: 'kg', sourceWarehouseType: 'BASE_KITCHEN' },
    { rawMaterialId: 'oil', qtyPerUnit: '0.100', name: 'Oil', unit: 'ltr', sourceWarehouseType: 'CENTRAL' },
  ], [
    { rawMaterialId: 'chicken', qtyOnHand: '20.000' }, { rawMaterialId: 'oil', qtyOnHand: '0.250' },
  ], [
    { rawMaterialId: 'chicken', qtyRemaining: '5.000', expiryDate: '2026-12-31', expiryStatus: 'DATED' },
    { rawMaterialId: 'chicken', qtyRemaining: '10.000', expiryDate: '2026-11-30', expiryStatus: 'DATED' },
    { rawMaterialId: 'chicken', qtyRemaining: '5.000', expiryDate: null, expiryStatus: 'UNKNOWN' },
    { rawMaterialId: 'oil', qtyRemaining: '0.250', expiryDate: null, expiryStatus: 'NON_EXPIRING' },
  ], '2026-12-02');
  assert.equal(result.canProduce, false);
  assert.equal(result.materials[0].requiredQty, '12.000');
  assert.equal(result.materials[0].usableQty, '5.000');
  assert.equal(result.materials[0].shortageQty, '7.000');
  assert.equal(result.materials[0].recommendation, 'PURCHASE');
  assert.equal(result.materials[1].requiredQty, '1.000');
  assert.equal(result.materials[1].shortageQty, '0.750');
  assert.equal(result.materials[1].recommendation, 'CENTRAL_REQUEST');
});
