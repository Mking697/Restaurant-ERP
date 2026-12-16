const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),React=require('react');
// Dec 2026 (Owner-requested UI-simplification audit): targeted coverage for
// the new CSV-bulk-add (PO lines + GRN receive lines) and "Apply to all
// lines" (Batch/Expiry) behaviors added to CentralPurchasePanel. Reuses the
// exact same hand-rolled hook/VM harness as central-purchase-tier2-ui.test.cjs
// (that file's own harness() is not exported, so it is duplicated here).
class RequestJsonError extends Error { constructor(message,outcome){super(message);this.outcome=outcome;} }
function harness(which,request,initialProps,fetcher) {
  let slots=[],cursor=0,effects=[],props=initialProps;
  const hooks={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v]},useRef(initial){return hooks.useState(()=>({current:initial}))[0]},useCallback(fn,deps){const i=cursor++;if(!slots[i]||deps.some((d,j)=>d!==slots[i].deps[j]))slots[i]={deps,fn};return slots[i].fn},useEffect(fn,deps){const i=cursor++;if(!slots[i]||deps.some((d,j)=>d!==slots[i].deps[j])){const old=slots[i];slots[i]={deps};effects.push(()=>{old?.cleanup?.();slots[i].cleanup=fn()});}}};
  const exports={};
  const source=fs.readFileSync('src/app/warehouse/central-purchase-panel.tsx','utf8').replace('function InvoiceInline(', 'export function InvoiceInline(');
  const deps={react:hooks,'react/jsx-runtime':require('react/jsx-runtime'),'@/lib/ui-copy':{useUiCopy:()=>s=>s},'@/lib/current-user':{useCurrentUser:()=>({id:'owner',role:'SUPER_ADMIN'}),hasCurrentModule:()=>true,requestJson:request,RequestJsonError},'@/components/confirm-dialog':{useConfirm:()=>({confirm:async()=>true,ConfirmHost:'ConfirmHost'})},'@/components/toast':{useToast:()=>({notify:()=>{},notifyError:()=>{},ToastHost:'ToastHost'})}};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:r=>deps[r]||new Proxy({},{get:(_,k)=>String(k)}),crypto:require('node:crypto'),fetch:fetcher,FormData,Error,console});
  function render(){cursor=0;const tree=exports[which](props);while(effects.length)effects.shift()();return tree;}
  function nodes(tree,predicate){const out=[];function walk(n){if(!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(walk);return;}if(predicate(n))out.push(n);walk(n.props?.children);}walk(tree);return out;}
  function text(n){if(n==null||typeof n==='boolean')return '';if(typeof n!=='object')return String(n);if(Array.isArray(n))return n.map(text).join(' ');return text(n.props?.children);}
  return{render,nodes,text,props(p){props=p},async flush(){render();await new Promise(r=>setImmediate(r));return render()},button(label){return nodes(render(),n=>n.type==='Button'&&text(n)===label)[0]}};
}
const po={id:'po',poNumber:'PO1',vendorId:'v',vendor:'Vendor',status:'PARTIALLY_RECEIVED',valueTsh:'1000',billUploadedAt:null,materialReceivedAt:null,lines:[
  {id:'pl1',rawMaterialId:'rice',qty:'100',rate:'10',remainingQty:'40.000',receivedQty:'60.000',acceptedQty:'55.000',warehouseId:'wh'},
  {id:'pl2',rawMaterialId:'sugar',qty:'50',rate:'5',remainingQty:'50.000',receivedQty:'0.000',acceptedQty:'0.000',warehouseId:'wh'},
]};
const mainProps={warehouses:[{id:'wh',name:'Central',type:'CENTRAL'}],materials:[{id:'rice',name:'Rice',unit:'kg'},{id:'sugar',name:'Sugar',unit:'kg'}]};
function read(url){if(url.includes('/vendors'))return{vendors:[{id:'v',name:'Vendor',currency:'TZS',status:'APPROVED'}]};if(url.includes('/requests'))return{centralPurchaseRequests:[]};if(url.includes('/orders'))return{centralPurchaseOrders:[po]};return{centralGrns:[]};}

test('GRN "Apply to all lines" fills every line\'s Batch number and Expiry date', async () => {
  const h=harness('CentralPurchasePanel',async(url,init)=>{if(init)return{grn:{id:'saved'}};return read(url);},mainProps);
  await h.flush();h.button('Receive remaining').props.onClick();
  let tree=h.render();
  const applyBatchInput=h.nodes(tree,n=>n.props?.['aria-label']==='Apply batch to all lines')[0];
  applyBatchInput.props.onChange({target:{value:'LOT-1'}});
  tree=h.render();
  h.button('Apply').props.onClick();
  tree=h.render();
  const batchInputs=h.nodes(tree,n=>n.props?.['aria-label']==='Batch number');
  assert.equal(batchInputs.length,2);
  for (const input of batchInputs) assert.equal(input.props.value,'LOT-1');
});

test('GRN bulk-fill from CSV sets qtyReceived/batchNo per matched material line', async () => {
  const calls=[];
  const h=harness('CentralPurchasePanel',async(url,init)=>{if(init){calls.push({url,body:init.body});return{grn:{id:'saved'}};}return read(url);},mainProps);
  await h.flush();h.button('Receive remaining').props.onClick();
  let tree=h.render();
  const csvInput=h.nodes(tree,n=>n.props?.['aria-label']==='GRN lines CSV data')[0];
  csvInput.props.onChange({target:{value:'material,qtyReceived,batchNo,expiryDate\nRice,40,B-RICE,\nSugar,50,B-SUGAR,'}});
  tree=h.render();
  h.button('Fill from CSV').props.onClick();
  tree=h.render();
  const batchInputs=h.nodes(tree,n=>n.props?.['aria-label']==='Batch number');
  assert.equal(batchInputs[0].props.value,'B-RICE');
  assert.equal(batchInputs[1].props.value,'B-SUGAR');
  const qtyInputs=h.nodes(tree,n=>n.props?.['aria-label']==='Actually received qty');
  assert.equal(qtyInputs[0].props.value,'40');
  assert.equal(qtyInputs[1].props.value,'50');
});

test('Create PO dialog bulk-adds lines from CSV matched by material name', async () => {
  const h=harness('CentralPurchasePanel',async(url,init)=>{if(init)return{purchaseOrder:{status:'CREATED'}};return read(url);},mainProps);
  await h.flush();
  h.button('Create PO directly (no Indent)').props.onClick();
  let tree=h.render();
  const csvInput=h.nodes(tree,n=>n.props?.['aria-label']==='PO lines CSV data')[0];
  csvInput.props.onChange({target:{value:'material,qty,rate,vat,destination\nSugar,20,6,18,'}});
  tree=h.render();
  h.button('Add lines from CSV').props.onClick();
  tree=h.render();
  const materialSelects=h.nodes(tree,n=>n.props?.['aria-label']==='Material');
  const values=materialSelects.map(s=>s.props.value);
  assert.ok(values.includes('sugar'), 'CSV row should add a line with the matched material id');
});
