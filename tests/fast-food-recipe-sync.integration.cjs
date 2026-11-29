// Phase 3 (Owner-requested, Nov 2026): real HTTP+PostgreSQL proof that a
// FAST_FOOD-concept branch's menu item + BOM recipe is a SHARED catalog —
// add/edit it once on any one FAST_FOOD branch and it appears (same
// ingredients, same quantities) on every OTHER FAST_FOOD branch
// automatically, matched by name, via src/lib/server/fast-food-sync.ts's
// write-time fan-out. Price stays branch-own. A CONVENTIONAL branch is
// completely unaffected.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1', 'Must target the local Docker Postgres host only');
assert.equal(process.env.PGPORT, '5436', 'Must target the local Docker Postgres port only');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_ffsync_qa_\d{8}$/, 'Disposable QA DB name required, never the shared dev DB');
assert.ok(process.env.BASE_URL, 'Explicit dedicated QA app required');
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:', 'QA app must be loopback-only');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = {
  branchA: 'qa-ff-branch-a', branchB: 'qa-ff-branch-b', branchC: 'qa-ff-branch-c',
  owner: 'qa-ff-owner', bun: 'qa-ff-mat-bun', patty: 'qa-ff-mat-patty', cheese: 'qa-ff-mat-cheese',
};
const ownerToken = crypto.randomBytes(32).toString('hex');
let ownerCookie;

async function req(method, path, bodyObj, cookie) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), origin: BASE }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from bom_recipes where branch_id = any($1)`, [[ids.branchA, ids.branchB, ids.branchC]]);
  await pool.query(`delete from menu_items where branch_id = any($1)`, [[ids.branchA, ids.branchB, ids.branchC]]);
  await pool.query(`delete from raw_materials where id = any($1)`, [[ids.bun, ids.patty, ids.cheese, 'qa-ff-mat-sauce']]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.owner]);
  await pool.query(`delete from users where id = $1`, [ids.owner]);
  await pool.query(`delete from branches where id = any($1)`, [[ids.branchA, ids.branchB, ids.branchC]]);
}

async function itemIn(branchId, name) {
  const { rows } = await pool.query(`select * from menu_items where branch_id = $1 and name = $2`, [branchId, name]);
  return rows[0] ?? null;
}
async function bomRowsFor(menuItemId) {
  const { rows } = await pool.query(`select component_type, raw_material_id, qty_per_unit, locked_by_hq from bom_recipes where menu_item_id = $1 order by component_type, raw_material_id`, [menuItemId]);
  return rows;
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng, operating_concept) values ($1,'QA FF Branch A','QAFFA','0','0','FAST_FOOD'),($2,'QA FF Branch B','QAFFB','0','0','FAST_FOOD'),($3,'QA Conventional C','QACNV','0','0','CONVENTIONAL')`, [ids.branchA, ids.branchB, ids.branchC]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA FF Owner','+255****0702','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(ownerToken), ids.owner]);
  ownerCookie = `restaurant_session=${ownerToken}`;
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA FF Bun','pcs'),($2,'QA FF Patty','pcs'),($3,'QA FF Cheese','pcs')`, [ids.bun, ids.patty, ids.cheese]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (a) create a menu item + recipe on Branch A (FAST_FOOD) ---
  const create = await req('POST', '/api/menu-items', {
    branchId: ids.branchA, name: 'QA Zinger Burger', price: '8000.00', outputUnit: 'portion',
    components: [{ componentType: 'RAW_MATERIAL', rawMaterialId: ids.bun, qtyPerUnit: '1.000' }, { componentType: 'RAW_MATERIAL', rawMaterialId: ids.patty, qtyPerUnit: '1.000' }],
  }, ownerCookie);
  check('(a) menu item + recipe created on Branch A', create.status === 201, create.json);

  // --- (b) Branch B (sibling FAST_FOOD) automatically got its OWN row, same name, same recipe ---
  const bItem1 = await itemIn(ids.branchB, 'QA Zinger Burger');
  check('(b) sibling FAST_FOOD Branch B received its own menu_items row automatically, with its own id', !!bItem1 && bItem1.id !== create.json.menuItem.id, bItem1);
  const bRows1 = bItem1 ? await bomRowsFor(bItem1.id) : [];
  check('(b2) Branch B recipe has exactly 2 lines matching Branch A (bun + patty, qty 1.000 each)', bRows1.length === 2 && bRows1.every(r => ['1.000'].includes(r.qty_per_unit)) && bRows1.some(r => r.raw_material_id === ids.bun) && bRows1.some(r => r.raw_material_id === ids.patty), bRows1);

  // --- (c) price is seeded once at creation but stays BRANCH-OWN afterward ---
  check('(c) Branch B item seeded with the SAME starting price as Branch A (8000.00)', bItem1?.price === '8000.00', bItem1?.price);
  await pool.query(`update menu_items set price = '9500.00' where id = $1`, [bItem1.id]); // simulate Branch B independently repricing (no price-edit API exists yet)

  // --- (d) editing the recipe on Branch A (full replace via PUT) propagates to Branch B instantly, but B's price is untouched ---
  const edit = await req('PUT', '/api/bom-recipes', {
    branchId: ids.branchA, menuItemId: create.json.menuItem.id,
    components: [{ componentType: 'RAW_MATERIAL', rawMaterialId: ids.bun, qtyPerUnit: '1.000' }, { componentType: 'RAW_MATERIAL', rawMaterialId: ids.patty, qtyPerUnit: '2.000' }, { componentType: 'RAW_MATERIAL', rawMaterialId: ids.cheese, qtyPerUnit: '1.000' }],
  }, ownerCookie);
  check('(d) full recipe replace on Branch A succeeds (200)', edit.status === 200, edit.json);
  const bRows2 = await bomRowsFor(bItem1.id);
  check('(d2) Branch B now has 3 lines (patty qty bumped to 2.000, cheese added) — propagated instantly', bRows2.length === 3 && bRows2.find(r => r.raw_material_id === ids.patty)?.qty_per_unit === '2.000' && bRows2.some(r => r.raw_material_id === ids.cheese), bRows2);
  const bItem2 = await itemIn(ids.branchB, 'QA Zinger Burger');
  check('(d3) Branch B price stayed independently at 9500.00 (never overwritten by the recipe fan-out)', bItem2.price === '9500.00', bItem2.price);

  // --- (e) adding ONE ingredient via the single-row POST also propagates ---
  const newMaterial = ids.cheese; // already used; add a 4th distinct one inline
  await pool.query(`insert into raw_materials (id, name, unit) values ('qa-ff-mat-sauce','QA FF Sauce','ml')`);
  const addOne = await req('POST', '/api/bom-recipes', { branchId: ids.branchA, menuItemId: create.json.menuItem.id, componentType: 'RAW_MATERIAL', rawMaterialId: 'qa-ff-mat-sauce', qtyPerUnit: '5.000' }, ownerCookie);
  check('(e) single-row ingredient add succeeds (201)', addOne.status === 201, addOne.json);
  const bRows3 = await bomRowsFor(bItem1.id);
  check('(e2) Branch B now has 4 lines including the newly added sauce — propagated via single-row add', bRows3.length === 4 && bRows3.some(r => r.raw_material_id === 'qa-ff-mat-sauce' && r.qty_per_unit === '5.000'), bRows3);

  // --- (f) deleting ONE ingredient via DELETE also propagates ---
  const sourceRowsNow = await bomRowsFor(create.json.menuItem.id);
  const { rows: idRows } = await pool.query(`select id from bom_recipes where menu_item_id = $1 and raw_material_id = $2`, [create.json.menuItem.id, ids.bun]);
  const del = await req('DELETE', `/api/bom-recipes/${idRows[0].id}`, undefined, ownerCookie);
  check('(f) single-row delete succeeds (200)', del.status === 200, del.json);
  const bRows4 = await bomRowsFor(bItem1.id);
  check('(f2) Branch B now has 3 lines — the bun removal propagated too', bRows4.length === 3 && !bRows4.some(r => r.raw_material_id === ids.bun), bRows4);

  // --- (g) CONVENTIONAL Branch C NEVER receives any fan-out ---
  const cItem = await itemIn(ids.branchC, 'QA Zinger Burger');
  check('(g) CONVENTIONAL Branch C never got this item at all', cItem === null, cItem);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
