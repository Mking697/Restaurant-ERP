// Real disposable PostgreSQL migration proof. Never reads application .env.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const { drizzle } = require('drizzle-orm/node-postgres');
const { migrate } = require('drizzle-orm/node-postgres/migrator');
const { readMigrationFiles } = require('drizzle-orm/migrator');
assert.equal(process.env.PGHOST, '127.0.0.1');
assert.equal(process.env.PGPORT, '5436');
assert.equal(process.env.SEMIFG_QA, '1', 'Explicit disposable QA execution only');
const databases = ['restaurant_erp_semifg_fresh_qa_20261202', 'restaurant_erp_semifg_upgrade_qa_20261202'];
const config = {host:'127.0.0.1',port:5436,user:process.env.PGUSER,password:process.env.PGPASSWORD,ssl:false};
const folder = path.resolve('drizzle');
const journal = JSON.parse(fs.readFileSync(path.join(folder,'meta/_journal.json'),'utf8'));
assert.equal(journal.entries.at(-1).tag,'0069_base_kitchen_prepared_batches');
const migrations = readMigrationFiles({migrationsFolder:folder});
const expected = migrations.map(m=>[m.hash,Number(m.folderMillis)]);
let checks = 0;
function check(label, actual, expected) {assert.deepEqual(actual,expected,label); checks++; console.log('PASS',label);}
async function ledger(pool) {return (await pool.query('select hash,created_at from drizzle.__drizzle_migrations order by created_at,id')).rows.map(r=>[r.hash,Number(r.created_at)]);}
async function main() {
 const admin = new Pool({...config,database:'postgres'}), created=[];
 const scratch = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(),'semifg-prefix-'));
 try {
  fs.mkdirSync(path.join(scratch,'meta'));
  const prefix={...journal,entries:journal.entries.slice(0,-1)};
  fs.writeFileSync(path.join(scratch,'meta/_journal.json'),JSON.stringify(prefix));
  for(const entry of prefix.entries) fs.copyFileSync(path.join(folder,entry.tag+'.sql'),path.join(scratch,entry.tag+'.sql'));
  for(const name of databases) {
   check('target database does not pre-exist '+name,(await admin.query('select 1 from pg_database where datname=$1',[name])).rowCount,0);
   await admin.query('CREATE DATABASE '+name);created.push(name);
  }
  const fresh = new Pool({...config,database:databases[0]});
  try {
   await migrate(drizzle(fresh),{migrationsFolder:folder});
   check('fresh full ordered lineage',await ledger(fresh),expected);
   check('prepared tables exist',(await fresh.query("select count(*)::int n from pg_tables where schemaname='public' and tablename in ('prepared_batches','prepared_batch_movements','semi_fg_transfer_batch_allocations')")).rows[0].n,3);
   await migrate(drizzle(fresh),{migrationsFolder:folder});
   check('fresh no-op replay',await ledger(fresh),expected);
  } finally {await fresh.end();}
  const upgrade = new Pool({...config,database:databases[1]});
  try {
   await migrate(drizzle(upgrade),{migrationsFolder:scratch});
   check('prior prefix exact lineage',await ledger(upgrade),expected.slice(0,-1));
   await upgrade.query("insert into branches(id,name,code,lat,lng) values('legacy-a','Legacy A','SFLA',0,0),('legacy-b','Legacy B','SFLB',0,0)");
   await upgrade.query("insert into users(id,name,phone_e164,role,module_access) values('legacy-owner','QA Owner','qa-semifg-owner','SUPER_ADMIN','{}')");
   await upgrade.query("insert into warehouses(id,type,name) values('legacy-bk','BASE_KITCHEN','Legacy Base Kitchen')");
   await upgrade.query("insert into base_kitchen_menu_items(id,name,output_unit) values('legacy-source','Legacy Sauce','kg')");
   await upgrade.query("insert into menu_items(id,branch_id,name,output_unit,price,is_semi_fg,is_sellable) values('legacy-prep-a','legacy-a','Legacy Sauce','kg',0,true,false),('legacy-prep-b','legacy-b','Legacy Sauce','kg',0,true,false)");
   await upgrade.query("insert into semi_fg_stock(id,branch_id,menu_item_id,qty_on_hand) values('legacy-stock-a','legacy-a','legacy-prep-a','5.101'),('legacy-stock-b','legacy-b','legacy-prep-b','7.999')");
   await upgrade.query("insert into warehouse_semi_fg_stock(id,warehouse_id,base_kitchen_menu_item_id,qty_on_hand) values('legacy-wh-stock','legacy-bk','legacy-source','12.345')");
   await upgrade.query("insert into semi_fg_transfers(id,from_warehouse_id,to_branch_id,source_base_kitchen_menu_item_id,dest_menu_item_id,output_unit_at_dispatch,qty_dispatched,dispatched_by_id) values('legacy-transit','legacy-bk','legacy-a','legacy-source','legacy-prep-a','kg','1.000','legacy-owner')");
   const tables=['branches','users','menu_items','semi_fg_stock','warehouse_semi_fg_stock','semi_fg_transfers'];
   const before={};for(const table of tables) before[table]=(await upgrade.query('select to_jsonb(t) row from '+table+' t order by id')).rows;
   await migrate(drizzle(upgrade),{migrationsFolder:folder});
   for(const table of tables) {
    const after=(await upgrade.query('select to_jsonb(t) row from '+table+' t order by id')).rows;
    if(table==='semi_fg_transfers') for(const r of after){check('legacy intent key unknown',r.row.idempotency_key,null);check('legacy request unknown',r.row.dispatch_request,null);delete r.row.idempotency_key;delete r.row.dispatch_request;}
    check('legacy exact preservation '+table,after,before[table]);
   }
   for(const table of ['prepared_batches','prepared_batch_movements','semi_fg_transfer_batch_allocations'])check('no invented legacy rows '+table,(await upgrade.query('select count(*)::int n from '+table)).rows[0].n,0);
   check('upgrade full ordered lineage',await ledger(upgrade),expected);
   await migrate(drizzle(upgrade),{migrationsFolder:folder});check('upgrade no-op replay',await ledger(upgrade),expected);
   const reject=async(label,sql,code)=>{await assert.rejects(upgrade.query(sql),e=>e.code===code);checks++;console.log('PASS',label);};
   await reject('location XOR enforced',"insert into prepared_batches(id,batch_no,qty_received,qty_remaining) values('bad','B',1,1)",'23514');
   await reject('negative balance rejected',"insert into prepared_batches(id,branch_id,menu_item_id,batch_no,qty_received,qty_remaining) values('bad','legacy-a','legacy-prep-a','B',1,-1)",'23514');
   await upgrade.query("insert into prepared_batches(id,branch_id,menu_item_id,batch_no,qty_received,qty_remaining) values('unknown-held','legacy-a','legacy-prep-a','Real legacy label',1,1)");
   check('unknown expiry not fabricated',(await upgrade.query("select expiry_date from prepared_batches where id='unknown-held'")).rows[0].expiry_date,null);
  } finally {await upgrade.end();}
  console.log(JSON.stringify({checks,pass:checks,fail:0,productionLineage:'not accessed; release preflight still required'}));
 } finally {
  for(const name of created) await admin.query('DROP DATABASE '+name);
  await admin.end();fs.rmSync(scratch,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
