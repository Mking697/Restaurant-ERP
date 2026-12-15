const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test'),ts=require('typescript'),path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../src/app/pos/page-content.tsx'),'utf8');
let actor,selected,active,transport,branches,shift;
const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));
const React={useState(v){const r=active,i=r.cursor++;if(!(i in r.slots))r.slots[i]=typeof v==='function'?v():v;return[r.slots[i],v=>r.slots[i]=typeof v==='function'?v(r.slots[i]):v];},useRef(v){const r=active,i=r.cursor++;return r.slots[i]??(r.slots[i]={current:v});},useCallback(fn,deps){const r=active,i=r.cursor++;if(!same(r.slots[i]?.deps,deps))r.slots[i]={fn,deps};return r.slots[i].fn;},useEffect(fn,deps){const r=active,i=r.cursor++;if(!same(r.slots[i]?.deps,deps)){const old=r.slots[i];r.slots[i]={deps};r.effects.push(()=>{old?.cleanup?.();r.slots[i].cleanup=fn();});}}};
class Runner{slots=[];effects=[];render(fn){active=this;this.cursor=0;const v=fn();active=null;this.effects.splice(0).forEach(fn=>fn());return v;}unmount(){this.slots.forEach(s=>s?.cleanup?.());}}
class RequestJsonError extends Error{constructor(message,outcome){super(message);this.outcome=outcome;}}
const jsx=(type,props,key)=>({type,props:props??{},key});
const mocks={react:React,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'@/lib/current-user':{useCurrentUser:()=>actor,hasCurrentModule:()=>actor.authenticated,requestJson:(...a)=>transport(...a),RequestJsonError},'@/lib/current-branch':{useSelectedBranchId:()=>selected,useBranches:()=>({branches})},'@/lib/ui-copy':{useUiCopy:()=>x=>x},'@/lib/utils':{formatInr:n=>'TSh '+n},'@/lib/shift-gate':{useShiftStatus:()=>shift,ShiftHandoverGate:'ShiftHandoverGate'},'@/components/toast':{useToast:()=>({notify:()=>{},notifyError:()=>{},ToastHost:()=>null})},'@/components/escalate-to-owner-button':{EscalateToOwnerButton:'EscalateToOwnerButton',isEscalatableError:()=>false}};
const mod={};vm.runInNewContext(ts.transpileModule(source+'\nexport { ScopedPos };',{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText,{exports:mod,require:n=>mocks[n]??new Proxy({},{get:(_,k)=>k==='__esModule'?true:String(k)}),Error,Number,JSON,Date,console});
const nodes=(tree,p)=>{const out=[];function walk(x){if(Array.isArray(x))return x.forEach(walk);if(!x||typeof x!=='object')return;if(p(x))out.push(x);walk(x.props?.children);}walk(tree);return out;};
const text=t=>JSON.stringify(t);
const buttons=(t,s)=>nodes(t,x=>x.type==='Button'&&(x.props.children===s||(s==='New Order'&&Array.isArray(x.props.children)&&x.props.children.includes(s))));
const dialog=(t,title)=>nodes(t,x=>x.type==='Dialog'&&nodes(x,y=>y.type==='DialogTitle'&&y.props.children===title).length)[0];
const visible=(tree)=>{function walk(x){if(Array.isArray(x))return x.map(walk);if(!x||typeof x!=='object')return x;if(x.type==='Dialog'&&!x.props.open)return null;return {...x,props:{...x.props,children:walk(x.props?.children)}};}return walk(tree);};
const row={id:'order-a',branchId:'A',operatingConcept:'CONVENTIONAL',orderNumber:'SALE-1',channel:'DINE_IN',counterNo:'COUNTER_1',tableNo:'T1',totalAmount:'25',tenderType:'CASH',tenderCurrencyCode:'INR',status:'OPEN',createdAt:'2026-10-27',ownerOnly:false};
const ownerData={orders:[row],visibilityScope:'actual',salesSummary:{visibleTotal:'25',actualTotal:'25',privateTotal:'0'}};
const tick=()=>new Promise(r=>setImmediate(r));
async function setup({scope='A',concept='FAST_FOOD',role='SUPER_ADMIN',data=ownerData}={}){actor={id:'owner',role,branchId:'A',authenticated:true,moduleAccess:[]};selected=scope;branches=[{id:'A',name:'Branch A',operatingConcept:concept},{id:'B',name:'Branch B',operatingConcept:'FAST_FOOD'}];shift={loading:false,error:'',pendingHandover:null};transport=async url=>url.includes('menu-items')?{menuItems:[{id:scope+'-dish',branchId:scope,name:'Dish '+scope,isActive:true,isSellable:true,price:'25'}]}:url.includes('currency')?{currencyRates:[]}:data;
const wrapper=new Runner();let child=new Runner(),key;const h={render(){const el=wrapper.render(mod.default);if(key!==undefined&&key!==el.key){child.unmount();child=new Runner();}key=el.key;return child.render(()=>el.type(el.props));},wrapper};h.render();await tick();h.render();return h;}
function openAction(h,mode){const list=nodes(h.render(),n=>n.type==='TableRow'&&text(n).includes('SALE-1'))[0];const b=buttons(list,mode)[0];assert(b,'order snapshot must expose '+mode);b.props.onClick();
  // Dec 2026 fix: the Add-items dialog no longer pre-populates one line;
  // click "Add Item Line" once to populate it, matching the real required click.
  if(mode==='Add items'){const d0=dialog(h.render(),mode);const addLine=buttons(d0,'Add Item Line')[0];if(addLine&&!addLine.props.disabled)addLine.props.onClick();}
  return dialog(h.render(),mode);}
test('snapshot preserves conventional actions after branch concept changes; All or other branch requires explicit target branch',async()=>{
for(const scope of ['all','B','A']){const h=await setup({scope});const d=openAction(h,'Add items');assert(d.props.open);if(scope!=='A'){assert.match(text(d),/Select.*Branch A.*branch/i);assert.equal(buttons(d,'Add items')[0].props.disabled,true);let posts=0;transport=async()=>{posts++;return {}};await buttons(d,'Add items')[0].props.onClick();assert.equal(posts,0);}else{assert.equal(buttons(d,'Add items')[0].props.disabled,false);assert.match(text(d),/A-dish/);}}
});
test('settlement receipt is visible after mutation dialog closes; add-lines displays fresh KOT and BOT',async()=>{
for(const mode of ['Settle order','Add items']){const h=await setup();const d=openAction(h,mode);const receipt={receiptNumber:'RCP-1',lines:[{name:'Receipt marker',qty:1,lineTotal:'25'}],subtotal:'25',taxAmount:'0',totalAmount:'25',vat:{rates:[]},currency:null};const data={order:{id:row.id,orderNumber:row.orderNumber,status:mode==='Add items'?'OPEN':'PAID'},tickets:mode==='Add items'?[{ticketNumber:'KOT-new',ticketType:'KOT',lines:[{name:'Soup',qty:1}]},{ticketNumber:'BOT-new',ticketType:'BOT',lines:[{name:'Tea',qty:2}]}]:[],receipt:mode==='Settle order'?receipt:null,inventoryDeducted:[]};transport=async(url,init)=>init?.method==='POST'?data:ownerData;await buttons(d,mode)[0].props.onClick();const tree=visible(h.render());assert.equal(dialog(h.render(),mode).props.open,false);assert.match(text(tree),mode==='Settle order'?/Receipt marker/:/KOT-new/);if(mode==='Settle order'){assert.match(text(tree),/No additional stock deducted at settlement/);assert.doesNotMatch(text(tree),/none \(no BOM configured\)/);}if(mode==='Add items')assert.match(text(tree),/BOT-new/);}
});
test('open-order mutation has synchronous double-click exclusion',async()=>{
for(const mode of ['Add items','Settle order']){const h=await setup();const d=openAction(h,mode);let writes=0,release;transport=async()=>{writes++;return new Promise(r=>release=r);};const save=buttons(d,mode)[0].props.onClick;const pending=save();const duplicate=save();assert.equal(writes,1);release({order:{orderNumber:row.orderNumber},tickets:[],inventoryDeducted:[]});transport=async()=>ownerData;await Promise.all([pending,duplicate]);}
});
test('unknown create/add/settle retains exact replay and original scope across attempted close and branch changes',async()=>{
for(const mode of ['New Order','Add items','Settle order']){const h=await setup();let d;if(mode==='New Order'){d=dialog(h.render(),mode);d.props.onOpenChange(true);
  // Dec 2026 fix: New Order no longer pre-populates an item; select one explicitly.
  nodes(h.render(),n=>n.type==='MenuTilePicker')[0].props.setLines([{menuItemId:'A-dish',qty:1}]);
  d=dialog(h.render(),mode);
  // Dec 2026 fix: FAST_FOOD New Order's "Review Bill" only enters the bill
  // preview stage (no network yet); "Payment Received" actually submits.
  buttons(d,'Review Bill')[0].props.onClick();
  d=dialog(h.render(),mode);}else d=openAction(h,mode);const writes=[];transport=async(url,init)=>{if(init?.method==='POST'){writes.push({url,body:JSON.parse(init.body)});throw new RequestJsonError('lost ack','unknown');}return ownerData;};await buttons(d,mode==='New Order'?'Payment Received':mode)[0].props.onClick();d=dialog(h.render(),mode);d.props.onOpenChange(false);assert.equal(dialog(h.render(),mode).props.open,true);selected='B';let tree=h.render();d=dialog(tree,mode);assert.equal(d.props.open,true,'branch selection must not discard uncertain intent');assert.match(text(d),/Branch A.*(replay|pending|outcome)|(?:replay|pending|outcome).*Branch A/i);assert.equal(buttons(tree,'New Order')[0].props.disabled,true);await buttons(d,'Connection lost — tap to confirm (safe, no double charge)')[0].props.onClick();assert.equal(writes.length,2);assert.deepEqual(writes[1],writes[0]);}
});
function editableStates(tree){const out=[];function walk(x,disabled=false){if(Array.isArray(x))return x.forEach(n=>walk(n,disabled));if(!x||typeof x!=='object')return;const off=disabled||x.props?.disabled===true;if(['select','input','textarea','Select','Input'].includes(x.type))out.push(off);walk(x.props?.children,off);}walk(tree);return out;}
test('unknown intent freezes editable fields and mutation targets even after a later replay rejection',async()=>{
for(const mode of ['New Order','Add items','Settle order']){const h=await setup();let d;if(mode==='New Order'){dialog(h.render(),mode).props.onOpenChange(true);
  // Dec 2026 fix: New Order no longer pre-populates an item; select one explicitly.
  nodes(h.render(),n=>n.type==='MenuTilePicker')[0].props.setLines([{menuItemId:'A-dish',qty:1}]);
  d=dialog(h.render(),mode);
  // Dec 2026 fix: FAST_FOOD New Order's "Review Bill" only enters the bill
  // preview stage (no network yet); "Payment Received" actually submits.
  buttons(d,'Review Bill')[0].props.onClick();
  d=dialog(h.render(),mode);}else d=openAction(h,mode);transport=async()=>{throw new RequestJsonError('lost ack','unknown')};await buttons(d,mode==='New Order'?'Payment Received':mode)[0].props.onClick();let tree=h.render();d=dialog(tree,mode);
  // Dec 2026: the FAST_FOOD New Order bill-preview stage has no editable
  // select/input/textarea fields at all (it's a read-only summary) -- so
  // there's nothing to find frozen there; Add items/Settle order still
  // have real editable fields that must freeze.
  if (mode !== "New Order") assert(editableStates(d).length>0);
  assert(editableStates(d).every(Boolean),'uncertain intent must not remain editable');const listRow=nodes(tree,n=>n.type==='TableRow'&&text(n).includes('SALE-1'))[0];for(const action of ['Add items','Settle order']){const b=buttons(listRow,action)[0];assert.equal(b.props.disabled,true);b.props.onClick();assert(dialog(h.render(),mode).props.open);}transport=async()=>{throw new RequestJsonError('Denied','rejected')};await buttons(dialog(h.render(),mode),'Connection lost — tap to confirm (safe, no double charge)')[0].props.onClick();d=dialog(h.render(),mode);assert(editableStates(d).every(Boolean),'later rejection cannot resolve an earlier unknown outcome');assert.equal(buttons(d,'Connection lost — tap to confirm (safe, no double charge)')[0].props.disabled,false);}
});
test('new-order success closes the modal so its verified receipt is not hidden behind it',async()=>{
const h=await setup();dialog(h.render(),'New Order').props.onOpenChange(true);
// Dec 2026 fix: New Order no longer pre-populates an item; select one explicitly.
nodes(h.render(),n=>n.type==='MenuTilePicker')[0].props.setLines([{menuItemId:'A-dish',qty:1}]);
// Dec 2026 fix: FAST_FOOD New Order's "Review Bill" only enters the bill
// preview stage (no network yet); "Payment Received" actually submits.
buttons(dialog(h.render(),'New Order'),'Review Bill')[0].props.onClick();
const receipt={order:{orderNumber:row.orderNumber,status:'PAID'},kot:[],receipt:{receiptNumber:'RCP-NEW',lines:[],subtotal:'25',taxAmount:'0',totalAmount:'25',vat:{rates:[]},currency:null},inventoryDeducted:[],whatsapp:{attempted:false,sent:false}};transport=async(url,init)=>init?.method==='POST'?receipt:ownerData;await buttons(dialog(h.render(),'New Order'),'Payment Received')[0].props.onClick();assert.equal(dialog(h.render(),'New Order').props.open,false);assert.match(text(visible(h.render())),/RCP-NEW/);
});
test('authority changes discard pending UI scope instead of reviving another session intent',async()=>{
const h=await setup();const d=openAction(h,'Add items');transport=async()=>{throw new RequestJsonError('lost ack','unknown')};await buttons(d,'Add items')[0].props.onClick();selected='B';actor={...actor,id:'second'};h.render();actor={...actor,id:'owner'};const tree=h.render();assert.equal(nodes(tree,n=>n.type==='ShiftHandoverGate')[0].props.branchId,'B');assert(!text(tree).includes('Connection lost — tap to confirm (safe, no double charge)'));
});
test('staff settlement result remains access-filtered and disappears on an access-rechecking reload',async()=>{
const data={orders:[row],visibilityScope:'access-filtered',salesSummary:{visibleTotal:'25'}};const h=await setup({role:'CASHIER',data});const d=openAction(h,'Settle order');assert(!text(h.render()).includes('Make Owner-only'));const receipt={order:{orderNumber:row.orderNumber,status:'PAID'},receipt:{lines:[{name:'Staff receipt',qty:1,lineTotal:'25'}],subtotal:'25',taxAmount:'0',totalAmount:'25',vat:{rates:[]},currency:null},inventoryDeducted:[]};transport=async(url,init)=>init?.method==='POST'?receipt:data;await buttons(d,'Settle order')[0].props.onClick();assert.match(text(visible(h.render())),/Staff receipt/);transport=async()=>({...data,orders:[],salesSummary:{visibleTotal:'0'}});await buttons(h.render(),'Reload orders')[0].props.onClick();assert(!text(h.render()).includes('Staff receipt'));assert(!text(h.render()).includes('Actual sales'));
});
test('shift failures block both open-order writes and revoked permission hides POS actions',async()=>{
for(const mode of ['Add items','Settle order']){const h=await setup();openAction(h,mode);let writes=0;transport=async()=>{writes++;return {}};for(const state of [{loading:true,error:'',pendingHandover:null},{loading:false,error:'Shift unavailable',pendingHandover:null},{loading:false,error:'',pendingHandover:{id:'pending'}}]){shift=state;const d=dialog(h.render(),mode);assert.equal(buttons(d,mode)[0].props.disabled,true);await buttons(d,mode)[0].props.onClick();}assert.equal(writes,0);actor={...actor,authenticated:false};assert.match(text(h.render()),/POS \/ Cashier permission is required/);assert.equal(buttons(visible(h.render()),'New Order').length,0);}
});
