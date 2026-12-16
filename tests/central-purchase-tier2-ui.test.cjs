const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),React=require('react');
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
const po={id:'po',poNumber:'PO1',vendorId:'v',vendor:'Vendor',status:'PARTIALLY_RECEIVED',valueTsh:'1000',billUploadedAt:null,materialReceivedAt:null,lines:[{id:'pl',rawMaterialId:'rice',qty:'100',rate:'10',remainingQty:'40.000',receivedQty:'60.000',acceptedQty:'55.000',warehouseId:'wh'}]};
const mainProps={warehouses:[{id:'wh',name:'Central',type:'CENTRAL'}],materials:[{id:'rice',name:'Rice',unit:'kg'}]};
function read(url){if(url.includes('/vendors'))return{vendors:[{id:'v',name:'Vendor',bankDetails:'BANK ACCOUNT 42',paymentTerms:'30 days',currency:'TZS'}]};if(url.includes('/requests'))return{centralPurchaseRequests:[{id:'req',warehouseId:'wh',status:'APPROVED',linesJson:[{rawMaterialId:'rice',qty:'100'}]}]};if(url.includes('/orders'))return{centralPurchaseOrders:[po]};return{centralGrns:[]};}

test('receipt UI uses server outstanding and stable line IDs; double-click and unknown retry preserve exact delivery',async()=>{
 const calls=[];let release;
 const h=harness('CentralPurchasePanel',async(url,init)=>{if(init){calls.push({url,body:init.body});if(calls.length===1)return new Promise((_,reject)=>release=()=>reject(new RequestJsonError('lost acknowledgement','unknown')));return{grn:{id:'saved'}};}return read(url)},mainProps);
 await h.flush();h.button('Receive remaining').props.onClick();
 let tree=h.render();assert.equal(h.nodes(tree,n=>n.props?.['aria-label']==='Actually received qty')[0].props.value,'40.000');
 h.nodes(tree,n=>n.props?.['aria-label']==='Batch number')[0].props.onChange({target:{value:'B2'}});
 const click=h.button('Confirm Receive').props.onClick,pending=click();await click();assert.equal(calls.length,1);
 release();await pending;h.render();await h.button('Retry saved receipt').props.onClick();
 assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);const body=JSON.parse(calls[0].body);assert.match(body.receiptId,/^[a-f0-9-]{36}$/);assert.equal(body.lines[0].poLineId,'pl');assert.equal(body.lines[0].qtyReceived,'40.000');
});

// Dec 2026 (Owner-requested): optional Expiry date / Non-expiring fields on
// the Receive dialog, so the batch born at Quality need not sit HELD until a
// separate Owner Verify Lot step.
test('Receive dialog has an optional Expiry date and Non-expiring checkbox, both submitted alongside qty/batchNo',async()=>{
 const calls=[];
 const h=harness('CentralPurchasePanel',async(url,init)=>{if(init){calls.push({url,body:init.body});return{grn:{id:'saved'}};}return read(url)},mainProps);
 await h.flush();h.button('Receive remaining').props.onClick();
 let tree=h.render();
 h.nodes(tree,n=>n.props?.['aria-label']==='Batch number')[0].props.onChange({target:{value:'B2'}});
 const expiryInput=h.nodes(tree,n=>n.type==='Input'&&n.props?.type==='date'&&/^Expiry date/.test(n.props?.['aria-label']||''))[0];
 assert.equal(expiryInput.props.value,'');
 expiryInput.props.onChange({target:{value:'2027-06-01'}});
 await h.button('Confirm Receive').props.onClick();
 const body=JSON.parse(calls[0].body);
 assert.equal(body.lines[0].expiryDate,'2027-06-01'); assert.equal(body.lines[0].nonExpiring,false);
});

test('Receive dialog: checking Non-expiring clears Expiry date, submits nonExpiring:true',async()=>{
 const calls=[];
 const h=harness('CentralPurchasePanel',async(url,init)=>{if(init){calls.push({url,body:init.body});return{grn:{id:'saved'}};}return read(url)},mainProps);
 await h.flush();h.button('Receive remaining').props.onClick();
 let tree=h.render();
 h.nodes(tree,n=>n.props?.['aria-label']==='Batch number')[0].props.onChange({target:{value:'B2'}});
 const nonExpiringCheckbox=h.nodes(tree,n=>n.props?.['aria-label']==='Non-expiring')[0];
 nonExpiringCheckbox.props.onChange({target:{checked:true}});
 tree=h.render();
 const expiryInput=h.nodes(tree,n=>n.type==='Input'&&n.props?.type==='date'&&/^Expiry date/.test(n.props?.['aria-label']||''))[0];
 assert.equal(expiryInput.props.disabled,true);
 await h.button('Confirm Receive').props.onClick();
 const body=JSON.parse(calls[0].body);
 assert.equal(body.lines[0].nonExpiring,true); assert.equal(body.lines[0].expiryDate,'');
});

test('Indent edit is hooked to PATCH with only material, quantity and destination',async()=>{
 const writes=[];const h=harness('CentralPurchasePanel',async(url,init)=>{if(init){writes.push({url,body:JSON.parse(init.body),method:init.method});return{};}return read(url)},mainProps);
 await h.flush();h.button('Edit').props.onClick();const tree=h.render();const form=h.nodes(tree,n=>n.type==='form').find(f=>h.text(f).includes('Save changes'));
 await form.props.onSubmit({preventDefault(){}});assert.equal(writes[0].url,'/api/central-purchase/requests/req');assert.equal(writes[0].method,'PATCH');assert.deepEqual(Object.keys(writes[0].body),['lines']);assert.equal('rate' in writes[0].body.lines[0],false);assert.equal('vendorId' in writes[0].body,false);
});

test('actual payment controls display selected vendor bank and payment terms and refresh after approval',async()=>{
 let status='PENDING',approved=0,paid=[];
 const props={po:{...po,status:'RECEIVED',materialReceivedAt:'2026-12-11',qualityPending:false},vendorDetails:{id:'v',name:'Vendor',bankDetails:'BANK ACCOUNT 42',paymentTerms:'30 days',currency:'TZS'},canPay:true,busy:false,uiText:s=>s,onApprovePayment:()=>{approved++;status='APPROVED'},onMarkPaid:(id,method)=>paid.push({id,method}),onDone:()=>{}};
 const h=harness('InvoiceInline',async()=>({match:{paymentStatus:status,matched:true}}),props);
 await h.flush();assert.match(h.text(h.render()),/BANK ACCOUNT 42/);assert.match(h.text(h.render()),/30 days/);
 h.button('Approve payment').props.onClick();assert.equal(approved,1);h.props({...props,po:{...props.po}});await h.flush();
 assert.match(h.text(h.render()),/BANK ACCOUNT 42/);h.nodes(h.render(),n=>n.type==='Select')[0].props.onChange({target:{value:'BANK_TRANSFER'}});h.button('Mark paid').props.onClick();assert.deepEqual(paid,[{id:'po',method:'BANK_TRANSFER'}]);
});

test('invoice waits for all delivery quality and does not pretend failed saves succeeded',async()=>{
 const props={po:{...po,status:'RECEIVED',materialReceivedAt:'2026-12-11',qualityPending:true},canPay:true,busy:false,uiText:s=>s,onDone:()=>{throw Error('should not refresh failed save')}};
 const h=harness('InvoiceInline',async()=>({match:null}),props,async()=>({ok:false,json:async()=>({error:'Quality must be recorded'})}));await h.flush();assert.match(h.text(h.render()),/every delivery/);assert.equal(h.button('Record invoice'),undefined);
 h.props({...props,po:{...props.po,qualityPending:false}});await h.flush();h.button('Record invoice').props.onClick();await h.nodes(h.render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});assert.match(h.text(h.render()),/Quality must be recorded/);
});
