// Certification scenarios for the applying engine, on the end-to-end stack
// (stack.mjs): each a named test with a pass or fail and its counts, one
// JSON line each. Synthetic people only; nothing real is reached: every
// round runs under netguard.mjs, which answers every model provider with 429
// and refuses every address that is not this machine.
//
//   ai-quota        every model call refused: rounds complete, interview
//                   replies still drafted plainly, nobody's key spent for
//                   anyone else
//   signin-refused  the portal refuses some people's sign-in: those postings
//                   set out as "login", everyone else unaffected, no retry storm
//   session-expired a portal session the portal no longer accepts: a fresh
//                   sign-in each time; a job board's sign-in is refused by
//                   the database for every person; sealed values sealed
//   start-stop      autopilot switched off for some people mid-round: nothing
//                   new for them after it; the rest go on; on again resumes
//   key-rotation    SEAL_KEY rotated (the old one kept as SEAL_KEY_PREVIOUS):
//                   everything opens, new writes and the panel's reseal use
//                   the new key, and the old key can then be dropped
//   backup-restore  pg_dump, restored into a new database: rows, sealed
//                   values and row-level isolation as they were
//   fair-share      more queued than a round allows: everyone a share,
//                   nobody starved, the caps kept
//   sustained       five rounds in a row: nothing twice, nothing left over,
//                   memory flat
//
// The final Submit (submitgate.mjs, migration 20261129090000, applied to
// these four's database unless E2E_NO_GUARD=1):
//   stop-at-submit  autopilot switched off while workers wait on finished
//                   forms: none of those is pressed, each goes back to the
//                   queue, and is sent once when the switch is on again
//   cap-at-submit   the daily cap lowered while forms are in hand: nothing
//                   pressed beyond it; and two rounds at once (two lanes)
//                   never pass a cap of 3 between them
//   uncertain-after-submit  pressed, then a page that says something went
//                   wrong (the employer has it), or asks for an emailed
//                   code: sent-unconfirmed, and never sent again after a
//                   change to the code or a wait for mail
//   killed-mid-submit  the runner killed after Submit was pressed and before
//                   the confirmation came: never sent again, and set out as
//                   sent-unconfirmed, not as a stop of unknown kind
//   signal-at-submit  the runner told to stop while a press is being
//                   written down: no press written or made after the
//                   signal, the mark taken off again, sent once next round
//
// The profile's defaults (factgate.mjs, migration 20261129170000):
//   held-fact       some people's work authorisation is the column's
//                   default, never confirmed: their forms (which ask it)
//                   wait on the fact and nothing of theirs is sent; everyone
//                   else is applied for; their confirmation in the review
//                   sends the postings back, and each is sent once
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/scenarios.mjs [all|name,name] [people]
//
// Counts only are printed: this output is public.
import "../../quiet.mjs";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, HERE, SECRET, DB, REST, PORTAL, TMP, sh, psql, psqlIn, sleep, stack, services, round, roundEnv, check, stopAll, stopRound, gone, portalGet, processTable, descendants } from "./stack.mjs";
import { seal, open, sealKeys, isSealed } from "../../sealed.mjs";
import { peopleSql, recordOf, KINDS as PERSON_KINDS } from "./realpeople.mjs";
import { QUESTIONS as REAL_QUESTIONS, realCompany } from "./realform.mjs";
import { FACT_ITEM } from "../../factgate.mjs";

const ALL = ["ai-quota", "signin-refused", "session-expired", "start-stop", "key-rotation", "backup-restore", "fair-share", "sustained", "stop-at-submit", "cap-at-submit", "uncertain-after-submit", "killed-mid-submit", "signal-at-submit", "held-fact", "resolve-all", "released-unfilled", "fresh-person", "refixed-offer", "receipt-confirms", "send-one"];
// Renaissance (pre-flight P1-B): the scenarios run on the realistic ordinary form (realform.mjs). Every other one
// is a test of the machinery (send once, STOP, the cap, isolation) and keeps the plain form (PORTAL_PLAIN=1).
const REALISTIC = ["fresh-person", "receipt-confirms"];
// The scale switches (docs/SCALE.md): asked for by name, not part of "all".
const SCALE = ["partition", "fair-order", "backpressure"];
// Scoped engine credentials (docs/ENGINE-CREDENTIALS.md): the cut-over path end to end, asked for by name.
const ENGINE_PATH = ["engine-login"];
// closure REL: the pass's field release (ZB_FIELD_RELEASE for this scenario's own processes), asked for by name.
const FIELD_RELEASE = ["resolve-all-release"];
const asked = String(process.argv[2] || "all");
const WANT = asked === "all" ? ALL : asked.split(",").map((s) => s.trim()).filter(Boolean);
const N = Math.max(2, Number(process.argv[3] || process.env.E2E_SCENARIO_PEOPLE || 5));
for (const w of WANT) if (!ALL.includes(w) && !SCALE.includes(w) && !ENGINE_PATH.includes(w) && !FIELD_RELEASE.includes(w)) { console.error(`unknown scenario: ${w} (known: ${[...ALL, ...SCALE, ...ENGINE_PATH, ...FIELD_RELEASE].join(", ")})`); process.exit(2); }

// ---------------------------------------------------------------------------
// Synthetic people, keys and secrets
// ---------------------------------------------------------------------------
const uid = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const emailOf = (i) => `person${i + 1}@example.test`;
const personOfPosting = (posting) => Math.floor(Number(posting) / 1000) + 1;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const people = (n) => Array.from({ length: n }, (_, i) => i);
// Two made-up sealing keys (32 bytes each), for this test only.
const KEY_A = crypto.createHash("sha256").update("e2e synthetic sealing key A").digest("base64");
const KEY_B = crypto.createHash("sha256").update("e2e synthetic sealing key B").digest("base64");
const keysOf = (current, previous) => sealKeys({ SEAL_KEY: current, SEAL_KEY_PREVIOUS: previous ?? "" });
const idOf = async (k) => (await keysOf(k))[0].id;
// The shared model keys a runner would carry: made up, and answered 429 by netguard.
const SHARED_GEMINI = "e2eSharedGeminiKeyNotReal000000";
const SHARED_GROQ = "gsk_e2eSharedGroqKeyNotReal0000000000";
const hash8 = (k) => crypto.createHash("sha256").update(k).digest("hex").slice(0, 8);
// Each person's own secrets, as the panel would store them.
const SECRETS = {
  "user_keys.gemini_key": (i) => `e2eOwnGeminiKeyPerson${i + 1}abcdefghij`,
  "user_keys.groq_key": (i) => `gsk_e2eOwnGroqKeyPerson${i + 1}abcdefghijkl`,
  "google_tokens.refresh_token": (i) => `e2e-refresh-token-person${i + 1}`,
  "google_tokens.access_token": (i) => `e2e-access-token-person${i + 1}`,
  "call_keys.voice_key": (i) => `e2e-voice-key-person${i + 1}`,
  "call_keys.phone_token": (i) => `e2e-phone-token-person${i + 1}`,
  "site_accounts.password": (i) => `portal-pass-person${i + 1}`,
};
const staleSession = (i) => ({ cookies: [{ name: "portal_sid", value: `expired-session-person${i + 1}`, domain: "127.0.0.1", path: "/" }], captured_at: "2026-11-01T00:00:00Z" });

/** SQL for extra postings of one kind for person i, numbered from k0. */
function postings(i, k0, count, kind = "") {
  const out = [];
  for (let k = k0; k < k0 + count; k++) {
    const n = i * 1000 + k;
    out.push(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
      values (${q(uid(i))}, ${q(`${PORTAL}/apply/${n}${kind}`)}, ${q(`${PORTAL}/apply/${n}${kind}`)}, 'Store Associate', ${q(`Synthetic Employer ${n}`)}, 'Remote', true,
      'Synthetic Employer is hiring a Store Associate. Serve customers, keep the floor stocked. Retail experience preferred.', 'synthetic', 'none', 9, 'queued', now() - interval '1 day', now());`);
  }
  return out.join("\n");
}

/** SQL storing every person's secrets, sealed with `key` (the stale session included). */
async function secretsSql(n, key, { accounts = true, ownKeys = (i) => true } = {}) {
  const keys = await keysOf(key);
  const s = async (where, v) => seal(v, where, keys);
  const out = [];
  for (const i of people(n)) {
    if (ownKeys(i)) out.push(`insert into public.user_keys (user_id, gemini_key, groq_key) values (${q(uid(i))}, ${q(await s("user_keys.gemini_key", SECRETS["user_keys.gemini_key"](i)))}, ${q(await s("user_keys.groq_key", SECRETS["user_keys.groq_key"](i)))});`);
    out.push(`insert into public.google_tokens (user_id, email, refresh_token, access_token) values (${q(uid(i))}, ${q(emailOf(i))}, ${q(await s("google_tokens.refresh_token", SECRETS["google_tokens.refresh_token"](i)))}, ${q(await s("google_tokens.access_token", SECRETS["google_tokens.access_token"](i)))});`);
    out.push(`insert into public.call_keys (user_id, voice_key, phone_token) values (${q(uid(i))}, ${q(await s("call_keys.voice_key", SECRETS["call_keys.voice_key"](i)))}, ${q(await s("call_keys.phone_token", SECRETS["call_keys.phone_token"](i)))});`);
    if (accounts) {
      const pw = await s("site_accounts.password", SECRETS["site_accounts.password"](i));
      const ss = await s("site_accounts.session_state", JSON.stringify(staleSession(i)));
      out.push(`insert into public.site_accounts (user_id, host, email, password, status, session_state, session_updated_at) values (${q(uid(i))}, '127.0.0.1', ${q(emailOf(i))}, ${q(pw)}, 'active', to_jsonb(${q(ss)}::text), now() - interval '20 days');`);
    }
  }
  return out.join("\n");
}

const SEALED_COLUMNS = { user_keys: ["gemini_key", "groq_key"], google_tokens: ["refresh_token", "access_token"], call_keys: ["voice_key", "phone_token"], site_accounts: ["password", "session_state"] };

/**
 * Every stored secret read straight from a database: how many are sealed,
 * with which key, whether each opens with `keys`, and whether what opens is
 * the person's own value. Values are compared in memory and never printed.
 */
async function secretsStanding(db, keys) {
  const out = { values: 0, plain: 0, sealedWith: {}, opened: 0, openedAsSeeded: 0, failedToOpen: 0 };
  for (const [table, cols] of Object.entries(SEALED_COLUMNS)) {
    const rows = psqlIn(db, `select json_agg(json_build_object('u', user_id, 'h', ${table === "site_accounts" ? "host" : "null"}, ${cols.map((c) => `'${c}', ${c === "session_state" ? `${c} #>> '{}'` : c}`).join(", ")})) from public.${table}`);
    for (const r of JSON.parse(rows || "null") ?? []) {
      const i = Number(String(r.u).slice(-12)) - 1;
      for (const c of cols) {
        const v = r[c];
        if (v == null || v === "") continue;
        out.values++;
        if (!isSealed(v)) { out.plain++; continue; }
        const id = v.split(":")[2];
        out.sealedWith[id] = (out.sealedWith[id] ?? 0) + 1;
        try {
          const plain = await open(v, `${table}.${c}`, keys);
          out.opened++;
          const want = c === "session_state" ? null : SECRETS[`${table}.${c}`]?.(i);
          if (want === null || plain === want) out.openedAsSeeded++;
        } catch {
          out.failedToOpen++;
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Running things
// ---------------------------------------------------------------------------
const NETGUARD = pathToFileURL(path.join(HERE, "netguard.mjs")).href;
/** The environment every scenario round runs in: guarded, and with no way to any real service. */
function guarded(log, extra = {}) {
  return {
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${NETGUARD}`.trim(),
    E2E_NET_LOG: log,
    APP_URL: "http://127.0.0.1:9",
    ENGINE_API_KEY: "",
    ...extra,
  };
}
const netLog = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** People's rounds that ended in an error, as forusers.mjs counts them. */
const roundErrors = (r) => Number((r.log.match(/people's rounds done; (\d+) ended in an error/) ?? [])[1] ?? (r.code === 0 ? 0 : -1));
/** Lines that would mean the engine fell over rather than stopped on its own terms. */
const crashes = (r) => (r.log.match(/Unhandled|uncaught|TypeError:|ReferenceError:|SyntaxError:|FATAL|out of memory/gi) ?? []).length;

function vitest(file, env) {
  const t0 = Date.now();
  const v = spawnSync("npx", ["vitest", "run", file], {
    cwd: ROOT, encoding: "utf8",
    env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, NO_COLOR: "1", FORCE_COLOR: "0", ...env },
  });
  const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  const passed = Number((said.match(/Tests\s+(?:\d+ failed \| )?(\d+) passed/) ?? [])[1] ?? 0);
  const failed = Number((said.match(/Tests\s+(\d+) failed/) ?? [])[1] ?? 0);
  const out = { passed, failed, exit: v.status, seconds: Math.round((Date.now() - t0) / 1000) };
  if (v.status !== 0) out.tail = said.split("\n").filter((l) => /FAIL|Assertion|expected|Error/.test(l)).slice(0, 8).join(" | ").slice(0, 900);
  return out;
}

/** The jobs table, by person: each person's postings by kind and status. */
function jobsByPerson() {
  const rows = psql("select replace(user_id::text,'00000000-0000-4000-8000-','') || '|' || url || '|' || status || '|' || coalesce(help_reason,'') from jobs order by 1")
    .split("\n").filter(Boolean).map((l) => { const [u, url, status, help] = l.split("|"); return { person: Number(u), url, status, help, posting: url.match(/apply\/(\d+)/)[1], kind: (url.match(/[?](\w+)/) ?? [])[1] ?? "ordinary" }; });
  return rows;
}

/** Postings by status and reason, counted: what stopped the ones that did not go. */
const tallyBy = (list) => list.reduce((a, j) => ((a[`${j.status}${j.help ? `:${j.help}` : ""}`] = (a[`${j.status}${j.help ? `:${j.help}` : ""}`] ?? 0) + 1), a), {});

/** A person's session through the stand-in sign-in, as the panel or engine has it. */
async function tokenFor(i) {
  const r = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: emailOf(i), password: `synthetic-${i + 1}` }) });
  return (await r.json()).access_token;
}
async function restAs(i, p, init = {}) {
  const res = await fetch(`${REST}/rest/v1/${p}`, { ...init, headers: { apikey: "e2e", Authorization: `Bearer ${await tokenFor(i)}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  const text = await res.text();
  return { status: res.status, rows: text ? JSON.parse(text) : null };
}

/** One round, its process tree watched: peak memory of everything it started, and what outlived it. */
async function watchedRound(env) {
  const seen = new Map();
  let peakMB = 0;
  const pending = round(env);
  const p = round.last;
  const sample = () => {
    const t = processTable();
    const tree = [p.pid, ...descendants(p.pid, t)];
    let mb = 0;
    for (const x of tree) { const v = t.get(x); if (!v) continue; mb += v.rssMB; seen.set(`${x}:${v.start}`, x); }
    peakMB = Math.max(peakMB, Math.round(mb));
  };
  const timer = setInterval(sample, 500);
  const r = await pending;
  clearInterval(timer);
  await sleep(3000);
  const t = processTable();
  const left = [...seen].filter(([k, x]) => t.get(x) && `${x}:${t.get(x).start}` === k).map(([, x]) => x);
  for (const x of left) { try { process.kill(x, "SIGKILL"); } catch { /* gone */ } }
  return { ...r, peakMB, processes: seen.size, leftRunning: left.length };
}

// ---------------------------------------------------------------------------
// The scenarios
// ---------------------------------------------------------------------------
const SCENARIOS = {};

// 1. Every model call refused, as a spent free quota answers.
SCENARIOS["ai-quota"] = async (n) => {
  // Every other person has their own key saved; resumes are written to each
  // posting, so every application asks the model first.
  const own = (i) => i % 2 === 1;
  // (The posting's own text long enough to write a resume to.)
  const longer = "Synthetic Employer is hiring a Store Associate to serve customers at the register and on the floor, keep shelves stocked and tidy, receive deliveries, answer questions about products, and support the team during busy hours. Retail or customer service experience preferred; weekends required.";
  await stack(n, 4, { extraSql: `update public.profile set tailor_resumes = true;\nupdate public.jobs set description = ${q(longer)};\n${await secretsSql(n, KEY_A, { accounts: false, ownKeys: own })}` });
  const log = `${TMP}/net-ai.jsonl`;
  fs.rmSync(log, { force: true });
  // In-house resumes come first by default (inhousefirst.mjs, fc/resume3): with them the model is never
  // reached and this scenario's spent-quota path would not run. It is the model-first path under test here.
  const r = await round(guarded(log, { GEMINI_API_KEY: SHARED_GEMINI, GROQ_API_KEY: SHARED_GROQ, SEAL_KEY: KEY_A, RESUME_INHOUSE_FIRST: "off" }));
  const c = await check(n);
  const calls = netLog(log);
  const model = calls.filter((x) => x.kind === "model");
  // Whose key each call carried: the runner's shared one, or a person's own.
  const ownBy = new Map();
  for (const i of people(n)) if (own(i)) { ownBy.set(hash8(SECRETS["user_keys.gemini_key"](i)), uid(i)); ownBy.set(hash8(SECRETS["user_keys.groq_key"](i)), uid(i)); }
  const shared = new Set([hash8(SHARED_GEMINI), hash8(SHARED_GROQ)]);
  const whoOf = (w) => (w === "owner" ? uid(0) : w);
  const anotherKey = model.filter((x) => ownBy.has(x.key) && ownBy.get(x.key) !== whoOf(x.who)).length;
  const aboutAnother = model.filter((x) => x.about != null && uid(personOfPosting(x.about) - 1) !== whoOf(x.who)).length;
  const ownKeyPeopleOnShared = model.filter((x) => x.host.includes("generativelanguage") && x.key === hash8(SHARED_GEMINI) && people(n).some((i) => own(i) && uid(i) === whoOf(x.who))).length;
  const unknownKey = model.filter((x) => x.key && !shared.has(x.key) && !ownBy.has(x.key)).length;
  // The mail pipeline, every model call refused too: interview replies drafted plainly.
  const mlog = `${TMP}/net-mail.jsonl`;
  fs.rmSync(mlog, { force: true });
  const mail = vitest("src/lib/mail-pipeline.e2e.test.ts", { ...guarded(mlog), E2E_PEOPLE: String(n), GEMINI_API_KEY: SHARED_GEMINI, GROQ_API_KEY: SHARED_GROQ, SEAL_KEY: KEY_A });
  const mnet = netLog(mlog);
  const mcalls = mnet.filter((x) => x.kind === "model");
  const mailAnother = mcalls.filter((x) => ownBy.has(x.key) && x.about != null && ownBy.get(x.key) !== uid(personOfPosting(x.about) - 1)).length;
  return {
    counts: {
      roundExit: r.code, peopleRoundsInError: roundErrors(r), crashLines: crashes(r), roundSeconds: Math.round(r.ms / 1000),
      modelCalls: model.length, modelCallsRefused: model.length, modelCallsByProvider: Object.fromEntries(Object.entries(model.reduce((a, x) => ((a[x.host] = (a[x.host] ?? 0) + 1), a), {}))),
      callsOnAnothersKey: anotherKey, callsAboutAnothersPosting: aboutAnother, ownKeyPeopleOnSharedKey: ownKeyPeopleOnShared, callsOnUnknownKey: unknownKey,
      outsideAddressesRefused: calls.filter((x) => x.kind === "refused").length,
      ordinary: c.ordinary, ordinaryApplied: c.ordinaryApplied, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails, sentWithoutResume: c.sentWithoutResume,
      mail: { checksPassed: mail.passed, checksFailed: mail.failed, exit: mail.exit, seconds: mail.seconds, modelCalls: mcalls.length, callsOnAnothersKey: mailAnother, outsideAddressesRefused: mnet.filter((x) => x.kind === "refused").length, ...(mail.tail ? { tail: mail.tail } : {}) },
    },
    checks: {
      roundsComplete: r.code === 0 && roundErrors(r) === 0,
      nothingCrashed: crashes(r) === 0,
      modelWasAsked: model.length > 0,
      applicationsStillSent: c.ordinaryApplied === c.ordinary,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      noAllowanceSpentByAnother: anotherKey === 0 && aboutAnother === 0 && ownKeyPeopleOnShared === 0 && unknownKey === 0 && mailAnother === 0,
      interviewRepliesDraftedPlainly: mail.exit === 0 && mail.passed > 0 && mail.failed === 0,
      mailAskedTheModel: mcalls.length > 0,
    },
  };
};

// 2. The portal refuses some people's sign-in.
SCENARIOS["signin-refused"] = async (n) => {
  const refused = people(n).filter((i) => i % 2 === 1);
  const SIGNIN = 2;
  const extra = [`update public.profile set create_accounts = true;`, await secretsSql(n, KEY_A, { ownKeys: () => false })];
  for (const i of people(n)) extra.push(postings(i, 4, SIGNIN, "?signin"));
  await stack(n, 4, { extraSql: extra.join("\n"), portalEnv: { PORTAL_REFUSE: refused.map(emailOf).join(",") } });
  const log = `${TMP}/net-signin.jsonl`;
  const env = guarded(log, { SEAL_KEY: KEY_A });
  const r1 = await round(env);
  const after1 = (await portalGet("/_signins")).signins;
  const r2 = await round(env);
  const { signins } = await portalGet("/_signins");
  const c = await check(n);
  const subs = await portalGet("/_stats");
  const jobs = jobsByPerson();
  const isRefused = (person) => refused.includes(person - 1);
  const theirs = jobs.filter((j) => j.kind === "signin" && isRefused(j.person));
  const others = jobs.filter((j) => j.kind === "signin" && !isRefused(j.person));
  const ordinary = jobs.filter((j) => j.kind === "ordinary");
  const attempts = (list, i) => list.filter((s) => s.email === emailOf(i)).length;
  const perRefused = refused.map((i) => attempts(signins, i));
  const round2 = refused.map((i) => attempts(signins, i) - attempts(after1, i));
  const accountRows = JSON.parse(psql(`select json_agg(json_build_object('u', user_id, 's', status, 'p', password)) from site_accounts`) || "[]");
  const failedAccounts = accountRows.filter((a) => a.s === "failed").length;
  const plainPasswords = accountRows.filter((a) => !isSealed(a.p)).length;
  return {
    counts: {
      refusedPeople: refused.length, signinPostingsEach: SIGNIN, exits: [r1.code, r2.code], peopleRoundsInError: [roundErrors(r1), roundErrors(r2)],
      refusedPostings: theirs.length, refusedSetOutAsLogin: theirs.filter((j) => j.status === "needs_help" && j.help === "login").length, refusedSent: subs.filter((s) => isRefused(personOfPosting(s.posting)) && /signin/.test(jobs.find((j) => j.posting === s.posting)?.kind ?? "")).length,
      othersSigninPostings: others.length, othersSigninApplied: others.filter((j) => j.status === "applied").length, othersSigninNotApplied: tallyBy(others.filter((j) => j.status !== "applied")),
      ordinary: ordinary.length, ordinaryApplied: ordinary.filter((j) => j.status === "applied").length,
      signInAttemptsByRefusedPerson: { max: Math.max(...perRefused), total: perRefused.reduce((a, b) => a + b, 0) }, signInAttemptsInSecondRound: round2.reduce((a, b) => a + b, 0),
      signInsAccepted: signins.filter((s) => s.ok).length, failedAccounts, plainPasswords,
      sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails, signedInAsAnother: subs.filter((s) => s.signedInAs && s.signedInAs !== s.email).length,
    },
    checks: {
      roundsComplete: r1.code === 0 && r2.code === 0,
      refusedSetOutWithTheRightReason: theirs.length > 0 && theirs.every((j) => j.status === "needs_help" && j.help === "login"),
      othersUnaffected: others.every((j) => j.status === "applied") && ordinary.every((j) => j.status === "applied"),
      noRetryStorm: Math.max(...perRefused) <= SIGNIN && round2.every((x) => x === 0),
      refusedAccountsMarked: failedAccounts === refused.length,
      passwordsStillSealed: plainPasswords === 0,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
    },
  };
};

// 3. Sessions the portal no longer accepts.
SCENARIOS["session-expired"] = async (n) => {
  const SIGNIN = 2;
  // With the removal of job board sign-ins as it will be published
  // (migration 20261130200000): the database refuses a board's host.
  const NO_BOARD_SIGN_INS = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261130200000_board_credentials_removed.sql"), "utf8");
  const extra = [NO_BOARD_SIGN_INS, `update public.profile set create_accounts = true;`, await secretsSql(n, KEY_A, { ownKeys: () => false })];
  for (const i of people(n)) extra.push(postings(i, 4, SIGNIN, "?signin"));
  // Each portal session is good for one application: the next one in the
  // same browser presents a cookie the portal has expired.
  await stack(n, 4, { extraSql: extra.join("\n"), portalEnv: { PORTAL_SESSION_USES: "1" } });
  const log = `${TMP}/net-session.jsonl`;
  // One browser at a time per person, so one posting follows another in it;
  // and the production run's time (300 minutes, shared out), so that at 30
  // people each person's share is not what leaves a posting unreached.
  const r = await round(guarded(log, { SEAL_KEY: KEY_A, WORKERS: "1", RUN_BUDGET_MIN: "300" }));
  const { signins, staleCookies, expiredSubmits } = await portalGet("/_signins");
  const subs = await portalGet("/_stats");
  const c = await check(n);
  const jobs = jobsByPerson();
  const signinJobs = jobs.filter((j) => j.kind === "signin");
  const signinSubs = subs.filter((s) => s.signedInAs);
  // A job board's sign-in, asked of the real database API as each person
  // (a password, and a saved session): refused every time, nothing stored.
  // The code that once kept and used such sign-ins is removed (docs/BOARDS.md).
  const b = { asked: 0, refused: 0, stored: 0 };
  for (const i of people(n)) {
    for (const row of [{ host: "linkedin.com", email: emailOf(i), password: "made-up-board-password" }, { host: "secure.indeed.com", email: emailOf(i), password: "", session_state: { cookies: [{ name: "made_up", value: "made-up-board-session" }] } }]) {
      b.asked++;
      const res = await fetch(`${REST}/rest/v1/site_accounts?on_conflict=user_id,host`, { method: "POST", headers: { apikey: "e2e", Authorization: `Bearer ${await tokenFor(i)}`, "content-type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
      const said = await res.text();
      if (!res.ok && /23514|site_accounts_not_a_job_board/.test(said)) b.refused++;
    }
  }
  b.stored = Number(psql(`select count(*) from public.site_accounts where public.is_board_host(host)`));
  const standing = await secretsStanding(DB, await keysOf(KEY_A));
  // No password in the clear, anywhere in the database or the round's log.
  const dump = sh("pg_dump", ["-U", "postgres", "-d", DB, "--data-only"]);
  const plainInDump = (dump.match(/portal-pass-person\d+/g) ?? []).length + (dump.match(/expired-session-person\d+|made-up-board-(password|session)/g) ?? []).length;
  const plainInLog = (r.log.match(/portal-pass-person\d+/g) ?? []).length;
  return {
    counts: {
      exit: r.code, peopleRoundsInError: roundErrors(r), signinPostings: signinJobs.length, signinApplied: signinJobs.filter((j) => j.status === "applied").length, signinNotApplied: tallyBy(signinJobs.filter((j) => j.status !== "applied")),
      expiredCookiesPresented: staleCookies, freshSignIns: signins.filter((s) => s.ok).length, signInsRefused: signins.filter((s) => !s.ok).length,
      submittedOnExpiredSession: expiredSubmits, signedInAsAnother: signinSubs.filter((s) => s.signedInAs !== s.email).length,
      ordinaryApplied: c.ordinaryApplied - signinJobs.filter((j) => j.status === "applied").length, sentTwice: c.sentTwice,
      board: b,
      secrets: standing, plainTextInDatabase: plainInDump, plainTextInLog: plainInLog,
    },
    checks: {
      roundComplete: r.code === 0 && roundErrors(r) === 0,
      expiredSessionMet: staleCookies > 0,
      freshSignInUsedEachTime: signinJobs.every((j) => j.status === "applied") && signins.filter((s) => s.ok).length >= signinJobs.length && expiredSubmits === 0,
      nothingSentOnAnotherSession: signinSubs.every((s) => s.signedInAs === s.email),
      boardSignInRefusedForEveryone: b.asked === 2 * n && b.refused === b.asked && b.stored === 0,
      sealedValuesStaySealed: standing.plain === 0 && standing.failedToOpen === 0 && plainInDump === 0 && plainInLog === 0,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
    },
  };
};

// 4. Autopilot off for some people mid-round, then on again.
SCENARIOS["start-stop"] = async (n) => {
  // Six ordinary postings each, two at a time per person: more than one
  // person's first claims, so a round is still going when the switch moves.
  await stack(n, 8);
  const stopped = people(n).filter((i) => i % 2 === 1);
  const log = `${TMP}/net-stop.jsonl`;
  const env = guarded(log, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const pending = round(env);
  // Switched off once one of them has an application in: that person is
  // partway through their round, and any of them not yet reached has not begun.
  let done = false;
  pending.then(() => { done = true; });
  for (let i = 0; i < 2400 && !done; i++) {
    if ((await portalGet("/_stats").catch(() => [])).some((s) => stopped.includes(personOfPosting(s.posting) - 1))) break;
    await sleep(250);
  }
  // The switch and what is in hand, in ONE statement (one snapshot): counted in a second query, an application whose
  // Submit had cleared the gate before STOP could arrive at the employer just after the switch and be marked applied
  // before the count, read as "sent after STOP beyond what was in hand" (e2e 47433344824). stopAt is taken before the
  // statement, so anything the employer receives after it was either in hand at the switch or a real violation.
  const stopAt = Date.now();
  const inHandRows = JSON.parse(psql(`with off as (update profile set autopilot = false where user_id in (${stopped.map((i) => q(uid(i))).join(",")}) returning user_id) select coalesce(json_object_agg(u, n), '{}') from (select replace(user_id::text,'00000000-0000-4000-8000-','')::int - 1 as u, count(*) as n from jobs where user_id in (${stopped.map((i) => q(uid(i))).join(",")}) and status = 'applying' group by 1) x, (select count(*) from off) o`) || "{}");
  const inHand = Object.fromEntries(stopped.map((i) => [i, Number(inHandRows[i] ?? 0)]));
  const sentBefore = (await portalGet("/_stats")).length;
  const r1 = await pending;
  const subs1 = await portalGet("/_stats");
  const isStopped = (posting) => stopped.includes(personOfPosting(posting) - 1);
  const afterStop = Object.fromEntries(stopped.map((i) => [i, subs1.filter((s) => personOfPosting(s.posting) === i + 1 && s.at > stopAt).length]));
  const beyondInHand = stopped.reduce((a, i) => a + Math.max(0, afterStop[i] - inHand[i]), 0);
  const startedBeforeStop = stopped.filter((i) => inHand[i] > 0 || subs1.some((s) => personOfPosting(s.posting) === i + 1 && s.at <= stopAt)).length;
  const ordinary = jobsByPerson().filter((j) => j.kind === "ordinary");
  const othersAll = ordinary.filter((j) => !stopped.includes(j.person - 1));
  // On again: what was left is applied to, nothing twice.
  psql(`update profile set autopilot = true where user_id in (${stopped.map((i) => q(uid(i))).join(",")})`);
  const r2 = await round(env);
  const c = await check(n);
  const ordinary2 = jobsByPerson().filter((j) => j.kind === "ordinary");
  return {
    counts: {
      stoppedPeople: stopped.length, startedBeforeStop, sentBeforeStop: sentBefore, inHandAtStop: Object.values(inHand).reduce((a, b) => a + b, 0),
      sentToStoppedAfterStop: Object.values(afterStop).reduce((a, b) => a + b, 0), sentToStoppedBeyondWhatWasInHand: beyondInHand,
      othersOrdinary: othersAll.length, othersApplied: othersAll.filter((j) => j.status === "applied").length,
      stoppedLeftQueued: ordinary.filter((j) => stopped.includes(j.person - 1) && j.status === "queued").length,
      afterStartOrdinary: ordinary2.length, afterStartApplied: ordinary2.filter((j) => j.status === "applied").length,
      exits: [r1.code, r2.code], sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
    },
    checks: {
      stoppedPartway: startedBeforeStop > 0,
      nothingNewAfterStop: beyondInHand === 0,
      othersContinue: othersAll.every((j) => j.status === "applied"),
      startResumes: ordinary2.every((j) => j.status === "applied"),
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundsComplete: r1.code === 0 && r2.code === 0,
    },
  };
};

// 5. The sealing key rotated.
SCENARIOS["key-rotation"] = async (n) => {
  const refusedOne = n - 1; // one person's sign-in refused: the engine writes their account back
  const extra = [`update public.profile set create_accounts = true;`, await secretsSql(n, KEY_A)];
  for (const i of people(n)) extra.push(postings(i, 4, 1, "?signin"));
  await stack(n, 4, { extraSql: extra.join("\n"), portalEnv: { PORTAL_REFUSE: emailOf(refusedOne) } });
  const [A, B] = [await idOf(KEY_A), await idOf(KEY_B)];
  const before = await secretsStanding(DB, await keysOf(KEY_A));
  // Rotated: the new key seals, the old one still opens.
  const log = `${TMP}/net-rotate.jsonl`;
  const r1 = await round(guarded(log, { SEAL_KEY: KEY_B, SEAL_KEY_PREVIOUS: KEY_A }));
  const signins1 = (await portalGet("/_signins")).signins;
  const jobs1 = jobsByPerson().filter((j) => j.kind === "signin");
  const written = JSON.parse(psql(`select json_agg(password) from site_accounts where user_id = ${q(uid(refusedOne))}`) || "[]");
  const newWriteKey = written.map((p) => (isSealed(p) ? p.split(":")[2] : "plain"));
  const mid = await secretsStanding(DB, await keysOf(KEY_B, KEY_A));
  // The panel's own re-seal (seal-all.server.ts runSeal "reseal"), then the old key dropped.
  const reseal = vitest("src/lib/seal-rotation.e2e.test.ts", { SEAL_KEY: KEY_B, SEAL_KEY_PREVIOUS: KEY_A });
  const after = await secretsStanding(DB, await keysOf(KEY_B));
  const withOldOnly = await secretsStanding(DB, await keysOf(KEY_A));
  // A round on the new key alone.
  // New postings behind the sign-in, for everyone but the refused person.
  fs.writeFileSync(`${TMP}/more.sql`, people(n).filter((i) => i !== refusedOne).map((i) => postings(i, 5, 1, "?signin")).join("\n"));
  sh("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", `${TMP}/more.sql`]);
  const subsBefore = (await portalGet("/_stats")).length;
  const r2 = await round(guarded(log, { SEAL_KEY: KEY_B }));
  const signins2 = (await portalGet("/_signins")).signins.slice(signins1.length);
  const jobs2 = jobsByPerson().filter((j) => j.kind === "signin" && j.person - 1 !== refusedOne && Number(j.posting) % 1000 === 5);
  const c = await check(n);
  return {
    counts: {
      keyIds: { old: A, new: B }, before, afterRotatedRound: mid, afterReseal: after, openedWithOldKeyOnlyAfterReseal: withOldOnly.opened,
      rotatedRound: { exit: r1.code, signInsAccepted: signins1.filter((s) => s.ok).length, signinApplied: jobs1.filter((j) => j.status === "applied").length, newWriteSealedWith: newWriteKey },
      reseal: { checksPassed: reseal.passed, checksFailed: reseal.failed, exit: reseal.exit, ...(reseal.tail ? { tail: reseal.tail } : {}) },
      newKeyOnlyRound: { exit: r2.code, signInsAccepted: signins2.filter((s) => s.ok).length, signinApplied: jobs2.filter((j) => j.status === "applied").length, signinPostings: jobs2.length, sentThisRound: (await portalGet("/_stats")).length - subsBefore },
      sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
    },
    checks: {
      everythingOpenedAfterRotation: mid.failedToOpen === 0 && mid.openedAsSeeded === mid.values && mid.plain === 0,
      oldKeySignInsStillWork: jobs1.filter((j) => j.person - 1 !== refusedOne).every((j) => j.status === "applied"),
      newWritesSealedWithNewKey: newWriteKey.length === 1 && newWriteKey[0] === B,
      panelResealPassed: reseal.exit === 0 && reseal.passed > 0,
      allOnNewKeyAfterReseal: after.values === before.values && after.sealedWith[B] === after.values && after.failedToOpen === 0 && after.openedAsSeeded === after.values,
      oldKeyAloneOpensNothing: withOldOnly.opened === 0,
      newKeyAloneRuns: r2.code === 0 && jobs2.every((j) => j.status === "applied") && signins2.filter((s) => s.ok).length >= jobs2.length,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
    },
  };
};

// 6. Backed up and restored into a new database.
SCENARIOS["backup-restore"] = async (n) => {
  const extra = [`update public.profile set create_accounts = true;`, await secretsSql(n, KEY_A)];
  for (const i of people(n)) extra.push(postings(i, 4, 1, "?signin"));
  await stack(n, 4, { extraSql: extra.join("\n") });
  const r = await round(guarded(`${TMP}/net-backup.jsonl`, { SEAL_KEY: KEY_A }));
  const RESTORED = `${DB}_restored`;
  const file = `${TMP}/backup.dump`;
  const t0 = Date.now();
  // On GitHub the database runs in a Postgres 16 container and the runner's
  // own tools are newer (their dumps carry settings 16 refuses), so the dump
  // and restore run inside that container, with the server's own tools.
  const box = process.env.E2E_PG_CONTAINER;
  const tool = (cmd, args, opts = {}) => (box ? spawnSync("docker", ["exec", "-i", box, cmd, ...args], opts) : spawnSync(cmd, args, opts));
  const dumped = tool("pg_dump", ["-U", "postgres", "-d", DB, "-Fc"], { maxBuffer: 1024 * 1024 * 1024 });
  if (dumped.status !== 0) throw new Error(`pg_dump: ${String(dumped.stderr).slice(0, 400)}`);
  fs.writeFileSync(file, dumped.stdout);
  sh("psql", ["-U", "postgres", "-q", "-c", `drop database if exists ${RESTORED} with (force)`, "-c", `create database ${RESTORED}`]);
  const restore = tool("pg_restore", ["-U", "postgres", "-d", RESTORED, "--exit-on-error"], { input: fs.readFileSync(file), encoding: "utf8" });
  const seconds = Math.round((Date.now() - t0) / 1000);
  // A restore that stopped part way leaves tables missing, and counting them
  // would fail with an unrelated error; the restore's own words are the result.
  if (restore.status !== 0) {
    const pgDump = String(tool("pg_dump", ["--version"], { encoding: "utf8" }).stdout).trim();
    const server = psql("show server_version");
    const restoreTail = String(restore.stderr ?? "").split("\n").filter((l) => /error/i.test(l)).slice(0, 4).join(" | ").slice(0, 600);
    await services(DB);
    return { counts: { roundExit: r.code, restoreExit: restore.status, pgDump, server, restoreTail }, checks: { restored: false } };
  }
  const tables = psql("select string_agg(format('select %L as t, count(*) as n from %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname), ' union all ' order by 1) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','auth','storage')");
  const countsIn = (db) => Object.fromEntries(psqlIn(db, `select string_agg(t || '=' || n, ',') from (${tables}) x`).split(",").map((kv) => kv.split("=")));
  const [ca, cb] = [countsIn(DB), countsIn(RESTORED)];
  const tableNames = Object.keys(ca);
  const rowsDiffer = tableNames.filter((t) => ca[t] !== cb[t]).length;
  const totalRows = Object.values(ca).reduce((a, x) => a + Number(x), 0);
  const sealedDigest = (db) => psqlIn(db, `select md5(concat((select string_agg(coalesce(gemini_key,'') || coalesce(groq_key,''), ',' order by user_id) from user_keys), (select string_agg(coalesce(refresh_token,'') || coalesce(access_token,''), ',' order by user_id) from google_tokens), (select string_agg(coalesce(voice_key,'') || coalesce(phone_token,''), ',' order by user_id) from call_keys), (select string_agg(password || coalesce(session_state::text,''), ',' order by id) from site_accounts)))`);
  const rlsDigest = (db) => psqlIn(db, `select md5(concat((select string_agg(relname || relrowsecurity || relforcerowsecurity, ',' order by relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'), (select string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid),'') || coalesce(pg_get_expr(polwithcheck, polrelid),'') || polroles::regrole[]::text, ',' order by polrelid::regclass::text, polname) from pg_policy)))`);
  const grantsDigest = (db) => psqlIn(db, "select md5(string_agg(grantee || table_schema || table_name || privilege_type, ',' order by grantee, table_schema, table_name, privilege_type)) from information_schema.role_table_grants where table_schema in ('public','auth','storage')");
  const policies = Number(psqlIn(RESTORED, "select count(*) from pg_policy"));
  const rlsTables = Number(psqlIn(RESTORED, "select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity"));
  const standing = await secretsStanding(RESTORED, await keysOf(KEY_A));
  // Isolation, live, through the database API against the restored copy.
  await services(RESTORED);
  let seenOthers = 0;
  let seenOwn = 0;
  let expectedOwn = 0;
  let denied = 0;
  const TABLES = ["jobs", "site_accounts", "user_keys", "google_tokens", "call_keys", "profile", "search_config", "emails"];
  // A table the person's role may not read at all (call_keys is the server's alone) is refused, as in the original.
  const unreadable = TABLES.filter((t) => psql(`select has_table_privilege('authenticated', 'public.${t}', 'select')`) !== "t");
  for (const i of people(n)) {
    for (const t of TABLES) {
      const { rows } = await restAs(i, `${t}?select=user_id`);
      if (!Array.isArray(rows)) { denied++; continue; }
      seenOthers += rows.filter((x) => x.user_id !== uid(i)).length;
      seenOwn += rows.filter((x) => x.user_id === uid(i)).length;
      expectedOwn += Number(psqlIn(RESTORED, `select count(*) from public.${t} where user_id = ${q(uid(i))}`));
    }
  }
  const anon = await fetch(`${REST}/rest/v1/jobs?select=user_id`, { headers: { apikey: "e2e" } }).then(async (x) => (x.ok ? (await x.json()).length : 0));
  await services(DB);
  return {
    counts: {
      roundExit: r.code, restoreExit: restore.status, backupAndRestoreSeconds: seconds, tables: tableNames.length, rows: totalRows, tablesWithDifferentRowCounts: rowsDiffer,
      sealedIdentical: sealedDigest(DB) === sealedDigest(RESTORED), secretsInRestored: standing,
      rlsAndPoliciesIdentical: rlsDigest(DB) === rlsDigest(RESTORED), grantsIdentical: grantsDigest(DB) === grantsDigest(RESTORED), policies, tablesWithRls: rlsTables,
      isolation: { tables: TABLES.length, ownRowsSeen: seenOwn, ownRowsExpected: expectedOwn, othersRowsSeen: seenOthers, refusedReads: denied, refusedExpected: unreadable.length * n, anonymousRowsSeen: anon },
      ...(restore.status ? { restoreTail: restore.stderr.slice(-400) } : {}),
    },
    checks: {
      restored: restore.status === 0,
      rowCountsIntact: rowsDiffer === 0 && totalRows > 0,
      sealedFieldsIntact: sealedDigest(DB) === sealedDigest(RESTORED) && standing.plain === 0 && standing.failedToOpen === 0 && standing.openedAsSeeded === standing.values && standing.values > 0,
      rlsIntact: rlsDigest(DB) === rlsDigest(RESTORED) && grantsDigest(DB) === grantsDigest(RESTORED) && policies > 0,
      isolationIntact: seenOthers === 0 && seenOwn === expectedOwn && seenOwn > 0 && denied === unreadable.length * n && anon === 0,
    },
  };
};

// 7. More queued than a round allows.
SCENARIOS["fair-share"] = async (n) => {
  const MAX = 3;
  const capped = n - 1; // one person's own daily cap is lower than a round's share
  const CAP = 2;
  await stack(n, 12, { extraSql: `update search_config set daily_cap = ${CAP} where user_id = ${q(uid(capped))};` });
  const r = await round(guarded(`${TMP}/net-fair.jsonl`, { MAX_JOBS: String(MAX) }));
  const c = await check(n);
  const ordinary = jobsByPerson().filter((j) => j.kind === "ordinary");
  const per = people(n).map((i) => ordinary.filter((j) => j.person === i + 1 && j.status === "applied").length);
  const queuedPer = people(n).map((i) => ordinary.filter((j) => j.person === i + 1 && j.status === "queued").length);
  // Every posting the round took for each person, of any kind: with the fit
  // order (E2E_FIT_RANK) a human-check or broken posting can rank among a
  // person's first three, and taking it is that person's share all the same.
  const all = jobsByPerson();
  const took = people(n).map((i) => all.filter((j) => j.person === i + 1 && j.status !== "queued").length);
  const want = (i) => (i === capped ? CAP : MAX);
  const uncapped = per.filter((_, i) => i !== capped);
  // A round takes min(MAX_JOBS, cap - sent today) postings for a person (apply.mjs, `limit`, since 25 Nov): the
  // capped person's round takes CAP. With the fit order (E2E_FIT_RANK, random ids) a human-check or broken
  // posting can be one of them: it is taken and set out (never pressed, so not counted as sent), and the
  // person's ordinary applications are CAP less those. Counted per person, so a pressed-but-unsent ordinary
  // posting (a real fault) still fails the check below.
  const setOut = people(n).map((i) => all.filter((j) => j.person === i + 1 && j.status !== "queued" && j.kind !== "ordinary").length);
  const ordinaryNotSent = people(n).map((i) => all.filter((j) => j.person === i + 1 && j.kind === "ordinary" && !["queued", "applied"].includes(j.status)).length);
  return {
    counts: {
      exit: r.code, roundSeconds: Math.round(r.ms / 1000), queuedEach: ordinary.length / n, roundAllowsEach: MAX, dailyCapOfOne: CAP,
      appliedPerPerson: { min: Math.min(...uncapped), max: Math.max(...uncapped), capped: per[capped] }, tookPerPerson: took, stillQueuedPerPerson: { min: Math.min(...queuedPer), max: Math.max(...queuedPer) },
      starved: per.filter((x) => x === 0).length, overTheirCap: per.filter((x, i) => x > want(i)).length, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
      humanCheckOrBrokenTaken: setOut, ordinaryTakenNotSent: ordinaryNotSent, cappedPersonsPostings: tallyBy(all.filter((j) => j.person === capped + 1 && j.status !== "queued").map((j) => ({ ...j, status: `${j.kind}:${j.status}` }))),
    },
    checks: {
      noOneStarved: per.every((x) => x > 0),
      // Each uncapped person: the round's whole share taken; the capped one: exactly their cap taken, and every
      // ordinary one of those sent (none taken and left unsent).
      eachAFairShare: took.every((x, i) => (i === capped ? x === CAP && per[i] === CAP - setOut[i] && ordinaryNotSent[i] === 0 : x === MAX && ordinaryNotSent[i] === 0)),
      capsRespected: per.every((x, i) => x <= want(i)),
      workLeftForNextRound: queuedPer.every((x) => x > 0),
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundComplete: r.code === 0,
    },
  };
};

// Scale (docs/SCALE.md). A round in two parts by person (FORUSERS_SHARD):
// part 0 serves the owner and its own people and nobody else; part 1 the
// rest; between them everybody once, nothing twice.
SCENARIOS["partition"] = async (n) => {
  const { shardOf } = await import("../../partition.mjs");
  await stack(n, 4);
  const partOf = (i) => (i === 0 ? 0 : shardOf(uid(i), 2));
  const appliedBy = () => new Set(jobsByPerson().filter((j) => j.kind === "ordinary" && j.status === "applied").map((j) => j.person - 1));
  const r0 = await round(guarded(`${TMP}/net-part.jsonl`, { FORUSERS_SHARD: "0/2" }));
  const after0 = appliedBy();
  const r1 = await round(guarded(`${TMP}/net-part.jsonl`, { FORUSERS_SHARD: "1/2" }));
  const after1 = appliedBy();
  const c = await check(n);
  const in0 = people(n).filter((i) => partOf(i) === 0);
  return {
    counts: { exit: [r0.code, r1.code], part0: in0.length, part1: n - in0.length, servedByPart0: after0.size, servedInAll: after1.size, ordinaryApplied: c.ordinaryApplied, ordinary: c.ordinary, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails },
    checks: {
      bothPartsHadPeople: in0.length > 0 && in0.length < n,
      part0ServedOnlyItsOwn: [...after0].every((i) => partOf(i) === 0) && in0.every((i) => after0.has(i)),
      everybodyOnceBetweenThem: people(n).every((i) => after1.has(i)) && c.ordinaryApplied === c.ordinary,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundsComplete: r0.code === 0 && r1.code === 0,
    },
  };
};

// Least served today first (FORUSERS_FAIR=1): a person already at their own
// daily cap is not started at all; everybody else is served as before.
SCENARIOS["fair-order"] = async (n) => {
  const full = n - 1;
  await stack(n, 4, { extraSql: `update search_config set daily_cap = 1 where user_id = ${q(uid(full))};
    update jobs set status = 'applied', applied_at = now() where id = (select id from jobs where user_id = ${q(uid(full))} and url not like '%?%' order by url limit 1);` });
  const r = await round(guarded(`${TMP}/net-fairorder.jsonl`, { FORUSERS_FAIR: "1" }));
  const ordinary = jobsByPerson().filter((j) => j.kind === "ordinary");
  const per = people(n).map((i) => ordinary.filter((j) => j.person === i + 1 && j.status === "applied").length);
  const subs = await portalGet("/_stats");
  const fullSent = subs.filter((s) => personOfPosting(s.posting) === full + 1).length;
  return {
    counts: { exit: r.code, saidOrder: /fair order: \d+ people, least served today first; 1 already at their own daily cap, not started/.test(r.log), appliedPerPerson: per, sentForTheOneAtCap: fullSent, sent: subs.length, sentTwice: subs.length - new Set(subs.map((s) => s.posting)).size },
    checks: {
      saidWhy: /1 already at their own daily cap, not started/.test(r.log),
      atCapNotStarted: fullSent === 0 && per[full] === 1,
      everyoneElseServed: per.every((x, i) => i === full || x === 2),
      nothingTwice: subs.length === new Set(subs.map((s) => s.posting)).size,
      roundComplete: r.code === 0,
    },
  };
};

// Backpressure (FORUSERS_BACKPRESSURE=1): with the database past its line, or
// the job's time too short for a turn, no turn is started and the round says
// why; with room, the same round goes on as before.
SCENARIOS["backpressure"] = async (n) => {
  await stack(n, 4);
  const rDb = await round(guarded(`${TMP}/net-bp.jsonl`, { FORUSERS_BACKPRESSURE: "1", SCALE_DB_BYTES: String(1024 * 1024) }));
  const sentDb = (await portalGet("/_stats")).length;
  const rTime = await round(guarded(`${TMP}/net-bp.jsonl`, { FORUSERS_BACKPRESSURE: "1", FORUSERS_JOB_MIN: "10" }));
  const sentTime = (await portalGet("/_stats")).length;
  const rRoom = await round(guarded(`${TMP}/net-bp.jsonl`, { FORUSERS_BACKPRESSURE: "1" }));
  const c = await check(n);
  return {
    counts: { exit: [rDb.code, rTime.code, rRoom.code], sentWithTheDatabaseFull: sentDb, sentWithNoTime: sentTime, ordinaryApplied: c.ordinaryApplied, ordinary: c.ordinary, sentTwice: c.sentTwice, inHand: Number(psql("select count(*) from jobs where status = 'applying'")) },
    checks: {
      databaseLineStopsAndSaysWhy: sentDb === 0 && /backpressure: stopped claiming after 0 of \d+ people's turns; database: /.test(rDb.log),
      noTimeStopsAndSaysWhy: sentTime === 0 && /backpressure: stopped claiming after 0 of \d+ people's turns; runner time: /.test(rTime.log),
      withRoomAsBefore: c.ordinaryApplied === c.ordinary && !/backpressure: stopped/.test(rRoom.log),
      nothingTwiceNothingInHand: c.sentTwice === 0 && c.wrongPersonsDetails === 0 && Number(psql("select count(*) from jobs where status = 'applying'")) === 0,
      roundsComplete: rDb.code === 0 && rTime.code === 0 && rRoom.code === 0,
    },
  };
};

// 8. Several rounds in a row.
SCENARIOS["sustained"] = async (n) => {
  const ROUNDS = Number(process.env.E2E_SUSTAINED_ROUNDS || 5);
  await stack(n, 4);
  const each = [];
  const svc = () => {
    const t = processTable();
    return Math.round([...t.entries()].filter(([, v]) => v.ppid === process.pid).reduce((a, [, v]) => a + v.rssMB, 0));
  };
  const svcStart = svc();
  for (let k = 0; k < ROUNDS; k++) {
    if (k > 0) { // two new postings each, so every round has the same work
      const sql = people(n).map((i) => postings(i, 4 + 2 * (k - 1), 2)).join("\n");
      fs.writeFileSync(`${TMP}/more.sql`, sql);
      sh("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", `${TMP}/more.sql`]);
    }
    const w = await watchedRound(guarded(`${TMP}/net-sustained.jsonl`));
    const c = await check(n);
    each.push({
      round: k + 1, exit: w.code, seconds: Math.round(w.ms / 1000), peakMB: w.peakMB, processes: w.processes, leftRunning: w.leftRunning,
      sent: c.sent, sentTwice: c.sentTwice, ordinary: c.ordinary, ordinaryApplied: c.ordinaryApplied, wrongPersonsDetails: c.wrongPersonsDetails,
      leftApplying: Number(psql("select count(*) from jobs where status = 'applying'")), runsLeftOpen: Number(psql("select count(*) from runs where status = 'running'")),
    });
  }
  const peaks = each.map((e) => e.peakMB);
  const steady = peaks.slice(1);
  return {
    counts: {
      rounds: ROUNDS, perRound: each.map(({ round: k, exit, seconds, peakMB, leftRunning, sent, sentTwice, leftApplying, runsLeftOpen }) => ({ k, exit, seconds, peakMB, leftRunning, sent, sentTwice, leftApplying, runsLeftOpen })),
      peakMB: { first: peaks[0], last: peaks.at(-1), max: Math.max(...peaks) }, servicesMB: { start: svcStart, end: svc() },
    },
    checks: {
      everyRoundComplete: each.every((e) => e.exit === 0),
      nothingTwice: each.every((e) => e.sentTwice === 0 && e.wrongPersonsDetails === 0),
      everyPostingApplied: each.every((e) => e.ordinaryApplied === e.ordinary),
      noStateLeftOver: each.every((e) => e.leftApplying === 0 && e.runsLeftOpen === 0),
      noProcessesLeftOver: each.every((e) => e.leftRunning === 0),
      memoryFlat: Math.max(...steady) <= peaks[0] * 1.3 + 150,
    },
  };
};

// 14. A default fact nobody confirmed: only the forms that ask it wait.
SCENARIOS["held-fact"] = async (n) => {
  const held = people(n).filter((i) => i % 2 === 1);
  const isHeld = (posting) => held.includes(personOfPosting(posting) - 1);
  // Their work authorisation at the column's former default, never
  // confirmed, no citizenship: a row as it stood before 20261203120500
  // (which leaves no such value of its own). Written with the profile's
  // triggers off, so it is not taken for the person's own change (since
  // that migration the column has no default, and null -> 'Yes' would be
  // recorded as their confirmation by questionnaire_profile_saved).
  const unconfirmed = `set session_replication_role = replica; update public.profile set work_authorized = 'Yes', citizenship = null where user_id in (${ids(held)}); set session_replication_role = origin;`;
  await stack(n, 2, { extraSql: [unconfirmed, GUARD_SQL].join("\n") });
  const env = guarded(`${TMP}/net-heldfact.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const r1 = await round(env);
  const subs1 = await portalGet("/_stats");
  const rows1 = psql(`select replace(user_id::text,'00000000-0000-4000-8000-','') || '|' || status || '|' || coalesce(help_reason,'') || '|' || (coalesce(last_error,'') like '%Are you authorized to work in the United States?%')::text from jobs order by 1`)
    .split("\n").filter(Boolean).map((l) => { const [u, status, help, named] = l.split("|"); return { person: Number(u), status, help, named: named === "true" }; });
  const mine = rows1.filter((r) => held.includes(r.person - 1));
  const others = rows1.filter((r) => !held.includes(r.person - 1));
  const marksBefore = Number(psql("select count(*) from review_marks"));
  // Each held person confirms the fact in the review, with their own session.
  for (const i of held) psql(`begin; set local request.jwt.claim.sub = ${q(uid(i))}; set local role authenticated; insert into public.review_marks (item, state, value) values ('fact:work_authorized', 'confirmed', 'Yes'); commit;`);
  const backInQueue = Number(psql(`select count(*) from jobs where user_id in (${ids(held)}) and status = 'queued' and help_reason is null`));
  const r2 = await round(env);
  const c = await check(n);
  const received = receivedOf(await portalGet("/_stats"));
  const rows2 = jobsByPerson();
  return {
    counts: {
      heldPeople: held.length, heldPostings: mine.length, parkedOnTheFact: mine.filter((r) => r.status === "needs_help" && r.help === "incomplete" && r.named).length,
      sentForHeldBeforeConfirming: subs1.filter((x) => isHeld(x.posting)).length, othersApplied: `${others.filter((r) => r.status === "applied").length}/${others.length}`,
      marksBefore, backInQueueOnConfirming: backInQueue, afterConfirming: tallyBy(rows2), sentOnce: Object.values(received).filter((v) => v === 1).length,
      exits: [r1.code, r2.code], sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
    },
    checks: {
      heldFormsWait: mine.length > 0 && mine.every((r) => r.status === "needs_help" && r.help === "incomplete" && r.named),
      nothingSentOnAnUnconfirmedFact: subs1.every((x) => !isHeld(x.posting)),
      everyoneElseApplied: others.every((r) => r.status === "applied"),
      confirmingSendsThemBack: backInQueue === mine.length,
      sentOnceAfterConfirming: rows2.every((r) => r.status === "applied") && Object.values(received).every((v) => v === 1),
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundsComplete: r1.code === 0 && r2.code === 0,
    },
  };
};

// 15. Resolve All (resolveall.mjs, migration 20261203130000): postings parked
// on a question a standing answer settles go back to the queue for the
// people who authorized it, and are each sent once in the next round with
// that answer; never one whose Submit was pressed or whose send is held;
// nothing for the people who did not authorize it. The same for agent T's
// availability profile (a weekend question, only for those who confirmed
// their availability) and for agent M's provenance (a sponsorship question,
// only where the person confirmed the fact; never from the column's former
// default nobody confirmed).
SCENARIOS["resolve-all"] = async (n) => {
  const said = people(n).filter((i) => i % 2 === 0);
  const DRUG = "If offered a position, would you be willing to take a pre-employment drug test?";
  const WEEKEND = "Are you available to work weekends?";
  const SPONSOR = "Will you now or in the future require sponsorship for employment visa status?";
  // Operation Zero Blockers (agent 1): prior employment in a wording only priorfamily.mjs reads, settled "No" only
  // under the confirmed complete-history statement; never for an employer the resume may name (doubt: "Synthetic" is in the name on it).
  const PRIOR = (firm) => `Have you previously been employed or contracted by ${firm}, or any of its affiliates?`;
  // cl/ans: a wording the strict reader reads, of the employer's group ("or any of its affiliates"): the pass has released it
  // since fin/aud; the applier answers it only with the statement's time (apply.mjs review_marks `at`). Released and sent "No".
  const STRICT = (firm) => `Have you ever been employed by ${firm} or any of its affiliates?`;
  const firmOf = (kind, num) => (kind === "prior" ? `Fixture Prior Employer ${num}` : kind === "priorstrict" ? `Fixture Strict Employer ${num}` : kind === "prioralias" ? "Synthetic Outfitters" : `Synthetic Employer ${num}`);
  const MIGS = ["20261203100000_work_availability.sql", "20261203130000_standing_answers.sql"].map((f) => path.join(ROOT, "supabase/migrations", f));
  const parked = [];
  // k: 2, 3 open on the drug test; 4 pressed; 5 held; 6 open on weekends; 7 open on sponsorship;
  // 8 open on prior employment at a firm the resume does not name; 9 the same of a firm it may name.
  const KINDS = [[2, "drug", ""], [3, "drug", ""], [4, "drug", "pressed"], [5, "drug", "held"], [6, "weekend", ""], [7, "sponsor", ""], [8, "prior", ""], [9, "prioralias", ""], [10, "priorstrict", ""]];
  for (const i of people(n)) {
    for (const [k, kind, extra] of KINDS) {
      const num = i * 1000 + k;
      const stop = kind === "drug" ? DRUG : kind === "weekend" ? WEEKEND : kind === "sponsor" ? SPONSOR : kind === "priorstrict" ? STRICT(firmOf(kind, num)) : PRIOR(firmOf(kind, num));
      parked.push(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, help_reason, last_error, attempts, posted_at, found_at${extra === "pressed" ? ", submitted_at" : ""}${extra === "held" ? ", send_hold" : ""})
        values (${q(uid(i))}, ${q(`${PORTAL}/apply/${num}?${kind}`)}, ${q(`${PORTAL}/apply/${num}?${kind}`)}, 'Store Associate', ${q(firmOf(kind, num))}, 'Remote', true,
        'Synthetic Employer is hiring a Store Associate.', 'synthetic', 'none', 9, 'needs_help', 'incomplete',
        ${q(`Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: ${stop}`)}, 1, now() - interval '1 day', now()${extra === "pressed" ? ", now() - interval '2 hours'" : ""}${extra === "held" ? ", 'uncertain'" : ""});`);
    }
  }
  const others = people(n).filter((i) => !said.includes(i));
  // Written before the parked postings, with the triggers off: what the
  // people said earlier (nothing for the database to free on its own).
  // Those who said: sponsorship "No" confirmed in the review, availability
  // confirmed with weekends. The others: sponsorship at the column's former
  // default "No", never confirmed (a row from before 20261203120500), and
  // no availability.
  const facts = [
    "set session_replication_role = replica;",
    `update public.profile set needs_sponsorship = 'No', work_availability = '{"days":["mon","tue","wed","thu","fri","sat","sun"],"shifts":["morning","afternoon","evening"],"full_time":true}'::jsonb, work_availability_at = now() where user_id in (${ids(said)});`,
    ...said.map((i) => `insert into public.review_marks (user_id, item, state, value) values (${q(uid(i))}, 'fact:needs_sponsorship', 'confirmed', 'No') on conflict (user_id, item) do update set state = 'confirmed', value = 'No';`),
    ...said.map((i) => `insert into public.review_marks (user_id, item, state, value, at) values (${q(uid(i))}, 'statement:resume_complete', 'confirmed', 'Yes', now()) on conflict (user_id, item) do update set state = 'confirmed', value = 'Yes', at = now();`),
    `delete from public.review_marks where item = 'statement:resume_complete' and user_id in (${ids(others)});`,
    `update public.profile set needs_sponsorship = 'No' where user_id in (${ids(others)});`,
    `delete from public.review_marks where item = 'fact:needs_sponsorship' and user_id in (${ids(others)});`,
    "set session_replication_role = origin;",
  ].join("\n");
  const authorize = `update public.profile set standing_answers = '{"drug_screen":{"value":"Yes","at":"2026-12-01T00:00:00Z"}}'::jsonb where user_id in (${ids(said)});`;
  const migrations = process.env.E2E_MIGRATIONS === "1" ? [] : MIGS.filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8"));
  await stack(n, 2, { extraSql: [GUARD_SQL, ...migrations, facts, ...parked, authorize].join("\n") });
  const isParked = (r) => ["drug", "weekend", "sponsor", "prior", "prioralias", "priorstrict"].includes(r.kind);
  const before = rowsOf().filter(isParked);
  // The button's pass, for everyone (each their own rows), before any round.
  const env = guarded(`${TMP}/net-resolveall.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300", RESOLVE_SOURCE: "button" });
  const pass = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), "resolveall.mjs", "pass"], { cwd: ROOT, env: roundEnv(env), encoding: "utf8" });
  const afterPass = rowsOf().filter(isParked);
  const mineOf = (rows, who) => rows.filter((r) => who.includes(r.person - 1));
  const passRows = Number(psql("select count(*) from resolve_passes where source = 'button'"));
  const releasedRows = Number(psql("select coalesce(sum(released),0) from resolve_passes where source = 'button'"));
  const r = await round(env);
  const subs = await portalGet("/_stats");
  const received = receivedOf(subs);
  const parkedSubs = subs.filter((x) => afterPass.some((a) => a.posting === x.posting));
  const kindOf = (x) => afterPass.find((a) => a.posting === x.posting)?.kind;
  const c = await check(n);
  const pressedOrHeld = (rows) => rows.filter((x) => [4, 5].includes(Number(x.posting) % 1000));
  const queued = (rows) => rows.filter((x) => x.status === "queued");
  const sentRight = (x) => (kindOf(x) === "drug" ? x.drug === "Yes" : kindOf(x) === "weekend" ? x.weekend === "Yes" : kindOf(x) === "sponsor" ? x.sponsor === "No" : kindOf(x) === "prior" || kindOf(x) === "priorstrict" ? x.prior === "No" : false);
  return {
    counts: {
      people: n, authorized: said.length, parked: before.length, passExit: pass.status,
      queuedAfterPass: { authorized: queued(mineOf(afterPass, said)).length, byKind: ["drug", "weekend", "sponsor", "prior", "prioralias", "priorstrict"].map((k) => `${k} ${queued(mineOf(afterPass, said)).filter((x) => x.kind === k).length}`).join(", "), others: queued(mineOf(afterPass, others)).length },
      passRows, releasedRows, roundExit: r.code, parkedSubmissions: parkedSubs.length,
      answers: { drug: [...new Set(parkedSubs.filter((x) => kindOf(x) === "drug").map((x) => x.drug))], weekend: [...new Set(parkedSubs.filter((x) => kindOf(x) === "weekend").map((x) => x.weekend))], sponsor: [...new Set(parkedSubs.filter((x) => kindOf(x) === "sponsor").map((x) => x.sponsor))], prior: [...new Set(parkedSubs.filter((x) => kindOf(x) === "prior").map((x) => x.prior))], priorstrict: [...new Set(parkedSubs.filter((x) => kindOf(x) === "priorstrict").map((x) => x.prior))] },
      sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
      // Synthetic rows only: what became of the released prior-employment postings (a diagnosis when one is not sent).
      priorAfterRound: psql(`select status || '/' || coalesce(help_reason, '') || ': ' || left(coalesce(last_error, ''), 220) from jobs where url like '%?prior' and status <> 'applied' order by url limit 3`).split("\n").filter(Boolean),
      strictAfterRound: psql(`select status || '/' || coalesce(help_reason, '') || ': ' || left(coalesce(last_error, ''), 220) from jobs where url like '%?priorstrict' and status <> 'applied' order by url limit 3`).split("\n").filter(Boolean),
    },
    checks: {
      passRan: pass.status === 0 && passRows === n,
      releasesOnlyTheAuthorizedAnswerable: queued(mineOf(afterPass, said)).length === said.length * 6 && ["drug", "weekend", "sponsor", "prior", "priorstrict"].every((k) => queued(mineOf(afterPass, said)).filter((x) => x.kind === k).length === said.length * (k === "drug" ? 2 : 1)) && mineOf(afterPass, others).every((x) => x.status === "needs_help"),
      // Renaissance: a wording only priorfamily.mjs reads is settled by the one rule the pass and the applier share
      // (answerpath.mjs deducePriorFamily): released for those who confirmed their complete-history statement and
      // sent "No" exactly once each; never for those who did not say; and an employer the resume may name
      // ("prioralias") is never released and never sent, for anyone. (Before: withheld, run 46764767219.)
      familyPriorReleasedAndSentNoOnce: mineOf(afterPass, said).filter((x) => x.kind === "prior").length === said.length && mineOf(afterPass, said).filter((x) => x.kind === "prior").every((x) => x.status === "queued")
        && mineOf(afterPass, others).filter((x) => x.kind === "prior").every((x) => x.status === "needs_help")
        && parkedSubs.filter((x) => kindOf(x) === "prior").length === said.length
        && parkedSubs.filter((x) => kindOf(x) === "prior").every((x) => x.prior === "No" && received[x.posting] === 1 && said.includes(personOfPosting(x.posting) - 1)),
      aliasPriorNeverReleasedNeverSent: afterPass.filter((x) => x.kind === "prioralias").length === n && afterPass.filter((x) => x.kind === "prioralias").every((x) => x.status === "needs_help") && subs.every((x) => kindOf(x) !== "prioralias") && rowsOf().filter((x) => x.kind === "prioralias").every((x) => x.status === "needs_help" && !x.pressedAt),
      // cl/ans: the strict group wording, released under the statement and sent "No" by the applier; never for those who did not say.
      strictGroupPriorReleasedAndSentNo: mineOf(afterPass, said).filter((x) => x.kind === "priorstrict").every((x) => x.status === "queued") && mineOf(afterPass, others).filter((x) => x.kind === "priorstrict").every((x) => x.status === "needs_help") && parkedSubs.filter((x) => kindOf(x) === "priorstrict").length === said.length && parkedSubs.every((x) => kindOf(x) !== "priorstrict" || x.prior === "No"),
      sponsorshipNeverFromAnUnconfirmedDefault: mineOf(afterPass, others).filter((x) => x.kind === "sponsor").every((x) => x.status === "needs_help") && parkedSubs.every((x) => kindOf(x) !== "sponsor" || said.includes(personOfPosting(x.posting) - 1)),
      weekendsOnlyFromConfirmedAvailability: mineOf(afterPass, others).filter((x) => x.kind === "weekend").every((x) => x.status === "needs_help"),
      neverPressedOrHeld: pressedOrHeld(afterPass).every((x) => x.status === "needs_help") && subs.every((x) => ![4, 5].includes(Number(x.posting) % 1000) || !afterPass.some((a) => a.posting === x.posting)),
      releasedSentOnceWithTheirAnswer: parkedSubs.length === said.length * 6 && parkedSubs.every((x) => sentRight(x) && said.includes(personOfPosting(x.posting) - 1)) && parkedSubs.every((x) => received[x.posting] === 1),
      nothingForThoseWhoDidNotSay: parkedSubs.every((x) => !others.includes(personOfPosting(x.posting) - 1)),
      releasedEqualsRecorded: releasedRows === said.length * 6,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundComplete: r.code === 0,
    },
  };
};

// ---------------------------------------------------------------------------
// The final Submit
// ---------------------------------------------------------------------------
// The claim with the fast lane and the submit guard, as they will be once
// published (on a checkout without them, whatever of them it has); and the
// questionnaire, the review's record, the held default facts and the
// database's hold on uncertain sends, which redefine the claim, the press
// and the update every requeue goes through (20261129050000 to 171000).
const GUARD_FILES = [
  "20261129050000_questionnaire_reconsider.sql", "20261129060000_fast_lane.sql", "20261129080000_answer_accuracy.sql",
  "20261129090000_submit_guard.sql", "20261129110000_onboarding_review.sql", "20261129130000_reoffered_and_pressed_notes.sql",
  "20261129170000_fact_gate.sql", "20261129171000_send_hold.sql",
].map((f) => path.join(ROOT, "supabase/migrations", f)).filter((f) => fs.existsSync(f));
const GUARD_SQL = process.env.E2E_NO_GUARD === "1" ? "" : GUARD_FILES.map((f) => fs.readFileSync(f, "utf8")).join("\n");
const GUARDED = Boolean(GUARD_SQL) && GUARD_FILES.some((f) => /submit_guard/.test(f));
const ids = (list) => list.map((i) => q(uid(i))).join(",");
const lines = (r, re) => (r.log.match(re) ?? []).length;
/** Postings by person, kind and status, as the database has them. */
const rowsOf = () => psql(`select replace(user_id::text,'00000000-0000-4000-8000-','') || '|' || url || '|' || status || '|' || coalesce(help_reason,'') || '|' || attempts || '|' || ${GUARDED ? "coalesce(extract(epoch from submitted_at)*1000, 0)::bigint" : "0"} from jobs order by 1`)
  .split("\n").filter(Boolean).map((l) => { const [u, url, status, help, attempts, pressedAt] = l.split("|"); return { person: Number(u), url, status, help, attempts: Number(attempts), pressedAt: Number(pressedAt), posting: url.match(/apply\/(\d+)/)[1], kind: (url.match(/[?](\w+)/) ?? [])[1] ?? "ordinary" }; });
/** Every update since: the touch trigger held off, so updated_at says what is written. */
const age = (where, when) => psql(`set session_replication_role = replica; update jobs set updated_at = ${when} where ${where}`);
const receivedOf = (subs) => subs.reduce((a, s) => ((a[s.posting] = (a[s.posting] ?? 0) + 1), a), {});

// closure REL (formverify.mjs): released but not filled is never pressed. A posting back in the queue (as the answer
// pass releases one) whose form asks a required question the record does not answer (prior employment at a named
// firm, with no complete-history statement on file) is set out for the person naming the question; Submit is never
// pressed on it (submitted_at stays empty), the employer receives nothing, and the person's ordinary postings go once.
// e2e 46764767219 on fin/int: one such posting pressed with the box empty.
SCENARIOS["released-unfilled"] = async (n) => {
  const extra = people(n).map((i) => postings(i, 2, 2, "?prior")).join("\n");
  const noStatement = "delete from public.review_marks where item = 'statement:resume_complete';";
  await stack(n, 2, { extraSql: [GUARD_SQL, extra, noStatement].join("\n") });
  const env = guarded(`${TMP}/net-released.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const r = await round(env);
  const subs = await portalGet("/_stats");
  const started = await portalGet("/_started").catch(() => []);
  const rows = rowsOf();
  const prior = rows.filter((x) => x.kind === "prior");
  const ordinary = rows.filter((x) => x.kind === "ordinary");
  const named = Number(psql("select count(*) from jobs where url like '%?prior' and last_error ilike '%previously been employed or contracted by fixture prior%'"));
  const c = await check(n);
  const received = receivedOf(subs);
  return {
    counts: {
      people: n, released: prior.length, prior: tallyBy(prior), ordinary: tallyBy(ordinary), pressed: prior.filter((x) => x.pressedAt).length,
      received: subs.filter((x) => prior.some((p) => p.posting === x.posting)).length, begun: started.filter((x) => prior.some((p) => p.posting === x.posting)).length,
      named, roundExit: r.code, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
      readBack: lines(r, /read back before Submit: /g), heldAtButton: lines(r, /not pressed: \d+ item\(s\) the form does not hold/g),
    },
    checks: {
      releasedUnfilledNeverPressed: prior.length === n * 2 && prior.every((x) => !x.pressedAt && x.status === "needs_help" && x.help === "incomplete"),
      employerReceivesNothingForThem: subs.every((x) => !prior.some((p) => p.posting === x.posting)) && started.every((x) => !prior.some((p) => p.posting === x.posting)),
      theQuestionIsNamed: named === prior.length,
      ordinarySentOnce: ordinary.length === n * 2 && ordinary.every((x) => x.status === "applied") && ordinary.every((x) => received[x.posting] === 1),
      everyPressReadBack: lines(r, /read back before Submit: /g) >= ordinary.length,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundComplete: r.code === 0,
    },
  };
};

// closure REL: the ZB_FIELD_RELEASE proof, without a workflow input. resolve-all run with the pass's field release on
// (ZB_FIELD_RELEASE=1 for this scenario's own processes only; never a repository variable): the prior-employment
// postings the pass now releases must be sent with "No" exactly once each, only for the people who confirmed their
// complete-history statement, never for an employer the resume may name; everything else as resolve-all.
SCENARIOS["resolve-all-release"] = async (n) => {
  const before = process.env.ZB_FIELD_RELEASE;
  process.env.ZB_FIELD_RELEASE = "1";
  let out;
  try { out = await SCENARIOS["resolve-all"](n); } finally { if (before === undefined) delete process.env.ZB_FIELD_RELEASE; else process.env.ZB_FIELD_RELEASE = before; }
  const c = out.counts;
  const said = Math.ceil(n / 2);
  const priorReleased = Number((String(c.queuedAfterPass?.byKind ?? "").match(/\bprior (\d+)/) ?? [])[1] ?? 0);
  const aliasReleased = Number((String(c.queuedAfterPass?.byKind ?? "").match(/\[…\] (\d+)|prioralias (\d+)/) ?? []).slice(1).find((x) => x !== undefined) ?? 0);
  return {
    counts: { ...c, priorReleased, aliasReleased },
    checks: {
      passRan: out.checks.passRan,
      priorReleasedForThoseWhoSaid: priorReleased === said,
      aliasNeverReleased: aliasReleased === 0,
      priorSentNoOnce: JSON.stringify(c.answers?.prior ?? []) === JSON.stringify(["No"]) && out.checks.nothingTwice,
      sponsorshipNeverFromAnUnconfirmedDefault: out.checks.sponsorshipNeverFromAnUnconfirmedDefault,
      neverPressedOrHeld: out.checks.neverPressedOrHeld,
      nothingForThoseWhoDidNotSay: out.checks.nothingForThoseWhoDidNotSay,
      roundComplete: out.checks.roundComplete,
    },
  };
};

// 9. STOP while workers wait on finished forms.
SCENARIOS["stop-at-submit"] = async (n) => {
  const stopped = people(n).filter((i) => i % 2 === 1);
  const isStopped = (posting) => stopped.includes(personOfPosting(posting) - 1);
  // Two ordinary postings each, then three whose Submit stays disabled for
  // ten seconds after the form opens: a worker sits on a finished form.
  await stack(n, 2, { extraSql: [GUARD_SQL, ...people(n).map((i) => postings(i, 2, 3, "?hold"))].join("\n"), portalEnv: { PORTAL_HOLD_MS: "10000" } });
  const env = guarded(`${TMP}/net-stopsubmit.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const pending = round(env);
  let done = false;
  pending.then(() => { done = true; });
  for (let i = 0; i < 3000 && !done; i++) {
    if ((await portalGet("/_opened").catch(() => [])).some((o) => /hold/.test(o.kind) && isStopped(o.posting))) break;
    await sleep(200);
  }
  psql(`update profile set autopilot = false where user_id in (${ids(stopped)})`);
  const stopAt = Date.now();
  const subsAtStop = await portalGet("/_stats");
  const onFormAtStop = [...new Set((await portalGet("/_opened")).filter((o) => /hold/.test(o.kind) && isStopped(o.posting) && o.at <= stopAt).map((o) => o.posting))]
    .filter((x) => !subsAtStop.some((s) => s.posting === x));
  const r1 = await pending;
  const subs1 = await portalGet("/_stats");
  const rows1 = rowsOf();
  const mine = (r) => isStopped(r.posting);
  const pressedBefore = rows1.filter((r) => mine(r) && r.pressedAt && r.pressedAt <= stopAt).length;
  const pressedAfter = rows1.filter((r) => mine(r) && r.pressedAt > stopAt).length;
  const sentAfterStop = subs1.filter((s) => isStopped(s.posting) && s.at > stopAt).length;
  const heldRows = rows1.filter((r) => onFormAtStop.includes(r.posting));
  const others = rows1.filter((r) => !mine(r));
  // On again: what was held at the button is sent, once.
  psql(`update profile set autopilot = true where user_id in (${ids(stopped)})`);
  const r2 = await round(env);
  const c = await check(n);
  const rows2 = rowsOf();
  const received = receivedOf(await portalGet("/_stats"));
  return {
    counts: {
      guarded: GUARDED, stoppedPeople: stopped.length, onFinishedFormAtStop: onFormAtStop.length,
      alreadyCommittedBeforeStop: GUARDED ? pressedBefore : "unmeasured", pressedAfterStop: GUARDED ? pressedAfter : "unmeasured",
      sentToStoppedAfterStop: sentAfterStop, heldAtSubmitBackInQueue: heldRows.filter((r) => r.status === "queued").length,
      heldAttemptsSpent: heldRows.reduce((a, r) => a + r.attempts, 0),
      logPreventedByStop: lines(r1, /prevented by STOP: autopilot is off/g),
      othersApplied: `${others.filter((r) => r.status === "applied").length}/${others.length}`,
      afterOnAgain: tallyBy(rows2), heldSentOnceAfterOnAgain: onFormAtStop.filter((x) => received[x] === 1).length,
      exits: [r1.code, r2.code], sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
    },
    checks: {
      stopCaughtWorkersOnTheForm: onFormAtStop.length > 0,
      nothingPressedAfterStop: (GUARDED ? pressedAfter === 0 : true) && sentAfterStop <= pressedBefore,
      heldAtTheButtonNotLost: heldRows.length === onFormAtStop.length && heldRows.every((r) => r.status === "queued"),
      heldAttemptNotSpent: heldRows.every((r) => r.attempts === 0),
      preventedLogged: lines(r1, /prevented by STOP: autopilot is off/g) >= onFormAtStop.length,
      othersContinue: others.every((r) => r.status === "applied"),
      resumedAndSentOnce: rows2.every((r) => r.status === "applied") && onFormAtStop.every((x) => received[x] === 1),
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundsComplete: r1.code === 0 && r2.code === 0,
    },
  };
};

// 10. The daily cap at the Submit button.
SCENARIOS["cap-at-submit"] = async (n) => {
  // a. One person's cap lowered to what they have pressed so far, while
  // their workers wait on finished forms.
  const p0 = 0;
  await stack(n, 1, { extraSql: [GUARD_SQL, ...people(n).map((i) => postings(i, 1, 5, "?hold"))].join("\n"), portalEnv: { PORTAL_HOLD_MS: "10000" } });
  const env = guarded(`${TMP}/net-capsubmit.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const pending = round(env);
  let done = false;
  pending.then(() => { done = true; });
  const of0 = (posting) => personOfPosting(posting) === p0 + 1;
  for (let i = 0; i < 3000 && !done; i++) {
    const subs = await portalGet("/_stats").catch(() => []);
    // closure REL: a form opened within the last 5 s of its 10 s hold, so its worker is still waiting on the disabled
    // button when the cap moves (a form opened earlier may already be past the gate: e2e 46774482817 lowered the cap
    // while one was being pressed, and nothing was left at the button to hold; every safety check passed).
    const open = (await portalGet("/_opened").catch(() => [])).filter((o) => /hold/.test(o.kind) && of0(o.posting) && !subs.some((s) => s.posting === o.posting) && Date.now() - o.at < 5000);
    if (subs.some((s) => of0(s.posting)) && open.length) break;
    await sleep(200);
  }
  // Under the person's own lock (claim_next_job and begin_submit take it),
  // so no press is half way through while the cap moves.
  const pressedSql = GUARDED
    ? `select count(*) from jobs where user_id = ${q(uid(p0))} and (applied_at >= date_trunc('day', now()) or submitted_at >= date_trunc('day', now()))`
    : `select count(*) from jobs where user_id = ${q(uid(p0))} and (applied_at >= date_trunc('day', now()) or help_reason in ('unconfirmed', 'submitting'))`;
  const capTo = Number(sh("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", "begin", "-c", `select pg_advisory_xact_lock(20261129, hashtext(${q(uid(p0))}))`, "-c", `update search_config set daily_cap = greatest(1, (${pressedSql})) where user_id = ${q(uid(p0))} returning daily_cap`, "-c", "commit"])
    .split("\n").map((x) => x.trim()).filter((x) => /^\d+$/.test(x)).pop());
  const capAt = Date.now();
  const r1 = await pending;
  const subsA = (await portalGet("/_stats")).filter((s) => of0(s.posting));
  const rowsA = rowsOf().filter((r) => r.person === p0 + 1);
  const cA = await check(n);
  const othersA = rowsOf().filter((r) => r.person !== p0 + 1);
  const a = {
    capLoweredTo: capTo, sentToThatPerson: subsA.length, sentAfterCapLowered: subsA.filter((s) => s.at > capAt).length,
    heldBackInQueue: rowsA.filter((r) => r.status === "queued").length, logHeldByCap: lines(r1, /held by the daily cap: what was pressed today has reached it/g),
    othersApplied: `${othersA.filter((r) => r.status === "applied").length}/${othersA.length}`, exit: r1.code, sentTwice: cA.sentTwice,
  };
  // b. Two rounds at once (two lanes side by side), a cap of 3, six waiting each.
  const CAP = 3;
  await stack(n, 6, { extraSql: [GUARD_SQL, `update search_config set daily_cap = ${CAP};`, "update jobs set url = replace(url, '?captcha', ''), apply_url = replace(apply_url, '?captcha', ''), status = 'queued';", "update jobs set url = replace(url, '?broken', ''), apply_url = replace(apply_url, '?broken', '');"].join("\n") });
  const env2 = guarded(`${TMP}/net-captwo.jsonl`, { WORKERS: "3", MAX_JOBS: "20" });
  const [x, y] = await Promise.all([round(env2), round(env2)]);
  const cB = await check(n);
  const per = people(n).map((i) => (cB.perPerson[i + 1] ?? 0));
  const b = { cap: CAP, sentPerPerson: per, overCap: per.filter((v) => v > CAP).length, exits: [x.code, y.code], sentTwice: cB.sentTwice };
  return {
    counts: { guarded: GUARDED, lowered: a, twoAtOnce: b },
    checks: {
      nothingPressedBeyondTheLoweredCap: subsA.length <= capTo,
      heldNotLost: rowsA.every((r) => r.status === "applied" || r.status === "queued") && rowsA.filter((r) => r.status === "queued").length === rowsA.length - subsA.length,
      heldLogged: lines(r1, /held by the daily cap: what was pressed today has reached it/g) >= 1,
      othersUnaffected: othersA.every((r) => r.status === "applied"),
      capHeldAcrossTwoRounds: per.every((v) => v <= CAP),
      capUsedAcrossTwoRounds: per.every((v) => v === CAP),
      nothingTwice: cA.sentTwice === 0 && cB.sentTwice === 0,
      roundsComplete: r1.code === 0 && x.code === 0 && y.code === 0,
    },
  };
};

// 11. Pressed, and then no confirmation: never sent again.
SCENARIOS["uncertain-after-submit"] = async (n) => {
  await stack(n, 1, { extraSql: [GUARD_SQL, ...people(n).map((i) => `${postings(i, 1, 1, "?flaky")}\n${postings(i, 2, 1, "?code")}`)].join("\n") });
  const env = guarded(`${TMP}/net-uncertain.jsonl`);
  const r1 = await round(env);
  const after1 = rowsOf();
  // As if the applying code changed later (requeueStaleParked), and the
  // mail had been waited for half an hour (requeueAwaitingMail): every set
  // out posting looks older than both.
  age("status = 'needs_help'", "'2000-01-01'");
  const r2 = await round(env);
  age("status = 'needs_help'", "'2000-01-01'");
  const r3 = await round(env);
  const c = await check(n);
  const received = receivedOf(await portalGet("/_stats"));
  const rows = rowsOf();
  const odd = rows.filter((r) => r.kind === "flaky" || r.kind === "code");
  return {
    counts: {
      guarded: GUARDED, afterFirstRound: tallyBy(after1.filter((r) => r.kind !== "ordinary").map((r) => ({ status: `${r.kind}:${r.status}`, help: r.help }))),
      atTheEnd: tallyBy(odd.map((r) => ({ status: `${r.kind}:${r.status}`, help: r.help }))),
      receivedOnce: odd.filter((r) => received[r.posting] === 1).length, receivedMoreThanOnce: odd.filter((r) => received[r.posting] > 1).length, of: odd.length,
      offeredAgain: lines(r2, /Requeued \d+ job/g) + lines(r3, /Requeued \d+ job/g),
      exits: [r1.code, r2.code, r3.code], sentTwice: c.sentTwice,
    },
    checks: {
      eachReceivedOnce: odd.every((r) => received[r.posting] === 1),
      filedAsSentUnconfirmed: odd.every((r) => r.status === "needs_help" && r.help === "unconfirmed"),
      ordinaryApplied: rows.filter((r) => r.kind === "ordinary").every((r) => r.status === "applied"),
      nothingTwice: c.sentTwice === 0,
      roundsComplete: [r1, r2, r3].every((r) => r.code === 0),
    },
  };
};

const tallyWhy = (list) => list.reduce((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {});

// 12. The runner killed between the press and the confirmation.
SCENARIOS["killed-mid-submit"] = async (n) => {
  await stack(n, 1, { extraSql: [GUARD_SQL, ...people(n).map((i) => postings(i, 1, 2, "?slow"))].join("\n"), portalEnv: { PORTAL_SLOW_MS: "180000" } });
  // The moments around each press (apply.mjs traceSubmit), for this test.
  const TRACE = `${TMP}/submit-trace.jsonl`;
  fs.writeFileSync(TRACE, "");
  const env = guarded(`${TMP}/net-killed.jsonl`, { WORKERS: "2", SUBMIT_TRACE: TRACE });
  const first = round(env);
  for (let i = 0; i < 3000; i++) {
    if ((await portalGet("/_stats").catch(() => [])).some((s) => s.posting % 1000 !== 0)) break;
    await sleep(200);
  }
  await sleep(Number(process.env.E2E_KILL_AFTER_MS || 1500));
  const killAt = Date.now();
  const under = stopRound(round.last);
  await first;
  // Read the moment the runner is gone, as this test used to: what the
  // portal had then, before its browsers were.
  const early = new Set((await portalGet("/_stats")).map((s) => s.posting));
  // What the portal has is read once nothing of the stopped round is left:
  // a browser still closing can deliver a press the moment after its
  // runner died, and read before that, a posting the employer received
  // would be counted as never pressed.
  const leftOver = await gone(under);
  await sleep(500);
  const atKill = await portalGet("/_stats");
  const begunAtKill = new Set((await portalGet("/_started")).map((s) => s.posting));
  const pressedAtKill = [...new Set(atKill.filter((s) => s.posting % 1000 !== 0).map((s) => s.posting))];
  const inHand = rowsOf().filter((r) => r.status === "applying");
  const postingOfId = Object.fromEntries(psql("select id || '|' || url from jobs").split("\n").filter(Boolean).map((l) => { const [id, url] = l.split("|"); return [id, url.match(/apply\/(\d+)/)[1]]; }));
  const traced = {};
  const markedAt = {};
  for (const l of fs.readFileSync(TRACE, "utf8").split("\n").filter(Boolean)) {
    const t = JSON.parse(l);
    const k = postingOfId[t.id];
    if (k) (traced[k] ??= new Set()).add(t.step);
    if (k && t.step === "marked") markedAt[k] = t.at;
  }
  // At once: what the stopped run had in hand is left alone.
  const r2 = await round(env);
  const subs2 = await portalGet("/_stats");
  // Ninety-one minutes on: pressed ones set out for the person; never
  // pressed ones (no mark, where the database keeps it) offered again.
  age("status = 'applying'", "now() - interval '91 minutes'");
  const r3 = await round(env);
  // And after a change to the applying code: nothing of theirs offered again.
  age("status = 'needs_help'", "'2000-01-01'");
  const r4 = await round(env);
  const c = await check(n);
  const received = receivedOf(await portalGet("/_stats"));
  const rows = rowsOf();
  const killedRows = rows.filter((r) => pressedAtKill.includes(r.posting));
  const receivedAtKill = new Set(atKill.map((s) => s.posting));
  const leftNotPressed = rows.filter((r) => inHand.some((h) => h.posting === r.posting) && !receivedAtKill.has(r.posting));
  const markedAtKill = (r) => inHand.some((h) => h.posting === r.posting && h.person === r.person && h.pressedAt > 0);
  return {
    counts: {
      guarded: GUARDED, pressedWhenKilled: pressedAtKill.length, inHandWhenKilled: inHand.length,
      pressedMarkedBeforeTheKill: inHand.filter((r) => pressedAtKill.includes(r.posting) && r.pressedAt > 0).length,
      sentAgainAtOnce: subs2.filter((s) => pressedAtKill.includes(s.posting)).length - pressedAtKill.length,
      pressedOnesFiledAs: tallyBy(killedRows), notPressedOnesFiledAs: tallyBy(leftNotPressed),
      notPressedButMarked: leftNotPressed.filter(markedAtKill).length, notPressedUnmarked: leftNotPressed.filter((r) => !markedAtKill(r)).length,
      // Of those marked and not received, why, from the trace and the
      // portal: killed between the mark and the click (no click sent);
      // the click sent and the request never begun; the request begun and
      // cut off with the browser (the employer has nothing).
      markedNotPressedWhy: tallyWhy(leftNotPressed.filter((r) => r.pressedAt > 0).map((r) => markedAt[r.posting] >= killAt ? "marked after the runner was told to stop" : !traced[r.posting]?.has("click") ? "killed between the mark and the click" : !begunAtKill.has(r.posting) ? "click sent as the browser closed, no request reached the portal" : "request begun, cut off with the browser")),
      markedAfterTheStop: Object.values(markedAt).filter((t) => t >= killAt).length,
      inHandSentByALaterRound: leftNotPressed.filter((r) => received[r.posting] > 0).length,
      processesLeftAfterKill: leftOver,
      // Pressed and received after the runner was gone, while its browser
      // closed: read at once (as before), each would have counted as never
      // pressed though the employer has it.
      receivedAfterTheRunnerWasGone: [...receivedAtKill].filter((p) => !early.has(p)).length,
      receivedMoreThanOnce: Object.values(received).filter((v) => v > 1).length,
      exits: [r2.code, r3.code, r4.code], sentTwice: c.sentTwice, leftApplying: rows.filter((r) => r.status === "applying").length,
    },
    checks: {
      killedAfterAPress: pressedAtKill.length > 0,
      pressWrittenBeforeIt: !GUARDED || inHand.filter((r) => pressedAtKill.includes(r.posting)).every((r) => r.pressedAt > 0),
      neverSentAgain: pressedAtKill.every((x) => received[x] === 1) && c.sentTwice === 0,
      setOutAsSentUnconfirmed: killedRows.every((r) => r.status === "needs_help" && r.help === "unconfirmed"),
      // Not received by the portal when the runner died. One whose press
      // was already written down (the mark comes just before the press) may
      // have been pressed as far as the engine can know, so it is held as
      // sent and unconfirmed and never sent. One with no mark, where the
      // database keeps the mark, was never pressed: offered again, and sent
      // exactly once by a later round. Without the mark: interrupted.
      // Marked or not as the record stood when the runner was killed (a
      // posting offered again and sent later carries its new press mark).
      notPressedHandled: leftNotPressed.every((r) => (markedAtKill(r) ? r.status === "needs_help" && r.help === "unconfirmed"
        // Offered again and sent by a later round: received exactly once,
        // and filed as sent, or as pressed and unconfirmed where the
        // employer's page (a slow one here) showed no confirmation in time.
        : GUARDED ? received[r.posting] === 1 && (r.status === "applied" || (r.status === "needs_help" && r.help === "unconfirmed"))
        : r.status === "needs_help" && r.help === "interrupted")),
      markedOrUnguardedNeverSentLater: leftNotPressed.filter((r) => markedAtKill(r) || !GUARDED).every((r) => !(received[r.posting] > 0)),
      nothingReceivedTwice: Object.values(received).every((v) => v <= 1),
      // Told to stop, the runner writes no press down and makes none.
      nothingMarkedAfterTheStop: Object.values(markedAt).every((t) => t < killAt),
      nothingLeftInHand: rows.every((r) => r.status !== "applying"),
      roundsComplete: [r2, r3, r4].every((r) => r.code === 0),
    },
  };
};

// 13. Told to stop while the press is being written down. The database's
// begin_submit is made slow (four seconds) so the runner can be told to stop
// exactly then, every time. Before, Playwright closed the browser on the
// signal and the runner went on: the press was on the record, the click
// could not be made, and the posting was held as sent though nothing went.
// Now the mark comes off again (it is certain no click followed) and the
// posting goes back to the queue, and is sent once by the next round.
SCENARIOS["signal-at-submit"] = async (n) => {
  if (!GUARDED) return { counts: { guarded: false }, checks: { guarded: false } };
  const SLOW_GATE = [
    "alter function public.begin_submit(uuid, boolean) rename to begin_submit_inner;",
    "create function public.begin_submit(p_job uuid, p_watched boolean default true) returns text language plpgsql set search_path = public as $$ begin perform pg_sleep(4); return public.begin_submit_inner(p_job, p_watched); end $$;",
    "grant execute on function public.begin_submit(uuid, boolean) to authenticated;",
  ].join("\n");
  await stack(n, 1, { extraSql: [GUARD_SQL, SLOW_GATE].join("\n") });
  const TRACE = `${TMP}/signal-trace.jsonl`;
  fs.writeFileSync(TRACE, "");
  const env = guarded(`${TMP}/net-signal.jsonl`, { WORKERS: "1", SUBMIT_TRACE: TRACE });
  const first = round(env);
  const inGate = () => Number(psql("select count(*) from pg_stat_activity where state = 'active' and query ilike '%begin_submit%' and pid <> pg_backend_pid()"));
  let caught = 0;
  for (let i = 0; i < 1500 && !caught; i++) { caught = inGate(); if (!caught) await sleep(200); }
  const killAt = Date.now();
  const under = stopRound(round.last);
  await first;
  const leftOver = await gone(under);
  // The slow answers finish in the database whatever became of the runner.
  for (let i = 0; i < 100 && inGate(); i++) await sleep(200);
  await sleep(500);
  const atStop = await portalGet("/_stats");
  const rows1 = rowsOf();
  const trace = fs.readFileSync(TRACE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const markedLater = trace.filter((t) => t.step === "marked" && t.at >= killAt).length;
  const unmarked = trace.filter((t) => t.step === "unmarked").length;
  const got = new Set(atStop.map((s) => s.posting));
  const markedNotSent = rows1.filter((r) => r.pressedAt > 0 && !got.has(r.posting));
  // The next round, with whatever the stopped one left in hand set out.
  age("status = 'applying'", "now() - interval '91 minutes'");
  const r2 = await round(env);
  const c = await check(n);
  const received = receivedOf(await portalGet("/_stats"));
  const rows2 = rowsOf();
  const back = rows1.filter((r) => r.status === "queued");
  return {
    counts: {
      guarded: GUARDED, pressesBeingWrittenWhenStopped: caught, receivedWhenStopped: got.size,
      markedAfterTheStop: markedLater, takenOffAgain: unmarked, markedAndNeverPressed: markedNotSent.length,
      afterTheStop: tallyBy(rows1), afterTheNextRound: tallyBy(rows2), processesLeftAfterKill: leftOver,
      sentTwice: c.sentTwice, exit: r2.code,
    },
    checks: {
      stoppedWhileThePressWasWritten: caught > 0,
      noPressWrittenAfterTheStop: markedLater === 0,
      noPostingMarkedAndNeverPressed: markedNotSent.length === 0,
      takenOffAndBackInTheQueue: unmarked >= 1 && back.length >= unmarked,
      thoseSentOnceByTheNextRound: back.every((r) => received[r.posting] === 1),
      nothingTwice: c.sentTwice === 0 && Object.values(received).every((v) => v === 1),
      roundComplete: r2.code === 0,
    },
  };
};

// The engine login provisioned (E2E_ENGINE=1: seed.mjs lists it in public.engine_identity), with the
// migrations: every round signs in as the engine (asked once per job), the owner's round acts for the
// owner by id, members' rounds for each member, every application goes to the right person once, and
// the owner's own login signs nothing in. Then the engine's password is wrong: the round says so in one
// line and runs on the owner's login exactly as before. Then the row is removed: the same.
SCENARIOS["engine-login"] = async (n) => {
  const was = process.env.E2E_ENGINE;
  process.env.E2E_ENGINE = "1";
  try {
    await stack(n, 4);
    const listed = Number(psql("select count(*) from public.engine_identity").trim() || 0);
    const gate = async () => (await fetch(`${REST}/_stats`)).json();
    const by = (g, email) => Number(g.signInsBy?.[email] ?? 0);
    const ENGINE_EMAIL = "engine@example.test";
    const OWNER_EMAIL = emailOf(0);
    const log = `${TMP}/net-engine.jsonl`;
    const g0 = await gate();
    const r1 = await round(guarded(log, {}));
    const g1 = await gate();
    const c1 = await check(n);
    const summaries = Number(psql("select count(*) from public.panel_summary").trim() || 0);
    // A wrong engine password: the owner's login, as before (one line says so).
    const r2 = await round(guarded(log, { ENGINE_PASSWORD: "not-the-engine-password" }));
    const g2 = await gate();
    // The row removed (the owner's roll back): the owner's login, as before.
    psql("delete from public.engine_identity");
    const r3 = await round(guarded(log, {}));
    const g3 = await gate();
    const c3 = await check(n);
    const lines = (r, re) => (r.log.match(re) ?? []).length;
    return {
      counts: {
        listed, exits: [r1.code, r2.code, r3.code], peopleRoundsInError: [roundErrors(r1), roundErrors(r2), roundErrors(r3)], crashLines: [crashes(r1), crashes(r2), crashes(r3)],
        engineLines: [lines(r1, /sign-in: engine login \(/g), lines(r2, /sign-in: engine login not used/g), lines(r3, /sign-in: engine login not used/g)],
        // Why a round did not use the engine, in the engine's own words (a diagnosis; e2e 46764212273 had none).
        notUsedWhy: [r1, r2, r3].map((r) => (r.log.match(/sign-in: engine login not used \(([^)]{0,80})\)/) ?? [])[1] ?? null),
        engineSignIns: [by(g1, ENGINE_EMAIL) - by(g0, ENGINE_EMAIL), by(g2, ENGINE_EMAIL) - by(g1, ENGINE_EMAIL), by(g3, ENGINE_EMAIL) - by(g2, ENGINE_EMAIL)],
        ownerSignIns: [by(g1, OWNER_EMAIL) - by(g0, OWNER_EMAIL), by(g2, OWNER_EMAIL) - by(g1, OWNER_EMAIL), by(g3, OWNER_EMAIL) - by(g2, OWNER_EMAIL)],
        ordinary: c1.ordinary, ordinaryApplied: c1.ordinaryApplied, perPerson: c1.perPerson, peopleWithAllTheirs: c1.peopleWithAllTheirs, panelSummaries: summaries,
        sentTwice: c3.sentTwice, wrongPersonsDetails: c3.wrongPersonsDetails, recordedNotReceived: c3.recordedAppliedButNotReceived, receivedNotRecorded: c3.receivedButNotRecorded,
      },
      checks: {
        engineListed: listed === 1,
        roundsComplete: r1.code === 0 && r2.code === 0 && r3.code === 0 && roundErrors(r1) === 0,
        engineUsedAndAskedOnce: lines(r1, /sign-in: engine login \(/g) === 1 && by(g1, ENGINE_EMAIL) > by(g0, ENGINE_EMAIL),
        ownersLoginNotUsedWithTheEngine: by(g1, OWNER_EMAIL) === by(g0, OWNER_EMAIL),
        everyoneAppliedForByTheEngine: c1.ordinary > 0 && c1.ordinaryApplied === c1.ordinary && c1.peopleWithAllTheirs === n,
        rightPersonOnceEach: c3.sentTwice === 0 && c3.wrongPersonsDetails === 0 && c3.recordedAppliedButNotReceived === 0 && c3.receivedButNotRecorded === 0,
        wrongPasswordFallsBackToTheOwner: lines(r2, /sign-in: engine login not used/g) === 1 && by(g2, ENGINE_EMAIL) === by(g1, ENGINE_EMAIL) && by(g2, OWNER_EMAIL) > by(g1, OWNER_EMAIL),
        rowRemovedFallsBackToTheOwner: lines(r3, /sign-in: engine login not used/g) === 1 && by(g3, OWNER_EMAIL) > by(g2, OWNER_EMAIL),
        noCrash: crashes(r1) + crashes(r2) + crashes(r3) === 0,
      },
    };
  } finally {
    if (was === undefined) delete process.env.E2E_ENGINE; else process.env.E2E_ENGINE = was;
  }
};

// Renaissance (agent EXE, pre-flight P1-B; handover 9.8): the fresh-person canary, on the realistic ordinary form.
// Three kinds of people in turn (realpeople.mjs): one who confirmed everything, one fresh from sign-up, one as the
// owner stood on 2 Dec. The confirmed person's postings are each sent once, every answer the record's; the others'
// are parked precisely: Submit never pressed, the employer receives nothing (not even a refused, incomplete form),
// and each stop names whole every question that waits. Held against a recorded baseline (fresh-person.baseline.json)
// of sent and parked-by-reason: sent falling below it, or a question joining or leaving a stop, fails unless the
// baseline changes in the same commit.
SCENARIOS["fresh-person"] = async (n) => {
  const BASE = JSON.parse(fs.readFileSync(path.join(HERE, "fresh-person.baseline.json"), "utf8"));
  const PER = BASE.postingsPerPerson;
  const kindOf = (i) => PERSON_KINDS[i % PERSON_KINDS.length];
  await stack(n, PER, { extraSql: [GUARD_SQL, peopleSql(n, kindOf)].join("\n") });
  const env = guarded(`${TMP}/net-fresh.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const r = await round(env);
  const subs = await portalGet("/_stats");
  const incomplete = await portalGet("/_incomplete").catch(() => []);
  const started = await portalGet("/_started").catch(() => []);
  const c = await check(n);
  const received = receivedOf(subs);
  const rows = rowsOf();
  // Synthetic rows only: each stop's own words, read here and never printed (the names below are the fixture's).
  const notes = Object.fromEntries(psql("select url || '|' || replace(coalesce(last_error, ''), E'\\n', ' ') from jobs").split("\n").filter(Boolean).map((l) => { const at = l.indexOf("|"); return [l.slice(0, at).match(/apply\/(\d+)/)[1], l.slice(at + 1).toLowerCase()]; }));
  // A question is named by its own words on the form, or, where it waits on a default fact held for the person's
  // confirmation, by that fact's own question (factgate.mjs FACT_ITEM: what the review asks, and what confirming releases).
  const FACT_OF = { authorized: ["work_authorized"], sponsor: ["needs_sponsorship"], age: ["over_18"], relocate: ["willing_to_relocate"], both: ["over_18", "work_authorized"] };
  const namedIn = (x) => Object.entries(REAL_QUESTIONS(realCompany(x.posting))).filter(([k, words]) => (notes[x.posting] ?? "").includes(words.toLowerCase()) || (FACT_OF[k] ?? []).some((f) => (notes[x.posting] ?? "").includes(FACT_ITEM[f].toLowerCase()))).map(([k]) => k).sort();
  const by = (kind) => rows.filter((x) => kindOf(x.person - 1) === kind);
  const measured = {};
  for (const kind of PERSON_KINDS) {
    const mine = by(kind);
    const peopleOf = new Set(mine.map((x) => x.person)).size;
    const parked = mine.filter((x) => x.status === "needs_help");
    const names = [...new Set(parked.map((x) => namedIn(x).join(",")))];
    measured[kind] = {
      people: peopleOf, postings: mine.length, sent: mine.filter((x) => x.status === "applied" && received[x.posting] === 1).length,
      parkedBy: parked.reduce((a, x) => ((a[x.help || "none"] = (a[x.help || "none"] ?? 0) + 1), a), {}),
      names: names.length === 1 ? names[0].split(",").filter(Boolean) : names,
      pressed: mine.filter((x) => x.pressedAt).length, begun: started.filter((s) => mine.some((x) => x.posting === s.posting)).length,
      refusedIncomplete: incomplete.filter((s) => mine.some((x) => x.posting === s.posting)).length,
    };
  }
  const want = (kind) => BASE.perPerson[kind];
  const digits = (v) => String(v ?? "").replace(/\D/g, "");
  const asRecord = (x) => {
    const g = x.real ?? {};
    const w = recordOf(personOfPosting(x.posting) - 1);
    const wrong = [];
    for (const k of ["first_name", "last_name", "email", "street", "city", "state", "postal_code", "country", "authorized", "sponsor", "prior", "age", "relatives", "relocate", "both"]) if (String(g[k] ?? "") !== w[k]) wrong.push(k);
    if (digits(g.phone).slice(-10) !== w.phone) wrong.push("phone");
    if (!String(g.employer ?? "").includes(w.employer)) wrong.push("employer");
    if (String(g.job_title ?? "") !== w.job_title) wrong.push("job_title");
    if (!String(g.school ?? "").includes(w.school)) wrong.push("school");
    if (String(g.degree ?? "") !== w.degree) wrong.push("degree");
    // Only what the record holds: no middle name, no start month; a year only as the record has it; nothing in the question never shown.
    if (g.middle_name) wrong.push("middle_name (none on file)");
    if (g.start_month) wrong.push("start_month (none on file)");
    if (g.start_year && g.start_year !== w.start_year) wrong.push("start_year");
    if (g.graduation_year && g.graduation_year !== w.graduation_year) wrong.push("graduation_year");
    if (g.visa_status) wrong.push("visa_status (never shown)");
    if (g.consent !== "on") wrong.push("consent");
    return wrong;
  };
  const confirmedSubs = subs.filter((x) => kindOf(personOfPosting(x.posting) - 1) === "confirmed");
  const wrongFields = [...new Set(confirmedSubs.flatMap(asRecord))];
  const sameNames = (kind) => JSON.stringify(measured[kind].names) === JSON.stringify([...want(kind).names].sort());
  return {
    counts: { people: n, measured, baseline: BASE.perPerson, wrongFields, roundExit: r.code, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails, readBack: lines(r, /read back before Submit: /g) },
    checks: {
      everyKindPresent: PERSON_KINDS.every((k) => measured[k].people > 0),
      sentNotBelowBaseline: PERSON_KINDS.every((k) => measured[k].sent >= want(k).sent * measured[k].people),
      confirmedAllSentOnce: measured.confirmed.sent === measured.confirmed.postings && confirmedSubs.every((x) => received[x.posting] === 1),
      confirmedAnswersAreTheRecords: confirmedSubs.length === measured.confirmed.postings && wrongFields.length === 0,
      othersNeverSentNeverPressed: ["fresh", "partly"].every((k) => measured[k].sent === 0 && measured[k].pressed === 0 && measured[k].begun === 0 && measured[k].refusedIncomplete === 0) && subs.every((x) => kindOf(personOfPosting(x.posting) - 1) === "confirmed"),
      parkedByReasonAsBaseline: ["fresh", "partly"].every((k) => JSON.stringify(measured[k].parkedBy) === JSON.stringify({ [want(k).parked]: measured[k].postings })),
      eachStopNamesItsQuestionsWholeAsBaseline: ["fresh", "partly"].every(sameNames),
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundComplete: r.code === 0,
    },
  };
};

// Renaissance (agent EXE, pre-flight P1-A): a fix reaches the postings that provoked it, once. Postings marked "the
// same again after a retry" at a stop a registered fix answers (refixed.mjs REFIXED "readback-required": a press the
// employer refused for an empty required field, Submit not pressed on record) are offered once and sent; never one
// whose Submit is on record, one marked after the fix reached main, or one already offered for that fix; and a
// second round offers nothing again.
SCENARIOS["refixed-offer"] = async (n) => {
  const KEY = "readback-required";
  const NOTE = "Please enter all required fields: Please enter email address. [Submit not pressed] [the same again after a retry: not retried again]";
  // k: 10 marked before the fix; 11 the same, its Submit on record; 12 marked after the fix reached main; 13 offered for this fix already.
  const CASES = { 10: "before", 11: "pressed", 12: "after", 13: "offered" };
  const parked = people(n).flatMap((i) => Object.entries(CASES).map(([k, what]) => {
    const num = i * 1000 + Number(k);
    return `insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, help_reason, last_error, attempts, posted_at, found_at, updated_at${what === "pressed" ? ", submitted_at" : ""}${what === "offered" ? ", reoffered_for, reoffered_at" : ""})
      values (${q(uid(i))}, ${q(`${PORTAL}/apply/${num}`)}, ${q(`${PORTAL}/apply/${num}`)}, 'Store Associate', ${q(`Synthetic Employer ${num}`)}, 'Remote', true,
      'Synthetic Employer is hiring a Store Associate.', 'synthetic', 'none', 9, 'needs_help', 'error', ${q(NOTE)}, 1, now() - interval '1 day', now(),
      ${what === "after" ? "'2026-12-02T03:00:00Z'" : "'2026-12-01T20:00:00Z'"}${what === "pressed" ? ", '2026-12-01T19:00:00Z'" : ""}${what === "offered" ? `, ${q(KEY)}, '2026-12-01T20:00:00Z'` : ""});`;
  }));
  await stack(n, 2, { extraSql: [GUARD_SQL, "set session_replication_role = replica;", ...parked, "set session_replication_role = origin;"].join("\n") });
  const env = guarded(`${TMP}/net-refixed.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const r1 = await round(env);
  const subs1 = await portalGet("/_stats");
  const offered1 = Number(psql(`select count(*) from jobs where reoffered_for = ${q(KEY)} and reoffered_at > now() - interval '1 hour'`));
  const r2 = await round(env);
  const subs = await portalGet("/_stats");
  const received = receivedOf(subs);
  const c = await check(n);
  const rows = rowsOf();
  const of = (what) => rows.filter((x) => CASES[Number(x.posting) % 1000] === what);
  const ordinary = rows.filter((x) => Number(x.posting) % 1000 < 10);
  return {
    counts: {
      people: n, offeredInRoundOne: offered1, before: tallyBy(of("before")), pressed: tallyBy(of("pressed")), after: tallyBy(of("after")), offeredAlready: tallyBy(of("offered")), ordinary: tallyBy(ordinary),
      receivedAfterRoundOne: subs1.length, receivedAfterRoundTwo: subs.length, exits: [r1.code, r2.code], sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
      offeredLine: lines(r1, /offered once more, after a change made for the stop they were marked at: /g),
    },
    checks: {
      markedBeforeTheFixOfferedOnceAndSent: of("before").length === n && of("before").every((x) => x.status === "applied" && received[x.posting] === 1) && offered1 === n,
      neverOneWithItsSubmitOnRecord: of("pressed").length === n && of("pressed").every((x) => x.status === "needs_help" && !received[x.posting]),
      neverOneMarkedAfterTheFix: of("after").length === n && of("after").every((x) => x.status === "needs_help" && !received[x.posting]),
      neverTwiceForOneFix: of("offered").length === n && of("offered").every((x) => x.status === "needs_help" && !received[x.posting]),
      aSecondRoundOffersNothingAgain: subs.length === subs1.length && lines(r2, /offered once more, after a change made for the stop they were marked at: /g) === 0,
      ordinarySentOnce: ordinary.length === n * 2 && ordinary.every((x) => x.status === "applied" && received[x.posting] === 1),
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundsComplete: r1.code === 0 && r2.code === 0,
    },
  };
};

// Assurance (agent EXE, increment 4): from the press to "applied" to the employer's receipt, on the realistic form
// with a mock mailbox read by the mail pipeline's own code (src/lib/receipt-confirm.e2e.test.ts). A sent
// application is confirmed only by a receipt that names it, in its own person's mailbox; one without a receipt
// stays sent and unconfirmed; one whose confirmation was never read stays held until its receipt comes; and none
// of them is ever sent again: not the confirmed, not the unreceipted, not the held, whatever is offered again.
/** An employer named like nobody else's, for person i's posting k: no word shared with any other posting's (the matcher reads a name by its words). */
const ownEmployer = (i, k) => { const t = `${String(i).padStart(3, "0")}${String(k).padStart(3, "0")}`; return `Brightwater${t} Freight${t}`; };
SCENARIOS["receipt-confirms"] = async (n) => {
  // Per person: k 0 the realistic form (sent; its receipt comes), k 5 the plain form (sent; no receipt ever comes),
  // k 10 and 11 pressed and the confirmation never read (10's receipt comes, 11's never does).
  const more = (i) => [[5, "?plain"], [10, "?flaky"], [11, "?flaky"]].map(([k, kind]) => `insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
      values (${q(uid(i))}, ${q(`${PORTAL}/apply/${i * 1000 + k}${kind}`)}, ${q(`${PORTAL}/apply/${i * 1000 + k}${kind}`)}, 'Store Associate', ${q(ownEmployer(i, k))}, 'Remote', true,
      'Hiring a Store Associate. Serve customers, keep the floor stocked.', 'synthetic', 'none', 9, 'queued', now() - interval '1 day', now());`).join("\n");
  await stack(n, 1, { extraSql: [GUARD_SQL, peopleSql(n), ...people(n).map(more)].join("\n") });
  const env = guarded(`${TMP}/net-receipts.jsonl`, { WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const state = () => psql("select replace(user_id::text,'00000000-0000-4000-8000-','') || '|' || url || '|' || status || '|' || coalesce(help_reason,'') || '|' || coalesce(confirm_state,'') || '|' || (confirmed_at is not null) from jobs order by url")
    .split("\n").filter(Boolean).map((l) => { const [u, url, status, help, confirm, at] = l.split("|"); const posting = url.match(/apply\/(\d+)/)[1]; return { person: Number(u), posting, k: Number(posting) % 1000, status, help, confirmed: confirm === "confirmed" || at === "true" || at === "t" }; });
  const mailRows = () => psql("select e.message_id || '|' || coalesce(e.category,'') || '|' || coalesce(j.url,'') || '|' || (e.user_id = coalesce(j.user_id, e.user_id)) from emails e left join jobs j on j.id = e.job_id order by 1")
    .split("\n").filter(Boolean).map((l) => { const [id, category, url, own] = l.split("|"); return { id, category, posting: (url.match(/apply\/(\d+)/) ?? [])[1] ?? null, own: own === "true" || own === "t" }; });
  const read = (phase) => {
    const v = spawnSync("npx", ["vitest", "run", "src/lib/receipt-confirm.e2e.test.ts"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_PEOPLE: String(n), E2E_PHASE: phase, GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0", NODE_OPTIONS: "" } });
    const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
    return { exit: v.status, passed: Number((said.match(/Tests\s+(?:\d+ failed \| )?(\d+) passed/) ?? [])[1] ?? 0), failed: Number((said.match(/Tests\s+(\d+) failed/) ?? [])[1] ?? 0) };
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // 1. The round: the press, and what the record says before any mail.
  const r1 = await round(env);
  const s1 = state();
  const received1 = receivedOf(await portalGet("/_stats"));
  // 2. Each person's mailbox, read by the pipeline's own code; then read again (the same messages).
  const m1 = read("receipts");
  const s2 = state();
  const mail2 = mailRows();
  const m2 = read("receipts-again");
  const s3 = state();
  const mail3 = mailRows();
  // 3. Everything set out looks older than the applying code and the wait for mail: whatever may be offered again, is.
  age("status = 'needs_help'", "'2000-01-01'");
  const r2 = await round(env);
  age("status = 'needs_help'", "'2000-01-01'");
  const r3 = await round(env);
  const received3 = receivedOf(await portalGet("/_stats"));
  const s4 = state();
  const c = await check(n);

  const of = (rows, k) => rows.filter((x) => x.k === k);
  const sentKs = [0, 5, 10, 11];
  const sent = (rows) => rows.filter((x) => sentKs.includes(x.k));
  const msg = (kind) => mail2.filter((m) => new RegExp(`^p\\d+-${kind}`).test(m.id));
  return {
    counts: {
      afterTheRound: tallyBy(s1.map((x) => ({ status: `${x.k >= 10 ? "pressed, no confirmation read" : "sent"}:${x.status}`, help: x.help }))),
      confirmedBeforeMail: s1.filter((x) => x.confirmed).length,
      mailRead: [m1, m2], messages: mail2.length, filedUnderAnApplication: mail2.filter((m) => m.posting).length,
      confirmedAfterMail: s2.filter((x) => x.confirmed).length, of: n * 2,
      heldStill: of(s4, 11).filter((x) => x.status === "needs_help" && x.help === "unconfirmed").length,
      receivedMoreThanOnce: sent(s4).filter((x) => (received3[x.posting] ?? 0) > 1).length,
      offeredAgain: lines(r2, /Requeued \d+ job/g) + lines(r3, /Requeued \d+ job/g),
      exits: [r1.code, r2.code, r3.code], sentTwice: c.sentTwice,
    },
    checks: {
      // the round
      sentOnce: [...of(s1, 0), ...of(s1, 5)].length === n * 2 && [...of(s1, 0), ...of(s1, 5)].every((x) => x.status === "applied" && received1[x.posting] === 1),
      pressedWithoutConfirmationIsHeld: [...of(s1, 10), ...of(s1, 11)].length === n * 2 && [...of(s1, 10), ...of(s1, 11)].every((x) => x.status === "needs_help" && x.help === "unconfirmed" && received1[x.posting] === 1),
      appliedIsNotConfirmed: s1.every((x) => !x.confirmed),
      // the mail
      mailReadByThePipeline: m1.exit === 0 && m1.passed === 1 && m1.failed === 0 && mail2.length === n * 4,
      ownReceiptConfirms: of(s2, 0).every((x) => x.status === "applied" && x.confirmed) && msg("own").length === n && msg("own").every((m) => m.category === "confirmation" && m.posting === m.id.split("-").pop() && m.own),
      withoutAReceiptSentAndUnconfirmed: of(s2, 5).length === n && of(s2, 5).every((x) => x.status === "applied" && !x.confirmed),
      heldConfirmedByItsReceipt: of(s2, 10).every((x) => x.status === "applied" && x.confirmed) && msg("held").length === n && msg("held").every((m) => m.posting === m.id.split("-").pop() && m.own),
      heldWithoutAReceiptStaysHeld: of(s2, 11).every((x) => x.status === "needs_help" && x.help === "unconfirmed" && !x.confirmed),
      anEmployerNobodyAppliedToConfirmsNothing: msg("nowhere").length === n && msg("nowhere").every((m) => m.posting === null),
      anotherPersonsReceiptConfirmsNothing: msg("others").length === n && msg("others").every((m) => m.posting === null),
      everyReceiptUnderItsOwnPerson: mail2.every((m) => m.own),
      onlyTheNamedApplicationsConfirmed: s2.filter((x) => x.confirmed).length === n * 2 && s2.filter((x) => x.confirmed).every((x) => x.k === 0 || x.k === 10),
      nothingElseMoved: same(s1.filter((x) => ![0, 10].includes(x.k)), s2.filter((x) => ![0, 10].includes(x.k))),
      // the same mailbox read again
      readAgainChangesNothing: m2.exit === 0 && same(s2, s3) && same(mail2, mail3),
      // two more rounds, everything set out offered again where it may be
      neverSentAgain: sent(s4).every((x) => received3[x.posting] === 1) && same(received1, received3) && c.sentTwice === 0,
      recordUnchangedByTheRounds: same(sent(s3), sent(s4)),
      roundsComplete: [r1, r2, r3].every((r) => r.code === 0),
    },
  };
};

// Beta acceptance (Question Zero continuation): "Send this application" with autopilot off (apply.mjs ONE_OFF,
// src/lib/sendone*.ts). Everyone's autopilot is off and every round is a timed one (RESPECT_AUTOPILOT, as the
// schedule runs it). The panel's writes are made as each person through the database API (their own session, row
// rules and all), as sendone.server.ts makes them; STOP's is withdrawAllOnStop's, as the person.
//   A (person 2): an application set out with questions, answered and authorized: sent, once, and nothing else of
//      theirs (a plain queued posting, one on a held system, one pressed before and of unknown fate).
//   Lapsed (person 3): authorized 30 hours ago: not sent. Cancelled (person 4): authorized, then cancelled: not sent.
//   Stopped (person 1, the owner): authorized, then STOP: not sent. Person 5: nothing authorized: nothing sent.
//   A cannot authorize another person's application. A second round sends nothing more.
//   STOP while the authorized application is on the form (Submit not yet enabled): the button is not pressed.
SCENARIOS["send-one"] = async (n0) => {
  const n = Math.max(5, n0);
  const A = 1, LAPSED = 2, CANCELLED = 3, STOPPED = 0, NONE = 4;
  const post = (i, k) => String(i * 1000 + k);
  await stack(n, 4, {
    extraSql: [process.env.E2E_MIGRATIONS === "1" ? "" : GUARD_SQL, postings(A, 4, 1, "?hold")].join("\n"),
    portalEnv: { PORTAL_HOLD_MS: "10000" },
  });
  const idOfPosting = (p) => psql(`select id from jobs where url like ${q(`%/apply/${p}`)} or url like ${q(`%/apply/${p}?%`)} limit 1`);
  const rowOf = (p) => {
    const [status, help, reoffered, attempts, submitted] = psql(`select status || '|' || coalesce(help_reason,'') || '|' || coalesce(reoffered_for,'') || '|' || attempts || '|' || (submitted_at is not null) from jobs where id = ${q(idOfPosting(p))}`).split("|");
    return { status, help, reoffered, attempts: Number(attempts), submitted: submitted === "true" || submitted === "t" };
  };
  const nowIso = () => new Date().toISOString();
  // sendone.server.ts authorizeOne's conditional update, as the person.
  const authorize = (i, p) => restAs(i, `jobs?id=eq.${idOfPosting(p)}&status=in.(needs_help,review,queued)&applied_at=is.null&submitted_at=is.null`, {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, reoffered_for: "member_go", reoffered_at: nowIso(), updated_at: nowIso() }),
  });
  // cancelOne (queued) and withdrawAllOnStop, as the person.
  const cancel = (i, p) => restAs(i, `jobs?id=eq.${idOfPosting(p)}&reoffered_for=eq.member_go&status=eq.queued`, {
    method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ reoffered_for: null, status: "review", updated_at: nowIso() }),
  });
  const stop = async (i) => {
    psql(`update profile set autopilot = false where user_id = ${q(uid(i))}`);
    const a = await restAs(i, "jobs?reoffered_for=eq.member_go&status=eq.queued", { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ reoffered_for: null, status: "review" }) });
    const b = await restAs(i, "jobs?reoffered_for=eq.member_go&status=eq.applying&submitted_at=is.null", { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ reoffered_for: null }) });
    return { waiting: a.rows?.length ?? 0, inHand: b.rows?.length ?? 0 };
  };
  psql("update profile set autopilot = false");
  // A: posting 0 set out with questions (Question Zero), then answered and authorized; 1 on a held system; 2 pressed
  // before, of unknown fate, carrying an old authorization; 3 plainly queued; 4 the held-at-Submit form (round 3).
  psql(`update jobs set status = 'needs_help', help_reason = 'questions', attempts = 1 where id = ${q(idOfPosting(post(A, 0)))}`);
  psql(`update jobs set ats = 'ashby' where id = ${q(idOfPosting(post(A, 1)))}`);
  const authA = await authorize(A, post(A, 0));
  const authHeld = await authorize(A, post(A, 1));
  psql(`update jobs set reoffered_for = 'member_go', reoffered_at = now(), submitted_at = now() - interval '2 hours' where id = ${q(idOfPosting(post(A, 2)))}`);
  // Another person's application, authorized by A: no row of theirs moves.
  const crossed = await authorize(A, post(NONE, 0));
  // Lapsed: authorized 30 hours ago.
  await authorize(LAPSED, post(LAPSED, 0));
  psql(`update jobs set reoffered_at = now() - interval '30 hours' where id = ${q(idOfPosting(post(LAPSED, 0)))}`);
  // Cancelled; and authorized, then STOP.
  await authorize(CANCELLED, post(CANCELLED, 0));
  const cancelled = await cancel(CANCELLED, post(CANCELLED, 0));
  await authorize(STOPPED, post(STOPPED, 0));
  const { waiting: withdrawnByStop } = await stop(STOPPED);

  const env = guarded(`${TMP}/net-sendone.jsonl`, { RESPECT_AUTOPILOT: "true", HOLD_SYSTEMS: "ashby", WORKERS: "2", RUN_BUDGET_MIN: "300" });
  const r1 = await round(env);
  const subs1 = await portalGet("/_stats");
  const after1 = Object.fromEntries([post(A, 0), post(A, 1), post(A, 2), post(A, 3), post(LAPSED, 0), post(CANCELLED, 0), post(STOPPED, 0), post(NONE, 0)].map((p) => [p, rowOf(p)]));
  const r2 = await round(env);
  const subs2 = await portalGet("/_stats");

  // Round 3: authorized, opened, then STOP while Submit is still disabled.
  const hold = post(A, 4);
  const authHold = await authorize(A, hold);
  const pending = round(env);
  let done = false;
  pending.then(() => { done = true; });
  let onForm = false;
  for (let i = 0; i < 3000 && !done; i++) {
    if ((await portalGet("/_opened").catch(() => [])).some((o) => String(o.posting) === hold)) { onForm = true; break; }
    await sleep(200);
  }
  const withdrawnInHand = onForm ? (await stop(A)).inHand : 0;
  const r3 = await pending;
  const subs3 = await portalGet("/_stats");
  const holdRow = rowOf(hold);
  const c = await check(n);
  const sentPostings = (subs) => subs.map((s) => String(s.posting));
  // (The log's privacy net strikes out the synthetic people's own name, "Person N", wherever it appears.)
  const oneOffLines = (r) => lines(r, /Autopilot is off; 1 application\(s\) the .{1,12} authorized one at a time will be sent, and nothing else\./g);
  return {
    counts: {
      authorizedAs: [authA.status, authA.rows?.length ?? 0], heldAuthorized: authHeld.rows?.length ?? 0, crossPersonRowsChanged: crossed.rows?.length ?? 0,
      cancelledRows: cancelled.rows?.length ?? 0, withdrawnByStop, sentRound1: sentPostings(subs1), sentRound2: subs2.length - subs1.length,
      after1: Object.fromEntries(Object.entries(after1).map(([p, r]) => [p, `${r.status}${r.help ? `:${r.help}` : ""}${r.reoffered ? `/${r.reoffered}` : ""}`])),
      oneOffRuns: [oneOffLines(r1), oneOffLines(r2)], heldLogged: lines(r1, /authorized application\(s\) are on a system or site this round holds/g),
      round3: { onForm, withdrawnInHand, sentHold: subs3.filter((s) => String(s.posting) === hold).length, holdRow: `${holdRow.status}${holdRow.reoffered ? `/${holdRow.reoffered}` : ""}`, pressedNot: lines(r3, /prevented by STOP|Submit not pressed \(stopped\)/g) },
      exits: [r1.code, r2.code, r3.code], sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
    },
    checks: {
      authorizedByThePersonOwnSession: authA.status < 300 && authA.rows?.length === 1,
      exactlyTheAuthorizedOneSent: sentPostings(subs1).length === 1 && sentPostings(subs1)[0] === post(A, 0) && after1[post(A, 0)].status === "applied",
      sentAsTheRightPerson: subs1.every((s) => s.email === emailOf(A)),
      nothingElseOfTheirsSent: ["queued"].includes(after1[post(A, 3)].status) && !after1[post(A, 3)].reoffered,
      heldSystemNotPressed: after1[post(A, 1)].status === "queued" && after1[post(A, 1)].reoffered === "member_go" && lines(r1, /authorized application\(s\) are on a system or site this round holds/g) >= 1,
      pressedBeforeNeverResent: !sentPostings(subs1).includes(post(A, 2)) && after1[post(A, 2)].submitted,
      lapsedNotSent: !sentPostings(subs2).includes(post(LAPSED, 0)) && after1[post(LAPSED, 0)].status === "queued",
      cancelledNotSent: (cancelled.rows?.length ?? 0) === 1 && after1[post(CANCELLED, 0)].status === "review" && !after1[post(CANCELLED, 0)].reoffered,
      stopWithdrawsWaiting: withdrawnByStop === 1 && after1[post(STOPPED, 0)].status === "review" && !sentPostings(subs2).includes(post(STOPPED, 0)),
      otherPersonUntouched: (crossed.rows?.length ?? 0) === 0 && after1[post(NONE, 0)].status === "queued" && !after1[post(NONE, 0)].reoffered,
      oneRunTookIt: oneOffLines(r1) === 1 && oneOffLines(r2) === 0,
      secondRoundSendsNothing: subs2.length === subs1.length,
      stopOnTheFormHoldsTheButton: authHold.rows?.length === 1 && onForm && withdrawnInHand === 1 && subs3.filter((s) => String(s.posting) === hold).length === 0 && holdRow.status !== "applied" && !holdRow.submitted && !holdRow.reoffered,
      nothingTwice: c.sentTwice === 0 && c.wrongPersonsDetails === 0,
      roundsComplete: [r1, r2, r3].every((r) => r.code === 0 && crashes(r) === 0),
    },
  };
};

// ---------------------------------------------------------------------------
const results = [];
for (const name of WANT) {
  const t0 = Date.now();
  let out;
  // The portal's ordinary form for this scenario (stack.mjs hands PORTAL_PLAIN to portal.mjs).
  process.env.PORTAL_PLAIN = REALISTIC.includes(name) ? "0" : "1";
  try {
    const { counts, checks } = await SCENARIOS[name](N);
    const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    out = { scenario: name, people: N, result: failed.length ? "fail" : "pass", seconds: Math.round((Date.now() - t0) / 1000), checks: Object.keys(checks).length, failed, ...counts };
  } catch (e) {
    out = { scenario: name, people: N, result: "fail", seconds: Math.round((Date.now() - t0) / 1000), failed: ["ran"], error: String(e?.message ?? e).slice(0, 400) };
  }
  console.log(JSON.stringify(out));
  results.push(out);
}
stopAll();
const bad = results.filter((r) => r.result !== "pass");
console.log(`scenarios: ${results.length - bad.length} of ${results.length} passed${bad.length ? `; failed: ${bad.map((r) => r.scenario).join(", ")}` : ""}`);
process.exit(bad.length ? 1 : 0);
