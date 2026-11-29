// Real-use audit, Phase 4 (Owner-requested, Nov 2026): real HTTP+PostgreSQL
// proof that an APPROVED Indent is no longer a dead end on the branch
// Purchase page. GET /api/purchase/indents must expose, for every
// APPROVED/FULFILLED indent, a real per-line breakdown (requested vs
// actually dispatched/received via Central Warehouse stock-transfer) —
// derived live from stock_transfers, never a stale second source of truth.
// Checks: a brand-new APPROVED indent shows 0 received; a PARTIAL dispatch
// (not yet received) shows qtyDispatched > 0 but qtyReceived still 0 (in
// transit); a partial RECEIVE updates qtyReceived live and the indent
// itself stays APPROVED; completing the receive flips the indent to
// FULFILLED and the line now reports qtyReceived === qtyRequested exactly;
// a DRAFT/PENDING indent (nothing dispatched yet) carries `lines: null`
// (no misleading "0 of 0" — a real absence, not a zero).
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');

assert.equal(process.env.PGHOST, '127.0.0.1', 'Must target the local Docker Postgres host only');
assert.equal(process.env.PGPORT, '5436', 'Must target the local Docker Postgres port only');
assert.match(process.env.PGDATABASE || '', /^restaurant_erp_.*qa.*$/, 'Disposable QA DB name required, never the shared dev DB');
assert.ok(process.env.BASE_URL, 'Explicit dedicated QA app required');
const target = new URL(process.env.BASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && target.protocol === 'http:', 'QA app must be loopback-only');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = {
  branch: 'qa-ivz-branch', owner: 'qa-ivz-owner', mgr: 'qa-ivz-wh-mgr', branchMgr: 'qa-ivz-branch-mgr',
  central: 'qa-ivz-central-wh', destWh: 'qa-ivz-dest-wh', mat: 'qa-ivz-mat',
};
const tokens = { owner: crypto.randomBytes(32).toString('hex'), mgr: crypto.randomBytes(32).toString('hex'), branchMgr: crypto.randomBytes(32).toString('hex') };
const cookies = { owner: `restaurant_session=${tokens.owner}`, mgr: `restaurant_session=${tokens.mgr}`, branchMgr: `restaurant_session=${tokens.branchMgr}` };

async function req(cookie, method, path, bodyObj) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', origin: BASE, cookie }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { nonJson: true, text }; }
  return { status: res.status, data };
}

async function cleanup() {
  await pool.query(`delete from batch_transfer_receipt_lines where allocation_id in (select id from batch_transfer_allocations where transfer_id in (select id from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2))`, [ids.central, ids.destWh]);
  await pool.query(`delete from batch_transfer_allocations where transfer_id in (select id from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2)`, [ids.central, ids.destWh]);
  await pool.query(`delete from batch_transfer_receipts where transfer_id in (select id from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2)`, [ids.central, ids.destWh]);
  await pool.query(`delete from stock_transfers where from_warehouse_id = $1 or to_warehouse_id = $2`, [ids.central, ids.destWh]);
  await pool.query(`delete from batch_movements where batch_id in (select id from stock_batches where warehouse_id = any($1) or branch_id = $2)`, [[ids.central, ids.destWh], ids.branch]);
  await pool.query(`delete from stock_batches where warehouse_id = any($1) or branch_id = $2`, [[ids.central, ids.destWh], ids.branch]);
  await pool.query(`delete from warehouse_stock where warehouse_id = $1`, [ids.central]);
  await pool.query(`delete from inventory_stock where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from warehouses where id = any($1)`, [[ids.central, ids.destWh]]);
  await pool.query(`delete from indent_lines where indent_id in (select id from indents where branch_id = $1)`, [ids.branch]);
  await pool.query(`delete from indents where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from raw_materials where id = $1`, [ids.mat]);
  await pool.query(`delete from sessions where user_id = any($1)`, [[ids.owner, ids.mgr, ids.branchMgr]]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.mgr, ids.branchMgr]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA Indent-Viz Branch','QAIVZ','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values
    ($1,'QA IVZ Owner','+255****0806','SUPER_ADMIN',null,'Active','{}'),
    ($2,'QA IVZ Warehouse Manager','+255****0804','CENTRAL_STORE_MGR',null,'Active','{PURCHASE_ORDER,INVENTORY}'),
    ($3,'QA IVZ Branch Manager','+255****0805','BRANCH_MANAGER',$4,'Active','{PURCHASE_INDENT,INVENTORY,PURCHASE_ORDER}')`,
    [ids.owner, ids.mgr, ids.branchMgr, ids.branch]);
  for (const [id, token] of [[ids.owner, tokens.owner], [ids.mgr, tokens.mgr], [ids.branchMgr, tokens.branchMgr]])
    await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), id]);
  await pool.query(`insert into raw_materials (id, name, unit) values ($1,'QA IVZ Rice','kg')`, [ids.mat]);
  await pool.query(`insert into warehouses (id, type, branch_id, name) values ($1,'CENTRAL',null,'QA IVZ Central'),($2,'BRANCH',$3,'QA IVZ Dest')`, [ids.central, ids.destWh, ids.branch]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (a) a DRAFT indent has no fulfillment data to show — `lines` is null, not a misleading "0 of 0" ---
  const indentCreate = await req(cookies.branchMgr, 'POST', '/api/purchase/indents', { branchId: ids.branch, lines: [{ rawMaterialId: ids.mat, qty: '20' }] });
  check('(a0) indent created (201)', indentCreate.status === 201, indentCreate.data);
  const indentId = indentCreate.data?.indent?.id;

  const listDraft = await req(cookies.branchMgr, 'GET', `/api/purchase/indents?branchId=${ids.branch}`);
  const draftRow = listDraft.data?.indents?.find(i => i.id === indentId);
  check('(a) a DRAFT indent carries lines: null (not yet approved, nothing to show)', draftRow?.lines === null, draftRow);

  const submit = await req(cookies.branchMgr, 'POST', `/api/purchase/indents/${indentId}/submit`, {});
  check('(a2) submitting a brand-new material routes to PENDING_APPROVAL (fail-safe)', submit.status === 200 && submit.data?.indent?.status === 'PENDING_APPROVAL', submit.data);
  const approve = await req(cookies.mgr, 'POST', `/api/purchase/indents/${indentId}/approve`, {});
  check('(a3) Warehouse Manager approves the indent (200, APPROVED)', approve.status === 200 && approve.data?.indent?.status === 'APPROVED', approve.data);

  const { rows: lineRows } = await pool.query(`select id from indent_lines where indent_id = $1`, [indentId]);
  const indentLineId = lineRows[0].id;

  // --- (b) freshly APPROVED, nothing dispatched yet — the line exists with 0/20 received, not a dead end ---
  const listApproved = await req(cookies.branchMgr, 'GET', `/api/purchase/indents?branchId=${ids.branch}`);
  const approvedRow = listApproved.data?.indents?.find(i => i.id === indentId);
  check('(b) a freshly APPROVED indent exposes exactly 1 fulfillment line', Array.isArray(approvedRow?.lines) && approvedRow.lines.length === 1, approvedRow);
  check('(b2) that line reports qtyRequested=20.000, qtyDispatched=0, qtyReceived=0 — visible progress even before any dispatch', approvedRow.lines[0].qtyRequested === '20.000' && Number(approvedRow.lines[0].qtyDispatched) === 0 && Number(approvedRow.lines[0].qtyReceived) === 0, approvedRow.lines[0]);

  // --- (c) stock the central warehouse, then dispatch a PARTIAL 12kg — "in transit" visible before any receive ---
  const stockIn = await req(cookies.owner, 'POST', `/api/warehouses/${ids.central}/stock-in`, { rawMaterialId: ids.mat, qty: '50', batchNo: 'QA-IVZ-LOT', expiryDate: '2099-01-01' });
  check('(c0) central warehouse stock-in succeeds (201)', stockIn.status === 201, stockIn.data);

  const dispatch1 = await req(cookies.mgr, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.central, toWarehouseId: ids.destWh, rawMaterialId: ids.mat, qtyDispatched: '12', indentLineId });
  check('(c1) dispatching 12 of 20 (partial) succeeds (201)', dispatch1.status === 201, dispatch1.data);
  const transfer1Id = dispatch1.data?.stockTransfer?.id;

  const listDispatchedUnreceived = await req(cookies.branchMgr, 'GET', `/api/purchase/indents?branchId=${ids.branch}`);
  const rowAfterDispatch = listDispatchedUnreceived.data?.indents?.find(i => i.id === indentId);
  check('(c2) after dispatch but BEFORE receive: qtyDispatched=12 but qtyReceived still 0 (genuinely in transit, not silently counted as arrived)', rowAfterDispatch.lines[0].qtyDispatched === '12.000' && Number(rowAfterDispatch.lines[0].qtyReceived) === 0, rowAfterDispatch.lines[0]);
  check('(c3) indent stays APPROVED (not FULFILLED) while material is still in transit', rowAfterDispatch.status === 'APPROVED', rowAfterDispatch.status);

  // --- (d) receive the partial 12kg — qtyReceived updates live, indent still APPROVED (8kg still owed) ---
  const receive1 = await req(cookies.branchMgr, 'POST', `/api/stock-transfers/${transfer1Id}/receive`, { qtyReceived: '12' });
  check('(d0) receiving the partial 12kg succeeds (200)', receive1.status === 200, receive1.data);

  const listPartialReceived = await req(cookies.branchMgr, 'GET', `/api/purchase/indents?branchId=${ids.branch}`);
  const rowAfterPartialReceive = listPartialReceived.data?.indents?.find(i => i.id === indentId);
  check('(d1) qtyReceived now reports 12.000 of 20.000 requested — real live progress, not all-or-nothing', rowAfterPartialReceive.lines[0].qtyReceived === '12.000' && rowAfterPartialReceive.lines[0].qtyRequested === '20.000', rowAfterPartialReceive.lines[0]);
  check('(d2) indent correctly stays APPROVED — 8kg of 20kg is still owed', rowAfterPartialReceive.status === 'APPROVED', rowAfterPartialReceive.status);

  // --- (e) dispatch + receive the remaining 8kg — indent auto-closes to FULFILLED, line shows exactly fully received ---
  const dispatch2 = await req(cookies.mgr, 'POST', '/api/stock-transfers', { fromWarehouseId: ids.central, toWarehouseId: ids.destWh, rawMaterialId: ids.mat, qtyDispatched: '8', indentLineId });
  check('(e0) dispatching the remaining 8kg succeeds (201)', dispatch2.status === 201, dispatch2.data);
  const transfer2Id = dispatch2.data?.stockTransfer?.id;
  const receive2 = await req(cookies.branchMgr, 'POST', `/api/stock-transfers/${transfer2Id}/receive`, { qtyReceived: '8' });
  check('(e1) receiving the final 8kg succeeds (200)', receive2.status === 200, receive2.data);

  const listFulfilled = await req(cookies.branchMgr, 'GET', `/api/purchase/indents?branchId=${ids.branch}`);
  const rowFulfilled = listFulfilled.data?.indents?.find(i => i.id === indentId);
  check('(e2) indent auto-closes to FULFILLED once the full 20kg has been received', rowFulfilled.status === 'FULFILLED', rowFulfilled.status);
  check('(e3) the FULFILLED indent still exposes its line, now showing exactly qtyReceived = qtyRequested = 20.000', rowFulfilled.lines[0].qtyReceived === '20.000' && rowFulfilled.lines[0].qtyRequested === '20.000', rowFulfilled.lines[0]);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
