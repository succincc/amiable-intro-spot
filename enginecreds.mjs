/**
 * enginecreds.mjs: which login the engine signs in with, and whose round it
 * is (scoped engine credentials, docs/ENGINE-CREDENTIALS.md step 2).
 *
 * Every script that signs in to the database asks here for the address and
 * password (signInBody / login), never reads APPLYPILOT_EMAIL or
 * APPLYPILOT_PASSWORD itself.
 *
 *   ENGINE_EMAIL and ENGINE_PASSWORD unset (production until the owner
 *   provisions): the owner's own login, exactly as before. Nothing else here
 *   does anything.
 *
 *   Both set: once per job (the first script to load this; every process it
 *   starts inherits the answer through AP_ENGINE / AP_OWNER_ID), a short
 *   child process signs in as the engine and asks the database for the
 *   owner's person id (rpc engine_owner, migration 20261208110000: only a
 *   login in public.engine_identity gets an answer). An answer means the
 *   database has the list and lists this login: the engine login is used,
 *   and the owner's own round names the owner by id (AP_ACT_AS = the
 *   owner's id) as every member's round names its person. No answer (a wrong
 *   password, no row, a database without the migration, a branch run fenced
 *   from production): the owner's login, as before, and one counted line
 *   says so. Nothing is retried in a loop and nothing secret is printed.
 *
 * Whose round: ownerRound() / memberActAs(). "No AP_ACT_AS" still means the
 * owner's round (the owner's login), and so does AP_ACT_AS naming the
 * owner's id: places that ask "is this the owner's round?" ask by person id,
 * never by the header being absent.
 *
 * OWNER_RIGHTS: the explicit allowlist of jobs whose database functions stay
 * the owner's alone (archive, retention, compaction, storage detail, schema
 * export and report). They keep signing in with the owner's own login, and
 * only in the owner's round: a member's round never runs on the owner's login
 * once the engine is used. Everything the engine needs of the owner's
 * rights for a round is granted to the engine by name in the database
 * instead (engine_members, engine_owner, the catalogue's writes,
 * save_panel_summary, storage_report); is_app_owner() is never true for it.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { secret } from "./quiet.mjs";

/** Jobs that need the owner's own database rights (owner-only functions), by script file. */
export const OWNER_RIGHTS = new Set(["archive.mjs", "storage.mjs", "usage.mjs", "rebuild.mjs", "tenancy.mjs"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The running script's file name (the job), or "". */
export function scriptName(argv = process.argv) {
  return path.basename(String(argv?.[1] ?? ""));
}

// The engine login's secrets are told to the log nets like every other secret (never printed).
if (process.env.ENGINE_PASSWORD) secret(process.env.ENGINE_PASSWORD);

/** Whether an engine login is configured at all (both secrets present). */
export function engineConfigured(env = process.env) {
  return Boolean(String(env.ENGINE_EMAIL ?? "").trim() && env.ENGINE_PASSWORD);
}

/** The owner's round: no AP_ACT_AS, or AP_ACT_AS naming the owner's own id. */
export function ownerRound(env = process.env) {
  const named = String(env.AP_ACT_AS ?? "");
  return !named || (Boolean(env.AP_OWNER_ID) && named.toLowerCase() === String(env.AP_OWNER_ID).toLowerCase());
}

/** The member a round is for, or "" in the owner's round (cache keys, "another person", lane keys). */
export function memberActAs(env = process.env) {
  return ownerRound(env) ? "" : String(env.AP_ACT_AS ?? "");
}

/**
 * The x-act-as a request for `who` carries: `who` itself, or, for the owner
 * (null: how multi-person jobs name the owner) on the engine login, the
 * owner's id; "" (no header) on the owner's own login, as before.
 */
export function actAsFor(who, env = process.env, script = scriptName()) {
  if (who) return String(who);
  return loginKind(env, script) === "engine" && env.AP_OWNER_ID ? String(env.AP_OWNER_ID) : "";
}

/**
 * Which login this process signs in with: "engine" when the engine is
 * configured and the database accepted it (AP_ENGINE=1), except an
 * OWNER_RIGHTS job in the owner's round; otherwise "owner".
 */
export function loginKind(env = process.env, script = scriptName()) {
  if (!engineConfigured(env) || env.AP_ENGINE !== "1") return "owner";
  if (OWNER_RIGHTS.has(script) && ownerRound(env)) return "owner";
  return "engine";
}

/** The address and password to sign in with. */
export function login(env = process.env, script = scriptName()) {
  const kind = loginKind(env, script);
  return kind === "engine"
    ? { kind, email: String(env.ENGINE_EMAIL).trim(), password: env.ENGINE_PASSWORD }
    : { kind, email: env.APPLYPILOT_EMAIL, password: env.APPLYPILOT_PASSWORD };
}

/** The password sign-in's request body. */
export function signInBody(env = process.env, script = scriptName()) {
  const { email, password } = login(env, script);
  return JSON.stringify({ email, password });
}

/** Whether there is a login to sign in with (address, and password unless only the address is asked). */
export function hasLogin(env = process.env, { password = true } = {}, script = scriptName()) {
  const l = login(env, script);
  return Boolean(l.email) && (!password || Boolean(l.password));
}

/** The sign-in address in use (session.mjs matches a script's own sign-in by it). */
export function signInEmail(env = process.env, script = scriptName()) {
  return login(env, script).email;
}

/**
 * What the probe's answer means for this job's environment. Pure.
 * answer: { ok, owner, why } from the child (or null when it gave none).
 */
export function decide(env, answer) {
  const out = {};
  if (answer?.ok && UUID.test(String(answer.owner ?? ""))) {
    out.AP_ENGINE = "1";
    out.AP_OWNER_ID = String(answer.owner);
    if (!env.AP_ACT_AS) out.AP_ACT_AS = String(answer.owner);
    return { env: out, line: "sign-in: engine login (the owner's round acts for the owner by id)" };
  }
  out.AP_ENGINE = "0";
  return { env: out, line: `sign-in: engine login not used (${String(answer?.why ?? "no answer").slice(0, 80)}); the owner's login, as before` };
}

/** The probe's answer from its result: its own pipe (fd 3) first, stdout for a runner that gives only that. Pure. */
export function readAnswer(r) {
  const text = String(r?.output?.[3] ?? r?.stdout ?? "").trim();
  return JSON.parse(text.split("\n").pop() || "null");
}

/** Asks once per job (see the header); sets AP_ENGINE, AP_OWNER_ID and, in the owner's round, AP_ACT_AS. */
export function settle(env = process.env, { run = spawnSync, log = (l) => console.log(l) } = {}) {
  if (!engineConfigured(env) || env.AP_ENGINE === "1" || env.AP_ENGINE === "0") return null;
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  let answer = null;
  try {
    // The answer comes back on its own pipe (fd 3), not stdout: on a runner every line a
    // process prints passes the log nets (quiet.mjs), which print an id as "[id]", so an
    // answer read from stdout never held the owner's id there (e2e 46764212273: the engine
    // signed in, the round fell back to the owner's login). Nothing on fd 3 is printed.
    const r = run(process.execPath, [path.join(HERE, "enginecreds.mjs"), "--probe"], { env: { ...env, AP_ENGINE: "probe", AP_ENGINE_ANSWER_FD: "3" }, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "ignore", "ignore", "pipe"] });
    answer = readAnswer(r);
  } catch {
    answer = null;
  }
  const d = decide(env, answer);
  Object.assign(env, d.env);
  log(d.line);
  return d;
}

/** The probe itself (run in the child): engine sign-in, then engine_owner. Prints one JSON line, never a secret. */
export async function probe(env = process.env, fetchImpl = fetch) {
  const { prodFence, breakerOpen } = await import("./signinretry.mjs");
  const base = String(env.SUPABASE_URL).replace(/\/+$/, "");
  if (prodFence(base, env)) return { ok: false, why: "a branch run is fenced from production" };
  if (breakerOpen(env)) return { ok: false, why: "database unreachable" };
  const headers = { apikey: env.SUPABASE_ANON_KEY, "Content-Type": "application/json" };
  const sign = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, { method: "POST", headers, body: JSON.stringify({ email: String(env.ENGINE_EMAIL).trim(), password: env.ENGINE_PASSWORD }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!sign) return { ok: false, why: "sign-in unreachable" };
  if (!sign.ok) return { ok: false, why: `engine sign-in refused (${sign.status})` };
  const token = (await sign.json().catch(() => ({})))?.access_token;
  if (!token) return { ok: false, why: "engine sign-in gave no session" };
  const res = await fetchImpl(`${base}/rest/v1/rpc/engine_owner`, { method: "POST", headers: { ...headers, Authorization: `Bearer ${token}` }, body: "{}", signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!res) return { ok: false, why: "database unreachable" };
  if (res.status === 404) return { ok: false, why: "the database has no engine list yet (migration 20261208110000)" };
  if (!res.ok) return { ok: false, why: `engine_owner answered ${res.status}` };
  const owner = await res.json().catch(() => null);
  if (!UUID.test(String(owner ?? ""))) return { ok: false, why: "the engine login is not in public.engine_identity" };
  return { ok: true, owner };
}

/** The probe's answer to its parent: on fd 3 when settle opened it, never through the printed streams. */
export function tell(answer, env = process.env) {
  const line = `${JSON.stringify(answer)}\n`;
  if (env.AP_ENGINE_ANSWER_FD === "3") {
    try { fs.writeSync(3, line); return "fd3"; } catch { /* no fd 3: stdout below */ }
  }
  process.stdout.write(line);
  return "stdout";
}

if (process.argv[2] === "--probe" && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  probe().then((a) => tell(a), () => tell({ ok: false, why: "probe failed" }));
} else if (process.env.AP_ENGINE !== "probe") {
  settle();
}
