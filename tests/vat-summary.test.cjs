const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const load = () => require('../src/lib/server/vat-summary.ts');

test('vatSummary groups same productCode+rate across multiple lines and sums qty/taxable/tax', () => {
  const { vatSummary } = load();
  const result = vatSummary([
    { productCode: 'DISH-01', ratePercent: '18.00', qty: 2, lineTotalDecimal: '200.00' },
    { productCode: 'DISH-01', ratePercent: '18.00', qty: 1, lineTotalDecimal: '100.00' },
  ]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].productCode, 'DISH-01');
  assert.equal(result.rows[0].totalQty, 3);
  assert.equal(result.rows[0].taxableValue, '254.24'); // VAT extracted from the 300.00 gross, not added to it
  assert.equal(result.rows[0].vatAmount, '45.76');
  assert.equal(result.rows[0].totalValue, '300.00'); // == the sum of gross lines, unchanged
});

test('vatSummary separates different product codes and different rates into distinct rows', () => {
  const { vatSummary } = load();
  const result = vatSummary([
    { productCode: 'DISH-01', ratePercent: '18.00', qty: 1, lineTotalDecimal: '100.00' },
    { productCode: 'DISH-01', ratePercent: '0.00', qty: 1, lineTotalDecimal: '100.00' },
    { productCode: 'DISH-02', ratePercent: '18.00', qty: 1, lineTotalDecimal: '100.00' },
  ]);
  assert.equal(result.rows.length, 3);
});

test('vatSummary grand totals sum across all rows correctly, never shifted above the gross sales total', () => {
  const { vatSummary } = load();
  const result = vatSummary([
    { productCode: 'DISH-01', ratePercent: '18.00', qty: 1, lineTotalDecimal: '100.00' },
    { productCode: 'DISH-02', ratePercent: '18.00', qty: 1, lineTotalDecimal: '200.00' },
  ]);
  assert.equal(result.grandTaxableValue, '254.24');
  assert.equal(result.grandTotalTax, '45.76'); // 15.25 (from 100 gross) + 30.51 (from 200 gross)
  assert.equal(result.grandTotalValue, '300.00'); // == 100 + 200, the actual gross sales total
});

test('vatSummary treats missing product code as UNSPECIFIED, not dropped', () => {
  const { vatSummary } = load();
  const result = vatSummary([{ productCode: '', ratePercent: '18.00', qty: 1, lineTotalDecimal: '100.00' }]);
  assert.equal(result.rows[0].productCode, 'UNSPECIFIED');
});

test('vatSummary empty input returns zero grand totals, no rows', () => {
  const { vatSummary } = load();
  const result = vatSummary([]);
  assert.deepEqual(result.rows, []);
  assert.equal(result.grandTaxableValue, '0.00');
  assert.equal(result.grandTotalTax, '0.00');
});
