// Real-use audit (Nov 2026, GAP: Password recovery). If a SUPER_ADMIN
// forgets their password, there was previously no in-app remedy and no
// safe path at all — the only way back in was a developer hand-writing a
// raw SQL UPDATE against the live users table (no password-policy check,
// no session revocation, easy to get wrong and leave the old compromised
// session usable). This script replaces that with a scoped, audited,
// policy-checked, server-shell-only recovery path:
//
//   npm run reset-password -- --email=owner@example.com --password="New Strong Pass 2026"
//
// On purpose this is a server-shell CLI script, not a self-service "forgot
// password" web flow — this app has no outbound email/SMS provider
// configured (see docs/gap-email-login-verification.md: email is the login
// identity but was never wired to any deliverability service), so a web
// "email me a reset link" flow would either be fake (no email actually
// sent) or require the user to supply real SMTP/API credentials this
// session has no basis to invent. Running this needs the same real-world
// trust boundary as before (someone with shell access to the server/DB),
// but now it is a single reviewable, policy-enforced command instead of
// freehand SQL — and like every other credential change in this project it
// bumps tokenVersion, so every existing session (including a possibly
// already-compromised one) is revoked at the same time the password changes.
const { Pool } = require("pg");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });

function parseArgs(argv) {
  const out = {};
  for (const arg of argv) {
    const m = /^--([a-zA-Z-]+)=(.*)$/.exec(arg);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function validPassword(value) {
  return typeof value === "string" && value.length >= 12 && Buffer.byteLength(value, "utf8") <= 256;
}

async function hashPassword(password) {
  const crypto = require("node:crypto");
  const { promisify } = require("node:util");
  const scrypt = promisify(crypto.scrypt);
  if (!validPassword(password)) throw new Error("Password must be 12-256 UTF-8 bytes (at least 12 characters)");
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const email = (args.email || "").trim().toLowerCase();
  const password = args.password || "";
  if (!email || !email.includes("@")) {
    console.error("Usage: npm run reset-password -- --email=owner@example.com --password=\"New Strong Pass 2026\"");
    process.exitCode = 1; return;
  }
  if (!validPassword(password)) {
    console.error("Refused: new password must be at least 12 characters (same policy as the login form).");
    process.exitCode = 1; return;
  }

  const { PGHOST = "localhost", PGPORT = "5432", PGUSER = "postgres", PGPASSWORD = "", PGDATABASE = "restaurant_erp", PGSSLMODE = "disable" } = process.env;
  const pool = new Pool({ host: PGHOST, port: Number(PGPORT), user: PGUSER, password: PGPASSWORD, database: PGDATABASE, ssl: PGSSLMODE === "require" ? { rejectUnauthorized: true } : false });

  try {
    const { rows } = await pool.query("select id, name, role, status from users where email = $1", [email]);
    if (rows.length === 0) {
      console.error(`Refused: no account found with email "${email}". Nothing was changed.`);
      process.exitCode = 1; return;
    }
    const user = rows[0];
    const hash = await hashPassword(password);
    await pool.query(
      "update users set password_hash = $1, token_version = token_version + 1 where id = $2",
      [hash, user.id]
    );
    console.log(`Password reset for "${user.name}" <${email}> (role: ${user.role}, status: ${user.status}).`);
    console.log("Every existing session for this account has been revoked — they must log in again with the new password.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => { console.error("Password reset failed:", err.message); process.exitCode = 1; });
