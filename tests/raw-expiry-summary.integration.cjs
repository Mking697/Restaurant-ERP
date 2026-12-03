// Real loopback HTTP/PostgreSQL DTO -> production summary acceptance.
// This is not browser evidence. The separate UI suite executes the components.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { Pool } = require('pg');
assert.equal(process.env.PGHOST, '127.0.0.1');
assert.equal(process.env.PGPORT, '5436');
assert.equal(process.env.PGDATABASE, 'restaurant_erp_semifg_http_qa_20261202');
assert.equal(process.env.SEMIFG_QA, '1');
assert.equal(process.env.BASE_URL, 'http://127.0.0.1:3197');
const pool = new Pool({ ssl: false });
const helper = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/raw-expiry-summary.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: helper, exports: helper.exports });
const { summarizeRawExpiry, rawExpiryKey } = helper.exports;
let checks = 0;
const check = (label, actual, expected) => { assert.deepEqual(actual, expected, label); checks++; console.log('PASS', label); };
const token = crypto.randomBytes(32).toString('hex');
async function get(path, status = 200) {
  const response = await fetch(process.env.BASE_URL + path, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { cookie: `restaurant_session=${token}` } });
  const data = await response.json();
  check(`HTTP ${status} ${path}`, response.status, status);
  return data;
}
async function main() {
  check('exact disposable binding', (await pool.query('select current_database() as db')).rows[0].db, process.env.PGDATABASE);
  check('new fixture prefix', (await pool.query("select count(*)::int as n from users where id = 'rexqa-owner'")).rows[0].n, 0);
  await pool.query("insert into branches(id,name,code,lat,lng) values ('rexqa-a','Expiry QA A','REXA',0,0),('rexqa-b','Expiry QA B','REXB',0,0)");
  await pool.query("insert into users(id,name,phone_e164,role) values ('rexqa-owner','Expiry QA Owner','rexqa-owner','SUPER_ADMIN')");
  await pool.query("insert into sessions(token_hash,user_id,token_version,expires_at) values ($1,'rexqa-owner',0,now()+interval '1 hour')", [crypto.createHash('sha256').update(token).digest('hex')]);
  await pool.query("insert into warehouses(id,name,type) values ('rexqa-wh','Expiry QA Warehouse','CENTRAL')");
  for (const material of ['expired', 'verified', 'held', 'mixed', 'empty']) {
    const id = `rexqa-${material}`;
    await pool.query('insert into raw_materials(id,name,unit) values ($1,$2,\'kg\')', [id, `Expiry QA ${material}`]);
    await pool.query('insert into warehouse_stock(id,warehouse_id,raw_material_id,qty_on_hand) values ($1,\'rexqa-wh\',$2,3)', [`rexqa-stock-${material}`, id]);
  }
  const lots = [
    ['expired', 'DATED', '2000-01-01', '3'],
    ['verified', 'NON_EXPIRING', null, '3'],
    ['held', 'UNKNOWN', null, '3'],
    ['mixed', 'DATED', '2000-01-01', '1'],
    ['mixed', 'NON_EXPIRING', null, '1'],
    ['mixed', 'DATED', '2099-01-01', '1'],
    ['empty', 'DATED', '2000-01-01', '0'],
  ];
  for (const [i, [material, status, date, qty]] of lots.entries()) await pool.query('insert into stock_batches(id,warehouse_id,raw_material_id,batch_no,qty_received,qty_remaining,expiry_date,expiry_status) values ($1,\'rexqa-wh\',$2,$1,3,$3,$4,$5)', [`rexqa-lot-${i}`, `rexqa-${material}`, qty, date, status]);
  await pool.query("insert into stock_batches(id,branch_id,raw_material_id,batch_no,qty_received,qty_remaining,expiry_date,expiry_status) values ('rexqa-lot-a','rexqa-a','rexqa-verified','A',3,3,'2000-01-01','DATED'),('rexqa-lot-b','rexqa-b','rexqa-verified','B',3,3,null,'NON_EXPIRING')");
  const before = (await pool.query("select id,qty_remaining::text,expiry_date::text,expiry_status from stock_batches where id like 'rexqa-%' order by id")).rows;
  const warehouse = await get('/api/inventory/batches?warehouseId=rexqa-wh');
  const summary = summarizeRawExpiry(warehouse.batches);
  check('expired-only real lot remains visible as expired', summary[rawExpiryKey('rexqa-expired')].expired, true);
  check('verified null date is non-expiring, not unknown', summary[rawExpiryKey('rexqa-verified')].nonExpiring, true);
  check('verified non-expiring is not held', summary[rawExpiryKey('rexqa-verified')].held, false);
  check('unknown null date stays held', summary[rawExpiryKey('rexqa-held')].held, true);
  check('mixed stock uses real eligible dated lot', summary[rawExpiryKey('rexqa-mixed')].date, '2099-01-01');
  check('mixed stock is not expired-only', summary[rawExpiryKey('rexqa-mixed')].expired, false);
  check('depleted lots do not invent stock', summary[rawExpiryKey('rexqa-empty')], undefined);
  const combined = await get('/api/inventory/batches');
  const branches = summarizeRawExpiry(combined.batches, true);
  check('compiled branch A retains its expired lot', branches[rawExpiryKey('rexqa-verified', 'rexqa-a')].expired, true);
  check('compiled branch B retains its verified lot', branches[rawExpiryKey('rexqa-verified', 'rexqa-b')].nonExpiring, true);
  await pool.query("update users set role='BRANCH_MANAGER',branch_id='rexqa-a',module_access='{INVENTORY}' where id='rexqa-owner'");
  const scoped = await get('/api/inventory/batches?branchId=rexqa-a');
  check('branch scope never contains another location', scoped.batches.every(batch => batch.branchId === 'rexqa-a'), true);
  await get('/api/inventory/batches?branchId=rexqa-b', 403);
  await pool.query("update users set module_access='{}' where id='rexqa-owner'");
  await get('/api/inventory/batches?branchId=rexqa-a', 403);
  check('read/render flow never changes actual lot quantity or expiry', (await pool.query("select id,qty_remaining::text,expiry_date::text,expiry_status from stock_batches where id like 'rexqa-%' order by id")).rows, before);
  console.log(JSON.stringify({ checks, pass: checks, fail: 0, scope: 'real local HTTP/PostgreSQL DTOs and actual summary helper; no production or provider access' }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
