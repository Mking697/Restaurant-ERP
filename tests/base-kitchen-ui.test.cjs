const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');
const tick = () => new Promise(r => setImmediate(r));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a; reject=b;}); return {promise,resolve,reject}; };
function harness(file, requestJson = async () => ({stock:[],productions:[]}), storage = new Map()) {
  const slots=[]; let cursor=0; const effects=[];
  const same=(a,b)=>a && b && a.length===b.length && a.every((x,i)=>Object.is(x,b[i]));
  const react={
    useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
    useRef(initial){const i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i];},
    useEffect(effect,deps){const i=cursor++;if(!same(slots[i]?.deps,deps))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:effect()};});},
    useCallback(fn,deps){const i=cursor++;if(!same(slots[i]?.deps,deps))slots[i]={deps,fn};return slots[i].fn;},
  };
  class RequestJsonError extends Error {constructor(message,outcome){super(message);this.outcome=outcome;}}
  const actor={id:'owner',role:'SUPER_ADMIN',ready:true,authenticated:true,error:null,branchId:null,moduleAccess:['INVENTORY'],status:'Active'};
  const filename=path.resolve(__dirname,'../',file);
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}};const jsx=(type,props)=>({type,props:props||{}});
  vm.runInNewContext(source,{module,exports:module.exports,console,Error,URLSearchParams,crypto:{randomUUID:()=>`fixed-key-${storage.size}`},window:{sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}},require:name=>{
    if(name==='react')return react;if(name==='react/jsx-runtime')return {jsx,jsxs:jsx,Fragment:'fragment'};
    if(name==='@/lib/current-user')return {requestJson,RequestJsonError,useCurrentUser:()=>actor,hasCurrentModule:a=>a.ready&&a.authenticated};
    if(name==='@/lib/current-branch')return {useSelectedBranchId:()=> 'all'};
    if(name==='@/lib/ui-copy')return {useUiCopy:()=>en=>en};
    if(name==='./base-kitchen-production-panel'||name==='../warehouse/base-kitchen-production-panel')return harness('src/app/warehouse/base-kitchen-production-panel.tsx',requestJson,storage).exports;
    if(name.includes('menu-ui-helpers'))return {isProductionIntent:()=>true};
    return new Proxy({}, {get:(_,key)=>key});
  }},{filename});
  return {exports:module.exports,actor,storage,RequestJsonError,render(fn,flush=true){cursor=0;const result=fn();if(flush)while(effects.length)effects.shift()();return result;},flush(){while(effects.length)effects.shift()();},unmount(){for(const s of slots)s?.cleanup?.();}};
}
function nodes(tree){if(!tree||typeof tree!=='object')return [];return [tree,...[].concat(tree.props?.children||[]).flatMap(nodes)];}
test('branch stock panel never renders manufacture controls or sends manufacture requests',async()=>{
  const calls=[];const h=harness('src/app/menu/production-panel.tsx',async(url,init)=>{calls.push([url,init]);return {stock:[],productions:[]};});
  const tree=h.render(()=>h.exports.ProductionPanel({branchId:'branch-a',identity:'owner',items:[]}));await tick();
  assert.equal(nodes(tree).filter(n=>n.type==='form').length,0);
  assert.equal(calls.filter(([,init])=>init?.method==='POST').length,0);h.unmount();
});
test('production intent freezes exact key and payload across unknown, rejection and remount',async()=>{
  const calls=[];const store=new Map();let h;
  const request=async(url,init)=>{calls.push({url,body:init.body});throw new h.RequestJsonError('lost','unknown');};
  h=harness('src/app/warehouse/base-kitchen-production-panel.tsx',request,store);
  let action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));
  action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));
  const payload={baseKitchenMenuItemId:'base',quantity:'2',batchNo:'REAL-7',expiryDate:'2027-01-01'};
  await action.run(payload);action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));
  await action.run({...payload,quantity:'99'});assert.equal(calls[0].body,calls[1].body);assert.equal(store.size,1);h.unmount();
  h=harness('src/app/warehouse/base-kitchen-production-panel.tsx',async(url,init)=>{calls.push({url,body:init.body});throw new h.RequestJsonError('forbidden','rejected');},store);
  action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));
  await action.run({...payload,batchNo:'WRONG'});assert.equal(calls[0].body,calls[2].body);assert.equal(store.size,1);h.unmount();
});
test('synchronous guard stays locked through refresh and acknowledged write cannot revive after refresh failure',async()=>{
  const write=deferred(),refresh=deferred();let writes=0;
  const h=harness('src/app/warehouse/base-kitchen-production-panel.tsx',()=>{writes++;return write.promise;});
  let action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));
  const first=action.run({quantity:'1'},()=>refresh.promise);await action.run({quantity:'2'});assert.equal(writes,1);
  write.resolve({production:{id:'saved'}});await tick();await action.run({quantity:'3'});assert.equal(writes,1);
  refresh.reject(new Error('refresh failed'));await first;action=h.render(()=>h.exports.useKitchenMutation('scope','production','/api/base-kitchen/production',true));
  assert.equal(action.pending,null);assert.equal(h.storage.size,0);assert.match(action.message,/saved/i);assert.match(action.error,/refresh/i);h.unmount();
});
test('dispatch binds approved demand exact name and unit, never overshoots remaining',()=>{
  const h=harness('src/app/warehouse/base-kitchen-dispatch-panel.tsx');
  const demand={indentLineId:'line',branchId:'branch',name:'Sauce',unit:'kg',qtyRemaining:'2'};
  const item={id:'source',name:'Sauce',outputUnit:'kg',isActive:true};
  assert.equal(h.exports.canDispatchPrepared(demand,item,'2'),true);
  for(const candidate of [{...item,name:'sauce'},{...item,outputUnit:'ltr'},{...item,isActive:false}])assert.equal(h.exports.canDispatchPrepared(demand,candidate,'1'),false);
  assert.equal(h.exports.canDispatchPrepared(demand,item,'2.001'),false);
});
test('receipt requires every multi-lot count and preserves exact allocation IDs',()=>{
  const h=harness('src/app/menu/semi-fg-transfer-panel.tsx');
  const transfer={qtyDispatched:'5',allocations:[{id:'a',qtyDispatched:'2'},{id:'b',qtyDispatched:'3'}]};
  assert.throws(()=>h.exports.preparedReceiptPayload(transfer,{},'4'));
  assert.throws(()=>h.exports.preparedReceiptPayload(transfer,{a:'3',b:'1'},'4'));
  const payload=h.exports.preparedReceiptPayload(transfer,{a:'1',b:'3'},'4');
  assert.equal(JSON.stringify(payload),JSON.stringify({qtyReceived:'4',allocations:[{allocationId:'a',qtyReceived:'1'},{allocationId:'b',qtyReceived:'3'}]}));
});
test('material request decisions are Central-only and state-specific',()=>{
  const h=harness('src/app/warehouse/base-kitchen-material-requests-panel.tsx');
  assert.equal(JSON.stringify(h.exports.materialRequestActions('CENTRAL','PENDING_APPROVAL')),JSON.stringify(['APPROVE','REJECT']));
  assert.equal(JSON.stringify(h.exports.materialRequestActions('CENTRAL','APPROVED')),JSON.stringify(['FULFILL']));
  for(const status of ['PENDING_APPROVAL','APPROVED','CONSUMED','REJECTED'])assert.equal(h.exports.materialRequestActions('BASE_KITCHEN',status).length,0);
});
test('Menu workspace mounts no branch cutting or yield write panels',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../src/app/menu/menu-workspace.tsx'),'utf8');
  const ast=ts.createSourceFile('menu.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);const mounted=[];
  function visit(node){if(ts.isJsxSelfClosingElement(node)||ts.isJsxOpeningElement(node))mounted.push(node.tagName.getText(ast));ts.forEachChild(node,visit);}visit(ast);
  assert.equal(mounted.includes('ActualCuttingPanel'),false);assert.equal(mounted.includes('YieldStandardsPanel'),false);assert.equal(mounted.includes('ProductionPanel'),true);assert.equal(mounted.includes('SemiFgTransferPanel'),true);
});
test('warehouse-global mutation intent survives Owner presentation branch and grant refresh', async()=>{
 const store=new Map(),calls=[];
 const scopeA=JSON.stringify(['owner','SUPER_ADMIN',null,true,true,null,'Active',[], 'branch-a','BASE_KITCHEN',true]);
 const scopeB=JSON.stringify(['owner','SUPER_ADMIN',null,true,true,null,'Active',['INVENTORY'],'branch-b','BASE_KITCHEN',true]);
 let h=harness('src/app/warehouse/base-kitchen-production-panel.tsx',async(url,init)=>{calls.push(init.body);throw new Error('lost');},store);
 let a=h.render(()=>h.exports.useKitchenMutation(scopeA,'production','/api/base-kitchen/production',true));a=h.render(()=>h.exports.useKitchenMutation(scopeA,'production','/api/base-kitchen/production',true));await a.run({quantity:'1'});h.unmount();
 h=harness('src/app/warehouse/base-kitchen-production-panel.tsx',async(url,init)=>{calls.push(init.body);return {};},store);
 a=h.render(()=>h.exports.useKitchenMutation(scopeB,'production','/api/base-kitchen/production',true));a=h.render(()=>h.exports.useKitchenMutation(scopeB,'production','/api/base-kitchen/production',true));
 assert.ok(a.pending,'original unknown must restore even after branch selection');await a.run({quantity:'99'});assert.equal(calls[0],calls[1]);h.unmount();
});
test('receipt exact retry freezes URL/body without introducing unsupported key', async()=>{
 const calls=[];const h=harness('src/app/warehouse/base-kitchen-production-panel.tsx',async(url,init)=>{calls.push({url,body:init.body});if(calls.length===1)throw new Error('lost');return {};});
 let a=h.render(()=>h.exports.useKitchenMutation('scope','receipt','/api/semi-fg-transfers','receipt'));a=h.render(()=>h.exports.useKitchenMutation('scope','receipt','/api/semi-fg-transfers','receipt'));
 await a.run({qtyReceived:'1'},undefined,'/api/semi-fg-transfers/t/receive');a=h.render(()=>h.exports.useKitchenMutation('scope','receipt','/api/semi-fg-transfers','receipt'));await a.run({qtyReceived:'99'},undefined,'/api/semi-fg-transfers/other/receive');
 assert.deepEqual(calls[1],calls[0]);assert.equal(JSON.parse(calls[0].body).idempotencyKey,undefined);h.unmount();
});
module.exports={harness,nodes,deferred,tick};
