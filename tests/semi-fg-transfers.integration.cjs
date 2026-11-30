// GAP-013 branch-to-branch Semi-FG transfer. SUPERSEDED Nov 30, 2026 by the
// Owner's 8-point real-use-audit spec, point #2: branches can no longer
// initiate ANY Semi-FG transfer (self-production also removed, see
// production.ts/cutting-production.ts) — the only path now is Base
// Kitchen -> branch (see tests/base-kitchen-production.integration.cjs for
// the full positive-path proof: name-matched destination identity,
// idempotent partial-receive, cross-location isolation on receive, all
// still exercised there against the NEW fromWarehouseId shape). This file
// is kept narrowly as the regression proof that the OLD fromBranchId shape
// is rejected outright, in every variant a legacy caller might still send.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1');
assert.equal(process.env.PGPORT, '5436');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_cutting_qa_\d{8}$/);
assert.equal(process.env.CUTTING_QA_DATABASE, process.env.PGDATABASE);
assert.ok(process.env.BASE_URL);
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = { kitchen: 'qa-sfgx-kitchen', branchB: 'qa-sfgx-branch-b', mgrKitchen: 'qa-sfgx-mgr-k', itemKitchen: 'qa-sfgx-item-k' };
async function req(cookie, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', origin: BASE, cookie }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { nonJson: true }; }
  return { status: res.status, data };
}

async function cleanup() {
  const branchIds = [ids.kitchen, ids.branchB];
  await pool.query(`delete from semi_fg_stock where branch_id=any($1)`, [branchIds]);
  await pool.query(`delete from menu_items where branch_id=any($1)`, [branchIds]);
  await pool.query(`delete from sessions where user_id=any($1)`, [[ids.mgrKitchen]]);
  await pool.query(`delete from users where id=any($1)`, [[ids.mgrKitchen]]);
  await pool.query(`delete from branches where id=any($1)`, [branchIds]);
}

async function main() {
  await cleanup();
  const results = []; const check = (label, cond, extra) => { results.push({ label, pass: !!cond, extra }); if (!cond) console.log('FAIL ' + label, JSON.stringify(extra)); };

  await pool.query(`insert into branches(id,code,name,lat,lng) values($1,$1,'QA Base Kitchen',0,0)`, [ids.kitchen]);
  await pool.query(`insert into branches(id,code,name,lat,lng) values($1,$1,'QA Branch B',0,0)`, [ids.branchB]);
  await pool.query(`insert into users(id,name,phone_e164,role,branch_id,status,module_access) values($1,'QA Kitchen Mgr','+255****0040','BRANCH_MANAGER',$2,'Active','{MENU_BOM}')`, [ids.mgrKitchen, ids.kitchen]);
  const tokenK = crypto.randomBytes(32).toString('hex');
  await pool.query(`insert into sessions(token_hash,user_id,token_version,expires_at) values($1,$2,'0',now()+interval '1 hour')`, [tokenHash(tokenK), ids.mgrKitchen]);
  const cookieK = `restaurant_session=${tokenK}`;
  await pool.query(`insert into menu_items(id,branch_id,name,output_unit,price,is_semi_fg,is_sellable) values($1,$2,'QA Cut Chicken','pcs','0',true,false)`, [ids.itemKitchen, ids.kitchen]);
  await pool.query(`insert into semi_fg_stock(id,branch_id,menu_item_id,qty_on_hand) values('qa-sfgx-stock-k',$1,$2,'50.000')`, [ids.kitchen, ids.itemKitchen]);

  const legacy1 = await req(cookieK, 'POST', '/api/semi-fg-transfers', { fromBranchId: ids.kitchen, toBranchId: ids.branchB, sourceMenuItemId: ids.itemKitchen, qtyDispatched: '10.000' });
  check('(a) a legacy branch-to-branch dispatch is rejected outright (403)', legacy1.status === 403, legacy1.data);

  const noShape = await req(cookieK, 'POST', '/api/semi-fg-transfers', { toBranchId: ids.branchB, qtyDispatched: '10.000' });
  check('(b) a request with neither fromBranchId nor fromWarehouseId is rejected (400)', noShape.status === 400, noShape.data);

  const stockUnchanged = (await pool.query(`select qty_on_hand from semi_fg_stock where branch_id=$1 and menu_item_id=$2`, [ids.kitchen, ids.itemKitchen])).rows[0];
  check('(c) the branch\'s own Semi-FG stock is untouched by the rejected attempts (still 50.000)', stockUnchanged && Number(stockUnchanged.qty_on_hand) === 50, stockUnchanged);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail.map((f) => f.label) }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (err) => { console.error(err); try { await cleanup(); } catch (e) { console.error('Cleanup failure:', e.message); } await pool.end(); process.exit(1); });
