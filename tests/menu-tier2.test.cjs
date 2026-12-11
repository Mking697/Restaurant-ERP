const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// DB-free execution of the real handlers, recipe writer, fan-out, quantity engine
// and snapshots. Persistence/auth are boundaries; this is NOT PostgreSQL proof.
function harness() {
  const tables = new Proxy({}, { get: (_, name) => new Proxy({ _table: name }, { get: (t, k) => k === '_table' ? t[k] : { key: k } }) });
  const row = (id, branchId, name) => ({ id, branchId, name, category: '', price: '12500.25', productionStation: 'KITCHEN', outputUnit: 'portion', isActive: true, isSellable: true, isSemiFg: false, vatRatePercent: '18.00', productCode: '', imageUrl: null, soldOutOn: null });
  let state = { menuItems: [row('dish','a','Rice'), row('sibling','b','Rice')], menuItemVariants: [], bomRecipes: [{ id: 'bom', branchId: 'a', menuItemId: 'dish', componentType: 'RAW_MATERIAL', rawMaterialId: 'rice', componentMenuItemId: null, qtyPerUnit: '0.125', lockedByHq: false }, { id: 'bom-b', branchId: 'b', menuItemId: 'sibling', componentType: 'RAW_MATERIAL', rawMaterialId: 'rice', componentMenuItemId: null, qtyPerUnit: '0.200', lockedByHq: false }], rawMaterials: [{ id:'rice',name:'Rice grain',unit:'kg',isActive:true }], bomRecipeHistory: [], branches: [{ id:'a',operatingConcept:'FAST_FOOD' }, { id:'b',operatingConcept:'FAST_FOOD' }] };
  let actor = { id:'owner',role:'SUPER_ADMIN',branchId:null };
  let instant = '2026-12-11T20:59:59Z';
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [instant])); } }
  class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
  const op = { eq:(c,v)=>r=>r[c.key]===v, ne:(c,v)=>r=>r[c.key]!==v, and:(...f)=>r=>f.filter(Boolean).every(p=>p(r)), inArray:(c,v)=>r=>v.includes(r[c.key]), sql:()=>({}), desc:c=>c };
  const tx = {
    execute: async()=>({rows:[]}),
    select: projection => ({ from(table) { let pred=()=>true, limit=Infinity, order; const q={ where(p){pred=p||(()=>true);return q;},limit(n){limit=n;return q;},orderBy(c){order=c;return q;},then(resolve,reject){try {let rows=state[table._table].filter(pred);if(order)rows=rows.toSorted((a,b)=>String(a[order.key]).localeCompare(String(b[order.key])));resolve(structuredClone(rows.slice(0,limit).map(r=>projection?Object.fromEntries(Object.entries(projection).map(([k,c])=>[k,r[c.key]])):r)));}catch(e){reject(e);}} }; return q; } }),
    insert: table => ({ values: async values => { state[table._table].push(...structuredClone(Array.isArray(values)?values:[values])); } }),
    update: table => ({ set: values => ({ where: async pred => { for(const r of state[table._table].filter(pred))Object.assign(r,structuredClone(values)); } }) }),
    delete: table => ({ where: async pred => { state[table._table]=state[table._table].filter(r=>!pred(r)); } }),
  };
  const permissions={HttpError,assertModule:(a)=>{if(a.denied)throw new HttpError(403,'Module access required');},hasModule:a=>!a.posOnly,assertAnyModule:a=>{if(a.denied)throw new HttpError(403,'Module access required');},assertOwner:a=>{if(a.role!=='SUPER_ADMIN')throw new HttpError(403,'Owner required');},branchScope:(a,id)=>{if(a.branchId&&id&&a.branchId!==id)throw new HttpError(403,'Branch access denied');return a.branchId||id;}};
  const cache=new Map();
  function load(filename) {
    filename=path.resolve(filename); if(cache.has(filename))return cache.get(filename);
    const module={exports:{}};cache.set(filename,module.exports);
    const local=name=>{
      if(name==='drizzle-orm')return op;
      if(name.includes('/schema/'))return tables;
      if(name==='@/db/client')return{db:tx};
      if(name==='@/lib/server/auth')return{requireIdentity:async()=>actor,mutate:async(_req,fn)=>{const before=structuredClone(state);try{return await fn(tx,actor);}catch(e){state=before;throw e;}}};
      if(name==='@/lib/server/permissions'||name==='./permissions')return permissions;
      if(name==='@/lib/server/http')return{api:async fn=>{try{return await fn();}catch(e){if(e instanceof HttpError)return Response.json({error:e.message},{status:e.status});throw e;}},body:r=>r.json(),json:(b,status=200)=>Response.json(b,{status}),string:(v,f,max=200)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw new HttpError(400,`Invalid ${f}`);return v.trim();},numeric:(v)=>{if(typeof v!=='string'||!/^\d+(\.\d+)?$/.test(v))throw new HttpError(400,'Invalid number');return v;}};
      if(name==='@/lib/server/uom')return{assertValidUom:async()=>{}};
      if(name==='@/lib/server/menu-images')return{deleteMenuImage:async()=>{}};
      if(name==='@/lib/server/pos-order-policy')return{productionStation:v=>v??'KITCHEN'};
      if(name.startsWith('@/'))return load('src/'+name.slice(2)+'.ts');
      if(name.startsWith('.'))return load(path.resolve(path.dirname(filename),name)+'.ts');
      return require(name);
    };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:local,Date:Clock,Intl,URL,Response,console});
    return module.exports;
  }
  const call=async(file,method,payload,id='dish')=>load(file)[method](new Request('http://local/api/menu-items?branchId=a',{method, ...(payload?{headers:{'content-type':'application/json'},body:JSON.stringify(payload)}:{})}),{params:Promise.resolve({id})});
  return{load,call,get state(){return state;},setActor:a=>actor={...actor,...a},setTime:t=>instant=t};
}
const list='src/app/api/menu-items/route.ts', detail='src/app/api/menu-items/[id]/route.ts', variants='src/app/api/menu-items/[id]/variants/route.ts', bom='src/app/api/bom-recipes/route.ts';
test('manager today flag expires at EAT rollover without changing permanent flags',async()=>{
  const h=harness();h.setActor({role:'BRANCH_MANAGER',branchId:'a'});
  assert.equal((await h.call(detail,'PATCH',{soldOutToday:true})).status,200);
  assert.equal(h.state.menuItems[0].soldOutOn,'2026-12-11');
  assert.equal(h.state.menuItems[0].isSellable,true);
  let data=await(await h.call(list,'GET')).json();assert.equal(data.menuItems[0].soldOutToday,true);
  h.setTime('2026-12-11T21:00:00Z');data=await(await h.call(list,'GET')).json();assert.equal(data.menuItems[0].soldOutToday,false);
  assert.equal(h.state.menuItems[0].soldOutOn,'2026-12-11','expiration is read-time, not a permanent write');
  assert.equal(h.state.menuItems[1].soldOutOn,null,'today flag never fans out');
});
test('permanent flags remain Owner-only; cross-branch and staff today writes fail',async()=>{
  const h=harness();h.setActor({role:'BRANCH_MANAGER',branchId:'a'});
  for(const field of ['isActive','isSellable'])assert.equal((await h.call(detail,'PATCH',{[field]:false})).status,403);
  assert.equal((await h.call(detail,'PATCH',{soldOutToday:true},'sibling')).status,403);
  h.setActor({role:'STAFF'});assert.equal((await h.call(detail,'PATCH',{soldOutToday:true})).status,403);
  assert.equal((await h.call(detail,'PATCH',{soldOutToday:'false'})).status,403);
  assert.equal(h.state.menuItems[0].isSellable,true);
});
test('cashier/waiter list excludes sold-out today and returns again after EAT midnight',async()=>{
  const h=harness();await h.call(detail,'PATCH',{soldOutToday:true});h.setActor({posOnly:true,branchId:'a'});
  assert.equal((await(await h.call(list,'GET')).json()).menuItems.length,0);
  h.setTime('2026-12-11T21:00:00Z');assert.equal((await(await h.call(list,'GET')).json()).menuItems.length,1);
});
test('real variant creates stable child price and independent executable stock recipe',async()=>{
  const h=harness();const response=await h.call(variants,'POST',{label:'Half',price:'6250.15',qtyMultiplier:'0.5'});assert.equal(response.status,201);
  const data=await response.json(),child=h.state.menuItems.find(i=>i.id===data.variant.variantMenuItemId);
  assert.equal(child.price,'6250.15');assert.equal(child.name,'Rice · Half');
  const childRecipe=h.state.bomRecipes.filter(r=>r.menuItemId===child.id);assert.equal(childRecipe[0].qtyPerUnit,'0.063');
  const {directRequirements,decimal}=h.load('src/lib/server/production-quantity.ts');
  assert.equal(decimal(directRequirements('a',childRecipe,[{menuItemId:child.id,quantity:'2'}]).raw.get('rice')),'0.126');
  assert.equal(h.state.bomRecipes.find(r=>r.menuItemId==='dish').qtyPerUnit,'0.125');
  const listData=await(await h.call(list,'GET')).json();assert.equal(listData.menuItems.find(i=>i.id===child.id).variantParentId,'dish');
  assert.equal((await h.call(variants,'POST',{label:'half',price:'6250.15',qtyMultiplier:'0.5'})).status,409);
  assert.equal(h.state.menuItemVariants.length,1,'retry cannot mint duplicate child identity');
});
test('variant invalid price and underflow reject atomically without rows',async()=>{
  for(const input of [{label:'Tiny',price:'1.001',qtyMultiplier:'1'},{label:'Tiny',price:'1',qtyMultiplier:'0.001'}]){
    const h=harness();assert.equal((await h.call(variants,'POST',input)).status,400);assert.equal(h.state.menuItems.length,2);assert.equal(h.state.bomRecipeHistory.length,0);
  }
});
test('recipe history preserves pre-edit source and sibling snapshots across edits',async()=>{
  const h=harness();const components=[{componentType:'RAW_MATERIAL',rawMaterialId:'rice',componentMenuItemId:null,qtyPerUnit:'0.4'}];
  let response=await h.call(bom,'PUT',{branchId:'a',menuItemId:'dish',components});assert.equal(response.status,200);
  assert.equal(h.state.bomRecipeHistory.length,2);assert.equal(h.state.bomRecipeHistory.find(r=>r.menuItemId==='dish').componentsSnapshot[0].qtyPerUnit,'0.125');
  assert.equal(h.state.bomRecipeHistory.find(r=>r.menuItemId==='sibling').componentsSnapshot[0].qtyPerUnit,'0.200');
  response=await h.call(bom,'PUT',{branchId:'a',menuItemId:'dish',components:[{...components[0],qtyPerUnit:'0.6'}]});assert.equal(response.status,200);
  assert.equal(h.state.bomRecipeHistory.length,4);assert.equal(h.state.bomRecipeHistory[0].componentsSnapshot[0].qtyPerUnit,'0.125');
});
test('rejected recipe replacement rolls back snapshots and current recipe',async()=>{
  const h=harness();const response=await h.call(bom,'PUT',{branchId:'a',menuItemId:'dish',components:[]});assert.equal(response.status,400);
  assert.equal(h.state.bomRecipeHistory.length,0);assert.equal(h.state.bomRecipes[0].qtyPerUnit,'0.125');
});
test('raw material retirement is Owner-only and keeps catalog and old recipe readable',async()=>{
  const h=harness(),route='src/app/api/raw-materials/route.ts';
  h.setActor({role:'BRANCH_MANAGER'});assert.equal((await h.call(route,'PATCH',{id:'rice',isActive:false})).status,403);
  h.setActor({role:'SUPER_ADMIN'});assert.equal((await h.call(route,'PATCH',{id:'rice',isActive:'false'})).status,400);
  assert.equal((await h.call(route,'PATCH',{id:'rice',isActive:false})).status,200);
  assert.equal(h.state.rawMaterials[0].isActive,false);assert.equal(h.state.bomRecipes[0].rawMaterialId,'rice');
  const data=await(await h.call(route,'GET')).json();assert.equal(data.rawMaterials[0].name,'Rice grain');assert.equal(data.rawMaterials[0].isActive,false);
});
test('single-row additions and deletions also preserve pre-edit history',async()=>{
  const h=harness();h.state.rawMaterials.push({id:'salt',name:'Salt',unit:'kg',isActive:true});
  const response=await h.call(bom,'POST',{branchId:'a',menuItemId:'dish',componentType:'RAW_MATERIAL',rawMaterialId:'salt',qtyPerUnit:'0.01',lockedByHq:false});assert.equal(response.status,201);
  assert.equal(h.state.bomRecipeHistory.length,2);assert.equal(h.state.bomRecipeHistory[0].componentsSnapshot.length,1);
  const row=await response.json();assert.equal((await h.call('src/app/api/bom-recipes/[id]/route.ts','DELETE',undefined,row.bomRecipe.id)).status,200);
  assert.equal(h.state.bomRecipeHistory.length,4);assert.equal(h.state.bomRecipeHistory[2].componentsSnapshot.length,2);
});
test('new inactive BOM selections are rejected but existing retired ingredients can be preserved',async()=>{
  const h=harness();h.state.rawMaterials[0].isActive=false;h.state.rawMaterials.push({id:'salt',name:'Salt',unit:'kg',isActive:false});
  const component={componentType:'RAW_MATERIAL',rawMaterialId:'rice',componentMenuItemId:null,qtyPerUnit:'0.2'};
  assert.equal((await h.call(bom,'PUT',{branchId:'a',menuItemId:'dish',components:[component]})).status,200);
  const before=h.state.bomRecipeHistory.length;
  assert.equal((await h.call(bom,'PUT',{branchId:'a',menuItemId:'dish',components:[component,{...component,rawMaterialId:'salt'}]})).status,400);
  assert.equal(h.state.bomRecipeHistory.length,before);
  assert.equal((await h.call(bom,'POST',{branchId:'a',menuItemId:'dish',componentType:'RAW_MATERIAL',rawMaterialId:'salt',qtyPerUnit:'0.01'})).status,400);
});
test('inactive materials are hidden only from new selection, not existing recipe display',()=>{
  const h=harness(),{selectableMaterials}=h.load('src/app/menu/menu-ui-helpers.ts');
  const materials=[{id:'old',name:'Old',isActive:false},{id:'new',name:'New',isActive:true}];
  assert.equal(selectableMaterials(materials).map(m=>m.id).join(','),'new');
  assert.equal(selectableMaterials(materials,'old').map(m=>m.id).join(','),'old,new');assert.equal(materials.length,2);
});
