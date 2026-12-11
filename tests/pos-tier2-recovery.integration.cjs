// Real HTTP -> actual route handlers -> isolated PostgreSQL. Only db/client
// is injected; no business service, auth, money, permission or SQL is mocked.
// This is not a Next.js bundle/browser test. New table DDL is QA-only because
// the parent exclusively owns migration generation and schema/index exports.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const http = require('node:http'), crypto = require('node:crypto');
const assert = require('node:assert/strict'), ts = require('typescript');
const { Pool } = require('pg');
const { drizzle } = require('drizzle-orm/node-postgres');
const target = new URL(process.env.POS_TIER2_QA_DATABASE_URL || '');
assert.equal(target.hostname, '127.0.0.1'); assert.equal(target.port, '5553');
assert.match(target.pathname, /^\/restaurant_erp_pos_tier2_.*qa$/);
const pool = new Pool({ connectionString: target.href, ssl: false });
const db = drizzle(pool), root = path.resolve(__dirname, '..'), cache = new Map();
function load(relative) {
  let filename = path.resolve(root, relative); if (!path.extname(filename)) filename += '.ts';
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} }; cache.set(filename, module);
  const customRequire = name => {
    if (name === '@/db/client') return { db };
    if (name.startsWith('@/')) return load('src/' + name.slice(2));
    if (name.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(filename), name)));
    return require(name);
  };
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  vm.runInThisContext(`(function(require,module,exports,__dirname,__filename){${code}\n})`, { filename })(customRequire, module, module.exports, path.dirname(filename), filename);
  return module.exports;
}
const id = crypto.randomUUID(), branch = `posqa-${id}`, ownerId = `owner-${id}`, waiterId = `waiter-${id}`, cashierId = `cashier-${id}`, dish = `dish-${id}`;
const tokens = { owner: crypto.randomBytes(32).toString('hex'), waiter: crypto.randomBytes(32).toString('hex'), cashier: crypto.randomBytes(32).toString('hex') };
const key = () => crypto.randomUUID();
let server, base, checks = 0;
function check(condition, message) { assert.ok(condition, message); checks++; }
async function req(actor, method, route, input) {
  const response = await fetch(base + route, { method, headers: { 'content-type': 'application/json', origin: base, cookie: `restaurant_session=${tokens[actor]}` }, ...(input === undefined ? {} : { body: JSON.stringify(input) }) });
  return { status: response.status, data: await response.json() };
}
const tableUrl = () => `/api/pos/table-status?branchId=${branch}`;
async function tables() { const r = await req('waiter', 'GET', tableUrl()); assert.equal(r.status, 200, JSON.stringify(r)); return r.data.tables; }
async function clear(t, requestKey = key()) { return req('waiter', 'POST', tableUrl(), { action: 'CLEAR', tableId: t.id, expectedRevision: t.revision, evidence: t.evidence, requestKey }); }
async function seedOrder(tableNo, createdAt = '2026-12-11T12:00:00Z') {
  const oid = key();
  await pool.query(`insert into pos_orders(id,branch_id,order_number,channel,operating_concept,table_no,subtotal,tax_amount,total_amount,status,service_status,cashier_id,stock_deducted_at,cogs_amount,cogs_complete,created_at) values($1,$2,$1,'DINE_IN','CONVENTIONAL',$3,'2000.00','0.00','2000.00','OPEN','ACTIVE',$4,now(),'7.50',true,$5)`, [oid, branch, tableNo, cashierId, createdAt]);
  await pool.query(`insert into pos_order_lines(id,order_id,menu_item_id,qty,price,vat_rate_percent,name_snapshot,product_code_snapshot) values($1,$2,$3,1,'2000.00','0.00','QA dish','QA')`, [key(), oid, dish]);
  return oid;
}
async function main() {
  // Apply only existing SQL files, never run drizzle-kit generate/push.
  const journal = JSON.parse(fs.readFileSync(path.join(root, 'drizzle/meta/_journal.json'), 'utf8'));
  for (const entry of journal.entries) await pool.query(fs.readFileSync(path.join(root, `drizzle/${entry.tag}.sql`), 'utf8'));
  await pool.query(`create table if not exists pos_dining_tables(id text primary key,branch_id text not null references branches(id),table_no text not null,cleared_evidence text not null default '',revision integer not null default 1); create unique index if not exists pos_dining_tables_branch_number_unique on pos_dining_tables(branch_id,table_no);
    create table if not exists pos_table_actions(id text primary key,branch_id text not null references branches(id),table_id text not null references pos_dining_tables(id),actor_id text not null references users(id),action text not null,request_key text not null,request_json jsonb not null,response_json jsonb not null,created_at timestamptz not null default now()); create unique index if not exists pos_table_actions_branch_key_unique on pos_table_actions(branch_id,request_key);`);
  await pool.query(`insert into branches(id,name,code,lat,lng,operating_concept,vat_rate_percent) values($1,'POS Tier2 QA',$2,'0','0','CONVENTIONAL','0.00')`, [branch, `QA${id}`]);
  for (const [actor, uid, role, modules] of [['owner', ownerId, 'SUPER_ADMIN', []], ['waiter', waiterId, 'KITCHEN_STAFF', ['POS_WAITER']], ['cashier', cashierId, 'CASHIER', ['POS_CASHIER']]]) {
    await pool.query(`insert into users(id,name,phone_e164,role,branch_id,status,module_access) values($1,$2,$3,$4,$5,'Active',$6)`, [uid, `QA ${actor}`, `+qa-${uid}`, role, actor === 'owner' ? null : branch, modules]);
    await pool.query(`insert into sessions(token_hash,user_id,token_version,expires_at) values($1,$2,0,now()+interval '1 hour')`, [crypto.createHash('sha256').update(tokens[actor]).digest('hex'), uid]);
  }
  await pool.query(`insert into menu_items(id,branch_id,name,price,vat_rate_percent,product_code) values($1,$2,'QA dish','2000.00','0.00','QA')`, [dish, branch]);
  for (const [code, name, type] of [['1000','Cash','ASSET'], ['1020','Bank','ASSET'], ['4000','Sales','INCOME'], ['2100','VAT','LIABILITY'], ['2200','Tips Payable','LIABILITY']]) await pool.query(`insert into ledger_accounts(id,code,name,type,is_active) values($1,$2,$3,$4,true) on conflict(code) do nothing`, [`acct-${code}-${id}`, code, name, type]);
  const tableRoute = load('src/app/api/pos/table-status/route.ts'), moveRoute = load('src/app/api/pos/orders/[id]/table/route.ts'), settleRoute = load('src/app/api/pos/orders/[id]/settle/route.ts'), kitchenRoute = load('src/app/api/pos/kitchen/route.ts');
  server = http.createServer(async (request, response) => {
    try {
      const chunks=[]; for await (const chunk of request) chunks.push(chunk);
      const url = new URL(request.url, base), data = Buffer.concat(chunks);
      const webRequest = new Request(url, { method: request.method, headers: request.headers, ...(data.length ? { body: data } : {}) });
      let result;
      if (url.pathname === '/api/pos/table-status') result = await tableRoute[request.method](webRequest);
      else if (url.pathname === '/api/pos/kitchen') result = await kitchenRoute.GET(webRequest);
      else { const match = url.pathname.match(/^\/api\/pos\/orders\/([^/]+)\/(table|settle)$/); if (!match) throw Error('Unknown QA route'); result = await (match[2] === 'table' ? moveRoute : settleRoute).POST(webRequest, { params: Promise.resolve({ id: match[1] }) }); }
      response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
    } catch (err) { response.writeHead(500, { 'content-type':'application/json' }); response.end(JSON.stringify({ error: err.message })); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); base = `http://127.0.0.1:${server.address().port}`;
  check((await req('cashier','POST',tableUrl(),{ action:'CONFIGURE',tableNo:'T1',requestKey:key() })).status === 403, 'cashier cannot configure tables');
  for (const tableNo of ['T1','T2','T3']) {
    const input = { action:'CONFIGURE',tableNo,requestKey:key() };
    check((await req('owner','POST',tableUrl(),input)).status === 200, `configure ${tableNo}`);
    check((await req('owner','POST',tableUrl(),input)).data.replayed === true, 'configuration replay');
  }
  check((await tables()).length === 3, 'configured grid includes never-used tables');
  for (const t of await tables()) { check(t.status === 'NEEDS_BUSSING', 'new table requires first clean check'); check((await clear(t)).status === 200, 'waiter acknowledges clean'); }
  check((await tables()).every(t=>t.status==='FREE'), 'only explicit acknowledgment makes all three free');
  const oid = await seedOrder('T1');
  check((await tables()).find(t=>t.tableNo==='T1').status==='OCCUPIED','open service occupies table');
  check((await clear((await tables()).find(t=>t.tableNo==='T1'))).status===409,'cannot clear occupied table');
  const before = (await pool.query('select subtotal,tax_amount,total_amount,cogs_amount,stock_deducted_at from pos_orders where id=$1',[oid])).rows[0];
  const input = { tableNo:'T2',expectedRevision:1,idempotencyKey:key() };
  const moved = await req('cashier','POST',`/api/pos/orders/${oid}/table`,input);
  check(moved.status===201 && moved.data.order.tableNo==='T2','move to clean free configured table');
  check((await req('cashier','POST',`/api/pos/orders/${oid}/table`,input)).data.replayed===true,'same exact move replay');
  const after = (await pool.query('select subtotal,tax_amount,total_amount,cogs_amount,stock_deducted_at from pos_orders where id=$1',[oid])).rows[0]; assert.deepEqual(after,before); checks++;
  const audit = (await pool.query(`select response_json from pos_order_attempts where order_id=$1 and action='CHANGE_TABLE'`,[oid])).rows;
  check(audit.length===1 && audit[0].response_json.fromTableNo==='T1','one immutable audit contains original table');
  check((await tables()).find(t=>t.tableNo==='T1').status==='NEEDS_BUSSING','departure dirties old table indefinitely');
  await seedOrder('T3');
  check((await req('cashier','POST',`/api/pos/orders/${oid}/table`,{tableNo:'T3',expectedRevision:2,idempotencyKey:key()})).status===409,'occupied destination is not fake merge');
  check((await req('waiter','POST',`/api/pos/orders/${oid}/table`,{tableNo:'T1',expectedRevision:2,idempotencyKey:key()})).status===403,'waiter cannot relocate bill');
  const tip = await req('cashier','POST',`/api/pos/orders/${oid}/settle`,{tenderType:'CASH',tipAmount:'1.23',idempotencyKey:key()});
  check(tip.status===201 && tip.data.receipt.tipAmount==='1.23' && tip.data.receipt.totalAmount==='2001.23','tip collection now succeeds and reconciles the exact total');
  check((await pool.query(`select amount from journal_entries where reference_type='POS_SALE' and reference_id=$1 and credit_account_id=(select id from ledger_accounts where code='2200')`,[oid])).rows[0]?.amount==='1.23','tip posts to Tips Payable (2200), never Sales Revenue or VAT');
  const oid2 = await seedOrder('T1');
  const paid = await req('cashier','POST',`/api/pos/orders/${oid2}/settle`,{tenderType:'CASH',tipAmount:'0.00',idempotencyKey:key()});
  check(paid.status===201, 'ordinary settlement still succeeds: '+JSON.stringify(paid.data));
  check(paid.data.receipt.totalAmount==='2000.00' && paid.data.finalDocument?.totalAmount==='2000.00','receipt and immutable final invoice reconcile');
  check((await pool.query('select amount from pos_payments where order_id=$1',[oid2])).rows[0].amount==='2000.00','payment captures exact receipt total');
  check((await pool.query(`select sum(amount)::text amount from journal_entries where reference_type='POS_SALE' and reference_id=$1`,[oid2])).rows[0].amount==='2000.00','ledger debit/credit collection amount reconciles');
  const stored=(await pool.query('select tax_amount,cogs_amount,tip_amount from pos_orders where id=$1',[oid2])).rows[0];
  check(stored.tax_amount==='0.00' && stored.cogs_amount==='7.50' && stored.tip_amount==='0.00','no COGS/tax mutation from a zero tip');
  // Real kitchen endpoint orders ticket creation oldest-first, with a stable ID tie-break.
  for (const [ticketId, createdAt] of [['z','2026-12-11T11:59:00Z'], ['a','2026-12-11T11:40:00Z']]) await pool.query(`insert into pos_production_tickets(id,branch_id,order_id,station,ticket_number,status,created_at) values($1,$2,$3,'KITCHEN',$1,'SENT',$4)`, [`${ticketId}-${id}`,branch,oid,createdAt]);
  const kitchen = await req('owner','GET',`/api/pos/kitchen?branchId=${branch}`);
  check(kitchen.status===200 && kitchen.data.tickets[0].id===`a-${id}` && kitchen.data.tickets[1].id===`z-${id}`,'real kitchen endpoint is oldest-first');
  const stale=(await tables()).find(t=>t.tableNo==='T2');
  await pool.query(`update pos_orders set service_status='CLOSED',closed_at='2000-01-01',revision=revision+1 where id=$1`,[oid]);
  const dirty=(await tables()).find(t=>t.tableNo==='T2'); check(dirty.status==='NEEDS_BUSSING','old closure never times out into free');
  check((await clear(stale)).status===409,'stale evidence cannot clear newly finished service');
  const clearKey=key(); check((await clear(dirty,clearKey)).status===200,'explicit current acknowledgment frees table');
  check((await clear(dirty,clearKey)).data.replayed===true,'clear replay does not duplicate audit');
  check((await pool.query('select count(*)::int n from pos_table_actions where request_key=$1',[clearKey])).rows[0].n===1,'one persisted bussing acknowledgment audit');
  check((await tables()).find(t=>t.tableNo==='T2').status==='FREE','fresh readback confirms clean/free');
  console.log(JSON.stringify({pass:checks,fail:0,transport:'loopback HTTP using actual route handlers',database:target.pathname.slice(1),migrationBoundary:'existing SQL plus QA-only new table DDL; parent migration still required'}));
}
main().catch(err=>{console.error(err);process.exitCode=1;}).finally(async()=>{if(server) await new Promise(resolve=>server.close(resolve));await pool.end();});
