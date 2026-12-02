const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Real TS services; only persistence and unrelated IO boundaries are replaced.
function harness(seed = {}, options = {}) {
  const tables = new Map();
  const table = name => { if (!tables.has(name)) tables.set(name, new Proxy({ _table: name }, { get: (o,k) => k === '_table' ? name : { key:k } })); return tables.get(name); };
  const lot = { id:'lot', branchId:'branch', menuItemId:'prep', batchNo:'ORIGINAL', expiryDate:'2026-01-01', productionId:'production', originBatchId:'origin', qtyReceived:'5.000', qtyRemaining:'1.000' };
  const state = structuredClone({ preparedBatches:[lot], preparedBatchMovements:[{ batchId:'lot', qtyDelta:'-2.000', sourceType:'POS_ORDER', sourceId:'order' }], semiFgStock:[{ id:'balance', branchId:'branch', menuItemId:'prep', qtyOnHand:'1.000' }], inventoryStock:[{ id:'raw-balance', branchId:'branch', rawMaterialId:'raw', qtyOnHand:'1.000' }], posOrders:[{ id:'order', branchId:'branch', status:'PAID', revision:1, ownerOnly:false, cogsAmount:'1.00' }], posOrderLines:[{ id:'line', orderId:'order', menuItemId:'dish', qty:1, nameSnapshot:'Dish' }], posProductionTickets:[{ id:'ticket', orderId:'order', status:'QUEUED' }], posProductionTicketLines:[{ ticketId:'ticket', orderLineId:'line' }], menuItems:[], posPayments:[], posReceipts:[], posDocuments:[], posOrderReversals:[], ledger:[], ...seed });
  const events = [], saves = new Map();
  const op = { eq:(c,v)=>r=>r[c.key]===v, inArray:(c,v)=>r=>v.includes(r[c.key]), and:(...ps)=>r=>ps.filter(Boolean).every(p=>p(r)), asc:c=>c };
  op.sql = (strings,...values) => ({ strings, values }); op.sql.raw = text => ({ text });
  const tx = {
    async execute(q) { const text = q.text || ''; events.push(text || 'lock'); if (text.startsWith('SAVEPOINT')) { if(options.noTransaction) throw Error('SAVEPOINT can only be used in transaction blocks'); saves.set(text.split(' ')[1],structuredClone(state)); } if(text.startsWith('ROLLBACK TO SAVEPOINT')) { if(options.rollbackFails) throw Error('rollback failed'); const saved=saves.get(text.split(' ')[3]); for(const k of Object.keys(state)) delete state[k]; Object.assign(state,structuredClone(saved)); } },
    select(projection) { let t, p=()=>true, n=Infinity; const q={ from(v){t=v;return q;}, where(v){p=v;return q;}, limit(v){n=v;return q;}, orderBy(){return q;}, for(){return q;}, then(resolve,reject){return Promise.resolve((state[t._table]||[]).filter(p).slice(0,n).map(r=>projection?Object.fromEntries(Object.entries(projection).map(([k,c])=>[k,r[c.key]])):{...r})).then(resolve,reject);} }; return q; },
    update(t) { return { set(values) { return { where(p) { const apply=()=>{ if(options.failTable===t._table) throw Error('injected database failure'); const rows=(state[t._table]||[]).filter(p); for(const r of rows) for(const [k,v] of Object.entries(values)) r[k]=v?.strings ? (Number(r[k])+Number(v.values[1])).toFixed(3) : v; return rows; }; return { returning:async()=>apply(), then:(resolve,reject)=>Promise.resolve().then(apply).then(resolve,reject) }; } }; } }; },
    insert(t) { return { values(v) { const apply=()=>{ const row={...v,createdAt:new Date()}; (state[t._table]??=[]).push(row); return [row]; }; return { returning:async()=>apply(), then:(resolve,reject)=>Promise.resolve().then(apply).then(resolve,reject) }; } }; },
  };
  class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
  const cache=new Map();
  function load(file) {
    if(cache.has(file)) return cache.get(file);
    const module={exports:{}}; cache.set(file,module.exports);
    const deps = name => {
      if(name==='node:crypto') return require(name);
      if(name==='drizzle-orm') return op;
      if(name.includes('/schema/')) return new Proxy({}, {get:(_,k)=>table(k)});
      if(name==='./permissions') return {HttpError};
      if(name==='./prepared-batches') return {lockPreparedLocation:async()=>events.push('prepared-lock')};
      if(name==='./pos-order-policy') return {assertAllowedFields:()=>{}};
      if(name==='./pos-lifecycle-policy') return {lifecycleCapabilities:()=>({canCancel:true})};
      if(name==='./production') return {lockRecipeStock:async()=>events.push('recipe-lock'),readStockRecipe:async()=>[{id:'recipe',branchId:'branch',menuItemId:'dish',componentType:'SEMI_FG',componentMenuItemId:'prep',rawMaterialId:null,qtyPerUnit:'2.000'},...(options.withRaw?[{id:'raw-recipe',branchId:'branch',menuItemId:'dish',componentType:'RAW_MATERIAL',componentMenuItemId:null,rawMaterialId:'raw',qtyPerUnit:'1.000'}]:[])]};
      if(name==='./stock-ledger') return {postStockMovement:async(_,v)=>state.ledger.push(v)};
      if(name==='./accounts-ledger') return {postPosSaleVoidJournal:async()=>{}};
      if(name==='./rewards') return {reverseEarnForOrder:async()=>{}};
      return load(path.resolve(path.dirname(file),name+'.ts'));
    };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:deps,Date,Map,Set});
    return module.exports;
  }
  return {state,tx,events,restore:(qty='2.000')=>load(path.resolve('src/lib/server/prepared-restock.ts')).restorePreparedForOrder(tx,{branchId:'branch',menuItemId:'prep'},qty,{actorId:'manager',sourceId:'order'}),void:()=>load(path.resolve('src/lib/server/pos-order-reversals.ts')).voidPosOrder(tx,{id:'manager',name:'Manager',role:'SUPER_ADMIN'},'order',{reason:'mistake'})};
}

test('later prepared failure rolls back earlier raw credit, lot credit, both ledgers before waste',async()=>{
  const h=harness({}, {withRaw:true,failTable:'semiFgStock'});
  const r=await h.void();
  assert.equal(r.reversal.restockedLines.length,0);
  assert.equal(r.reversal.wastedLines.length,1);
  assert.equal(h.state.inventoryStock[0].qtyOnHand,'1.000');
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'1.000');
  assert.equal(h.state.semiFgStock[0].qtyOnHand,'1.000');
  assert.equal(h.state.preparedBatchMovements.length,1);
  assert.equal(h.state.ledger.length,0);
  assert.ok(h.events.some(e=>e.startsWith('ROLLBACK TO SAVEPOINT')));
  assert.equal(h.state.posOrders[0].status,'VOIDED');
});

test('legacy missing evidence, wrong order/type/branch/item and insufficient evidence never fabricate stock',async()=>{
  for(const change of [
    {preparedBatchMovements:[]},
    {preparedBatchMovements:[{batchId:'lot',qtyDelta:'-2.000',sourceType:'POS_ORDER',sourceId:'other'}]},
    {preparedBatchMovements:[{batchId:'lot',qtyDelta:'-2.000',sourceType:'SEMI_FG_DISPATCH',sourceId:'order'}]},
    {preparedBatchMovements:[{batchId:'lot',qtyDelta:'-1.999',sourceType:'POS_ORDER',sourceId:'order'}]},
    {preparedBatches:[{id:'lot',branchId:'other',menuItemId:'prep',qtyRemaining:'1.000'}]},
    {preparedBatches:[{id:'lot',branchId:'branch',menuItemId:'other',qtyRemaining:'1.000'}]},
  ]) {
    const h=harness(change,{withRaw:true}); const before=JSON.stringify(h.state.preparedBatches);
    const r=await h.void();
    assert.equal(r.reversal.wastedLines.length,1);
    assert.equal(r.reversal.restockedLines.length,0);
    assert.equal(JSON.stringify(h.state.preparedBatches),before);
    assert.equal(h.state.inventoryStock[0].qtyOnHand,'1.000');
    assert.equal(h.state.semiFgStock[0].qtyOnHand,'1.000');
    assert.equal(h.state.ledger.length,0);
  }
});

test('SERVED and no-ticket lines remain waste and never enter a restock savepoint',async()=>{
  for(const change of [{posProductionTickets:[{id:'ticket',orderId:'order',status:'SERVED'}]}, {posProductionTickets:[],posProductionTicketLines:[]}]) {
    const h=harness(change); const r=await h.void();
    assert.equal(r.reversal.wastedLines.length,1);
    assert.equal(r.reversal.restockedLines.length,0);
    assert.equal(h.state.preparedBatches[0].qtyRemaining,'1.000');
    assert.equal(h.events.length,0);
  }
});

test('savepoint establishment or rollback failure propagates instead of committing a waste reversal',async()=>{
  for(const options of [{noTransaction:true},{rollbackFails:true,failTable:'semiFgStock'}]) {
    const h=harness({},options);
    await assert.rejects(h.void(),/transaction blocks|rollback failed/);
    assert.equal(h.state.posOrderReversals.length,0);
    assert.equal(h.state.posOrders[0].status,'PAID');
  }
});

test('multi-lot restore uses exact thousandths and original unknown-expiry lots remain unknown',async()=>{
  const h=harness(); const first=h.state.preparedBatches[0];
  first.expiryDate=null;
  h.state.preparedBatches.push({...first,id:'lot2',batchNo:'SECOND',expiryDate:'2027-01-01'});
  h.state.preparedBatchMovements=[{batchId:'lot',qtyDelta:'-0.001',sourceType:'POS_ORDER',sourceId:'order'},{batchId:'lot2',qtyDelta:'-1.999',sourceType:'POS_ORDER',sourceId:'order'}];
  await h.restore();
  assert.equal(first.qtyRemaining,'1.001');
  assert.equal(first.expiryDate,null);
  assert.equal(h.state.preparedBatches[1].qtyRemaining,'2.999');
  assert.equal(h.state.preparedBatchMovements.length,4);
});

test('duplicate aggregate rows roll back instead of multiplying restock',async()=>{
  const h=harness();h.state.semiFgStock.push({...h.state.semiFgStock[0],id:'duplicate'});
  const r=await h.void(); assert.equal(r.reversal.wastedLines.length,1);
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'1.000');
  assert.equal(h.state.ledger.length,0);
});

test('inconsistent original lot capacity rejects before crediting it',async()=>{
  const h=harness(); h.state.preparedBatches[0].qtyRemaining='4.000';
  await assert.rejects(h.restore(),/capacity/);
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'4.000');
  assert.equal(h.state.preparedBatchMovements.length,1);
});

test('void fails closed when prepared aggregate row is missing instead of restoring only lots',async()=>{
  const h=harness({semiFgStock:[]}); const r=await h.void();
  assert.equal(r.reversal.restockedLines.length,0);
  assert.equal(r.reversal.wastedLines.length,1);
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'1.000');
  assert.equal(h.state.preparedBatchMovements.length,1);
});

test('real void restores prepared lots together with aggregate and appends bounded evidence',async()=>{
  const h=harness(); const result=await h.void();
  assert.equal(result.reversal.restockedLines.length,1);
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'3.000');
  assert.equal(h.state.semiFgStock[0].qtyOnHand,'3.000');
  assert.equal(h.state.preparedBatchMovements.at(-1).sourceType,'POS_ORDER_VOID');
  assert.equal(h.state.ledger.length,1);
  assert.ok(h.events.some(e=>e.startsWith('SAVEPOINT')));
  const replay=await h.void(); assert.equal(replay.replayed,true);
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'3.000');
});

test('restoration is bounded by consumed minus previous restores and validates before any write',async()=>{
  const h=harness({preparedBatchMovements:[{batchId:'lot',qtyDelta:'-2.000',sourceType:'POS_ORDER',sourceId:'order'},{batchId:'lot',qtyDelta:'1.000',sourceType:'POS_ORDER_VOID',sourceId:'order'}]});
  await assert.rejects(h.restore('1.001'),/evidence/);
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'1.000');
  await h.restore('1.000');
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'2.000');
  await assert.rejects(h.restore('0.001'),/evidence/);
});

test('restores the exact consumed lot without changing its original expiry or origin',async()=>{
  const h=harness(); await h.restore();
  assert.equal(h.state.preparedBatches[0].qtyRemaining,'3.000');
  assert.equal(h.state.preparedBatches[0].expiryDate,'2026-01-01');
  assert.equal(h.state.preparedBatches[0].originBatchId,'origin');
  assert.equal(h.state.preparedBatches.length,1);
  assert.equal(h.state.preparedBatchMovements.at(-1).qtyDelta,'2.000');
  assert.equal(h.state.preparedBatchMovements.at(-1).sourceType,'POS_ORDER_VOID');
});
