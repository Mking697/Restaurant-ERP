// Guarded real HTTP/Postgres acceptance for Base Kitchen-only prepared stock.
// Run only against a dedicated freshly migrated QA DB and matching app process.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {Pool}=require('pg');
assert.equal(process.env.PGHOST,'127.0.0.1');assert.equal(process.env.PGPORT,'5436');
assert.equal(process.env.PGDATABASE,'restaurant_erp_semifg_http_qa_20261202');
assert.equal(process.env.SEMIFG_QA,'1');assert.equal(process.env.BASE_URL,'http://127.0.0.1:3197');
const pool=new Pool({ssl:false}),base=process.env.BASE_URL,tokens={};let checks=0;
const check=(label,actual,expected)=>{assert.deepEqual(actual,expected,label);checks++;console.log('PASS',label);};
async function request(who,method,path,body){const r=await fetch(base+path,{method,redirect:'manual',signal:AbortSignal.timeout(45000),headers:{origin:base,'content-type':'application/json',cookie:'restaurant_session='+(tokens[who]??'')},body:body===undefined?undefined:JSON.stringify(body)});const text=await r.text();let json;try{json=JSON.parse(text)}catch{json=text.slice(0,400)}return {status:r.status,json};}
async function expect(who,method,path,body,status,label){const r=await request(who,method,path,body);assert.equal(r.status,status,label+': '+JSON.stringify(r.json));checks++;console.log('PASS',label);return r.json;}
async function scalar(sql,params=[]){return Object.values((await pool.query(sql,params)).rows[0])[0];}
async function main(){
 check('database binding',await scalar('select current_database()'),process.env.PGDATABASE);
 check('fresh fixture namespace',Number(await scalar("select count(*) from users where id like 'sfqa-%'")),0);
 await pool.query("insert into branches(id,name,code,lat,lng) values('sfqa-a','QA Branch A','SFQA',0,0),('sfqa-b','QA Branch B','SFQB',0,0)");
 const roles=[['owner','SUPER_ADMIN',null,'{}'],['bk','BASE_KITCHEN_MGR',null,'{INVENTORY}'],['bkNoGrant','BASE_KITCHEN_MGR',null,'{}'],['central','CENTRAL_STORE_MGR',null,'{INVENTORY}'],['branch','BRANCH_MANAGER','sfqa-a','{MENU_BOM,INVENTORY,POS_CASHIER,POS_KITCHEN}'],['other','BRANCH_MANAGER','sfqa-b','{MENU_BOM,INVENTORY}']];
 for(const [name,role,branch,grants] of roles){await pool.query('insert into users(id,name,phone_e164,role,branch_id,module_access) values($1,$2,$1,$3,$4,$5)', ['sfqa-'+name,'QA '+name,role,branch,grants]);tokens[name]=crypto.randomBytes(32).toString('hex');await pool.query("insert into sessions(token_hash,user_id,token_version,expires_at) values($1,$2,0,now()+interval '2 hours')",[crypto.createHash('sha256').update(tokens[name]).digest('hex'),'sfqa-'+name]);}
 await expect('owner','GET','/api/auth/me',undefined,200,'app shares disposable QA session');
 await pool.query("insert into warehouses(id,name,type) values('sfqa-bk','QA Base Kitchen','BASE_KITCHEN'),('sfqa-central','QA Central','CENTRAL')");
 await pool.query("insert into raw_materials(id,name,unit,source_warehouse_type) values('sfqa-raw','QA Tomato','kg','BASE_KITCHEN'),('sfqa-oil','QA Oil','ltr','CENTRAL')");
 await pool.query("insert into warehouse_stock(id,warehouse_id,raw_material_id,qty_on_hand) values('sfqa-raw-stock','sfqa-bk','sfqa-raw',100)");
 await pool.query("insert into stock_batches(id,warehouse_id,raw_material_id,batch_no,qty_received,qty_remaining,expiry_date,expiry_status,unit_cost_tsh) values('sfqa-raw-lot','sfqa-bk','sfqa-raw','RAW-REAL',100,100,current_date+20,'DATED',10)");
 const rawLots=await expect('bk','GET','/api/inventory/batches?warehouseId=sfqa-bk',undefined,200,'kitchen manager reads own RAW lots');
 check('kitchen RAW expiry evidence matches actual lot',rawLots.batches.map(row=>row.id),['sfqa-raw-lot']);
 check('RAW read preserves dated usable disposition',rawLots.batches[0].held,false);
 await expect('central','GET','/api/inventory/batches?warehouseId=sfqa-central',undefined,200,'Central manager reads own RAW lots');
 await expect('central','GET','/api/inventory/batches?warehouseId=sfqa-bk',undefined,403,'Central cannot read kitchen RAW lots');
 await expect('bk','GET','/api/inventory/batches?warehouseId=sfqa-central',undefined,403,'kitchen cannot read Central RAW lots');
 await expect('bkNoGrant','GET','/api/inventory/batches?warehouseId=sfqa-bk',undefined,403,'RAW lot read requires INVENTORY grant');
 await expect('branch','GET','/api/inventory/batches?warehouseId=sfqa-bk',undefined,403,'branch roles cannot read warehouse RAW lots');
 await expect('bk','GET','/api/inventory/batches',undefined,403,'warehouse manager cannot request global RAW lots');
 await expect('bk','GET','/api/inventory/batches?branchId=sfqa-a',undefined,403,'warehouse manager cannot escape into branch RAW lots');
 await expect('bk','GET','/api/inventory/batches?warehouseId=missing',undefined,404,'missing warehouse is explicit');
 await expect('bk','GET','/api/inventory/batches?warehouseId=sfqa-bk&branchId=sfqa-a',undefined,400,'mixed locations rejected');
 await expect('anonymous','GET','/api/inventory/batches?warehouseId=sfqa-bk',undefined,401,'RAW lot read requires authentication');
 await expect('bk','POST','/api/inventory/batches/sfqa-raw-lot/verify',{expiryDate:'2030-01-01',evidence:'QA denied action'},403,'warehouse read does not grant expiry verification');
 await expect('bk','POST','/api/inventory/batches/reconcile',{warehouseId:'sfqa-bk',rawMaterialId:'sfqa-raw',evidence:'QA denied action',lots:[]},403,'warehouse read does not grant reconciliation writes');
 check('RAW visibility checks never alter lot quantities',await scalar("select qty_remaining from stock_batches where id='sfqa-raw-lot'"),'100.000');
 const item=(await expect('bk','POST','/api/base-kitchen/menu-items',{name:'QA Sauce',outputUnit:'kg'},201,'Base Kitchen catalog creates independent item')).item;
 await expect('bk','POST','/api/base-kitchen/recipes',{baseKitchenMenuItemId:item.id,lines:[{rawMaterialId:'sfqa-raw',qtyPerUnit:'1.200'},{rawMaterialId:'sfqa-oil',qtyPerUnit:'0.100'}]},200,'own RAW-only recipe saved');
 let preview=await expect('bk','GET','/api/base-kitchen/production/preview?baseKitchenMenuItemId='+item.id+'&quantity=10',undefined,200,'production preview available');
 check('preview shortage routes Central',preview.materials.find(r=>r.rawMaterialId==='sfqa-oil').recommendation,'CENTRAL_REQUEST');check('preview does not reserve RAW',await scalar("select qty_on_hand from warehouse_stock where id='sfqa-raw-stock'"),'100.000');
 await expect('bk','POST','/api/base-kitchen/material-requests',{rawMaterialId:'sfqa-raw',qty:'1'},400,'own-source RAW cannot route to Central');
 const materialRequest=(await expect('bk','POST','/api/base-kitchen/material-requests',{rawMaterialId:'sfqa-oil',qty:'1'},201,'Central-source request accepts omitted optional note')).request;
 await expect('bk','POST','/api/base-kitchen/material-requests/'+materialRequest.id+'/decide',{decision:'APPROVE'},403,'Base Kitchen cannot approve own Central request');
 await expect('central','POST','/api/base-kitchen/material-requests/'+materialRequest.id+'/decide',{decision:'APPROVE'},200,'Central approves explicit kitchen request');
 await pool.query("insert into warehouse_stock(id,warehouse_id,raw_material_id,qty_on_hand) values('sfqa-central-oil-stock','sfqa-central','sfqa-oil',10)");
 await pool.query("insert into stock_batches(id,warehouse_id,raw_material_id,batch_no,qty_received,qty_remaining,expiry_date,expiry_status,unit_cost_tsh) values('sfqa-oil-lot','sfqa-central','sfqa-oil','OIL-REAL',10,10,current_date+20,'DATED',5)");
 await expect('central','POST','/api/base-kitchen/material-requests/'+materialRequest.id+'/fulfill',{fromWarehouseId:'sfqa-central'},200,'Central fulfills request with original RAW lot');
 check('Central RAW debited once',await scalar("select qty_on_hand from warehouse_stock where id='sfqa-central-oil-stock'"),'9.000');
 check('Base Kitchen receives requested RAW',await scalar("select qty_on_hand from warehouse_stock where warehouse_id='sfqa-bk' and raw_material_id='sfqa-oil'"),'1.000');
 await expect('central','POST','/api/base-kitchen/material-requests/'+materialRequest.id+'/fulfill',{fromWarehouseId:'sfqa-central'},409,'material request cannot be fulfilled twice');
 // Fixed-BOM acceptance uses tomato alone; shortage recipe above is preserved in history only.
 await expect('bk','POST','/api/base-kitchen/recipes',{baseKitchenMenuItemId:item.id,lines:[{rawMaterialId:'sfqa-raw',qtyPerUnit:'1.200'}]},200,'production recipe updated explicitly');
 const date=await scalar("select (current_date+10)::text");
 const prod={baseKitchenMenuItemId:item.id,quantity:'10',batchNo:'PREP-REAL',expiryDate:date,idempotencyKey:'sfqa-production-1'};
 await expect('central','POST','/api/base-kitchen/production',prod,403,'Central cannot manufacture');
 await expect('branch','POST','/api/semi-fg/production',{branchId:'sfqa-a'},403,'branch manufacture blocked');
 await expect('branch','POST','/api/semi-fg/cutting',{branchId:'sfqa-a'},403,'branch actual cutting blocked');
 await expect('bk','POST','/api/base-kitchen/production',prod,201,'Base Kitchen produces a real dated lot');
 await expect('bk','POST','/api/base-kitchen/production',prod,200,'exact production replay');
 check('raw consumed exactly once',await scalar("select qty_on_hand from warehouse_stock where id='sfqa-raw-stock'"),'88.000');
 await expect('bk','POST','/api/base-kitchen/production',{...prod,batchNo:'CHANGED'},409,'production replay conflict');
 await pool.query("insert into menu_items(id,branch_id,name,output_unit,price,is_semi_fg,is_sellable) values('sfqa-prep','sfqa-a','QA Sauce','kg',0,true,false),('sfqa-wrong','sfqa-a','Other Sauce','kg',0,true,false),('sfqa-other-prep','sfqa-b','QA Sauce','kg',0,true,false)");
 await pool.query("insert into indents(id,branch_id,raised_by_id,status,created_at) values('sfqa-indent','sfqa-a','sfqa-branch','APPROVED',now()-interval '5 days'),('sfqa-wrong-indent','sfqa-a','sfqa-branch','APPROVED',now())");
 await pool.query("insert into indent_lines(id,indent_id,line_type,menu_item_id,qty) values('sfqa-line','sfqa-indent','PREPARED','sfqa-prep',6),('sfqa-wrong-line','sfqa-wrong-indent','PREPARED','sfqa-wrong',1)");
 await pool.query("insert into indents(id,branch_id,raised_by_id,status) select 'sfqa-new-raw-'||i,'sfqa-a','sfqa-branch','APPROVED' from generate_series(1,205) i");
 const demands=await expect('bk','GET','/api/base-kitchen/prepared-demands',undefined,200,'prepared demand accessible without purchase grant');check('older prepared demand not crowded out',demands.demands.some(d=>d.indentLineId==='sfqa-line'),true);
 const dispatch={fromWarehouseId:'sfqa-bk',toBranchId:'sfqa-a',sourceBaseKitchenMenuItemId:item.id,qtyDispatched:'6',indentLineId:'sfqa-line',idempotencyKey:'sfqa-dispatch-1'};
 await expect('bk','POST','/api/semi-fg-transfers',{...dispatch,indentLineId:'sfqa-wrong-line',qtyDispatched:'1',idempotencyKey:'sfqa-wrong'},400,'wrong demanded item rejected');
 const transfer=(await expect('bk','POST','/api/semi-fg-transfers',dispatch,201,'approved demand dispatch')).semiFgTransfer;
 await expect('bk','POST','/api/semi-fg-transfers',dispatch,201,'exact dispatch replay');check('warehouse balance debited once',await scalar('select qty_on_hand from warehouse_semi_fg_stock where base_kitchen_menu_item_id=$1',[item.id]),'4.000');
 const list=await expect('bk','GET','/api/semi-fg-transfers',undefined,200,'INVENTORY-only kitchen manager reads dispatch evidence');check('dispatch has frozen real lot evidence',list.semiFgTransfers.find(t=>t.id===transfer.id).allocations[0].batchNo,'PREP-REAL');
 await expect('other','POST','/api/semi-fg-transfers/'+transfer.id+'/receive',{qtyReceived:'6'},403,'foreign branch receipt blocked');
 await expect('branch','POST','/api/semi-fg-transfers/'+transfer.id+'/receive',{qtyReceived:'6'},200,'branch receives original dated lot');
 await expect('branch','POST','/api/semi-fg-transfers/'+transfer.id+'/receive',{qtyReceived:'6'},200,'exact receipt replay');
 check('branch aggregate credited once',await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'"),'6.000');check('branch lot expiry preserved',await scalar("select expiry_date::text from prepared_batches where menu_item_id='sfqa-prep'"),date);
 check('indent closes on real receipt',await scalar("select status from indents where id='sfqa-indent'"),'FULFILLED');
 await expect('bk','POST','/api/semi-fg-transfers',dispatch,201,'dispatch replay still succeeds after demand closes');
 await expect('branch','GET','/api/prepared-batches?branchId=sfqa-b',undefined,403,'prepared batch read isolated');
 await expect('bk','GET','/api/prepared-batches?warehouseId=sfqa-bk',undefined,200,'prepared lot and aggregate readback');
 // Add independent branch embedded RAW to prove it is never double-consumed.
 await pool.query("insert into inventory_stock(id,branch_id,raw_material_id,qty_on_hand) values('sfqa-branch-raw','sfqa-a','sfqa-raw',50)");
 await pool.query("insert into bom_recipes(id,branch_id,menu_item_id,component_type,raw_material_id,qty_per_unit) values('sfqa-embedded','sfqa-a','sfqa-prep','RAW_MATERIAL','sfqa-raw',1.2)");
 await pool.query("insert into menu_items(id,branch_id,name,price,is_sellable,is_active,production_station) values('sfqa-dish','sfqa-a','QA Dish',1000,true,true,'KITCHEN')");
 await pool.query("insert into bom_recipes(id,branch_id,menu_item_id,component_type,component_menu_item_id,qty_per_unit) values('sfqa-dish-bom','sfqa-a','sfqa-dish','SEMI_FG','sfqa-prep',1)");
 await pool.query("insert into journal_posting_failures(id,branch_id,reference_type,reference_id,description,error_message) values('sfqa-old-failure','sfqa-a','POS_SALE','sfqa-historical','QA historical failure','QA missing chart before initialization')");
 const seeded=await expect('owner','POST','/api/accounts/balance-sheet',{},200,'Owner initializes approved reference chart');
 const approvedCodes=['1000','1010','1020','1100','1200','2000','2050','2100','3000','4000','5000','5100','5200','5300','5400','5500','5600'];
 check('initializer creates complete reference chart',seeded.created.sort(),approvedCodes);
 check('reference chart persisted with unique codes',Number(await scalar('select count(*) from ledger_accounts')),approvedCodes.length);
 await expect('branch','POST','/api/accounts/balance-sheet',{},403,'only Owner can initialize chart');
 const reseeded=await expect('owner','POST','/api/accounts/balance-sheet',{},200,'chart initialization replay');
 check('chart replay inserts zero duplicate accounts',reseeded.created.length,0);
 check('initialization creates no invented journals',Number(await scalar('select count(*) from journal_entries')),0);
 check('historical posting failure remains unchanged',await scalar("select error_message from journal_posting_failures where id='sfqa-old-failure'"),'QA missing chart before initialization');
 const sale=await expect('owner','POST','/api/pos/orders',{branchId:'sfqa-a',channel:'TAKEAWAY',tenderType:'CASH',idempotencyKey:'sfqa-sale-1',lines:[{menuItemId:'sfqa-dish',qty:1}]},201,'POS consumes prepared stock');
 check('new POS sale posts revenue and VAT legs',Number(await scalar("select count(*) from journal_entries where reference_type='POS_SALE' and reference_id=$1",[sale.order.id])),2);
 check('new POS sale has no posting failure',Number(await scalar('select count(*) from journal_posting_failures where reference_id=$1',[sale.order.id])),0);
 check('journal debit total equals collected sale',await scalar("select sum(amount)::numeric(14,2)::text from journal_entries where reference_type='POS_SALE' and reference_id=$1",[sale.order.id]),await scalar('select total_amount from pos_orders where id=$1',[sale.order.id]));
 await expect('owner','POST','/api/pos/orders',{branchId:'sfqa-a',channel:'TAKEAWAY',tenderType:'CASH',idempotencyKey:'sfqa-sale-1',lines:[{menuItemId:'sfqa-dish',qty:1}]},200,'sale replay after chart initialization');
 check('sale replay cannot double-post ledger',Number(await scalar("select count(*) from journal_entries where reference_type='POS_SALE' and reference_id=$1",[sale.order.id])),2);
 check('no historical journal is fabricated',Number(await scalar("select count(*) from journal_entries where reference_id='sfqa-historical'")),0);
 check('POS prepared aggregate decremented once',await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'"),'5.000');
 check('POS prepared lot decremented once',await scalar("select sum(qty_remaining)::text from prepared_batches where menu_item_id='sfqa-prep'"),'5.000');
 check('branch embedded RAW unchanged',await scalar("select qty_on_hand from inventory_stock where id='sfqa-branch-raw'"),'50.000');
 await expect('owner','POST','/api/pos/orders/'+sale.order.id+'/void',{reason:'QA unserved reversal'},201,'unserved paid order void');
 check('void restores exact prepared aggregate',await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'"),'6.000');
 check('void restores original prepared lot',await scalar("select sum(qty_remaining)::text from prepared_batches where menu_item_id='sfqa-prep'"),'6.000');
 await expect('owner','POST','/api/pos/orders/'+sale.order.id+'/void',{reason:'QA unserved reversal'},200,'void replay');
 check('void replay does not inflate lots',await scalar("select sum(qty_remaining)::text from prepared_batches where menu_item_id='sfqa-prep'"),'6.000');
 // PostgreSQL failure after an earlier RAW restock must roll back the whole restock savepoint.
 await pool.query("insert into stock_batches(id,branch_id,raw_material_id,batch_no,qty_received,qty_remaining,expiry_date,expiry_status,unit_cost_tsh) values('sfqa-branch-raw-lot','sfqa-a','sfqa-raw','BRANCH-RAW',50,50,current_date+20,'DATED',10)");
 await pool.query("insert into bom_recipes(id,branch_id,menu_item_id,component_type,raw_material_id,qty_per_unit) values('sfqa-direct-raw','sfqa-a','sfqa-dish','RAW_MATERIAL','sfqa-raw',0.1)");
 const failedRestockSale=await expect('owner','POST','/api/pos/orders',{branchId:'sfqa-a',channel:'TAKEAWAY',tenderType:'CASH',idempotencyKey:'sfqa-rollback-sale',lines:[{menuItemId:'sfqa-dish',qty:1}]},201,'mixed raw/prepared sale for rollback proof');
 const rawBeforeVoid=await scalar("select qty_on_hand from inventory_stock where id='sfqa-branch-raw'"), prepBeforeVoid=await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'");
 await pool.query("create function sfqa_prepared_void_fail() returns trigger language plpgsql as $$ begin if NEW.source_type='POS_ORDER_VOID' and NEW.actor_id='sfqa-owner' then raise exception 'QA exact prepared restore failure'; end if; return NEW; end $$");
 await pool.query("create trigger sfqa_prepared_void_fail before insert on prepared_batch_movements for each row execute function sfqa_prepared_void_fail()");
 try {
  const waste=await expect('owner','POST','/api/pos/orders/'+failedRestockSale.order.id+'/void',{reason:'QA rollback proof'},201,'void survives deliberate restore failure with waste');
  check('failed restore is classified as waste',waste.reversal.restockedLines.length,0);
  check('earlier RAW aggregate credit rolled back',await scalar("select qty_on_hand from inventory_stock where id='sfqa-branch-raw'"),rawBeforeVoid);
  check('prepared aggregate not partially restored',await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'"),prepBeforeVoid);
  check('original lot update rolled back',await scalar("select sum(qty_remaining)::text from prepared_batches where menu_item_id='sfqa-prep'"),prepBeforeVoid);
 } finally {await pool.query('drop trigger sfqa_prepared_void_fail on prepared_batch_movements');await pool.query('drop function sfqa_prepared_void_fail()');}
 // Real multi-lot shortage preserves explicit per-lot receipt evidence and does not reopen authorization.
 await expect('bk','POST','/api/base-kitchen/production',{...prod,quantity:'2',batchNo:'PREP-SECOND',expiryDate:await scalar("select (current_date+11)::text"),idempotencyKey:'sfqa-production-2'},201,'second prepared lot manufactured');
 await pool.query("insert into indents(id,branch_id,raised_by_id,status) values('sfqa-short-indent','sfqa-a','sfqa-branch','APPROVED')");
 await pool.query("insert into indent_lines(id,indent_id,line_type,menu_item_id,qty) values('sfqa-short-line','sfqa-short-indent','PREPARED','sfqa-prep',5)");
 const shortRequest={...dispatch,qtyDispatched:'5',indentLineId:'sfqa-short-line',idempotencyKey:'sfqa-short-dispatch'};
 const short=(await expect('bk','POST','/api/semi-fg-transfers',shortRequest,201,'multi-lot prepared dispatch')).semiFgTransfer;
 const shortList=await expect('branch','GET','/api/semi-fg-transfers?branchId=sfqa-a',undefined,200,'branch sees allocated lots');
 const allocated=shortList.semiFgTransfers.find(t=>t.id===short.id).allocations;check('FEFO dispatch spans two source lots',allocated.length,2);
 await expect('branch','POST','/api/semi-fg-transfers/'+short.id+'/receive',{qtyReceived:'4'},400,'ambiguous short multi-lot count rejected');
 const counts=allocated.map(lot=>({allocationId:lot.id,qtyReceived:lot.batchNo==='PREP-REAL'?'3':'1'}));
 const shortReceipt={qtyReceived:'4',allocations:counts};
 const shortResult=await expect('branch','POST','/api/semi-fg-transfers/'+short.id+'/receive',shortReceipt,200,'explicit short multi-lot receipt');check('short variance remains recorded',shortResult.variance,'1.000');
 await expect('branch','POST','/api/semi-fg-transfers/'+short.id+'/receive',shortReceipt,200,'short receipt exact replay');
 await expect('bk','POST','/api/semi-fg-transfers',{...shortRequest,qtyDispatched:'1',idempotencyKey:'sfqa-no-replacement'},409,'shortfall never reopens old dispatch allowance');
 // Legacy transfer receipt is held until explicit real evidence verification.
 await pool.query("insert into semi_fg_transfers(id,from_warehouse_id,to_branch_id,source_base_kitchen_menu_item_id,dest_menu_item_id,output_unit_at_dispatch,qty_dispatched,dispatched_by_id) values('sfqa-legacy','sfqa-bk','sfqa-a',$1,'sfqa-prep','kg',1,'sfqa-owner')",[item.id]);
 await expect('branch','POST','/api/semi-fg-transfers/sfqa-legacy/receive',{qtyReceived:'1'},200,'legacy receipt preserves unknown expiry');
 const held=(await expect('branch','GET','/api/prepared-batches?branchId=sfqa-a',undefined,200,'held batch read')).batches.find(lot=>lot.expiryDate===null);check('legacy lot held',held.disposition,'HOLD_UNKNOWN_EXPIRY');
 await expect('branch','POST','/api/prepared-batches/'+held.id+'/verify',{expiryDate:date,evidence:'Actual physical label'},403,'non-owner cannot verify expiry');
 await expect('owner','POST','/api/prepared-batches/'+held.id+'/verify',{expiryDate:date,evidence:'Actual physical label'},200,'Owner verifies held lot from evidence');
 await expect('owner','POST','/api/prepared-batches/'+held.id+'/verify',{expiryDate:await scalar("select (current_date+30)::text"),evidence:'Cannot extend a known date'},409,'known expiry cannot be rewritten');
 check('verification records audit evidence',Number(await scalar("select count(*) from audit_log where action='PREPARED_BATCH_VERIFY' and entity_id=$1",[held.id])),1);
 await pool.query("update semi_fg_stock set qty_on_hand=qty_on_hand+2 where menu_item_id='sfqa-prep'");
 const reconcile={branchId:'sfqa-a',menuItemId:'sfqa-prep',evidence:'Signed physical legacy count',lots:[{batchNo:'LEGACY-COUNTED',expiryDate:date,qty:'2'}]};
 await expect('branch','POST','/api/prepared-batches',reconcile,403,'only Owner reconciles legacy balance');
 const beforeRecon=await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'");
 await expect('owner','POST','/api/prepared-batches',{...reconcile,lots:[{...reconcile.lots[0],qty:'1'}]},409,'inexact reconciliation rejects');
 await expect('owner','POST','/api/prepared-batches',reconcile,201,'exact physical legacy reconciliation');
 check('reconciliation does not change aggregate',await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'"),beforeRecon);
 await expect('owner','POST','/api/prepared-batches',reconcile,409,'reconciliation cannot double-credit lots');
 // Expiry is a hard consumption gate even if the aggregate looks sufficient.
 await pool.query("update prepared_batches set expiry_date=current_date-1 where branch_id='sfqa-a'");
 const beforeExpired=await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'");
 await expect('owner','POST','/api/pos/orders',{branchId:'sfqa-a',channel:'TAKEAWAY',tenderType:'CASH',idempotencyKey:'sfqa-expired-sale',lines:[{menuItemId:'sfqa-dish',qty:1}]},409,'expired prepared lots hard-block POS');
 check('failed expired consumption leaves aggregate unchanged',await scalar("select qty_on_hand from semi_fg_stock where menu_item_id='sfqa-prep'"),beforeExpired);
 console.log(JSON.stringify({checks,pass:checks,fail:0,scope:'real loopback HTTP and disposable PostgreSQL; no external messages'}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>pool.end());
