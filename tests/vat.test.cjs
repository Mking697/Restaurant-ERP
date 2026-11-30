const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
const load = () => require('../src/lib/server/vat.ts');

// Owner's 8-point real-use-audit spec, point #4 (Nov 2026): the configured
// menu/recipe price is now VAT-INCLUSIVE (gross) — vatBreakdown EXTRACTS
// the VAT portion already sitting inside that price, it never adds VAT on
// top of it. totalWithTax must always equal the input amount, unchanged.

test('vatBreakdown extracts VAT from an already-inclusive price, never adds it on top', () => {
  const { vatBreakdown } = load();
  const r = vatBreakdown('100.00', '18.00');
  assert.equal(r.ratePercent, '18.00');
  assert.equal(r.totalWithTax, '100.00'); // the customer's price never moves
  assert.equal(r.taxableAmount, '84.75'); // net value backed out of the gross price
  assert.equal(r.vatAmount, '15.25'); // the VAT portion already inside that price
  // taxable + vatAmount must always exactly reconstruct the gross price
  assert.equal((Number(r.taxableAmount) + Number(r.vatAmount)).toFixed(2), '100.00');
});

test('vatBreakdown rejects invalid rate or amount', () => {
  const { vatBreakdown } = load();
  assert.throws(() => vatBreakdown('100.00', '101'), { status: 400 });
  assert.throws(() => vatBreakdown('100.00', '-1'), { status: 400 });
  assert.throws(() => vatBreakdown('abc', '18.00'), { status: 400 });
});

test('vatBreakdown handles a zero-rated/exempt item explicitly', () => {
  const { vatBreakdown } = load();
  const r = vatBreakdown('100.00', '0.00');
  assert.equal(r.vatAmount, '0.00');
  assert.equal(r.taxableAmount, '100.00');
  assert.equal(r.totalWithTax, '100.00');
});

test('vatInvoiceSummary aggregates multiple already-inclusive lines across rates correctly, grand total never shifts from the sum of gross lines', () => {
  const { vatInvoiceSummary } = load();
  const lines = [
    { grossAmountDecimal: '200.00', ratePercent: '18.00' },
    { grossAmountDecimal: '100.00', ratePercent: '18.00' },
    { grossAmountDecimal: '50.00', ratePercent: '0.00' }, // zero-rated item
  ];
  const summary = vatInvoiceSummary(lines);
  const eighteen = summary.rates.find((r) => r.ratePercent === '18.00');
  const zero = summary.rates.find((r) => r.ratePercent === '0.00');
  assert.equal(eighteen.taxableAmount, '254.24'); assert.equal(eighteen.vatAmount, '45.76'); // VAT extracted from 300 gross, not added to it
  assert.equal(zero.taxableAmount, '50.00'); assert.equal(zero.vatAmount, '0.00');
  assert.equal(summary.grandTaxable, '304.24');
  assert.equal(summary.grandTotalTax, '45.76');
  // The grand total the customer actually pays is EXACTLY the sum of the
  // gross line amounts (200 + 100 + 50) — never shifted by the VAT split.
  assert.equal(summary.grandTotal, '350.00');
});
