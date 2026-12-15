const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const Module = require('node:module'), original = Module._load;
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, f);
Module._load = function(r, p, main) { return original.call(this, r.startsWith('@/') ? path.join(__dirname, '../src', r.slice(2)) : r, p, main); };
const purchase = require('../src/lib/server/purchase.ts');
const permissions = require('../src/lib/server/permissions.ts');
const tables = {};
for (const name of ['centralPurchaseRequests','centralPurchaseOrders','centralPurchaseOrderLines','centralGrns','centralGrnLines','centralVendorInvoices','centralThreeWayMatch','centralVendorClaims','vendorInvoices','purchaseOrders']) tables[name] = new Proxy({ _table: name }, { get: (t,k) => k in t ? t[k] : { key: k } });
const op = { eq: (c,v) => r => r[c.key] === v, and: (...p) => r => p.every(f => f(r)), inArray: (c,v) => r => v.includes(r[c.key]) };
const actor = { id: 'owner', role: 'SUPER_ADMIN', moduleAccess: [] };
function harness() {
 const rows = Object.fromEntries(Object.keys(tables).map(k => [k, []])), stock = {}, journals = [], batchCalls = [];
 const tx = {
  select: projection => ({ from: table => {
   let filter = () => true;
   const q = { where(p) { filter = p || (() => true); return q; }, limit() { return q; }, then(resolve,reject) { return Promise.resolve(rows[table._table].filter(filter).map(r => projection ? Object.fromEntries(Object.entries(projection).map(([k,c]) => [k,r[c.key]])) : {...r})).then(resolve,reject); } }; return q;
  }}),
  insert: table => ({ values: async values => { for (const row of Array.isArray(values) ? values : [values]) { if (rows[table._table].some(r => r.id === row.id)) throw Error('duplicate id'); rows[table._table].push({qtyFailed:'0', qualityResult:'PENDING', ...row}); } } }),
  update: table => ({ set: patch => ({ where: async predicate => { for (const r of rows[table._table].filter(predicate)) Object.assign(r,patch); } }) }),
 };
 const exports = {};
 const code = ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/lib/server/central-purchase.ts'),'utf8'), { compilerOptions: {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022} }).outputText;
 vm.runInNewContext(code, {exports, require: r => {
  if (r.includes('db/schema')) return tables;
  if (r === 'drizzle-orm') return op;
  if (r === './warehouse-stock') return { assertCentralWarehouse: async (_tx,id) => ({id,type:'CENTRAL'}), creditWarehouseStock: async (_tx,wh,mat,qty) => { const key=wh+':'+mat; stock[key]=(stock[key]||0)+Number(qty); } };
  if (r === './stock-batches') return { creditLocatedBatch: async (_tx,_loc,rawMaterialId,qty,batchInput) => { batchCalls.push({rawMaterialId,qty,batchInput}); } };
  if (r === './accounts-ledger') return { postCentralGrnAcceptedJournal: async (_tx,_actor,source,value) => journals.push({source,value}), postCentralVendorPaymentJournal:async()=>{} };
  if (r === './vendor-approval') return {assertCentralVendorEligible:async()=>{}};
  if (r === './purchase') return purchase;
  if (r === './permissions') return permissions;
  return require(r.startsWith('./') ? path.join(__dirname,'../src/lib/server',r+'.ts') : r);
 }, console, Map, Set, Date });
 rows.centralPurchaseOrders.push({id:'po',warehouseId:'wh',vendorId:'vendor',status:'CREATED',materialReceivedAt:null});
 rows.centralPurchaseOrderLines.push({id:'line',poId:'po',rawMaterialId:'rice',warehouseId:'wh',qty:'100',rate:'10'});
 return {rows,stock,journals,batchCalls,tx,service:exports};
}
const receive = (qty,batch='B1',expiry={}) => new Map([['rice',{qtyReceived:qty,batchNo:batch,note:'',expiryDate:null,nonExpiring:false,...expiry}]]);

test('quantity-only Indent edit does not reintroduce value approval, vendor or rates',async()=>{
 const h=harness(); h.rows.centralPurchaseRequests.push({id:'req',warehouseId:'wh',status:'APPROVED',vendorId:null});
 await h.service.updateCentralPurchaseRequest(h.tx,actor,'req',[{rawMaterialId:'rice',qty:'200',rate:'999',warehouseId:'wh'}],'1');
 const r=h.rows.centralPurchaseRequests[0]; assert.equal(r.status,'APPROVED'); assert.equal(r.valueTsh,'0'); assert.equal(r.linesJson[0].rate,'0'); assert.equal(r.vendorId,null);
 r.status='CONSUMED'; await assert.rejects(()=>h.service.updateCentralPurchaseRequest(h.tx,actor,'req',[{rawMaterialId:'rice',qty:'1',rate:'0'}]),e=>e.status===409);
});

test('two deliveries retain history, credit accepted stock once, and invoice aggregates every GRN',async()=>{
 const h=harness(),s=h.service;
 const first=await s.receiveCentralPo(h.tx,actor,'po',receive('60'),'receipt1');
 assert.equal(h.rows.centralPurchaseOrders[0].status,'PARTIALLY_RECEIVED');
 await s.recordCentralGrnQuality(h.tx,actor,first.grn.id,'PARTIAL','five damaged',[{lineId:first.lines[0].id,qtyFailed:'5'}]);
 assert.equal(h.stock['wh:rice'],55); assert.equal(h.rows.centralVendorClaims[0].valueTsh,'50.00');
 const replay=await s.receiveCentralPo(h.tx,actor,'po',receive('60'),'receipt1');
 assert.equal(replay.grn.id,first.grn.id); assert.equal(h.rows.centralGrns.length,1);
 await assert.rejects(()=>s.receiveCentralPo(h.tx,actor,'po',receive('30'),'receipt1'),e=>e.status===409);
 const second=await s.receiveCentralPo(h.tx,actor,'po',receive('40','B2'),'receipt2');
 assert.equal(h.rows.centralPurchaseOrders[0].status,'RECEIVED');
 await assert.rejects(()=>s.createCentralVendorInvoice(h.tx,actor,'po',{invoiceNumber:'INV',amount:'950'},{blobPathname:'x',contentType:'application/pdf'}),e=>e.status===409);
 await s.recordCentralGrnQuality(h.tx,actor,second.grn.id,'PASS','',[]);
 await assert.rejects(()=>s.recordCentralGrnQuality(h.tx,actor,second.grn.id,'PASS','',[]),e=>e.status===409);
 assert.equal(h.stock['wh:rice'],95); assert.equal(h.rows.centralGrnLines[0].qtyReceived,'60');
 const invoice=await s.createCentralVendorInvoice(h.tx,actor,'po',{invoiceNumber:'INV',amount:'950'},{blobPathname:'x',contentType:'application/pdf'});
 assert.equal(invoice.match.grnAcceptedTotalInr,'950.00'); assert.equal(invoice.match.matched,true); assert.equal(h.journals.length,2);
});

test('same material at distinct destinations is received by PO line, never duplicated',async()=>{
 const h=harness(); h.rows.centralPurchaseOrderLines[0].qty='6';
 h.rows.centralPurchaseOrderLines.push({id:'line2',poId:'po',rawMaterialId:'rice',warehouseId:'kitchen',qty:'4',rate:'20'});
 const input=h.service.parseGrnReceiveLines([{poLineId:'line',rawMaterialId:'rice',qtyReceived:'3',batchNo:'A'},{poLineId:'line2',rawMaterialId:'rice',qtyReceived:'2',batchNo:'B'}],h.rows.centralPurchaseOrderLines);
 const result=await h.service.receiveCentralPo(h.tx,actor,'po',input,'mixed');
 assert.equal(result.lines.length,2); assert.deepEqual(result.lines.map(l=>l.qtyReceived),['3','2']);
 await h.service.recordCentralGrnQuality(h.tx,actor,result.grn.id,'PASS','',[]);
 assert.equal(h.stock['wh:rice'],3); assert.equal(h.stock['kitchen:rice'],2);
});

test('invalid quality identities and contradictory result cannot credit stock',async()=>{
 for (const [result,failures] of [['PARTIAL',[{lineId:'unknown',qtyFailed:'1'}]],['FAIL',[{lineId:'LINE',qtyFailed:'1'}]],['PARTIAL',[{lineId:'LINE',qtyFailed:'1'},{lineId:'LINE',qtyFailed:'2'}]]]) {
  const h=harness(),g=await h.service.receiveCentralPo(h.tx,actor,'po',receive('60'),'receipt');
  await assert.rejects(()=>h.service.recordCentralGrnQuality(h.tx,actor,g.grn.id,result,'bad',failures.map(f=>({...f,lineId:f.lineId==='LINE'?g.lines[0].id:f.lineId}))),e=>e.status===400);
  assert.equal(Object.keys(h.stock).length,0); assert.equal(h.rows.centralVendorClaims.length,0);
 }
});

// --- Dec 2026 (Owner-requested): optional expiry/non-expiring captured
// directly at GRN receive time, so the batch born at Quality is never HELD
// just for want of a later Verify Lot step. -----------------------------

test('parseGrnReceiveLines: optional expiryDate is parsed through, blank stays null (old default)',async()=>{
 const h=harness();
 const withExpiry=h.service.parseGrnReceiveLines([{poLineId:'line',rawMaterialId:'rice',qtyReceived:'10',batchNo:'B1',expiryDate:'2027-01-15'}],h.rows.centralPurchaseOrderLines);
 assert.equal(withExpiry.get('line').expiryDate,'2027-01-15'); assert.equal(withExpiry.get('line').nonExpiring,false);
 const blank=h.service.parseGrnReceiveLines([{poLineId:'line',rawMaterialId:'rice',qtyReceived:'10',batchNo:'B1'}],h.rows.centralPurchaseOrderLines);
 assert.equal(blank.get('line').expiryDate,null); assert.equal(blank.get('line').nonExpiring,false);
});

test('parseGrnReceiveLines: nonExpiring is accepted WITHOUT evidence or owner role (receiver-at-delivery is the evidence)',async()=>{
 const h=harness();
 const parsed=h.service.parseGrnReceiveLines([{poLineId:'line',rawMaterialId:'rice',qtyReceived:'10',batchNo:'B1',nonExpiring:true}],h.rows.centralPurchaseOrderLines);
 assert.equal(parsed.get('line').nonExpiring,true); assert.equal(parsed.get('line').expiryDate,null);
});

test('parseGrnReceiveLines: rejects expiryDate + nonExpiring together, and a malformed date',async()=>{
 const h=harness();
 assert.throws(()=>h.service.parseGrnReceiveLines([{poLineId:'line',rawMaterialId:'rice',qtyReceived:'10',batchNo:'B1',expiryDate:'2027-01-15',nonExpiring:true}],h.rows.centralPurchaseOrderLines),e=>e.status===400);
 assert.throws(()=>h.service.parseGrnReceiveLines([{poLineId:'line',rawMaterialId:'rice',qtyReceived:'10',batchNo:'B1',expiryDate:'not-a-date'}],h.rows.centralPurchaseOrderLines),e=>e.status===400);
});

test('a real expiry entered at receive credits the batch as DATED immediately, skipping Verify Lot',async()=>{
 const h=harness(),s=h.service;
 const g=await s.receiveCentralPo(h.tx,actor,'po',receive('60','B1',{expiryDate:'2027-06-01'}),'receipt');
 await s.recordCentralGrnQuality(h.tx,actor,g.grn.id,'PASS','',[]);
 assert.equal(h.batchCalls.length,1);
 assert.equal(h.batchCalls[0].batchInput.expiryStatus,'DATED');
 assert.equal(h.batchCalls[0].batchInput.expiryDate,'2027-06-01');
});

test('Non-expiring checked at receive credits the batch as NON_EXPIRING immediately, with no evidence required',async()=>{
 const h=harness(),s=h.service;
 const g=await s.receiveCentralPo(h.tx,actor,'po',receive('60','B1',{nonExpiring:true}),'receipt');
 await s.recordCentralGrnQuality(h.tx,actor,g.grn.id,'PASS','',[]);
 assert.equal(h.batchCalls.length,1);
 assert.equal(h.batchCalls[0].batchInput.expiryStatus,'NON_EXPIRING');
 assert.equal(h.batchCalls[0].batchInput.evidence,'');
});

test('leaving expiry/non-expiring blank at receive reproduces the exact old UNKNOWN/HELD default',async()=>{
 const h=harness(),s=h.service;
 const g=await s.receiveCentralPo(h.tx,actor,'po',receive('60'),'receipt');
 await s.recordCentralGrnQuality(h.tx,actor,g.grn.id,'PASS','',[]);
 assert.equal(h.batchCalls.length,1);
 assert.equal(h.batchCalls[0].batchInput.expiryStatus,'UNKNOWN');
});

test('receipt replay treats a different expiryDate/nonExpiring as a changed delivery (same guard as qty/batchNo)',async()=>{
 const h=harness(),s=h.service;
 await s.receiveCentralPo(h.tx,actor,'po',receive('60','B1',{expiryDate:'2027-06-01'}),'receipt');
 await assert.rejects(()=>s.receiveCentralPo(h.tx,actor,'po',receive('60','B1',{expiryDate:'2027-07-01'}),'receipt'),e=>e.status===409);
 await assert.rejects(()=>s.receiveCentralPo(h.tx,actor,'po',receive('60','B1',{nonExpiring:true}),'receipt'),e=>e.status===409);
});
