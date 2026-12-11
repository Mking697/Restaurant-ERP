const fs=require('node:fs'),ts=require('typescript');require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const test=require('node:test'),assert=require('node:assert/strict');

// vendor-invoices.ts / central-purchase.ts both pull in modules that use
// the "@/" tsconfig path alias — resolve it the same way
// tests/central-purchase-gap-fixes.test.cjs already does.
const Module = require('node:module'), path = require('node:path');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.startsWith('@/')) return originalLoad.call(this, path.join(__dirname, '../src', request.slice(2)), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};

// Dec 2026 — regression tests for the cross-pipeline duplicate-invoice-
// number guard (Owner-requested trust/accountability fix: "same vendor
// invoice number recorded twice against two DIFFERENT POs goes
// undetected"). A minimal fake Executor returns queued select results in
// exact call order (no live Postgres needed — mirrors
// tests/central-purchase-gap-fixes.test.cjs's own fakeTx convention).
// Every select in both production functions is a plain .from().where()
// (optionally .limit()) chain, with NO innerJoin, so this simple queue
// faithfully reproduces call order without needing a real query engine.

function queued(result) {
  const p = Promise.resolve(result);
  p.limit = async () => result;
  return p;
}
function makeTx(selectQueue, { inserts = [] } = {}) {
  let i = 0;
  return {
    select: () => ({ from: () => ({ where: () => queued(selectQueue[i++]) }) }),
    insert: (table) => ({ values: (v) => { inserts.push({ table, v }); return { returning: async () => (Array.isArray(v) ? v : [v]) }; } }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  };
}

const owner = { id: 'owner1', name: 'Owner', email: '', phoneE164: '', role: 'SUPER_ADMIN', branchId: null, moduleAccess: ['PURCHASE_ORDER'], status: 'Active' };
const centralMgr = { id: 'cm1', name: 'Central Mgr', email: '', phoneE164: '', role: 'CENTRAL_STORE_MGR', branchId: null, moduleAccess: ['PURCHASE_ORDER'], status: 'Active' };
const branchMgr = { id: 'bm1', name: 'Branch Mgr', email: '', phoneE164: '', role: 'BRANCH_MANAGER', branchId: 'b1', moduleAccess: ['PURCHASE_ORDER'], status: 'Active' };

function loadVendorInvoices() { return require('../src/lib/server/vendor-invoices.ts'); }
function loadCentralPurchase() { return require('../src/lib/server/central-purchase.ts'); }

// --- Branch pipeline: assertVendorInvoiceNumberNotDuplicated ---------------

test('assertVendorInvoiceNumberNotDuplicated: rejects same invoiceNumber + same vendor against a DIFFERENT PO, with the exact message', async () => {
  const { assertVendorInvoiceNumberNotDuplicated } = loadVendorInvoices();
  const uploadedAt = new Date('2026-12-01T10:00:00Z');
  // 1st select: branch vendorInvoices hit; 2nd select: that PO's poNumber.
  const tx = makeTx([
    [{ poId: 'po-old', uploadedAt }],
    [{ poNumber: 'PO-0001' }],
  ]);
  await assert.rejects(
    () => assertVendorInvoiceNumberNotDuplicated(tx, 'vendor-1', 'INV-100'),
    (e) => e.status === 409 && e.message === 'Invoice INV-100 was already recorded for this vendor against a different PO (PO-0001) on 2026-12-01 — check it is not a duplicate before continuing.'
  );
});

test('assertVendorInvoiceNumberNotDuplicated: finds a cross-pipeline match in the Central Warehouse invoices table when the branch table has none', async () => {
  const { assertVendorInvoiceNumberNotDuplicated } = loadVendorInvoices();
  const uploadedAt = new Date('2026-11-15T00:00:00Z');
  const tx = makeTx([
    [], // no branch hit
    [{ poId: 'cpo-old', uploadedAt }], // central hit
    [{ poNumber: 'CPO-0007' }],
  ]);
  await assert.rejects(
    () => assertVendorInvoiceNumberNotDuplicated(tx, 'vendor-1', 'INV-200'),
    (e) => e.status === 409 && e.message.includes('CPO-0007') && e.message.includes('2026-11-15')
  );
});

test('assertVendorInvoiceNumberNotDuplicated: allows the SAME invoiceNumber for a DIFFERENT vendor (no false positive)', async () => {
  const { assertVendorInvoiceNumberNotDuplicated } = loadVendorInvoices();
  const tx = makeTx([[], []]); // no branch hit, no central hit
  await assert.doesNotReject(() => assertVendorInvoiceNumberNotDuplicated(tx, 'vendor-2', 'INV-100'));
});

// --- Central pipeline: assertCentralVendorInvoiceNumberNotDuplicated ------

test('assertCentralVendorInvoiceNumberNotDuplicated: rejects same invoiceNumber + same vendor against a DIFFERENT PO, with the exact message', async () => {
  const { assertCentralVendorInvoiceNumberNotDuplicated } = loadCentralPurchase();
  const uploadedAt = new Date('2026-12-05T00:00:00Z');
  const tx = makeTx([
    [{ poId: 'cpo-old', uploadedAt }],
    [{ poNumber: 'CPO-0002' }],
  ]);
  await assert.rejects(
    () => assertCentralVendorInvoiceNumberNotDuplicated(tx, 'vendor-1', 'INV-300'),
    (e) => e.status === 409 && e.message === 'Invoice INV-300 was already recorded for this vendor against a different PO (CPO-0002) on 2026-12-05 — check it is not a duplicate before continuing.'
  );
});

test('assertCentralVendorInvoiceNumberNotDuplicated: finds a cross-pipeline match in the branch invoices table when the Central table has none', async () => {
  const { assertCentralVendorInvoiceNumberNotDuplicated } = loadCentralPurchase();
  const uploadedAt = new Date('2026-10-20T00:00:00Z');
  const tx = makeTx([
    [], // no central hit
    [{ poId: 'po-old', uploadedAt }], // branch hit
    [{ poNumber: 'PO-0009' }],
  ]);
  await assert.rejects(
    () => assertCentralVendorInvoiceNumberNotDuplicated(tx, 'vendor-1', 'INV-400'),
    (e) => e.status === 409 && e.message.includes('PO-0009')
  );
});

test('assertCentralVendorInvoiceNumberNotDuplicated: allows the SAME invoiceNumber for a DIFFERENT vendor (no false positive)', async () => {
  const { assertCentralVendorInvoiceNumberNotDuplicated } = loadCentralPurchase();
  const tx = makeTx([[], []]);
  await assert.doesNotReject(() => assertCentralVendorInvoiceNumberNotDuplicated(tx, 'vendor-2', 'INV-300'));
});

// --- The original same-PO-twice guard still works (loadPoAndGrnsForInvoice,
// branch; the equivalent inline check in createCentralVendorInvoice) -------

test('createVendorInvoice: still rejects a second invoice against the SAME PO (pre-existing guard, unchanged)', async () => {
  const { createVendorInvoice } = loadVendorInvoices();
  const tx = makeTx([
    [{ id: 'po1', branchId: 'b1', vendorId: 'vendor-1', status: 'RECEIVED' }], // po
    [{ id: 'grn1', status: 'PASS' }], // poGrns
    [{ id: 'inv-existing' }], // existing invoice for this PO -> throws before reaching the new check
  ]);
  await assert.rejects(
    () => createVendorInvoice(tx, owner, 'po1', { invoiceNumber: 'INV-1', amount: '100' }, { blobPathname: 'x', contentType: 'application/pdf', photoUrl: '' }),
    (e) => e.status === 409 && e.message === 'An invoice is already recorded for this purchase order'
  );
});

test('createCentralVendorInvoice: still rejects a second invoice against the SAME PO (pre-existing guard, unchanged)', async () => {
  const { createCentralVendorInvoice } = loadCentralPurchase();
  const tx = makeTx([
    [{ id: 'cpo1', warehouseId: 'wh1', vendorId: 'vendor-1', status: 'RECEIVED' }], // po
    [{ id: 'wh1', type: 'CENTRAL' }], // warehouse
    [{ id: 'grn1', qualityResult: 'PASS' }], // grn
    [{ id: 'inv-existing' }], // existing invoice for this PO -> throws before reaching the new check
  ]);
  await assert.rejects(
    () => createCentralVendorInvoice(tx, centralMgr, 'cpo1', { invoiceNumber: 'INV-1', amount: '100' }, { blobPathname: 'x', contentType: 'application/pdf' }),
    (e) => e.status === 409 && e.message === 'An invoice is already recorded for this purchase order'
  );
});
