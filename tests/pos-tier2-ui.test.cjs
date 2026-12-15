const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
let active, transport, actor;
const equal = (a,b) => a && b && a.length === b.length && a.every((v,i)=>Object.is(v,b[i]));
const React = {
  useState(value) { const r=active,i=r.cursor++; if (!(i in r.slots)) r.slots[i]=typeof value==='function'?value():value; return [r.slots[i],value=>r.slots[i]=typeof value==='function'?value(r.slots[i]):value]; },
  useRef(value) { const r=active,i=r.cursor++; return r.slots[i]??(r.slots[i]={current:value}); },
  useMemo(fn,deps) { const r=active,i=r.cursor++; if (!equal(r.slots[i]?.deps,deps)) r.slots[i]={deps,value:fn()}; return r.slots[i].value; },
  useCallback(fn,deps) { return React.useMemo(()=>fn,deps); },
  useEffect(fn,deps) { const r=active,i=r.cursor++; if(!equal(r.slots[i]?.deps,deps)){ const old=r.slots[i];r.slots[i]={deps};r.effects.push(()=>{old?.cleanup?.();r.slots[i].cleanup=fn();}); } },
};
const jsx=(type,props,key)=>({type,props:props??{},key});
class RequestJsonError extends Error { constructor(message,outcome,status){super(message);this.outcome=outcome;this.status=status;} }
const storage = new Map();
function load(relative) {
  const filename=path.resolve(__dirname,'..',relative), module={exports:{}};
  const mocks={
    react:React,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},
    '@/lib/current-user':{useCurrentUser:()=>actor,hasCurrentModule:(_, ...keys)=>actor.authenticated&&keys.some(key=>actor.moduleAccess.includes(key)),requestJson:(...args)=>transport(...args),RequestJsonError},
    '@/lib/current-branch':{useSelectedBranchId:()=> 'cv',useBranches:()=>({branches:[{id:'cv',name:'CV',operatingConcept:'CONVENTIONAL'}]})},
    '@/lib/utils':{formatInr:value=>'TSh '+value},'@/lib/ui-copy':{useUiCopy:()=>value=>value},
    '@/components/toast':{useToast:()=>({notify(){},notifyError(){},ToastHost:'ToastHost'})},
    '@/lib/shift-gate':{useShiftStatus:()=>({loading:false,error:'',pendingHandover:null}),ShiftHandoverGate:'ShiftHandoverGate'},
    '@/components/escalate-to-owner-button':{EscalateToOwnerButton:'EscalateToOwnerButton',isEscalatableError:()=>false},
    '@/lib/order-write-guard': relative.includes('order-write-guard')?{}:load('src/lib/order-write-guard.tsx'),
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{exports:module.exports,module,require:name=>mocks[name]??new Proxy({},{get:(_,key)=>key==='__esModule'?true:String(key)}),Date,Math,Number,String,JSON,URLSearchParams,Error,console,crypto:require('node:crypto').webcrypto,sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
  return module.exports;
}
class Harness {
  instances=new Map();
  render(fn,props={}) {
    const used=new Set(), effects=[];
    const visit=(element,p)=>{
      if(Array.isArray(element))return element.map((el,i)=>visit(el,p+'.'+i));
      if(!element||typeof element!=='object')return element;
      if(typeof element.type==='function') {
        const id=p+':'+(element.key??'');used.add(id);let r=this.instances.get(id);if(!r){r={slots:[],effects:[]};this.instances.set(id,r);} active=r;r.cursor=0;
        const result=element.type(element.props);active=null;effects.push(...r.effects.splice(0));return visit(result,id+'.child');
      }
      return {...element,props:{...element.props,children:visit(element.props.children,p+'.children')}};
    };
    const result=visit(jsx(fn,props),'root');
    for(const [id,r] of this.instances)if(!used.has(id)){r.slots.forEach(s=>s?.cleanup?.());this.instances.delete(id);}effects.forEach(fn=>fn());return result;
  }
}
function nodes(tree,predicate){const out=[];const walk=value=>{if(Array.isArray(value))return value.forEach(walk);if(!value||typeof value!=='object')return;if(predicate(value))out.push(value);walk(value.props?.children);};walk(tree);return out;}
function text(tree){if(Array.isArray(tree))return tree.map(text).join(' ');return tree&&typeof tree==='object'?text(tree.props?.children):tree==null?'':String(tree);}
function button(tree,label){const element=nodes(tree,node=>['button','Button'].includes(node.type)&&text(node)===label)[0];assert(element,'missing '+label);return element;}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const items=[{id:'available',branchId:'cv',name:'Available dish',price:'12.34',isActive:true,isSellable:true},{id:'off',branchId:'cv',name:'Unavailable dish',price:'10.00',isActive:false,isSellable:true}];
function reset(){storage.clear();actor={id:'cashier',role:'CASHIER',branchId:'cv',ready:true,authenticated:true,moduleAccess:['POS_CASHIER','POS_WAITER']};}

test('Tier2 menu: both tile and list modes keep unavailable dishes visible and disabled, allow removal from cart',()=>{
  reset();const picker=load('src/app/pos/menu-tile-picker.tsx').MenuTilePicker;
  for(const view of ['tiles','list']){
    const h=new Harness();let lines=[{menuItemId:'off',qty:1}];const props={items,view,lines,setLines:fn=>{lines=typeof fn==='function'?fn(lines):fn;},onViewChange(){}};
    const tree=h.render(picker,props);assert.match(text(tree),/Unavailable dish/);
    const unavailable=nodes(tree,node=>node.props['aria-label']==='Unavailable Unavailable dish')[0];assert.equal(unavailable.props.disabled,true);
    button(tree,'Remove unavailable item').props.onClick();assert.equal(lines.length,0);
    button(tree,'Add').props.onClick();assert.deepEqual(JSON.parse(JSON.stringify(lines)),[{menuItemId:'available',qty:1}]);
  }
});
test('Tier2: POS and Waiter fetch full menu rather than filtering unavailable dishes away',async()=>{
  for(const page of ['src/app/pos/page-content.tsx','src/app/waiter/page-content.tsx']){
    reset();transport=async url=>url.includes('menu-items')?{menuItems:items}:url.includes('currency')?{currencyRates:[]}:url.includes('lifecycle')?{drafts:[],orders:[],visibilityScope:'access-filtered',limit:100,truncated:false,capabilities:{canCashier:true,canCancel:false,canPrepare:false}}:{orders:[],visibilityScope:'access-filtered',salesSummary:{visibleTotal:'0',actualTotal:'0',privateTotal:'0'}};
    const pageModule=load(page),h=new Harness(),render=()=>h.render(pageModule.default);render();await tick();let tree=render();
    if(page.includes('/pos/')){const dialog=nodes(tree,n=>n.type==='Dialog'&&typeof n.props.onOpenChange==='function')[0];dialog.props.onOpenChange(true);tree=render();}
    const picker=nodes(tree,node=>node.type==='MenuTilePicker')[0];assert(picker,page+' picker mounted');assert.equal(picker.props.items.length,2);assert.equal(picker.props.items.find(item=>item.id==='off').isActive,false);
  }
});
test('Tier2 table grid shows explicit statuses and replays byte-identical unknown acknowledgment',async()=>{
  reset();const grid=load('src/app/pos/dining-table-grid.tsx').DiningTableGrid,h=new Harness();
  const rows=[{id:'dirty',tableNo:'T1',revision:1,evidence:'digest',status:'NEEDS_BUSSING'},{id:'free',tableNo:'T2',revision:2,evidence:'digest2',status:'FREE'},{id:'busy',tableNo:'T3',revision:1,evidence:'digest3',status:'OCCUPIED'}];
  const data={tables:rows,canConfigure:false,hasUnconfiguredTables:false};
  transport=async()=>data;const render=()=>h.render(grid,{branchId:'cv'});render();await tick();let tree=render();assert.match(text(tree),/Needs bussing/);assert.match(text(tree),/Free/);assert.match(text(tree),/Occupied/);assert.equal(nodes(tree,node=>['button','Button'].includes(node.type)&&text(node)==='I confirm table is clean').length,1);
  const writes=[];transport=async(url,init)=>{writes.push(init.body);throw new RequestJsonError('lost acknowledgment','unknown');};
  await button(tree,'I confirm table is clean').props.onClick();await tick();tree=render();assert.match(text(tree),/Outcome unknown/);assert.equal(button(tree,'I confirm table is clean').props.disabled,true);
  await button(tree,'Replay exact table action').props.onClick();await tick();assert.equal(writes[0],writes[1]);
  transport=async(url,init)=>init?{table:{id:'dirty',tableNo:'T1',revision:2,status:'FREE'}}:{...data,tables:rows.map(row=>row.id==='dirty'?{...row,status:'FREE',revision:2}:row)};
  await button(render(),'Replay exact table action').props.onClick();await tick();tree=render();assert.equal(nodes(tree,node=>['button','Button'].includes(node.type)&&text(node)==='Replay exact table action').length,0);assert.match(text(tree),/Table action confirmed/);
});
