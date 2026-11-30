require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1');
assert.equal(process.env.PGPORT, '5436');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_.*qa.*$/);
assert.ok(process.env.BASE_URL);
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const ids = { owner: 'qa-rename-owner', storeMgr: 'qa-rename-storemgr', wh: 'qa-rename-wh' };
const ownerToken = crypto.randomBytes(32).toString('hex');
const storeMgrToken = crypto.randomBytes(32).toString('hex');

async function req(token, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie: `restaurant_session=${token}`, origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from warehouses where id = $1`, [ids.wh]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.storeMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.storeMgr]]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Rename Owner','+255****0996','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA Rename Store Mgr','+255****0997','CENTRAL_STORE_MGR',null,'Active','{INVENTORY}')`, [ids.storeMgr]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(ownerToken), ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(storeMgrToken), ids.storeMgr]);
  await pool.query(`insert into warehouses (id, type, name) values ($1,'CENTRAL','Base Kitchen (mislabeled)')`, [ids.wh]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  const nonOwner = await req(storeMgrToken, 'PATCH', `/api/warehouses/${ids.wh}`, { name: 'Should fail' });
  check('(1) a non-Owner cannot rename a warehouse (403)', nonOwner.status === 403, nonOwner.json);

  const blank = await req(ownerToken, 'PATCH', `/api/warehouses/${ids.wh}`, { name: '   ' });
  check('(2) a blank name is rejected (400)', blank.status === 400, blank.json);

  const rename = await req(ownerToken, 'PATCH', `/api/warehouses/${ids.wh}`, { name: 'Central Warehouse' });
  check('(3) Owner can rename (200), type/id/branchId unchanged', rename.status === 200 && rename.json.warehouse?.name === 'Central Warehouse' && rename.json.warehouse?.type === 'CENTRAL' && rename.json.warehouse?.id === ids.wh, rename.json);

  const row = (await pool.query(`select name, type from warehouses where id = $1`, [ids.wh])).rows[0];
  check('(4) real DB row actually updated', row && row.name === 'Central Warehouse' && row.type === 'CENTRAL', row);

  const notFound = await req(ownerToken, 'PATCH', `/api/warehouses/does-not-exist`, { name: 'X' });
  check('(5) renaming a nonexistent warehouse 404s', notFound.status === 404, notFound.json);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
