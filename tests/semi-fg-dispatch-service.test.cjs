const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript');
function env() {
  const tables = {}, data = {}, events = [];
  const table = name => tables[name] ??= new Proxy({ _table: name }, { get: (t, k) => k in t ? t[k] : ({ table: name, key: k }) });
  const orm = { eq: (c, v) => r => r[c.key] === v, and: (...preds) => r => preds.filter(Boolean).every(p => p(r)), or: (...ps) => r => ps.some(p => p(r)), desc: c => c, inArray: (c, ids) => r => ids.includes(r[c.key]) };
  const tx = { select(project) { let t, pred = () => true, lim = Infinity; const q = { from(value) { t = value._table; return q; }, where(p) { pred = p ?? pred; return q; }, limit(n) { lim = n; return q; }, orderBy() { return q; }, for() { return q; }, then(resolve, reject) { return Promise.resolve((data[t] ?? []).filter(pred).slice(0,lim).map(r => project ? Object.fromEntries(Object.entries(project).map(([k,c]) => [k,r[c.key]])) : {...r})).then(resolve,reject); } }; return q; },
    insert(t) { return { values(values) { const rows = (Array.isArray(values) ? values : [values]).map(v => ({status:'DISPATCHED',qtyReceived:null,...v})); (data[t._table] ??= []).push(...rows); events.push(['insert',t._table]); return { then: (a,b) => Promise.resolve(rows).then(a,b), returning: async () => rows }; } }; },
    update(t) { return { set(values) { return { where(pred) { const rows=(data[t._table]??[]).filter(pred); rows.forEach(r=>Object.assign(r,values)); return {then:(a,b)=>Promise.resolve(rows).then(a,b),returning:async()=>rows}; } }; } }; },
  };
  class HttpError extends Error { constructor(status,message) { super(message);this.status=status; } }
  const permissions = { HttpError, assertBaseKitchenAccess:a=>{if(!['SUPER_ADMIN','BASE_KITCHEN_MGR'].includes(a.role))throw new HttpError(403,'Denied');},assertModule:()=>{},branchScope:(a,b)=>{if(a.role!=='SUPER_ADMIN'&&a.branchId!==b)throw new HttpError(403,'branch');return b;} };
  const exports = {};
  const canonical = x => JSON.stringify(x, Object.keys(x).sort());
  const deps = {
    'node:crypto':require('node:crypto'),'drizzle-orm':orm,
    '../../db/schema/semi-fg-transfers':{semiFgTransfers:table('transfers'),semiFgTransferReceipts:table('receipts')},
    '../../db/schema/purchase':{indentLines:table('indentLines')}, '../../db/schema/production':{semiFgStock:table('branchStock')},
    '../../db/schema/menu':{menuItems:table('menu')},'../../db/schema/platform':{branches:table('branches')},'../../db/schema/warehouses':{warehouses:table('warehouses')},
    '../../db/schema/base-kitchen':{baseKitchenMenuItems:table('bkItems'),warehouseSemiFgStock:table('bkStock')},
    '../../db/schema/prepared-batches':{semiFgTransferBatchAllocations:table('allocations'),preparedBatches:table('lots')},
    './permissions':permissions, './http':{canonicalJson:canonical,string:(v)=>v,numeric:v=>v},
    './production-quantity':require('../src/lib/server/production-quantity.ts'),
    './semi-fg-dispatch-policy':require('../src/lib/server/semi-fg-dispatch-policy.ts'),
    './batch-policy':require('../src/lib/server/batch-policy.ts'),
    './prepared-batches':{allocatePreparedConsume:async()=>{events.push(['allocate']);return [{batchId:'lot',qty:'2.000',batchNo:'B1',expiryDate:'2027-01-01',productionId:'p',originBatchId:'lot'}];},creditPreparedBatch:async()=>{events.push(['credit']);}},
    './purchase':{assertIndentLinePreparedFulfillable:async(tx,id,branch,qty,expectedItem)=>{assert.equal(expectedItem,'dest','dispatch must bind demanded product');},maybeCloseFulfilledIndent:async()=>{}},
    './requisitions':{assertRequisitionLineFulfillable:async(tx,id,type,branch,qty,expectedItem)=>{assert.equal(expectedItem,'dest');}},
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/server/semi-fg-transfers.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>{assert.ok(n in deps,n);return deps[n];},Date,console});
  data.warehouses=[{id:'bk',type:'BASE_KITCHEN'}];data.branches=[{id:'branch'}];data.bkItems=[{id:'gravy',name:'Gravy',outputUnit:'kg',isActive:true}];data.menu=[{id:'dest',branchId:'branch',name:'Gravy',outputUnit:'kg',isSemiFg:true}];data.bkStock=[{id:'s',warehouseId:'bk',baseKitchenMenuItemId:'gravy',qtyOnHand:'10.000'}];
  return {tx,data,events,service:exports,owner:{id:'owner',role:'SUPER_ADMIN'},canonical};
}
// Load pure real dependencies without the app/DB runtime.
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const input = {fromWarehouseId:'bk',toBranchId:'branch',sourceBaseKitchenMenuItemId:'gravy',qtyDispatched:'2.000',indentLineId:'line',idempotencyKey:'key'};
test('prepared transfer list hydrates only the authorized transfers with immutable lot evidence', async()=>{
 const e=env(); e.data.transfers=[{id:'t',toBranchId:'branch'},{id:'private',toBranchId:'other'}];
 e.data.allocations=[{id:'a',transferId:'t',batchNo:'REAL',expiryDate:'2027-01-01'},{id:'hidden',transferId:'private',batchNo:'PRIVATE'}];
 const rows=await e.service.listSemiFgTransfers(e.tx,{id:'mgr',role:'BRANCH_MANAGER',branchId:'branch'},{branchId:'branch'});
 assert.equal(rows.length,1);assert.equal(rows[0].allocations.length,1);assert.equal(rows[0].allocations[0].batchNo,'REAL');
});
test('prepared dispatch validates demanded product, allocates source lots, and exact replay survives closed demand without debit',async()=>{
 const e=env(); const one=await e.service.dispatchSemiFgTransfer(e.tx,e.owner,input);
 assert.equal(e.data.bkStock[0].qtyOnHand,'8.000');assert.equal(e.data.allocations?.length,1);assert.equal(one.idempotencyKey,'key');
 assert.equal(e.data.allocations[0].sourceBatchId,'lot');assert.equal(e.data.allocations[0].batchNo,'B1');assert.equal(e.data.allocations[0].expiryDate,'2027-01-01');
 e.data.bkItems=[]; e.data.menu=[];
 const two=await e.service.dispatchSemiFgTransfer(e.tx,e.owner,{...input,qtyDispatched:'2'});
 assert.equal(two.id,one.id);assert.equal(e.data.transfers.length,1);assert.equal(e.events.filter(x=>x[0]==='allocate').length,1);
 await assert.rejects(e.service.dispatchSemiFgTransfer(e.tx,e.owner,{...input,qtyDispatched:'3'}),{status:409});
});
test('prepared receipt preserves allocated expiry/origin; short multi-lot counts are explicit and duplicate receipt never credits twice',async()=>{
 const e=env(); e.data.transfers=[{id:'t',toBranchId:'branch',destMenuItemId:'dest',qtyDispatched:'4.000',status:'DISPATCHED'}];
 e.data.allocations=[{id:'a1',transferId:'t',sourceBatchId:'b1',batchNo:'LOT1',expiryDate:'2027-01-01',productionId:'p1',originBatchId:'b1',qtyDispatched:'2.000'},{id:'a2',transferId:'t',sourceBatchId:'b2',batchNo:'LOT2',expiryDate:'2027-01-02',productionId:'p2',originBatchId:'origin2',qtyDispatched:'2.000'}];
 e.data.lots=[{id:'b1',batchNo:'LOT1',expiryDate:'2027-01-01',productionId:'p1',originBatchId:null},{id:'b2',batchNo:'LOT2',expiryDate:'2027-01-02',productionId:'p2',originBatchId:'origin2'}];
 await assert.rejects(e.service.receiveSemiFgTransfer(e.tx,e.owner,'t',{qtyReceived:'3.000'}),{status:400});
 assert.equal(e.events.length,0,'ambiguous multi-lot shortage must not mutate');
 const body={qtyReceived:'3.000',allocations:[{allocationId:'a1',qtyReceived:'1.000'},{allocationId:'a2',qtyReceived:'2.000'}]};
 const result=await e.service.receiveSemiFgTransfer(e.tx,e.owner,'t',body);assert.equal(result.variance,'1.000');
 assert.equal(e.data.branchStock[0].qtyOnHand,'3.000');assert.equal(e.events.filter(x=>x[0]==='credit').length,2);
 assert.equal(e.data.allocations[0].qtyReceived,'1.000');
 await e.service.receiveSemiFgTransfer(e.tx,e.owner,'t',body);assert.equal(e.events.filter(x=>x[0]==='credit').length,2);
 await assert.rejects(e.service.receiveSemiFgTransfer(e.tx,e.owner,'t',{...body,qtyReceived:'4.000'}),{status:409});
});
