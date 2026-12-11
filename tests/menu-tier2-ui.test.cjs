const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
class RequestJsonError extends Error{constructor(message,outcome){super(message);this.outcome=outcome;}}
function ui(file,name,props,request){
  let slots=[],cursor=0,effects=[];
  const React={useState(init){const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return[slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v];},useRef(v){return React.useState(()=>({current:v}))[0];},useEffect(fn,deps){const i=cursor++;if(!slots[i]||deps.some((x,k)=>x!==slots[i].deps[k])){const old=slots[i];slots[i]={deps};effects.push(()=>{old?.cleanup?.();slots[i].cleanup=fn();});}}};
  const module={exports:{}};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{module,exports:module.exports,Date,encodeURIComponent,require:n=>{if(n==='react')return React;if(n==='react/jsx-runtime')return require(n);if(n==='@/components/ui/button')return{Button:'Button'};if(n==='@/lib/current-user')return{requestJson:request,RequestJsonError};throw Error(n);}});
  let tree;const render=()=>{cursor=0;tree=module.exports[name](props);return tree;};
  const walk=node=>Array.isArray(node)?node.flatMap(walk):node&&typeof node==='object'?[node,...walk(node.props?.children)]:[];
  const all=(node=tree)=>walk(node);
  const text=node=>Array.isArray(node)?node.map(text).join(' '):node&&typeof node==='object'?text(node.props?.children):String(node??'');
  const button=label=>{render();const found=all().find(n=>n.type==='Button'&&text(n)===label);assert.ok(found,label);return found;};
  const flush=async()=>{render();for(const effect of effects.splice(0))effect();await new Promise(r=>setImmediate(r));render();};
  render();return{render,all,text,button,flush,change(label,value){render();const field=all().find(n=>n.type==='label'&&text(n).startsWith(label));assert.ok(field,label);all(field).find(n=>n.type==='input').props.onChange({target:{value}});render();}};
}
const item={id:'dish',name:'Rice',price:'100.25',soldOutToday:false};
test('Owner material status has a real toggle and excludes same-tick double writes',async()=>{
  let release;const calls=[];const materials=[{id:'rice',name:'Rice',unit:'kg',isActive:true}];
  const h=ui('src/app/menu/material-status-panel.tsx','MaterialStatusPanel',{materials,onSaved:async()=>{materials[0].isActive=false;}},(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return new Promise(r=>release=r);});
  const toggle=h.button('Mark inactive').props.onClick;const pending=toggle();await toggle();assert.equal(calls.length,1);assert.deepEqual(calls[0].body,{id:'rice',isActive:false});release({});await pending;
  assert.ok(h.button('Reactivate'));assert.match(h.text(h.render()),/Inactive/);
});
test('manager today UI sends dated-intent flag only, never permanent false',async()=>{
  const calls=[];const h=ui('src/app/menu/today-availability.tsx','TodayAvailability',{item,onSaved:async()=>{}},async(url,init)=>{calls.push(JSON.parse(init.body));});
  await h.button('Sold out today (EAT)').props.onClick();assert.deepEqual(calls,[{soldOutToday:true}]);
});
test('variant form submits exact decimal price and creation multiplier to real-dish API',async()=>{
  const calls=[];const h=ui('src/app/menu/variant-panel.tsx','VariantPanel',{item,onSaved:async()=>{}},async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});});
  h.change('Variant label','Half');h.change('Variant price (TSh)','50.15');h.change('Initial recipe multiplier','0.5');
  await h.all().find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
  assert.deepEqual(calls,[{url:'/api/menu-items/dish/variants',body:{label:'Half',price:'50.15',qtyMultiplier:'0.5'}}]);
});
test('history UI fetches actual read API and renders retired material names and pre-edit quantities',async()=>{
  const calls=[];const props={itemId:'dish',materials:[{id:'old',name:'Retired grain',unit:'kg',isActive:false}],items:[]};
  const h=ui('src/app/menu/recipe-history.tsx','RecipeHistory',props,async url=>{calls.push(url);return{history:[{id:'revision',actorName:'Manager',createdAt:'2026-12-11T20:00:00Z',componentsSnapshot:[{id:'oldrow',componentType:'RAW_MATERIAL',rawMaterialId:'old',qtyPerUnit:'0.125'}]}]};});
  await h.flush();assert.equal(calls[0],'/api/bom-recipes/history?menuItemId=dish');const text=h.text(h.render());assert.match(text,/Retired grain/);assert.match(text,/0.125/);assert.match(text,/Manager/);
});
test('unknown today write permits read recovery only before another toggle',async()=>{
  let calls=0;const h=ui('src/app/menu/today-availability.tsx','TodayAvailability',{item,onSaved:async()=>{}},async()=>{calls++;throw new RequestJsonError('Lost response','unknown');});
  await h.button('Sold out today (EAT)').props.onClick();assert.equal(h.button('Sold out today (EAT)').props.disabled,true);
  await h.button('Sold out today (EAT)').props.onClick();assert.equal(calls,1);
  await h.button('Reload availability').props.onClick();assert.equal(h.button('Sold out today (EAT)').props.disabled,false);
});
