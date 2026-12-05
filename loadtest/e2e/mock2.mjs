// The mock-candidate journey through the REAL panel screens (completing
// mock.mjs, which wrote sign-up/upload/approval rows directly): on an
// isolated stack (cmp_tpl2 + supabase/migrations, PostgREST, fullgate.mjs for
// sign-in/admin users/file store under the store's real policies, portal.mjs,
// gmailstub.mjs) the panel (vite dev of this repo) is driven with Playwright:
//   request access (sign-up form) -> owner approves in /admin -> sign in ->
//   resume uploaded as a real PDF or DOCX -> email (stand-in token row) ->
//   preferences -> confirm -> START
// then, per candidate: ranking (held migration applied here only, fitwrite.mjs,
// claim_next_job order), and removal through /admin with every user_id table,
// the file store and the login counted, the others and the owner untouched.
// Nothing real: example.test addresses, loopback services, fictional people.
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... \
//   M2_BASE_PORT=56921 E2E_DB=mock2_e2e node loadtest/e2e/mock2.mjs [out-dir]
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { CANDIDATES } from "./candidates.mjs";
import { docxOf, pdfOf, resumeLines } from "./resumefile.mjs";
import { confirmStep, prefsStep } from "./setupsteps.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BASE = Number(process.env.M2_BASE_PORT || 56921);
const [GATE, PGRST, PORTAL_P, STUB, PANEL_P] = [BASE, BASE + 1, BASE + 2, BASE + 3, BASE + 5];
const DB = process.env.E2E_DB || "mock2_e2e";
const OUT = process.argv[2] || fs.mkdtempSync("/tmp/mock2-");
fs.mkdirSync(OUT, { recursive: true });
const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
const PANEL = `http://127.0.0.1:${PANEL_P}`;
const REST = `http://127.0.0.1:${GATE}`;
const OWNER = { id: "00000000-0000-4000-8000-000000000001", email: "person1@example.test", password: "synthetic-1" };
const email = (i) => `cand${i + 1}@example.test`;
const pass = (i) => `Synthetic-pass-${i + 1}x`;

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20, ...opts });
  if (r.status !== 0) throw new Error(`${cmd}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout;
};
const psql = (q) => sh("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q]).trim();
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => { const b = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iat: 1, exp: 4102444800, ...claims })}`; return `${b}.${crypto.createHmac("sha256", SECRET).update(b).digest("base64url")}`; };
const ANON = jwt({ role: "anon" });
const SERVICE = jwt({ role: "service_role" });

const steps = [];
const procs = [];
const step = async (who, name, fn, extra = {}) => {
  const t0 = Date.now();
  let result; let ok = true;
  try { result = await fn(); } catch (e) { ok = false; result = String(e?.message ?? e).slice(0, 4000); }
  const s = { who, name, ok, seconds: Math.round((Date.now() - t0) / 100) / 10, result, ...extra };
  steps.push(s);
  console.log(`${ok ? "ok  " : "FAIL"} ${who.padEnd(12)} ${name} (${s.seconds}s)${ok ? "" : `: ${result}`}`);
  return ok ? result : null;
};
const start = (name, cmd, args, env, cwd = ROOT) => {
  // Straight to a file: a pipe would break (EPIPE) for a service that outlives this process.
  const fd = fs.openSync(path.join(OUT, `${name}.log`), "a");
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", fd, fd] });
  procs.push(p);
  return p;
};
const stopAll = () => { for (const p of procs) try { p.kill("SIGKILL"); } catch { /* gone */ } };
process.on("exit", stopAll);
const until = async (fn, ms, what) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 500)); } throw new Error(`${what} did not come up`); };

/** Every table in public with a user_id column, and the person's rows in each (plus their files and login). */
function footprint(uid) {
  const tables = psql("select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') order by 1").split("\n").filter(Boolean);
  const rows = {};
  for (const t of tables) { const n = Number(psql(`select count(*) from public.${t} where user_id = ${lit(uid)}`)); if (n) rows[t] = n; }
  const files = Number(psql(`select count(*) from storage.objects where owner = ${lit(uid)} or name like ${lit(`u/${uid}/%`)} or name like ${lit(`${uid}/%`)}`));
  const onDisk = (() => { try { return fs.readdirSync(path.join(OUT, "files", "artifacts", "u", uid), { recursive: true }).filter((f) => /\./.test(f)).length; } catch { return 0; } })();
  const login = Number(psql(`select count(*) from auth.users where id = ${lit(uid)}`));
  return { tables: tables.length, rows, rowTotal: Object.values(rows).reduce((a, b) => a + b, 0), files, onDisk, login };
}

// ---------------------------------------------------------------- the stack
await step("all", "database with the production structure (cmp_tpl2 + migrations) and the owner", () => {
  sh("psql", ["-U", "postgres", "-d", "postgres", "-q", "-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB} template cmp_tpl2`]);
  const files = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f.slice(0, 14) >= "20261129110000").sort();
  for (const f of files) sh("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", path.join(ROOT, "supabase/migrations", f)]);
  // Supabase's auth.users has this column; the local template's stand-in does not (admin_overview reads it).
  psql("alter table auth.users add column if not exists last_sign_in_at timestamptz");
  // Supabase grants these on its file store; the policies (from the migrations) then decide.
  psql("grant usage on schema storage to anon, authenticated, service_role; grant select, insert, update, delete on storage.objects to authenticated, service_role; grant select on storage.buckets to authenticated, service_role");
  psql(`insert into auth.users (id, email) values (${lit(OWNER.id)}, ${lit(OWNER.email)}); insert into public.app_owner (user_id) values (${lit(OWNER.id)})`);
  fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify([OWNER]));
  return `${files.length} migrations; owner only (no candidate rows: they sign up through the panel)`;
});
await step("all", "services up (PostgREST, fullgate, portal, Gmail/Google stand-in, panel)", async () => {
  fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "postgres://authenticator:loadtest-only@/${DB}?host=${process.env.PGHOST || "/var/tmp/apn-pg"}&port=${process.env.PGPORT || 5433}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST}\ndb-pool = 20\n`);
  start("postgrest", process.env.POSTGREST_BIN || "postgrest", [path.join(OUT, "pgrst.conf")]);
  start("fullgate", process.execPath, [path.join(HERE, "fullgate.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(OUT, "users.json"), GATEWAY_PORT: String(GATE), PGRST_URL: `http://127.0.0.1:${PGRST}`, GATE_DB: DB, GATE_FILES: path.join(OUT, "files") });
  start("portal", process.execPath, [path.join(HERE, "portal.mjs")], { PORTAL_PORT: String(PORTAL_P) });
  start("gmailstub", process.execPath, [path.join(HERE, "gmailstub.mjs")], { GMAIL_STUB_PORT: String(STUB) });
  start("modelstub", process.execPath, [path.join(HERE, "modelstub.mjs")], { MODEL_STUB_PORT: String(BASE + 6) });
  const stub = `http://127.0.0.1:${STUB}`;
  start("panel", process.execPath, [path.join(ROOT, "node_modules/vite/bin/vite.js"), "dev", "--host", "127.0.0.1", "--port", String(PANEL_P), "--strictPort"], {
    VITE_SUPABASE_URL: REST, VITE_SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_URL: REST, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    APN_TEST_STACK: "1", GMAIL_STANDIN_URL: `${stub}/gmail/v1/users/me`, GOOGLE_TOKEN_STANDIN_URL: `${stub}/token`, GOOGLE_USERINFO_STANDIN_URL: `${stub}/userinfo`, GOOGLE_CALENDAR_STANDIN_URL: `${stub}/calendar/v3`,
    SEAL_KEY: "", GITHUB_TOKEN: "", ENGINE_API_KEY: "",
  });
  await until(() => fetch(`${REST}/rest/v1/`).then((r) => r.status < 500), 30000, "gateway");
  await until(() => fetch(`http://127.0.0.1:${PORTAL_P}/_stats`).then((r) => r.ok), 30000, "portal");
  await until(() => fetch(`${PANEL}/`).then((r) => r.status < 500), 240000, "panel");
  return "up";
});

const browser = await chromium.launch({ headless: true });
const confusion = [];
async function newPage(tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e.message).slice(0, 160)));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text().slice(0, 160)); });
  page.on("dialog", (d) => { confusion.push({ who: tag, screen: page.url().replace(PANEL, ""), dialog: d.message().slice(0, 200) }); void d.accept(); });
  // The panel may reach only its own server, the gateway and the stand-ins; anything else is refused and counted.
  page.blocked = 0;
  await ctx.route(/^https?:\/\//, (route) => { const u = new URL(route.request().url()); if (/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) return route.continue(); page.blocked++; return route.abort(); });
  return page;
}
const text = async (page) => (await page.innerText("body").catch(() => "")).replace(/\s+/g, " ");
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
async function signIn(page, e, p) {
  await page.goto(`${PANEL}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector("#email", { timeout: 180000 });
  await page.fill("#email", e);
  await page.fill("#password", p);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await page.waitForURL((u) => u.pathname.length > 1, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2500);
}

/** A request with the person's own session (fullgate sign-in): as the panel's server functions make them for that person. */
async function asPersonRest(i, method, pathq, body, prefer = "return=minimal") {
  const t = await (await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email(i), password: pass(i) }) })).json();
  const r = await fetch(`${REST}/rest/v1/${pathq}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${t.access_token}`, "content-type": "application/json", Prefer: prefer }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${pathq.split("?")[0]} ${r.status} ${(await r.text()).slice(0, 160)}`);
  return r.status;
}
/** The two U.S. questions answered: the writes src/lib/workauth.functions.ts confirmWorkAuthorization makes, with the person's own session. */
async function answerWorkAuth(i, answers) {
  await asPersonRest(i, "PATCH", "profile?id=eq.1", answers);
  for (const [field, value] of Object.entries(answers))
    await asPersonRest(i, "POST", "review_marks?on_conflict=user_id,item", { item: `fact:${field}`, state: "confirmed", value, at: new Date().toISOString() }, "resolution=merge-duplicates,return=minimal");
}

const owner = await newPage("owner");

await step("owner", "owner signs in through the panel", async () => { await signIn(owner, OWNER.email, OWNER.password); return owner.url().replace(PANEL, ""); });

const uids = [];
for (const [i, c] of CANDIDATES.entries()) {
  const who = c.key;
  const page = await newPage(who);
  const form = i % 2 === 0 ? "pdf" : "docx";
  const file = path.join(OUT, `resume-${who}.${form}`);
  const lines = resumeLines(c, email(i));
  fs.writeFileSync(file, form === "pdf" ? pdfOf(lines) : docxOf(lines));

  await step(who, "sign-up form (Request access) submitted", async () => {
    await page.goto(`${PANEL}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
    await page.waitForSelector("#email", { timeout: 180000 });
    await page.locator("p", { hasText: /No account\?/ }).locator("button").click();
    // No introduction before sign-up any more (5 Dec 2026): it opens on the first sign-in after approval.
    await page.fill("#fullName", `${c.first} ${c.last}`);
    await page.fill("#email", email(i));
    await page.fill("#password", pass(i));
    await page.fill("#confirm", pass(i));
    await page.getByRole("button", { name: /^request access$/i }).last().click();
    await page.getByText(/Sign-up request sent|already a login|could not/i).first().waitFor({ timeout: 30000 });
    const t = await text(page);
    if (!/Sign-up request sent/.test(t)) throw new Error(t.slice(0, 200));
    await shot(page, `${who}-1-signup`);
    return "Sign-up request sent. Approval is decided by the owner.";
  });
  const uid = psql(`select user_id from public.members where email = ${lit(email(i))}`);
  uids.push(uid);
  await step(who, "signing in before approval: told where the request stands", async () => {
    await signIn(page, email(i), pass(i));
    const t = await text(page);
    await shot(page, `${who}-2-pending`);
    return t.slice(0, 220);
  });
  await step(who, "owner approves the request in /admin", async () => {
    await owner.goto(`${PANEL}/admin`, { waitUntil: "domcontentloaded", timeout: 120000 });
    const row = owner.getByRole("button", { name: new RegExp(email(i).replace(/[.@]/g, "\\$&")) }).first();
    await row.waitFor({ timeout: 60000 });
    await row.click();
    await owner.getByRole("button", { name: /^approve$/i }).first().click();
    for (let k = 0; k < 40 && psql(`select status from public.members where user_id = ${lit(uid)}`) !== "approved"; k++) await owner.waitForTimeout(250);
    await shot(owner, `${who}-3-approved`);
    return psql(`select status from public.members where user_id = ${lit(uid)}`);
  });
  await step(who, "signs in after approval: the setup steps", async () => {
    await signIn(page, email(i), pass(i));
    // The welcome and introduction, once, on the first sign-in after approval (first-login-intro.tsx); Skip opens onboarding.
    await page.getByRole("button", { name: "Skip", exact: true }).click({ timeout: 15000 }).catch(() => {});
    if (!/dashboard/.test(page.url())) await page.goto(`${PANEL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.getByText(/Step \d of 4|Ready to start/).first().waitFor({ timeout: 90000 });
    await shot(page, `${who}-4-setup`);
    return (await text(page)).match(/Step \d of 4|Ready to start/)?.[0];
  });
  await step(who, `resume uploaded through the panel (${form.toUpperCase()}, ${fs.statSync(file).size} bytes)`, async () => {
    const input = page.locator('input[type="file"]').first();
    await input.waitFor({ state: "attached", timeout: 30000 });
    const accept = await input.getAttribute("accept");
    await input.setInputFiles(file);
    let t = "";
    for (let k = 0; k < 120 && !/saved resume-|resume on file|Almost no text|Sign in again|row-level|Invalid `workerSrc`|could not/i.test(t); k++) { await page.waitForTimeout(500); t = await text(page); }
    await shot(page, `${who}-5-resume`);
    // The step closes as soon as it is done, so the "saved" line may be gone already: "resume on file" is the step's own word.
    const saved = /saved resume-[^·]+· \d+ words/.exec(t)?.[0] ?? /resume on file[^.;]*/.exec(t)?.[0];
    if (!saved) throw new Error(`no saved line: ${t.slice(0, 200)}`);
    const row = psql(`select resume_file_name || '|' || resume_word_count || '|' || (resume_text like ${lit(`%${c.last}%`)}) from public.profile where user_id = ${lit(uid)}`);
    const obj = psql(`select count(*) from storage.objects where bucket_id = 'artifacts' and name like ${lit(`u/${uid}/resume/%.${form}`)}`);
    return { accept, saved, profile: row, storedObjects: Number(obj) };
  });
  await step(who, "search titles read from the resume at upload (afterResume: ranked, only the kept ones saved)", async () => {
    let n = "0";
    for (let k = 0; k < 40 && (n = psql(`select coalesce(cardinality(titles), 0) from public.search_config where user_id = ${lit(uid)}`)) === "0"; k++) await page.waitForTimeout(500);
    const titles = psql(`select array_to_string(titles, ' | ') from public.search_config where user_id = ${lit(uid)}`);
    return { saved: Number(n), titles };
  });
  await step(who, "email connected (SIMULATED: Google consent cannot run offline; token row as the callback writes it, at the stand-in)", async () => {
    const t = await (await fetch(`http://127.0.0.1:${STUB}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `grant_type=authorization_code&code=code-${email(i)}` })).json();
    psql(`insert into public.google_tokens (id, user_id, email, refresh_token, access_token, expires_at, scope, connected_at) values (1, ${lit(uid)}, ${lit(email(i))}, ${lit(t.refresh_token)}, ${lit(t.access_token)}, now() + interval '50 minutes', ${lit(t.scope)}, now()) on conflict do nothing`);
    return "token row written (manual intervention: consent screen skipped)";
  }, { manual: true });
  await step(who, "the applier's own record that standing choices are in use (candidate_knowledge intel on, as apply.mjs writes it with CANDIDATE_INTEL=1, production's setting)", async () => {
    psql(`insert into public.candidate_knowledge (user_id, summary, version, built_at) values (${lit(uid)}, '{"version": 1, "intel": {"on": true}}'::jsonb, 1, now()) on conflict (user_id) do update set summary = excluded.summary`);
    return "written (no applier round runs on this stack before setup)";
  }, { manual: true });
  await step(who, "preferences through the panel (job titles + save)", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText(/Step \d of 4|Ready to start/).first().waitFor({ timeout: 60000 });
    const did = await prefsStep(page, c);
    await shot(page, `${who}-6-preferences`);
    return did.saveButtons + " save button(s) in the section; saved: " + psql(`select array_to_string(titles, ', ') || ' | radius ' || coalesce(radius_miles::text,'-') || ' | cap ' || coalesce(daily_cap::text,'-') from public.search_config where user_id = ${lit(uid)}`);
  });
  await step(who, "confirm your information (phone; self-ID skipped; assumed facts confirmed; one-answer questions answered)", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText(/Step \d of 4|Ready to start/).first().waitFor({ timeout: 60000 });
    const t = await text(page);
    const i4 = t.indexOf("4. Confirm your information");
    const asked = t.slice(i4, i4 + 160);
    // Self-identification as the screen shows it before anything is pressed: unknown, nothing pre-filled.
    const conf = page.getByRole("button", { name: /4\. Confirm your information/ });
    if ((await conf.getAttribute("aria-expanded")) !== "true") await conf.click();
    await page.waitForTimeout(2000);
    const shown = await text(page);
    const selfIdShown = {
      columns: psql(`select coalesce(veteran_status, 'unknown') || ' | ' || coalesce(disability_status, 'unknown') || ' | ' || coalesce(gender, 'unknown') || ' | ' || coalesce(race_ethnicity, 'unknown') from public.profile where user_id = ${lit(uid)}`),
      veteranPrefilled: /On file, not sent until you confirm: I am not a protected veteran/.test(shown),
      declinePrefilled: /On file, not sent until you confirm: (Decline to self-identify|I do not wish to answer)/.test(shown),
      veteranAsked: /Veteran status/i.test(shown),
      standingChoicesAsked: (shown.match(/standing choice for voluntary (gender|race|veteran|disability|sexual orientation)/gi) ?? []).length,
      unansweredShown: /not answered|nothing on file|no answer on file/i.test(shown),
    };
    await shot(page, `${who}-7a-selfid-unanswered`);
    const did = await confirmStep(page, c);
    await shot(page, `${who}-7-confirm`);
    return { asked, selfIdShown, ...did };
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText(/Step \d of 4|Ready to start/).first().waitFor({ timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const startOut = await step(who, "START pressed in the panel", async () => {
    const btn = page.getByRole("button", { name: /^START$/ });
    const t = await text(page);
    const si = t.lastIndexOf("START");
    const pre = t.slice(t.indexOf("START", t.indexOf("4. Confirm")), si + 6).slice(0, 600);
    const asksBoth = /Are you currently authorized to work in the United States\?/.test(t) && /Will you now or in the future require employer sponsorship for employment authorization\?/.test(t);
    const onFile = psql(`select coalesce(work_authorized, 'unknown') || ' / ' || coalesce(needs_sponsorship, 'unknown') from public.profile where user_id = ${lit(uid)}`);
    if (await btn.isDisabled()) return { pressed: false, asksBothUSQuestions: asksBoth, onFile, preconditions: pre };

    await btn.click();
    await page.waitForTimeout(4000);
    await shot(page, `${who}-8-start`);
    const after = await text(page);
    return { pressed: true, autopilot: psql(`select autopilot from public.profile where user_id = ${lit(uid)}`), shown: after.slice(0, 300), refusal: /could not start|not ready/i.test(after) };
  });
  if (startOut && !startOut.pressed) confusion.push({ who, screen: "/dashboard START", text: startOut.preconditions });
  // The owner's decision of 1 Dec: a home city and state before START unless remote only. Three add a home
  // (written as Settings' home city saves it: the town search asks a public geocoder, kept off the test stack),
  // one chooses remote only (no switch in the panel yet: written as it would save it), one adds nothing.
  if (process.env.M2_HOME_PLAN !== "0") {
    const plan = i <= 2 ? "home" : i === 3 ? "remote only" : "nothing";
    await step(who, `home before START: ${plan}${plan === "nothing" ? "" : " (MANUAL: written as the panel would save it)"}`, async () => {
      if (plan === "home") psql(`update public.profile set home_city = ${lit(`${c.city}, ${c.state}`)} where user_id = ${lit(uid)}`);
      if (plan === "remote only") psql(`update public.search_config set remote_only = true where user_id = ${lit(uid)}`);
      return plan;
    }, { manual: plan !== "nothing" });
    // The two U.S. questions, answered by the person (fictional answers: Devon needs sponsorship later, the others do not).
    await step(who, "the two U.S. questions answered once (MANUAL: no buttons in the panel yet; confirmWorkAuthorization's own writes, with the person's session)", async () => {
      await answerWorkAuth(i, { work_authorized: "Yes", needs_sponsorship: i === 3 ? "Yes" : "No" });
      return psql(`select work_authorized || ' / ' || needs_sponsorship from public.profile where user_id = ${lit(uid)}`);
    }, { manual: true });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText(/Step \d of 4|Ready to start|Running/).first().waitFor({ timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await step(who, "START pressed again", async () => {
      const btn = page.getByRole("button", { name: /^START$/ });
      const t = await text(page);
      if (!(await btn.count()) && /Running/.test(t)) return { pressed: false, alreadyRunning: true };
      const pre = t.slice(Math.max(0, t.lastIndexOf("START") - 500), t.lastIndexOf("START") + 6);
      if (await btn.isDisabled()) return { pressed: false, refused: true, preconditions: pre, autopilot: psql(`select autopilot from public.profile where user_id = ${lit(uid)}`) };
      await btn.click();
      await page.waitForTimeout(4000);
      await shot(page, `${who}-8b-start`);
      return { pressed: true, autopilot: psql(`select autopilot from public.profile where user_id = ${lit(uid)}`) };
    });
  }
  if (i === 0 && process.env.M2_HOME_PLAN !== "0") {
    // An existing person who never confirmed sponsorship (as 20261203120500 leaves one): START stays on; only the
    // postings that ask wait; a Canada question is not answered from the U.S. facts; the held one goes back once answered.
    await step(who, "existing person, sponsorship never confirmed: START stays on, only postings that ask are held, Canada not answered from U.S. facts, held posting back once answered", async () => {
      psql(`update public.profile set needs_sponsorship = null where user_id = ${lit(uid)}; delete from public.review_marks where user_id = ${lit(uid)} and item = 'fact:needs_sponsorship'`);
      const P = `http://127.0.0.1:${PORTAL_P}`;
      psql(`insert into public.jobs (user_id, url, apply_url, title, company, status, help_reason, last_error, score, found_at) values
        (${lit(uid)}, '${P}/apply/71001', '${P}/apply/71001', 'Operations Manager', 'Fixture Employer 71001', 'needs_help', 'incomplete', 'Filled 6 fields, then stopped on: Will you now or in the future require sponsorship for employment visa status?', 8, now()),
        (${lit(uid)}, '${P}/apply/71002', '${P}/apply/71002', 'Operations Manager', 'Fixture Employer 71002', 'needs_help', 'incomplete', 'Filled 6 fields, then stopped on: Are you legally authorized to work in Canada?', 8, now()),
        (${lit(uid)}, '${P}/apply/71003', '${P}/apply/71003', 'Operations Supervisor', 'Fixture Employer 71003', 'queued', null, null, 8, now())`);
      const jobs = () => psql(`select substring(url from '[0-9]+$') || ':' || status from public.jobs where user_id = ${lit(uid)} and url like '%/apply/7100%' order by url`).split("\n");
      const before = { autopilot: psql(`select autopilot from public.profile where user_id = ${lit(uid)}`), jobs: jobs() };
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);
      const shown = await text(page);
      await answerWorkAuth(i, { needs_sponsorship: "No" });
      const after = { autopilot: psql(`select autopilot from public.profile where user_id = ${lit(uid)}`), jobs: jobs() };
      if (before.autopilot !== "t" || after.autopilot !== "t") throw new Error("START was switched off");
      if (after.jobs.join() !== "71001:queued,71002:needs_help,71003:queued") throw new Error(`jobs: ${after.jobs.join()}`);
      return { before, after, dashboardRunning: /Running/.test(shown) };
    });
  }
  steps.at(-1).pageErrors = page.errors.splice(0, 8);
  steps.at(-1).blockedRequests = page.blocked;
  await page.context().close();
}

fs.writeFileSync(path.join(OUT, "uids.json"), JSON.stringify(uids));
const footBefore = Object.fromEntries(uids.map((u, i) => [CANDIDATES[i].key, footprint(u)]));
const ownerBefore = footprint(OWNER.id);

// ------------------------------------- discovery from controlled employer sources
const disco = (expect) => () => {
    const r = spawnSync(process.execPath, [path.join(HERE, "discocheck.mjs")], { encoding: "utf8", timeout: 300000, env: { ...process.env, E2E_DB: DB, M2_REST: REST, M2_UIDS: JSON.stringify(uids), M2_SECRET: SECRET, M2_SOURCES_PORT: String(BASE + 4), M2_OUT: OUT, M2_EXPECT: expect } });
    const last = (r.stdout || "").trim().split("\n").at(-1);
    if (r.status !== 0 || !last?.startsWith("{")) throw new Error((r.stderr || r.stdout).slice(-600));
    const j = JSON.parse(last);
    if (!j.ok) throw new Error(last.slice(0, 4000));
    return j;
  };
if (process.env.M2_SKIP_DISCO !== "1") {
  // As onboarded: the setup never asks for a home location, and START does not need one.
  await step("all", "discovery as onboarded (no home location on file): fixture Greenhouse/Workday sources read by the real quick.mjs", disco("report"));
  await step("all", "home location set as Settings' home city saves it (MANUAL: the setup steps never ask for it)", () => {
    for (const [i, c] of CANDIDATES.entries()) if (uids[i]) psql(`update public.profile set home_city = ${lit(`${c.city}, ${c.state}`)}, home_state = ${lit(c.state)}, city = ${lit(c.city)}, state = ${lit(c.state)} where user_id = ${lit(uids[i])}`);
    return "home city and state written for 5";
  }, { manual: true });
  await step("all", "discovery with a home location: each person's titles near them kept; far, other titles, other people's employers left", disco("all"));
}

// ------------------------------------------------- ranking (held migration)
if (process.env.M2_SKIP_RANK !== "1") {
  await step("all", "ranking: held migration applied to THIS test database only; scored postings; fitwrite.mjs; claim order", async () => {
    const r = spawnSync(process.execPath, [path.join(HERE, "rankcheck.mjs")], { encoding: "utf8", env: { ...process.env, E2E_DB: DB, M2_REST: REST, M2_UIDS: JSON.stringify(uids), M2_PORTAL: `http://127.0.0.1:${PORTAL_P}`, M2_SECRET: SECRET, M2_OUT: OUT } });
    if (r.status !== 0) throw new Error((r.stderr || r.stdout).slice(-600));
    return JSON.parse(r.stdout.trim().split("\n").at(-1));
  });
}

// ------------------------------------- authorised assessment (one candidate)
if (process.env.M2_SKIP_ASSESS !== "1" && uids[1]) {
  const uid = uids[1];
  const who = CANDIDATES[1].key;
  await step(who, "assessment invitation with written AI + delegation permission read by the production ingest (assess-permitted.e2e.test.ts)", () => {
    const r = spawnSync("npx", ["vitest", "run", "src/lib/assess-permitted.e2e.test.ts"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, E2E_MOCK2: "1", E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_DB: DB, M2_UID: uid, M2_PORTAL: `http://127.0.0.1:${PORTAL_P}`, SEAL_KEY: "" } });
    const tail = (r.stdout + r.stderr).split("\n").filter((l) => /Tests|passed|failed|Error/.test(l)).slice(-4);
    if (r.status !== 0) throw new Error(tail.join(" | "));
    return { tests: tail.join(" | "), rows: psql(`select message_id || ':' || ai_stance || '/' || delegation || ':' || status from public.assessments where user_id = ${lit(uid)} order by message_id`).split("\n") };
  });
  await step(who, "assessment lane ON (assessrun.mjs) on the fixture assessment; employer's record; application resumes", () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, "assessrun.mjs")], { cwd: ROOT, encoding: "utf8", timeout: 300000, env: { ...process.env, SUPABASE_URL: REST, SUPABASE_ANON_KEY: ANON, APPLYPILOT_EMAIL: OWNER.email, APPLYPILOT_PASSWORD: OWNER.password, AP_ACT_AS: uid, AP_TEST_ACCOUNT: "1", ASSESS_LANE: "on", ASSESS_LIMIT: "3", APPLY: "true", ASSESS_MODEL: "on", LOCAL_AI_URL: `http://127.0.0.1:${BASE + 6}/v1`, LOCAL_AI_MODEL: "fixture-answer-key", GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "" } });
    const lines = `${r.stdout}\n${r.stderr}`.split("\n").filter((l) => /assessment|lane|opened|sent|resumed|reason|handoff|refused/i.test(l)).slice(0, 10);
    const portal = spawnSync("curl", ["-s", `http://127.0.0.1:${PORTAL_P}/_assess`], { encoding: "utf8" }).stdout;
    const rows = psql(`select a.message_id || ':' || a.status || ':' || coalesce(a.executor, '-') || ':' || coalesce(a.executor_reason, '-') || ':' || coalesce(a.completed_by, '-') || ':job ' || coalesce(j.status, '-') from public.assessments a left join public.jobs j on j.id = a.job_id where a.user_id = ${lit(uid)} order by a.message_id`).split("\n");
    const model = spawnSync("curl", ["-s", `http://127.0.0.1:${BASE + 6}/_asked`], { encoding: "utf8" }).stdout;
    const records = JSON.parse(portal || "[]");
    return { exit: r.status, lines, employerRecords: records.length, employerAnswers: records.map((x) => x.answers), modelStandIn: JSON.parse(model || "{}"), rows };
  });
}

// ---------------------------------------------------------------- removal
const footMid = Object.fromEntries(uids.map((u, i) => [CANDIDATES[i].key, footprint(u)]));
const removal = {};
for (const [i, c] of (process.env.M2_SKIP_REMOVE === "1" ? [] : CANDIDATES.entries())) {
  const uid = uids[i];
  if (!uid) continue;
  const others = Object.fromEntries(uids.map((u, j) => [j, footprint(u).rowTotal]).filter(([j]) => Number(j) > i));
  const ownerRows = footprint(OWNER.id).rowTotal;
  const before = footprint(uid);
  await step(c.key, "removed via /admin (remove + confirm)", async () => {
    await owner.goto(`${PANEL}/admin`, { waitUntil: "domcontentloaded", timeout: 120000 });
    const row = owner.getByRole("button", { name: new RegExp(email(i).replace(/[.@]/g, "\\$&")) }).first();
    await row.waitFor({ timeout: 60000 });
    await row.click();
    await owner.getByRole("button", { name: /^remove$/i }).first().click();
    for (let k = 0; k < 60 && Number(psql(`select count(*) from auth.users where id = ${lit(uid)}`)); k++) await owner.waitForTimeout(500);
    await owner.waitForTimeout(1000);
    const after = footprint(uid);
    const othersAfter = Object.fromEntries(Object.keys(others).map((j) => [j, footprint(uids[j]).rowTotal]));
    removal[c.key] = { before, after, othersUnchanged: JSON.stringify(others) === JSON.stringify(othersAfter), ownerUnchanged: footprint(OWNER.id).rowTotal === ownerRows };
    await shot(owner, `${c.key}-9-removed`);
    if (after.rowTotal || after.files || after.onDisk || after.login) throw new Error(`left: ${JSON.stringify(after)}`);
    if (!removal[c.key].othersUnchanged || !removal[c.key].ownerUnchanged) throw new Error("another person's rows changed");
    return { rowsBefore: before.rowTotal, tablesBefore: Object.keys(before.rows).length, filesBefore: before.files, after: { rows: 0, files: 0, onDisk: 0, login: 0 }, tablesChecked: after.tables, othersUnchanged: true, ownerUnchanged: true };
  });
}

await browser.close();
const result = { at: new Date().toISOString(), steps, confusion, footBefore, footMid, ownerBefore, ownerAfter: footprint(OWNER.id), removal, gate: await (await fetch(`${REST}/_stats`)).json(), portal: await (await fetch(`http://127.0.0.1:${PORTAL_P}/_stats`)).json().catch(() => null) };
fs.writeFileSync(path.join(OUT, "mock2-result.json"), JSON.stringify(result, null, 2));
console.log(`result: ${path.join(OUT, "mock2-result.json")}`);
if (process.env.M2_KEEP_UP === "1") { console.log("stack kept up"); await new Promise(() => {}); }
stopAll();
process.exit(steps.every((s) => s.ok) ? 0 : 1);
