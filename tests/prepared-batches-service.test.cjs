const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function harness() {
  const names = ['auditLog', 'preparedBatches', 'preparedBatchMovements', 'semiFgStock', 'warehouseSemiFgStock', 'menuItems', 'baseKitchenMenuItems', 'warehouses', 'inventoryStock'];
  const tables = Object.fromEntries(names.map(name => [name, new Proxy({}, { get: (_, k) => k === '_table' ? name : { table: name, key: k } })]));
  const state = Object.fromEntries(names.map(name => [name, []]));
  const events = [];
  const op = { sql: (parts, ...values) => ({ parts, values }), eq: (c,v) => r => r[c.key] === v, gt: (c,v) => r => Number(r[c.key]) > Number(v), gte: (c,v) => r => Number(r[c.key]) >= Number(v), and: (...p) => r => p.filter(Boolean).every(f => f(r)), inArray: (c,v) => r => v.includes(r[c.key]), asc: c => c };
  const cache = {};
  function load(name) {
    if (cache[name]) return cache[name];
    const filename = path.resolve(__dirname, '../src/lib/server', name + '.ts');
    if (!fs.existsSync(filename)) return {};
    const module = { exports: {} };
    const req = r => r.includes('/db/schema/') ? tables : r === 'drizzle-orm' ? op : r === './business-calendar' ? { businessDateString: () => '2026-12-02' } : r === './stock-ledger' ? { postStockMovement: async () => events.push('ledger') } : r === './stock-batches' ? { allocateConsume: async () => events.push('raw') } : r.startsWith('.') ? load(r) : require(r);
    vm.runInThisContext(`(function(require,module,exports){${ts.transpileModule(fs.readFileSync(filename,'utf8'), { compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022} }).outputText}\n})`, { filename })(req,module,module.exports);
    return cache[name] = module.exports;
  }
  const tx = {
    execute: async () => { events.push('lock'); return { rows: [] }; },
    select: projection => ({ from(table) {
      let pred = () => true, sorts = [];
      const rows = () => {
        let rows = state[table._table].filter(pred).map(r => ({...r}));
        for (const c of [...sorts].reverse()) rows.sort((a,b) => String(a[c.key] ?? '9999').localeCompare(String(b[c.key] ?? '9999')));
        return projection ? rows.map(r => Object.fromEntries(Object.entries(projection).map(([k,c]) => [k,r[c.key]]))) : rows;
      };
      const q = { where(p) { pred=p; return q; }, orderBy(...s) { sorts=s; return q; }, for() { return q; }, then(a,b) { return Promise.resolve(rows()).then(a,b); } }; return q;
    } }),
    insert: table => ({ values(values) {
      const rows = (Array.isArray(values) ? values : [values]).map(r => ({createdAt:new Date(),...r}));
      let done=false; const run=()=>{ if(!done){ state[table._table].push(...rows); events.push('insert:'+table._table); done=true; } return rows; };
      return {returning: async()=>run(), then:(a,b)=>Promise.resolve(run()).then(a,b)};
    } }),
    update: table => ({ set: values => ({ where(pred) {
      let done=false, changed=[]; const run=()=>{ if(!done){ changed=state[table._table].filter(pred); for(const row of changed) for(const [k,v] of Object.entries(values)) row[k]=v?.parts ? (Number(row[k])-Number(v.values[1])).toFixed(3) : v; events.push('update:'+table._table); done=true; } return changed; };
      return {returning:async()=>run(),then:(a,b)=>Promise.resolve(run()).then(a,b)};
    } }) }),
  };
  tx.transaction = async fn => { const saved=structuredClone(state); try{return await fn(tx);}catch(e){Object.assign(state,saved);throw e;} };
  function route() {
    const filename=path.resolve(__dirname,'../src/app/api/prepared-batches/route.ts');
    if(!fs.existsSync(filename)) return {};
    const module={exports:{}};
    const req=r=>r==='@/db/client'?{db:{transaction:fn=>tx.transaction(fn)}}:r==='@/lib/server/auth'?{requireIdentity:async()=>state.actor,mutate:async(request,fn)=>tx.transaction(t=>fn(t,state.actor))}:r.startsWith('@/lib/server/')?load(r.slice('@/lib/server/'.length)):require(r);
    vm.runInThisContext(`(function(require,module,exports){${ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText}\n})`,{filename})(req,module,module.exports);
    return module.exports;
  }
  return { state, tx, events, load, route, service:load('prepared-batches') };
}
const location = { warehouseId:'wh',baseKitchenMenuItemId:'prep' };
const source = {actorId:'owner',sourceType:'BASE_KITCHEN_PRODUCTION',sourceId:'prod'};
test('Owner can release a legacy held prepared lot from real evidence without changing quantity or inventing movements', async()=>{
 const h=harness();h.state.preparedBatches.push({id:'held',branchId:'b',menuItemId:'prep',expiryDate:null,batchNo:'OLD',qtyReceived:'2.000',qtyRemaining:'2.000'});
 h.state.auditLog=[];
 const result=await h.service.verifyPreparedBatch(h.tx,{id:'owner',role:'SUPER_ADMIN',moduleAccess:[]},'held',{expiryDate:'2026-12-08',evidence:'Physical label and signed count'});
 assert.equal(result.expiryDate,'2026-12-08');assert.equal(result.qtyRemaining,'2.000');assert.equal(h.state.auditLog.length,1);assert.equal(h.state.preparedBatchMovements.length,0);
 await assert.rejects(h.service.verifyPreparedBatch(h.tx,{id:'mgr',role:'BRANCH_MANAGER'},'held',{expiryDate:'2027-01-01',evidence:'Label'}),e=>e.status===403);
 await assert.rejects(h.service.verifyPreparedBatch(h.tx,{id:'owner',role:'SUPER_ADMIN'},'held',{expiryDate:'2027-01-01',evidence:'Label'}),e=>e.status===409);
});

test('legacy receipt retains unknown expiry as held evidence; manufacture may not omit expiry', async () => {
  const h = harness();
  const row = await h.service.creditPreparedBatch(h.tx, {branchId:'b',menuItemId:'prep'}, '1.000', {batchNo:'Legacy transfer old',expiryDate:null}, {...source,sourceType:'SEMI_FG_RECEIPT_LEGACY'});
  assert.equal(row.expiryDate,null);
  await assert.rejects(h.service.allocatePreparedConsume(h.tx,{branchId:'b',menuItemId:'prep'},'1.000',source), e=>e.status===409);
  await assert.rejects(h.service.creditPreparedBatch(h.tx,location,'1.000',{batchNo:'NEW',expiryDate:null},source), e=>e.status===400);
});

test('creditPreparedBatch credits an exact real output lot and appends its audited movement, not aggregate stock', async () => {
  const h=harness();
  assert.equal(typeof h.service.creditPreparedBatch,'function','prepared batch credit helper must exist');
  const row=await h.service.creditPreparedBatch(h.tx,location,'0.101',{batchNo:'REAL-1',expiryDate:'2026-12-04',productionId:'prod'},source);
  assert.equal(row.qtyRemaining,'0.101');
  assert.equal(row.batchNo,'REAL-1');
  assert.equal(row.productionId,'prod');
  assert.equal(h.state.preparedBatchMovements[0].qtyDelta,'0.101');
  assert.equal(h.state.preparedBatchMovements[0].batchId,row.id);
  assert.equal(h.state.warehouseSemiFgStock.length,0);
});
test('allocatePreparedConsume uses exact FEFO, skips expired/unknown and preserves origin with negative audit deltas', async () => {
  const h=harness();
  const lot=(id,expiryDate,qtyRemaining,extra={})=>({id,warehouseId:'wh',baseKitchenMenuItemId:'prep',branchId:null,menuItemId:null,batchNo:id,expiryDate,qtyRemaining,qtyReceived:qtyRemaining,productionId:'prod',originBatchId:null,...extra});
  h.state.preparedBatches.push(lot('later','2026-12-05','1.000'),lot('unknown',null,'100.000'),lot('expired','2026-12-01','100.000'),lot('early','2026-12-02','0.101',{originBatchId:'origin'}),lot('foreign','2026-12-02','100.000',{warehouseId:'other'}));
  assert.equal(typeof h.service.allocatePreparedConsume,'function','prepared FEFO allocator must exist');
  const allocations=await h.service.allocatePreparedConsume(h.tx,location,'0.102',source);
  assert.deepEqual(allocations.map(r=>[r.batchId,r.qty,r.originBatchId]),[['early','0.101','origin'],['later','0.001','later']]);
  assert.equal(h.state.preparedBatches.find(r=>r.id==='early').qtyRemaining,'0.000');
  assert.equal(h.state.preparedBatches.find(r=>r.id==='later').qtyRemaining,'0.999');
  assert.deepEqual(h.state.preparedBatchMovements.map(r=>r.qtyDelta),['-0.101','-0.001']);
  const before=structuredClone(h.state);
  await assert.rejects(h.service.allocatePreparedConsume(h.tx,location,'1.000',source), /Insufficient.*verified/);
  assert.deepEqual(h.state,before,'shortage must reject before any debit');
});
test('deductStock allocates real branch prepared lots before its single aggregate debit; branch manufacture stays forbidden', async () => {
  const h=harness();
  h.state.menuItems.push({id:'prep',branchId:'b',isActive:true,isSemiFg:true});
  h.state.semiFgStock.push({id:'balance',branchId:'b',menuItemId:'prep',qtyOnHand:'2.000'});
  h.state.preparedBatches.push({id:'lot',branchId:'b',menuItemId:'prep',warehouseId:null,baseKitchenMenuItemId:null,batchNo:'BR-REAL',expiryDate:'2026-12-03',productionId:'prod',originBatchId:'origin',qtyReceived:'1.000',qtyRemaining:'1.000'});
  const production=h.load('production');
  await production.deductStock(h.tx,'b',{raw:new Map(),semiFg:new Map([['prep',101n]])},{type:'POS',id:'sale',actorId:'cashier'});
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'0.899','direct prepared lot must be debited');
  assert.equal(h.state.semiFgStock[0].qtyOnHand,'1.899');
  assert.ok(h.events.indexOf('update:preparedBatches')<h.events.indexOf('update:semiFgStock'));
  assert.equal(h.events.filter(e=>e==='update:semiFgStock').length,1);
  assert.ok(!h.events.includes('raw'),'never explode embedded raw recipe');
  await assert.rejects(production.produceSemiFg(h.tx,'owner','b',{}),e=>e.status===403);
  const before=structuredClone(h.state);
  await assert.rejects(h.tx.transaction(tx=>production.deductStock(tx,'b',{raw:new Map(),semiFg:new Map([['prep',1000n]])},{type:'POS',id:'sale2',actorId:'cashier'})),e=>e.status===409);
  assert.deepEqual(h.state,before,'sufficient aggregate cannot bypass unusable lot shortage');
});
const owner={id:'owner',role:'SUPER_ADMIN',branchId:null,moduleAccess:[]};
test('Owner reconciliation credits only the exact positive unbatched difference from evidence and leaves aggregate unchanged', async () => {
  const h=harness();
  h.state.warehouses.push({id:'wh',type:'BASE_KITCHEN'});
  h.state.baseKitchenMenuItems.push({id:'prep',isActive:true});
  h.state.warehouseSemiFgStock.push({id:'stock',warehouseId:'wh',baseKitchenMenuItemId:'prep',qtyOnHand:'1.102'});
  h.state.preparedBatches.push({id:'known',...location,branchId:null,menuItemId:null,batchNo:'known',expiryDate:null,qtyReceived:'1.000',qtyRemaining:'1.000'});
  assert.equal(typeof h.service.reconcilePreparedBatches,'function','Owner prepared reconciliation must exist');
  const result=await h.service.reconcilePreparedBatches(h.tx,owner,{...location,evidence:'Supplier label and signed physical count',lots:[{batchNo:'REAL-A',qty:'0.101',expiryDate:'2026-12-03'},{batchNo:'REAL-B',qty:'0.001',expiryDate:'2026-12-04'}]});
  assert.equal(result.batches.length,2);
  assert.equal(h.state.warehouseSemiFgStock[0].qtyOnHand,'1.102');
  assert.equal(h.state.preparedBatchMovements.length,2);
  assert.ok(h.state.preparedBatchMovements.every(r=>r.evidence.includes('signed physical count')));
  await assert.rejects(h.service.reconcilePreparedBatches(h.tx,owner,{...location,evidence:'Repeat count',lots:[{batchNo:'again',qty:'0.102',expiryDate:'2026-12-04'}]}),e=>e.status===409);
});
test('listPreparedBatches returns held disposition and exact all-lot reconciliation beyond 500 rows with strict location/module scope', async () => {
  const h=harness();
  h.state.warehouses.push({id:'wh',type:'BASE_KITCHEN'},{id:'central',type:'CENTRAL'});
  h.state.warehouseSemiFgStock.push({id:'balance',...location,qtyOnHand:'0.503'});
  for(let i=0;i<501;i++) h.state.preparedBatches.push({id:String(i),...location,branchId:null,menuItemId:null,batchNo:String(i),expiryDate:'2026-12-04',qtyRemaining:'0.001'});
  h.state.preparedBatches.push({id:'unknown',...location,batchNo:'unknown',expiryDate:null,qtyRemaining:'0.001'},{id:'expired',...location,batchNo:'expired',expiryDate:'2026-12-01',qtyRemaining:'0.001'},{id:'foreign',warehouseId:'foreign',baseKitchenMenuItemId:'prep',expiryDate:'2026-12-04',qtyRemaining:'99.000'});
  assert.equal(typeof h.service.listPreparedBatches,'function','prepared batch read service must exist');
  const result=await h.service.listPreparedBatches(h.tx,owner,{warehouseId:'wh'});
  assert.equal(result.batches.length,503);
  assert.equal(result.reconciliation[0].batchQty,'0.503');
  assert.equal(result.reconciliation[0].unbatchedQty,'0.000');
  assert.equal(result.reconciliation[0].usableQty,'0.501');
  assert.equal(result.batches.find(r=>r.id==='unknown').held,true);
  assert.equal(result.batches.find(r=>r.id==='expired').expired,true);
  await assert.rejects(h.service.listPreparedBatches(h.tx,{id:'mgr',role:'BRANCH_MANAGER',branchId:'b',moduleAccess:['MENU_BOM']},{branchId:'other'}),e=>e.status===403);
  await assert.rejects(h.service.listPreparedBatches(h.tx,{id:'mgr',role:'BRANCH_MANAGER',branchId:'b',moduleAccess:['MENU_BOM']},{warehouseId:'wh'}),e=>e.status===403);
  await assert.rejects(h.service.listPreparedBatches(h.tx,{id:'bk',role:'BASE_KITCHEN_MGR',branchId:null,moduleAccess:[]},{warehouseId:'wh'}),e=>e.status===403);
  await assert.rejects(h.service.listPreparedBatches(h.tx,owner,{warehouseId:'central'}),e=>e.status===400);
  await assert.rejects(h.service.listPreparedBatches(h.tx,owner,{}),e=>e.status===400);
});
test('prepared batches GET and Owner-only POST handlers execute real scoped services with audited reconciliation', async () => {
  const h=harness(); h.state.actor=owner;
  h.state.menuItems.push({id:'prep',branchId:'b',isSemiFg:true,name:'Sauce',outputUnit:'kg'});
  h.state.semiFgStock.push({id:'stock',branchId:'b',menuItemId:'prep',qtyOnHand:'0.101'});
  const route=h.route();
  assert.equal(typeof route.GET,'function','prepared batch GET handler must exist');
  assert.equal(typeof route.POST,'function','prepared batch Owner POST handler must exist');
  const post = input=>new Request('http://local/api/prepared-batches',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)});
  let response=await route.GET(new Request('http://local/api/prepared-batches?branchId=b'));
  assert.equal(response.status,200);
  assert.equal((await response.json()).reconciliation[0].unbatchedQty,'0.101');
  const input={branchId:'b',menuItemId:'prep',evidence:'Verified physical label and signed count',lots:[{batchNo:'REAL',expiryDate:'2026-12-04',qty:'0.101'}]};
  response=await route.POST(post(input));
  assert.equal(response.status,201);
  assert.equal((await response.json()).qtyReconciled,'0.101');
  response=await route.GET(new Request('http://local/api/prepared-batches?branchId=b'));
  assert.equal((await response.json()).reconciliation[0].unbatchedQty,'0.000');
  h.state.actor={id:'mgr',role:'BRANCH_MANAGER',branchId:'b',moduleAccess:['MENU_BOM']};
  assert.equal((await route.POST(post(input))).status,403);
  assert.equal((await route.GET(new Request('http://local/api/prepared-batches?branchId=other'))).status,403);
});

// Dec 2026 (Owner-requested): an expired lot was already correctly BLOCKED
// from dispatch/consumption but had no write-off path at all -- it just sat
// held forever. wasteExpiredPreparedBatch is the new, evidence-gated action.
test('wasteExpiredPreparedBatch writes off only a genuinely expired lot, debits the right aggregate and never invents a reason', async () => {
  const h=harness();
  h.state.preparedBatches.push({id:'notyet',...location,branchId:null,menuItemId:null,batchNo:'NOTYET',expiryDate:'2026-12-09',qtyReceived:'3.000',qtyRemaining:'3.000'});
  h.state.preparedBatches.push({id:'exp',...location,branchId:null,menuItemId:null,batchNo:'EXP-1',expiryDate:'2026-11-20',qtyReceived:'10.000',qtyRemaining:'10.000'});
  h.state.warehouses.push({id:'wh',type:'BASE_KITCHEN'});
  h.state.warehouseSemiFgStock.push({id:'stock',warehouseId:'wh',baseKitchenMenuItemId:'prep',qtyOnHand:'13.000'});
  const bkMgr={id:'bk',role:'BASE_KITCHEN_MGR',branchId:null,moduleAccess:['INVENTORY']};
  // A non-expired lot can never be wasted via this path, no matter the role.
  await assert.rejects(h.service.wasteExpiredPreparedBatch(h.tx,bkMgr,'notyet',{qty:'1.000',evidence:'Looks off'}),e=>e.status===409);
  // Evidence is mandatory, same contract as the RAW-material wastage route.
  await assert.rejects(h.service.wasteExpiredPreparedBatch(h.tx,bkMgr,'exp',{qty:'1.000',evidence:'hi'}),e=>e.status===400);
  // Cannot claim more than is actually left on this one lot.
  await assert.rejects(h.service.wasteExpiredPreparedBatch(h.tx,bkMgr,'exp',{qty:'11.000',evidence:'Found spoiled on shelf 3'}),e=>e.status===409);
  // A branch manager (wrong scope entirely) cannot touch a warehouse lot.
  await assert.rejects(h.service.wasteExpiredPreparedBatch(h.tx,{id:'mgr',role:'BRANCH_MANAGER',branchId:'b',moduleAccess:['INVENTORY']},'exp',{qty:'1.000',evidence:'Found spoiled'}),e=>e.status===403);
  const result=await h.service.wasteExpiredPreparedBatch(h.tx,bkMgr,'exp',{qty:'4.000',evidence:'Found spoiled on shelf 3, photo attached'});
  assert.equal(result.qtyRemaining,'6.000');
  assert.equal(h.state.warehouseSemiFgStock[0].qtyOnHand,'9.000');
  const move=h.state.preparedBatchMovements.find(m=>m.batchId==='exp');
  assert.equal(move.qtyDelta,'-4.000');
  assert.equal(move.sourceType,'PREPARED_WASTAGE');
  assert.ok(move.evidence.includes('spoiled'));
  assert.ok(!h.events.includes('ledger'),'warehouse-scope prepared stock has no branch ledger to post to');
  // Default qty (omitted) writes off the FULL remaining amount on that lot.
  const full=await h.service.wasteExpiredPreparedBatch(h.tx,bkMgr,'exp',{evidence:'Rest of the lot discarded, no longer usable'});
  assert.equal(full.qtyRemaining,'0.000');
  assert.equal(h.state.warehouseSemiFgStock[0].qtyOnHand,'3.000');

  // Branch-scope lot: same contract, but DOES post to the branch stock ledger.
  const h2=harness();
  h2.state.preparedBatches.push({id:'bexp',branchId:'b',menuItemId:'prep',warehouseId:null,baseKitchenMenuItemId:null,batchNo:'BR-EXP',expiryDate:'2026-11-20',qtyReceived:'2.000',qtyRemaining:'2.000'});
  h2.state.semiFgStock.push({id:'bstock',branchId:'b',menuItemId:'prep',qtyOnHand:'2.000'});
  const branchMgr={id:'mgr',role:'BRANCH_MANAGER',branchId:'b',moduleAccess:['MENU_BOM']};
  await assert.rejects(h2.service.wasteExpiredPreparedBatch(h2.tx,{id:'other',role:'BRANCH_MANAGER',branchId:'other',moduleAccess:['MENU_BOM']},'bexp',{qty:'1.000',evidence:'Spoiled stock'}),e=>e.status===403);
  await assert.rejects(h2.service.wasteExpiredPreparedBatch(h2.tx,{id:'bk',role:'BASE_KITCHEN_MGR',branchId:null,moduleAccess:[]},'bexp',{qty:'1.000',evidence:'Spoiled stock'}),e=>e.status===403);
  const bresult=await h2.service.wasteExpiredPreparedBatch(h2.tx,branchMgr,'bexp',{qty:'2.000',evidence:'Spoiled, discarded at close'});
  assert.equal(bresult.qtyRemaining,'0.000');
  assert.equal(h2.state.semiFgStock[0].qtyOnHand,'0.000');
  assert.ok(h2.events.includes('ledger'),'branch-scope prepared waste must post to the branch stock ledger, same as production.ts Semi-FG debits');
});
module.exports={harness,location,source};
