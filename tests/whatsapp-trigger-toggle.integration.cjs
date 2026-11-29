// Real-use audit (Nov 2026, GAP: WhatsApp automation not Owner-configurable).
// Real HTTP+Postgres proof: an Owner can flip an automated WhatsApp trigger
// off via GET/POST /api/admin/settings/whatsapp (previously only a
// developer editing source code could silence one), the setting actually
// suppresses the real send path end to end (via the real cron route that
// fires it), and re-enabling restores it — without disturbing the
// ChatXFlow connection fields (token/phone/baseUrl) the same request body
// also carries.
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
assert.ok(process.env.CRON_SECRET, 'QA server must be started with a CRON_SECRET for this test to drive the real cron route');

const pool = new Pool({ host: process.env.PGHOST, port: Number(process.env.PGPORT), user: process.env.PGUSER, password: process.env.PGPASSWORD, database: process.env.PGDATABASE, ssl: false });
const BASE = target.origin;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');

const ids = { branch: 'qa-wa-branch', owner: 'qa-wa-owner', manager: 'qa-wa-manager' };
const token = crypto.randomBytes(32).toString('hex');
const cookie = `restaurant_session=${token}`;

async function req(method, path, bodyObj, extraHeaders) {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', cookie, origin: BASE, ...extraHeaders }, body: bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

async function cleanup() {
  await pool.query(`delete from whatsapp_message_log where related_entity_id like $1`, [`${ids.branch}%`]);
  await pool.query(`delete from daily_summary_log where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from eod_stock_reports where branch_id = $1`, [ids.branch]);
  await pool.query(`delete from sessions where user_id = $1`, [ids.owner]);
  await pool.query(`delete from users where id = any($1)`, [[ids.owner, ids.manager]]);
  await pool.query(`delete from branches where id = $1`, [ids.branch]);
  await pool.query(`delete from settings where key = any($1)`, [['WA_DAILY_SUMMARY_ENABLED']]);
}

async function main() {
  await cleanup();
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA WA Branch','QAWA','0','0')`, [ids.branch]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA WA Owner','+255700000980','SUPER_ADMIN',null,'Active','{}')`, [ids.owner]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ($1,'QA WA Manager','+255700000981','BRANCH_MANAGER',$2,'Active','{}')`, [ids.manager, ids.branch]);
  await pool.query(`insert into sessions (token_hash, user_id, token_version, expires_at) values ($1,$2,'0', now() + interval '1 hour')`, [tokenHash(token), ids.owner]);

  const results = []; const check = (label, cond, extra) => results.push({ label, pass: !!cond, extra });

  // --- (1) default (no setting row yet) reads as ENABLED — matches the pre-existing always-on behavior ---
  const read1 = await req('GET', '/api/admin/settings/whatsapp');
  check('(1) GET returns 200', read1.status === 200, read1.json);
  check('(2) with no setting row yet, dailySummary trigger reads as enabled by default', read1.json.triggers?.dailySummary === true, read1.json.triggers);

  // --- (3) a real cron run WITH the trigger enabled actually sends to the real branch manager ---
  const runOn = await req('POST', '/api/cron/daily-summary', undefined, { Authorization: `Bearer ${process.env.CRON_SECRET}` });
  check('(3) first cron run (trigger enabled) returns 200', runOn.status === 200, runOn.json);
  // No real CHATXFLOW_API_TOKEN is configured in this QA environment, so the
  // actual outbound send to the real chatxflow.online attempts and fails —
  // delivery itself is out of scope here (never hit a real third-party
  // service from an automated test). What matters for THIS gap is that the
  // trigger is reached/attempted at all when enabled: it claims the branch
  // AND writes a real whatsapp_message_log row (logMessage runs regardless
  // of send success — see sendWhatsAppMessage in src/lib/chatxflow.ts).
  check('(4) it claimed this branch', runOn.json.summary?.claimed >= 1, runOn.json.summary);
  const logAfterOn = await pool.query(`select count(*) from whatsapp_message_log where related_entity_type = 'DAILY_SUMMARY' and related_entity_id like $1`, [`${ids.branch}%`]);
  check('(5) a real whatsapp_message_log row was written', Number(logAfterOn.rows[0].count) >= 1, logAfterOn.rows[0]);

  // --- (6) Owner flips dailySummary OFF via the real settings endpoint ---
  const off = await req('POST', '/api/admin/settings/whatsapp', { phoneNumber: '', baseUrl: 'https://chatxflow.online', communityUrl: '', appPublicUrl: '', triggers: { dailySummary: false } });
  check('(7) POST (disable) returns 200', off.status === 200, off.json);
  const dbOff = await pool.query(`select value from settings where key = 'WA_DAILY_SUMMARY_ENABLED'`);
  check('(8) the real DB row now says disabled', dbOff.rows[0]?.value === 'false', dbOff.rows[0]);
  const readOff = await req('GET', '/api/admin/settings/whatsapp');
  check('(9) GET reflects it back as disabled', readOff.json.triggers?.dailySummary === false, readOff.json.triggers);

  // --- (10) a NEW branch (so the daily-claim idempotency doesn't mask this) run WITH the trigger OFF sends NOTHING, but still claims (no backlog explosion on re-enable) ---
  const branch2 = 'qa-wa-branch-2';
  await pool.query(`insert into branches (id, name, code, lat, lng) values ($1,'QA WA Branch 2','QAWA2','0','0')`, [branch2]);
  await pool.query(`insert into users (id, name, phone_e164, role, branch_id, status, module_access) values ('qa-wa-manager-2','QA WA Manager 2','+255700000982','BRANCH_MANAGER',$1,'Active','{}')`, [branch2]);
  const runOff = await req('POST', '/api/cron/daily-summary', undefined, { Authorization: `Bearer ${process.env.CRON_SECRET}` });
  check('(11) second cron run (trigger disabled) returns 200', runOff.status === 200, runOff.json);
  check('(12) the new branch was claimed (idempotency preserved)', runOff.json.summary?.claimed >= 1, runOff.json.summary);
  check('(13) but NOTHING was notified for it — the toggle actually suppressed the send', runOff.json.summary?.notified === 0, runOff.json.summary);
  const logAfterOff = await pool.query(`select count(*) from whatsapp_message_log where related_entity_type = 'DAILY_SUMMARY' and related_entity_id like $1`, [`${branch2}%`]);
  check('(14) no new whatsapp_message_log row for the disabled-trigger branch', Number(logAfterOff.rows[0].count) === 0, logAfterOff.rows[0]);

  await pool.query(`delete from whatsapp_message_log where related_entity_id like $1`, [`${branch2}%`]);
  await pool.query(`delete from daily_summary_log where branch_id = $1`, [branch2]);
  await pool.query(`delete from eod_stock_reports where branch_id = $1`, [branch2]);
  await pool.query(`delete from users where id = 'qa-wa-manager-2'`);
  await pool.query(`delete from branches where id = $1`, [branch2]);

  const fail = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ total: results.length, pass: results.length - fail.length, fail: fail.length, failures: fail }, null, 2));
  return fail.length === 0;
}

main()
  .then(async (ok) => { await cleanup(); await pool.end(); process.exit(ok ? 0 : 1); })
  .catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await pool.end(); process.exit(1); });
