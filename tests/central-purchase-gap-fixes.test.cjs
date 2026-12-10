const fs=require('node:fs'),ts=require('typescript');require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const test=require('node:test'),assert=require('node:assert/strict');

// central-purchase.ts pulls in accounts-ledger.ts, which uses the "@/"
// tsconfig path alias (@/db/schema/accounts etc.) — plain `require` has no
// idea about that mapping, so resolve it here the same way
// tests/tasks.test.cjs already does for its own route-testing section.
const Module = require('node:module'), path = require('node:path');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.startsWith('@/')) return originalLoad.call(this, path.join(__dirname, '../src', request.slice(2)), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};

// Dec 2026 — regression tests for the 6 Purchasing/Vendor-Master gap fixes
// (cancel Indent/PO, over-qty soft-block, PENDING_OWNER_APPROVAL signal,
// mixed-destination banner, honest vendor-claim acknowledgement, THREE_WAY_LOCKED
// recovery via invoice resubmit). Pure-logic pieces are tested directly;
// the DB-touching server functions use a minimal fake Executor that
// returns queued select results in exact call order (no live Postgres
// needed — mirrors tests/tasks.test.cjs's own fakeTx convention).

function queued(result) {
  const p = Promise.resolve(result);
  p.limit = async () => result;
  return p;
}

function makeTx(selectQueue, { updates = [] } = {}) {
  let i = 0;
  return {
    select: () => ({ from: () => ({ where: () => queued(selectQueue[i++]) }) }),
    update: (table) => ({ set: (patch) => ({ where: async () => { updates.push({ table, patch }); } }) }),
  };
}

const owner = { id: 'owner1', name: 'Owner', email: '', phoneE164: '', role: 'SUPER_ADMIN', branchId: null, moduleAccess: [], status: 'Active' };
const centralMgr = { id: 'cm1', name: 'Central Mgr', email: '', phoneE164: '', role: 'CENTRAL_STORE_MGR', branchId: null, moduleAccess: ['PURCHASE_ORDER', 'ACCOUNTS_EXPENSES'], status: 'Active' };
const branchMgr = { id: 'bm1', name: 'Branch Mgr', email: '', phoneE164: '', role: 'BRANCH_MANAGER', branchId: 'b1', moduleAccess: ['PURCHASE_ORDER'], status: 'Active' };

function load() { return require('../src/lib/server/central-purchase.ts'); }

// --- Fix 1: cancel Indent --------------------------------------------------
test('cancelCentralPurchaseRequest: allows PENDING_APPROVAL/APPROVED, rejects CONSUMED/REJECTED/CANCELLED, never deletes the row', async () => {
  const { cancelCentralPurchaseRequest } = load();
  const warehouse = { id: 'wh1', type: 'CENTRAL' };
  for (const status of ['PENDING_APPROVAL', 'APPROVED']) {
    const updates = [];
    const tx = makeTx([
      [{ id: 'r1', warehouseId: 'wh1', status }],
      [warehouse],
      [{ id: 'r1', status: 'CANCELLED' }],
    ], { updates });
    const row = await cancelCentralPurchaseRequest(tx, centralMgr, 'r1');
    assert.equal(row.status, 'CANCELLED');
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].patch, { status: 'CANCELLED' });
  }
  for (const status of ['CONSUMED', 'REJECTED', 'CANCELLED']) {
    const tx = makeTx([[{ id: 'r1', warehouseId: 'wh1', status }], [warehouse]]);
    await assert.rejects(() => cancelCentralPurchaseRequest(tx, centralMgr, 'r1'), (e) => e.status === 409);
  }
  const notFoundTx = makeTx([[]]);
  await assert.rejects(() => cancelCentralPurchaseRequest(notFoundTx, centralMgr, 'missing'), (e) => e.status === 404);
});

test('cancelCentralPurchaseRequest: a Branch Manager cannot cancel a Central warehouse Indent', async () => {
  const { cancelCentralPurchaseRequest } = load();
  const tx = makeTx([[{ id: 'r1', warehouseId: 'wh1', status: 'APPROVED' }], [{ id: 'wh1', type: 'CENTRAL' }]]);
  await assert.rejects(() => cancelCentralPurchaseRequest(tx, branchMgr, 'r1'), (e) => e.status === 403);
});

// --- Fix 1: cancel PO -------------------------------------------------------
test('cancelCentralPurchaseOrder: allowed before any bill/GRN, blocked once billed or received, blocked if already cancelled', async () => {
  const { cancelCentralPurchaseOrder } = load();
  const warehouse = { id: 'wh1', type: 'CENTRAL' };
  const okTx = makeTx([
    [{ id: 'po1', warehouseId: 'wh1', status: 'CREATED', billUploadedAt: null, materialReceivedAt: null }],
    [warehouse],
    [{ id: 'po1', status: 'CANCELLED' }],
  ]);
  const row = await cancelCentralPurchaseOrder(okTx, centralMgr, 'po1');
  assert.equal(row.status, 'CANCELLED');

  const billedTx = makeTx([[{ id: 'po1', warehouseId: 'wh1', status: 'CREATED', billUploadedAt: new Date(), materialReceivedAt: null }], [warehouse]]);
  await assert.rejects(() => cancelCentralPurchaseOrder(billedTx, centralMgr, 'po1'), (e) => e.status === 409);

  const receivedTx = makeTx([[{ id: 'po1', warehouseId: 'wh1', status: 'RECEIVED', billUploadedAt: new Date(), materialReceivedAt: new Date() }], [warehouse]]);
  await assert.rejects(() => cancelCentralPurchaseOrder(receivedTx, centralMgr, 'po1'), (e) => e.status === 409);

  const alreadyCancelledTx = makeTx([[{ id: 'po1', warehouseId: 'wh1', status: 'CANCELLED', billUploadedAt: null, materialReceivedAt: null }], [warehouse]]);
  await assert.rejects(() => cancelCentralPurchaseOrder(alreadyCancelledTx, centralMgr, 'po1'), (e) => e.status === 409);
});

// --- Fix 5: honest vendor-claim acknowledgement -----------------------------
test('acknowledgeCentralVendorClaim: Owner-only, rejects already-acknowledged, records resolutionType/note verbatim', async () => {
  const { acknowledgeCentralVendorClaim } = load();
  const updates = [];
  const tx = makeTx([
    [{ id: 'c1', resolvedAt: null }],
    [{ id: 'c1', resolvedAt: new Date(), resolutionType: 'WRITTEN_OFF', resolutionNote: 'vendor denied' }],
  ], { updates });
  const row = await acknowledgeCentralVendorClaim(tx, owner, 'c1', 'WRITTEN_OFF', 'vendor denied');
  assert.equal(row.resolutionType, 'WRITTEN_OFF');
  assert.equal(updates[0].patch.resolutionType, 'WRITTEN_OFF');
  assert.equal(updates[0].patch.resolutionNote, 'vendor denied');

  await assert.rejects(() => acknowledgeCentralVendorClaim(tx, centralMgr, 'c1', 'WRITTEN_OFF', ''), (e) => e.status === 403);

  const alreadyTx = makeTx([[{ id: 'c1', resolvedAt: new Date() }]]);
  await assert.rejects(() => acknowledgeCentralVendorClaim(alreadyTx, owner, 'c1', 'WRITTEN_OFF', ''), (e) => e.status === 409);
});

// --- Fix 6: THREE_WAY_LOCKED recovery via invoice resubmit ------------------
test('resubmitCentralVendorInvoice: only usable while actually THREE_WAY_LOCKED', async () => {
  const { resubmitCentralVendorInvoice } = load();
  const warehouse = { id: 'wh1', type: 'CENTRAL' };
  const notLockedTx = makeTx([
    [{ id: 'po1', warehouseId: 'wh1' }],
    [warehouse],
    [{ id: 'inv1', poId: 'po1' }],
    [{ id: 'm1', poId: 'po1', paymentStatus: 'PENDING' }],
  ]);
  await assert.rejects(() => resubmitCentralVendorInvoice(notLockedTx, centralMgr, 'po1', { invoiceNumber: 'INV-1', amount: '100' }), (e) => e.status === 409);
});

// Dec 2026 real example this unblocks: PO line rate left as 0 (bad test
// data) -> GRN-accepted value computed to 0, but a real nonzero invoice
// amount was recorded -> locked. Re-recording the invoice amount to match
// the real GRN-accepted value (0) unlocks it; the PO's own locked rate is
// never touched by this path.
test('resubmitCentralVendorInvoice: re-recording the invoice to match the real GRN-accepted value (the rate=0 worked example) unlocks the match', async () => {
  const { resubmitCentralVendorInvoice } = load();
  const warehouse = { id: 'wh1', type: 'CENTRAL' };
  const updates = [];
  const tx = makeTx([
    [{ id: 'po1', warehouseId: 'wh1' }],
    [warehouse],
    [{ id: 'inv1', poId: 'po1' }],
    [{ id: 'm1', poId: 'po1', paymentStatus: 'THREE_WAY_LOCKED' }],
    [{ id: 'grn1', poId: 'po1' }],
    [{ qty: '10.000', rate: '0.00' }], // poLines — the bad test-data rate
    [{ qtyReceived: '10.000', qtyFailed: '0.000', rateOrdered: '0.00' }], // grnLines
    [{ id: 'inv1' }],
    [{ id: 'm1', matched: true, paymentStatus: 'PENDING' }],
  ], { updates });
  const result = await resubmitCentralVendorInvoice(tx, centralMgr, 'po1', { invoiceNumber: 'INV-2', amount: '0.50' });
  assert.equal(result.match.matched, true);
  assert.equal(result.match.paymentStatus, 'PENDING');
  const matchUpdate = updates.find((u) => u.patch.paymentStatus !== undefined);
  assert.equal(matchUpdate.patch.matched, true);
  assert.equal(matchUpdate.patch.paymentStatus, 'PENDING');
  assert.equal(matchUpdate.patch.lockedAt, null);
});

test('resubmitCentralVendorInvoice: a still-mismatched re-submission stays THREE_WAY_LOCKED, not silently accepted', async () => {
  const { resubmitCentralVendorInvoice } = load();
  const warehouse = { id: 'wh1', type: 'CENTRAL' };
  const updates = [];
  const tx = makeTx([
    [{ id: 'po1', warehouseId: 'wh1' }],
    [warehouse],
    [{ id: 'inv1', poId: 'po1' }],
    [{ id: 'm1', poId: 'po1', paymentStatus: 'THREE_WAY_LOCKED' }],
    [{ id: 'grn1', poId: 'po1' }],
    [{ qty: '10.000', rate: '100.00' }],
    [{ qtyReceived: '10.000', qtyFailed: '0.000', rateOrdered: '100.00' }],
    [{ id: 'inv1' }],
    [{ id: 'm1', matched: false, paymentStatus: 'THREE_WAY_LOCKED' }],
  ], { updates });
  const result = await resubmitCentralVendorInvoice(tx, centralMgr, 'po1', { invoiceNumber: 'INV-3', amount: '1.00' });
  assert.equal(result.match.matched, false);
  assert.equal(result.match.paymentStatus, 'THREE_WAY_LOCKED');
});
