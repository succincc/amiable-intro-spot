// asr/life (20261212110000), the same boundary over the real database API: owner-least-privilege.test.sql
// proves it at the database with the API's settings simulated; this runs that fixture, then puts PostgREST
// (pinned 12.2.3, as e2e.yml) in front of the database and asks again over HTTP, with signed tokens, exactly
// as the panel's browser client does (no x-act-as: the panel never sends one, src/lib/owner-boundary.test.ts).
//   1. the owner's own token reads 0 rows of another person in every table of people's rows the API serves,
//      credentials included (portal passwords, mail tokens, AI keys, call keys), and changes none;
//   2. a member's token reads their own rows and 0 rows of anybody else, and reaches no admin function;
//   3. the owner's token still administers: the list of people, approve, revoke, the account overview.
// Nothing leaves the machine; the people are made up. Any failed expectation exits 1.
//
//   OLP_DB=life3_olp PGHOST=... PGPORT=... POSTGREST_BIN=... [OLP_AUTH_PASSWORD=...] [OLP_PGRST_PORT=3431] node loadtest/owner-least-privilege.rest.mjs
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DB = process.env.OLP_DB || "apn_olp_rest";
const PGH = process.env.PGHOST || "localhost";
const PGP = process.env.PGPORT || "5432";
const PORT = Number(process.env.OLP_PGRST_PORT || 3741);
const BIN = process.env.POSTGREST_BIN || "postgrest";
const SECRET = "olp-isolated-only-secret-not-a-real-one-0123456789abcdef";
const MEMBER = "00000000-0000-4000-8000-00000000d001";
const PENDING = "00000000-0000-4000-8000-00000000d002";
const OTHER = "00000000-0000-4000-8000-00000000d003";

const psql = (args, input) => spawnSync("psql", ["-U", process.env.PGUSER || "postgres", "-d", DB, "-v", "ON_ERROR_STOP=1", "-qtA", ...args], { encoding: "utf8", input });
// The fixture and the database-side proof first (it must pass: this file adds the HTTP layer, it replaces nothing).
// --before: on the structure WITHOUT 20261212110000 the database-side test fails (as it must); the fixture it
// leaves is used anyway, and this file must then fail on its own over HTTP (the CI step asserts it does).
const BEFORE = process.argv.includes("--before");
const fx = psql(["-f", path.join(ROOT, "loadtest/owner-least-privilege.test.sql")]);
if (fx.status !== 0 && !BEFORE) { console.log(`FAILED: the database-side test did not pass first:\n${String(fx.stderr).split("\n").filter((l) => /FAILED|ERROR/.test(l)).join("\n").slice(0, 800)}`); process.exit(1); }
const OWNER = psql(["-c", "select user_id from public.app_owner limit 1"]).stdout.trim();
// Every table of people's rows (a user_id column), as the SQL test counts them.
const TABLES = psql(["-c", `select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and c.relname not in ('members', 'app_owner', 'company_candidates')
  and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped) order by 1`]).stdout.split("\n").map((s) => s.trim()).filter(Boolean);
if (!/^[0-9a-f-]{36}$/.test(OWNER) || TABLES.length < 20) { console.log(`FAILED: the fixture is not there (owner ${OWNER ? "found" : "missing"}, ${TABLES.length} tables)`); process.exit(1); }

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const token = (sub) => {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ sub, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${head}.${body}.${crypto.createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`;
};

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "olp-rest-"));
const host = PGH.startsWith("/") ? "" : PGH;
const uri = PGH.startsWith("/")
  ? `postgres://authenticator@/${DB}?host=${encodeURIComponent(PGH)}&port=${PGP}`
  : `postgres://authenticator:${encodeURIComponent(process.env.OLP_AUTH_PASSWORD || "x")}@${host}:${PGP}/${DB}`;
fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "${uri}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PORT}\nserver-host = "127.0.0.1"\ndb-pool = 2\ndb-max-rows = 1000\n`);
const pg = spawn(BIN, [path.join(OUT, "pgrst.conf")], { stdio: "ignore" });
const stop = () => { try { pg.kill("SIGKILL"); } catch { /* gone */ } fs.rmSync(OUT, { recursive: true, force: true }); };
process.on("exit", stop);
const API = `http://127.0.0.1:${PORT}`;
let up = false;
for (let i = 0; i < 150 && !up; i++) {
  up = await fetch(`${API}/`).then((r) => r.status < 500, () => false);
  if (!up) await new Promise((r) => setTimeout(r, 200));
}
if (!up) { console.log("FAILED: PostgREST did not come up"); process.exit(1); }

const call = async (who, method, p, body, extra = {}) => {
  const r = await fetch(`${API}${p}`, { method, headers: { Authorization: `Bearer ${token(who)}`, "Content-Type": "application/json", Prefer: "return=representation", ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
};
const rows = (r) => (r.status < 300 && Array.isArray(r.json) ? r.json.length : 0);
const fails = [];
const expect = (ok, what) => { if (!ok) fails.push(what); return ok; };

// 1. The owner's own token, as the panel sends it: no row of anybody else, in any table the API serves.
let served = 0, refused = 0;
for (const t of TABLES) {
  const r = await call(OWNER, "GET", `/${t}?select=user_id&user_id=neq.${OWNER}&limit=5`);
  if (r.status === 404) continue; // not served by the API
  if (r.status === 401 || r.status === 403) refused++;
  else served++;
  expect(rows(r) === 0, `owner token read ${rows(r)} row(s) of another person in ${t}`);
}
const CREDENTIALS = [["site_accounts", "password"], ["google_tokens", "refresh_token"], ["user_keys", "gemini_key"], ["call_keys", "phone_number"]];
for (const [t, c] of CREDENTIALS) {
  const r = await call(OWNER, "GET", `/${t}?select=${c}&user_id=eq.${MEMBER}`);
  expect(rows(r) === 0, `owner token read the member's ${t}.${c}`);
}
for (const [t, c] of [["profile", "resume_text"], ["emails", "body"], ["answers", "answer"], ["jobs", "title"]]) {
  const r = await call(OWNER, "GET", `/${t}?select=${c}&user_id=eq.${MEMBER}`);
  expect(rows(r) === 0, `owner token read the member's ${t}.${c}`);
}
const ch = await call(OWNER, "PATCH", `/jobs?user_id=eq.${MEMBER}`, { title: "changed over the API by the owner" });
expect(rows(ch) === 0, "owner token changed a member's posting");
const del = await call(OWNER, "DELETE", `/emails?user_id=eq.${MEMBER}`);
expect(rows(del) === 0, "owner token removed a member's mail");
// The archive job's functions, called by the owner's own token for the member (the hole #28 closes).
const plan = await call(OWNER, "POST", "/rpc/archive_plan", { p_user: MEMBER });
const period = plan.json?.todo?.[0]?.period;
const cut = plan.json?.policy?.cut;
expect(Boolean(period && cut), "owner token: the archive plan (counts) was refused, or has nothing to archive (the check would prove nothing)");
const a2 = await call(OWNER, "POST", "/rpc/archive_rows2", { p_user: MEMBER, p_period: period, p_kind: "rows", p_cut: cut, p_table: "jobs", p_after: null, p_limit: 100 });
expect(!(a2.status < 300 && Array.isArray(a2.json) && a2.json.length), `owner token was handed ${Array.isArray(a2.json) ? a2.json.length : 0} archived row(s) of the member by archive_rows2`);
const a1 = await call(OWNER, "POST", "/rpc/archive_rows", { p_user: MEMBER, p_period: String(new Date().getUTCFullYear() - 3), p_table: "jobs", p_after: null, p_limit: 100 });
expect(!(a1.status < 300 && Array.isArray(a1.json) && a1.json.length), `owner token was handed ${Array.isArray(a1.json) ? a1.json.length : 0} archived row(s) of the member by archive_rows`);
const ov = await call(OWNER, "POST", "/rpc/admin_overview", {});
const ovText = JSON.stringify(ov.json ?? "");
expect(!/PRIVATE|private|a-private-/.test(ovText), "the account overview carried private text");

// 3. The owner still administers.
const list = await call(OWNER, "GET", `/members?select=user_id,status`);
expect(rows(list) >= 3, `owner token read ${rows(list)} people in the list (want 3 or more)`);
expect(Array.isArray(ov.json) && ov.json.some((x) => x.user_id === MEMBER), "owner token: the account overview did not list the member");
const appr = await call(OWNER, "PATCH", `/members?user_id=eq.${PENDING}`, { status: "approved", decided_at: new Date().toISOString() });
expect(rows(appr) === 1, `owner token approved ${rows(appr)} request(s) (want 1)`);
const rev = await call(OWNER, "PATCH", `/members?user_id=eq.${PENDING}`, { status: "denied", decided_at: new Date().toISOString() });
expect(rows(rev) === 1, `owner token revoked ${rows(rev)} person(s) (want 1)`);
const eng = await call(OWNER, "POST", "/rpc/engine_members", {});
expect(eng.status < 300 && Array.isArray(eng.json) && eng.json.some((x) => x.user_id === MEMBER), "owner token: the engine's list of people was refused");

// 2. A member's token: their own rows, nobody else's, no admin function.
const own = await call(MEMBER, "GET", `/jobs?select=id&user_id=eq.${MEMBER}`);
expect(rows(own) >= 1, "member token did not read their own applications");
const ownKey = await call(MEMBER, "GET", `/site_accounts?select=host&user_id=eq.${MEMBER}`);
const ownKeyOk = ownKey.status === 401 || ownKey.status === 403 || rows(ownKey) >= 1; // a credential table may be write-only to the API
expect(ownKeyOk, "member token: their own portal account was neither readable nor refused cleanly");
let memberOthers = 0;
for (const t of TABLES) {
  const r = await call(MEMBER, "GET", `/${t}?select=user_id&user_id=neq.${MEMBER}&limit=5`);
  memberOthers += rows(r);
  expect(rows(r) === 0, `member token read ${rows(r)} row(s) of another person in ${t}`);
}
for (const fn of ["admin_overview", "engine_members", "storage_usage", "storage_detail", "schema_export", "archive_pack_secret"]) {
  const r = await call(MEMBER, "POST", `/rpc/${fn}`, {});
  const handed = r.status < 300 && r.json !== null && !(Array.isArray(r.json) && r.json.length === 0);
  expect(!handed, `member token was handed ${fn}`);
}
const mrst = await call(MEMBER, "POST", "/rpc/admin_reset_workspace", { p_user: OTHER });
expect(mrst.status >= 400, "member token reset another person's workspace");
const mrst2 = await call(MEMBER, "POST", "/rpc/admin_reset_member", { p_user: OTHER });
expect(mrst2.status >= 400, "member token reset another person's account");
const mlist = await call(MEMBER, "GET", `/members?select=user_id&user_id=neq.${MEMBER}`);
expect(rows(mlist) === 0, "member token read the list of other people");
const mappr = await call(MEMBER, "PATCH", `/members?user_id=eq.${PENDING}`, { status: "approved" });
expect(rows(mappr) === 0, "member token approved somebody");
const mown = await call(MEMBER, "GET", "/app_owner?select=user_id");
expect(rows(mown) === 0, "member token read who the owner is");
const mact = await call(MEMBER, "GET", `/profile?select=user_id&user_id=eq.${OWNER}`, undefined, { "x-act-as": OWNER });
expect(rows(mact) === 0, "member token naming the owner in x-act-as read the owner's profile");

// Revoked: nothing.
const revk = await call(PENDING, "POST", "/rpc/admin_overview", {});
expect(!(revk.status < 300 && Array.isArray(revk.json) && revk.json.length), "a revoked person's token was handed the overview");

// The fixture is still whole (read as the database itself): nothing was changed by the owner's token.
const whole = psql(["-c", `select (select title from public.jobs where id = '00000000-0000-4000-8000-0000000d0a02') = 'Private Role' and exists (select 1 from public.emails where message_id = 'olp-m1')`]).stdout.trim();
expect(whole === "t", "the member's rows were changed or removed");

if (fails.length) { console.log(`FAILED: owner-least-privilege over the database API: ${fails.length} failed: ${fails.join("; ").slice(0, 1500)}`); process.exit(1); }
console.log(`ok: over the database API (PostgREST), the owner's own token read 0 rows of another person in ${served} tables served (${refused} more refused outright), 0 of ${CREDENTIALS.length} credential columns and 0 of 4 content columns of the member, and changed nothing`);
console.log(`ok: over the database API, a member's token read their own rows, ${memberOthers} rows of anybody else, and reached none of 7 admin functions, the list of people, approval or the owner`);
console.log("ok: over the database API, the owner's token still reads the list of people, approves, revokes, reads the account overview (accounts and counts only) and the engine's list");
process.exit(0);
