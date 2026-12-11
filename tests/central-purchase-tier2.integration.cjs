// Real HTTP + PostgreSQL acceptance using the production route handlers.
// A loopback test adapter replaces only the Next HTTP listener, not auth,
// mutate/transactions, schemas, services, inventory, invoices, or accounting.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http'),ts=require('typescript'),Module=require('node:module');
assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGPORT,'5551');assert.equal(process.env.PGDATABASE,'restaurant_erp_central_tier2_qa');
assert.equal(process.env.CENTRAL_TIER2_QA,'YES');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const original=Module._load;Module._load=function(r,p,main){return original.call(this,r.startsWith('@/')?path.join(__dirname,'../src',r.slice(2)):r,p,main)};
const {db}=require('../src/db/client.ts');const pool=db.$client;
const prefix='/api/central-purchase';
const routeFiles=[[/^\/requests$/,'requests/route.ts'],[/^\/requests\/([^/]+)$/,'requests/[id]/route.ts'],[/^\/orders$/,'orders/route.ts'],[/^\/orders\/([^/]+)\/receive$/,'orders/[id]/receive/route.ts'],[/^\/orders\/receive-batch$/,'orders/receive-batch/route.ts'],[/^\/grns\/([^/]+)\/quality$/,'grns/[id]/quality/route.ts'],[/^\/orders\/([^/]+)\/invoice$/,'orders/[id]/invoice/route.ts'],[/^\/orders\/([^/]+)\/invoice\/resubmit$/,'orders/[id]/invoice/resubmit/route.ts'],[/^\/orders\/([^/]+)\/three-way\/approve$/,'orders/[id]/three-way/approve/route.ts'],[/^\/orders\/([^/]+)\/three-way\/paid$/,'orders/[id]/three-way/paid/route.ts']];
let origin,token=crypto.randomBytes(32).toString('hex'),checks=0;
const check=(condition,label)=>{assert.ok(condition,label);checks++;};
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,origin);const entry=routeFiles.map(([pattern,file])=>({match:u.pathname.slice(prefix.length).match(pattern),file})).find(x=>x.match);if(!entry){res.writeHead(404).end();return;}const chunks=[];for await(const chunk of req)chunks.push(chunk);const request=new Request(u,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});const route=require(path.join(__dirname,'../src/app/api/central-purchase',entry.file));const response=await route[req.method](request,{params:Promise.resolve({id:entry.match[1]})});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch(e){console.error(e);res.writeHead(500).end(JSON.stringify({error:e.message}));}});
async function call(method,url,input){const headers={cookie:`restaurant_session=${token}`,origin};let body;if(input instanceof FormData)body=input;else if(input!==undefined){headers['content-type']='application/json';body=JSON.stringify(input);}const response=await fetch(origin+prefix+url,{method,headers,body});return{status:response.status,data:await response.json()};}
const json=(response,status,label)=>{assert.equal(response.status,status,`${label}: ${JSON.stringify(response.data)}`);checks++;return response.data;};
async function main(){
 const actual=(await pool.query('select current_database() name')).rows[0].name;assert.equal(actual,process.env.PGDATABASE);
 check((await pool.query('select count(*) n from users')).rows[0].n==='0','fresh disposable DB');
 await pool.query(`insert into users(id,name,role,status,module_access) values('qa-owner','QA Owner','SUPER_ADMIN','Active','{}'); insert into warehouses(id,name,type) values('qa-wh','QA Central','CENTRAL'); insert into raw_materials(id,name,unit) values('qa-rice','QA Rice','kg'); insert into vendors(id,name,phone_e164,status,scope,bank_details,payment_terms) values('qa-vendor','QA Vendor','+255700000011','APPROVED','CENTRAL','BANK 42','30 days'); insert into ledger_accounts(id,code,name,type) values('qa-inventory','1200','HQ Inventory','ASSET'),('qa-payable','2050','HQ Payable','LIABILITY'),('qa-bank','1020','Bank','ASSET'),('qa-cash','1000','Cash','ASSET');`);
 await pool.query(`insert into sessions(token_hash,user_id,token_version,expires_at) values($1,'qa-owner','0',now()+interval '1 hour')`,[crypto.createHash('sha256').update(token).digest('hex')]);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin=`http://127.0.0.1:${server.address().port}`;process.env.APP_ORIGIN=origin;
 const req=json(await call('POST','/requests',{warehouseId:'qa-wh',lines:[{rawMaterialId:'qa-rice',qty:'100'}]}),201,'create quantity Indent').request;
 const edited=json(await call('PATCH',`/requests/${req.id}`,{lines:[{rawMaterialId:'qa-rice',qty:'100',rate:'999'}]}),200,'edit quantity Indent').request;
 check(edited.status==='APPROVED'&&edited.valueTsh==='0.00'&&edited.vendorId===null&&edited.linesJson[0].rate==='0','Indent remains quantity-only');
 const po=json(await call('POST','/orders',{warehouseId:'qa-wh',vendorId:'qa-vendor',requestIds:[req.id],lines:[{rawMaterialId:'qa-rice',qty:'100',rate:'10'}]}),201,'create PO').purchaseOrder;
 json(await call('PATCH',`/requests/${req.id}`,{lines:[{rawMaterialId:'qa-rice',qty:'200'}]}),409,'consumed edit blocked');
 const line=(await pool.query('select id from central_purchase_order_lines where po_id=$1',[po.id])).rows[0];
 const delivery=(qty,batch,id=crypto.randomUUID())=>({receiptId:id,lines:[{poLineId:line.id,rawMaterialId:'qa-rice',qtyReceived:qty,batchNo:batch,note:''}]});
 const firstInput=delivery('60','B1');
 const concurrent=await Promise.all([call('POST',`/orders/${po.id}/receive`,firstInput),call('POST',`/orders/${po.id}/receive`,firstInput)]);
 const first=json(concurrent[0],201,'first receipt').grn;json(concurrent[1],201,'concurrent exact replay');
 check((await pool.query('select count(*) n from central_grns where po_id=$1',[po.id])).rows[0].n==='1','one first GRN after concurrent replay');
 check((await pool.query('select status from central_purchase_orders where id=$1',[po.id])).rows[0].status==='PARTIALLY_RECEIVED','partial status persists');
 const gl=(await pool.query('select id from central_grn_lines where grn_id=$1',[first.id])).rows[0];
 json(await call('POST',`/grns/${first.id}/quality`,{result:'PARTIAL',note:'5 damaged',failedLines:[{lineId:gl.id,qtyFailed:'5'}]}),200,'first quality');
 json(await call('POST',`/orders/${po.id}/receive`,firstInput),201,'replay after quality');
 json(await call('POST',`/orders/${po.id}/receive`,{...firstInput,lines:firstInput.lines.map(l=>({...l,qtyReceived:'59'}))}),409,'changed replay rejected');
 let secondInput=delivery('40','B2');const competingInput=delivery('40','B3');
 const competing=await Promise.all([call('POST',`/orders/${po.id}/receive`,secondInput),call('POST',`/orders/${po.id}/receive`,competingInput)]);
 check(competing.map(r=>r.status).sort().join(',')==='201,409','different concurrent deliveries cannot over-receive outstanding');
 if(competing[0].status!==201)secondInput=competingInput;
 const second=competing.find(r=>r.status===201).data.grn;
 const invoiceForm=amount=>{const form=new FormData();form.set('invoiceNumber','QA-INV');form.set('amount',amount);return form;};
 json(await call('POST',`/orders/${po.id}/invoice`,invoiceForm('950')),409,'invoice cannot ignore pending second quality');
 const quality=await Promise.all([call('POST',`/grns/${second.id}/quality`,{result:'PASS',failedLines:[]}),call('POST',`/grns/${second.id}/quality`,{result:'PASS',failedLines:[]})]);
 check(quality.map(r=>r.status).sort().join(',')==='200,409','quality concurrency has one winner');
 check((await pool.query('select qty_on_hand qty from warehouse_stock where warehouse_id=$1 and raw_material_id=$2',['qa-wh','qa-rice'])).rows[0].qty==='95.000','accepted stock 55+40 exactly once');
 const claims=(await pool.query('select qty_failed,value_tsh,grn_id from central_vendor_claims')).rows;
 check(claims.length===1&&claims[0].qty_failed==='5.000'&&claims[0].value_tsh==='50.00'&&claims[0].grn_id===first.id,'claim belongs only to failed delivery');
 const listed=json(await call('GET','/orders'),200,'PO read model').centralPurchaseOrders[0];check(listed.lines[0].receivedQty==='100.000'&&listed.lines[0].acceptedQty==='95.000'&&listed.lines[0].remainingQty==='0.000'&&!listed.qualityPending,'cumulative DTO totals');
 const invoice=json(await call('POST',`/orders/${po.id}/invoice`,invoiceForm('900')),201,'invoice from all GRNs');check(invoice.match.grnAcceptedTotalInr==='950.00'&&invoice.match.paymentStatus==='THREE_WAY_LOCKED','aggregate accepted mismatch');
 const corrected=json(await call('POST',`/orders/${po.id}/invoice/resubmit`,{invoiceNumber:'QA-INV',amount:'950'}),200,'correct invoice');check(corrected.match.matched&&corrected.match.grnAcceptedTotalInr==='950.00'&&corrected.match.paymentStatus==='PENDING','correction uses all deliveries');
 json(await call('POST',`/orders/${po.id}/invoice`,invoiceForm('950')),409,'one invoice per PO');
 json(await call('POST',`/orders/${po.id}/three-way/approve`,{}),200,'approve payment');
 const payments=await Promise.all([call('POST',`/orders/${po.id}/three-way/paid`,{paymentMethod:'BANK_TRANSFER'}),call('POST',`/orders/${po.id}/three-way/paid`,{paymentMethod:'BANK_TRANSFER'})]);check(payments.map(r=>r.status).sort().join(',')==='200,409','payment concurrency one winner');
 const balances=(await pool.query(`select a.code,coalesce(sum(j.amount) filter(where j.debit_account_id=a.id),0)::numeric(14,2) debit,coalesce(sum(j.amount) filter(where j.credit_account_id=a.id),0)::numeric(14,2) credit from ledger_accounts a left join journal_entries j on j.debit_account_id=a.id or j.credit_account_id=a.id group by a.code order by a.code`)).rows;
 console.log('JOURNAL_READBACK',JSON.stringify(balances));
 check(balances.some(r=>r.code==='1200'&&r.debit==='950.00'),'accepted inventory journal totals 950');
 check((await pool.query('select count(*) n from central_grns where po_id=$1',[po.id])).rows[0].n==='2','exactly two immutable GRNs');
 const extra=await Promise.all([call('POST',`/orders/${po.id}/receive`,delivery('1','EXTRA')),call('POST',`/orders/${po.id}/receive`,secondInput)]);json(extra[0],409,'extra receipt rejected after completion');json(extra[1],201,'second delivery replay after payment');
 // A mixed-destination PO and another PO share both delivery trips. The
 // same material appears twice on the mixed PO at distinct rates/warehouses.
 await pool.query(`insert into warehouses(id,name,type) values('qa-kitchen','QA Kitchen','BASE_KITCHEN')`);
 const mixed=json(await call('POST','/orders',{warehouseId:'qa-wh',vendorId:'qa-vendor',lines:[{rawMaterialId:'qa-rice',qty:'6',rate:'10',warehouseId:'qa-wh'},{rawMaterialId:'qa-rice',qty:'4',rate:'20',warehouseId:'qa-kitchen'}]}),201,'mixed PO').purchaseOrder;
 const side=json(await call('POST','/orders',{warehouseId:'qa-wh',vendorId:'qa-vendor',lines:[{rawMaterialId:'qa-rice',qty:'2',rate:'10'}]}),201,'side PO').purchaseOrder;
 const mixedLines=(await pool.query('select id,warehouse_id from central_purchase_order_lines where po_id=$1 order by warehouse_id',[mixed.id])).rows;
 const sideLine=(await pool.query('select id from central_purchase_order_lines where po_id=$1',[side.id])).rows[0];
 const trip=()=>({pos:[{poId:mixed.id,receiptId:crypto.randomUUID(),lines:mixedLines.map(l=>({poLineId:l.id,rawMaterialId:'qa-rice',qtyReceived:l.warehouse_id==='qa-wh'?'3':'2',batchNo:'MIX',note:''}))},{poId:side.id,receiptId:crypto.randomUUID(),lines:[{poLineId:sideLine.id,rawMaterialId:'qa-rice',qtyReceived:'1',batchNo:'SIDE',note:''}]}]});
 const firstTrip=trip();
 for(const input of [firstTrip,trip()]){
   const batch=json(await call('POST','/orders/receive-batch',input),201,'multi-PO partial delivery');
   check(batch.received.length===2,'one GRN for each selected PO');
   for(const receipt of batch.received)json(await call('POST',`/grns/${receipt.grn.id}/quality`,{result:'PASS',failedLines:[]}),200,'mixed trip quality');
 }
 json(await call('POST','/orders/receive-batch',firstTrip),201,'whole batch exact replay after quality');
 const mixedSummary=json(await call('GET','/orders'),200,'mixed readback').centralPurchaseOrders.find(p=>p.id===mixed.id);
 check(mixedSummary.lines.every(l=>l.remainingQty==='0.000'&&l.acceptedQty===l.qty),'each duplicate-material PO line independently received');
 const mixedForm=invoiceForm('140');mixedForm.set('invoiceNumber','QA-MIX');
 const mixedInvoice=json(await call('POST',`/orders/${mixed.id}/invoice`,mixedForm),201,'mixed invoice');check(mixedInvoice.match.matched&&mixedInvoice.match.grnAcceptedTotalInr==='140.00','mixed-destination cumulative invoice rates');
 const kitchenStock=(await pool.query(`select qty_on_hand from warehouse_stock where warehouse_id='qa-kitchen' and raw_material_id='qa-rice'`)).rows[0];check(kitchenStock.qty_on_hand==='4.000','split destination stock credited only to its own destination');
 // The edit/consume race is serialized by the real shared auth lock.
 const raceReq=json(await call('POST','/requests',{warehouseId:'qa-wh',lines:[{rawMaterialId:'qa-rice',qty:'1'}]}),201,'race Indent').request;
 const race=await Promise.all([call('PATCH',`/requests/${raceReq.id}`,{lines:[{rawMaterialId:'qa-rice',qty:'2'}]}),call('POST','/orders',{warehouseId:'qa-wh',vendorId:'qa-vendor',requestIds:[raceReq.id],lines:[{rawMaterialId:'qa-rice',qty:'1',rate:'10'}]})]);
 check((race[0].status===200&&race[1].status===409)||(race[0].status===409&&race[1].status===201),'concurrent Indent edit cannot race PO consumption');
 await pool.query(`insert into settings(key,value) values('INDENT_HO_APPROVAL_VALUE_THRESHOLD_TSH','1')`);
 const gatedRequest=json(await call('POST','/requests',{warehouseId:'qa-wh',lines:[{rawMaterialId:'qa-rice',qty:'1'}]}),201,'quantity Indent above monetary policy stays approved').request;
 const gatedEdit=json(await call('PATCH',`/requests/${gatedRequest.id}`,{lines:[{rawMaterialId:'qa-rice',qty:'2',rate:'99999'}]}),200,'quantity edit ignores monetary gate').request;
 check(gatedEdit.status==='APPROVED'&&gatedEdit.valueTsh==='0.00'&&gatedEdit.linesJson[0].rate==='0','configured value gate never returns to Indent');
 const gatedPo=json(await call('POST','/orders',{warehouseId:'qa-wh',vendorId:'qa-vendor',requestIds:[gatedRequest.id],lines:[{rawMaterialId:'qa-rice',qty:'2',rate:'10'}]}),201,'real priced PO is value gated').purchaseOrder;
 check(gatedPo.status==='PENDING_OWNER_APPROVAL','value approval belongs at real PO');
 console.log(JSON.stringify({suite:'central-tier2 production handlers over loopback HTTP + PostgreSQL',checks,passed:checks,failed:0}));
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await new Promise(resolve=>server.listening?server.close(resolve):resolve());await pool.end()});
