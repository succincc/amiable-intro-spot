// The onboarding flow and the Eligible Roles screen (Genesis GEN-ROLES), on the
// REAL panel (vite dev of this repo) over an isolated stack (cmp_tpl2 +
// supabase/migrations, PostgREST, fullgate.mjs), driven with Playwright at
// phone width (375px) and desktop: fictional people only, loopback only.
//
//   1. a new member: /onboarding opens on Welcome; Continue saves each step on
//      the server (a reload lands on the same step); a protected answer is
//      never sent; the resume step refuses without a resume
//   2. Eligible Roles (/roles): the catalog shows reasons and evidence; Approve,
//      then Eligible mode puts the approved role in search_config.titles;
//      Targeted puts the person's own titles back
//   3. a member already set up gets only "A few new things"
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... \
//   RU_BASE_PORT=57400 E2E_DB=genroles_ui node loadtest/e2e/rolesui.mjs [out-dir]
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { FIXTURES } from "../roles/fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BASE = Number(process.env.RU_BASE_PORT || 57400);
const [GATE, PGRST, PANEL_P] = [BASE, BASE + 1, BASE + 5];
const DB = process.env.E2E_DB || "genroles_ui";
const OUT = process.argv[2] || fs.mkdtempSync("/tmp/rolesui-");
fs.mkdirSync(OUT, { recursive: true });
const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
const PANEL = `http://127.0.0.1:${PANEL_P}`;
const REST = `http://127.0.0.1:${GATE}`;
const OWNER = { id: "00000000-0000-4000-8000-000000000001", email: "person1@example.test", password: "synthetic-1" };
const MEMBER = { id: "00000000-0000-4000-8000-0000000000a2", email: "member2@example.test", password: "synthetic-2" };

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20, ...opts });
  if (r.status !== 0) throw new Error(`${cmd}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout;
};
const psql = (q) => sh("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q]).trim();
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => {
  const b = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iat: 1, exp: 4102444800, ...claims })}`;
  return `${b}.${crypto.createHmac("sha256", SECRET).update(b).digest("base64url")}`;
};
const ANON = jwt({ role: "anon" });
const SERVICE = jwt({ role: "service_role" });

const results = [];
const procs = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const start = (name, cmd, args, env) => {
  const fd = fs.openSync(path.join(OUT, `${name}.log`), "a");
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", fd, fd] });
  procs.push(p);
};
process.on("exit", () => {
  for (const p of procs) try { p.kill("SIGKILL"); } catch { /* gone */ }
});
const until = async (fn, ms, what) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await fn().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what} did not come up`);
};

// ---------------------------------------------------------------- the stack
sh("psql", ["-U", "postgres", "-d", "postgres", "-q", "-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB} template cmp_tpl2`]);
const migrations = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f.slice(0, 14) >= "20261129110000").sort();
for (const f of migrations) sh("psql", ["-U", "postgres", "-d", DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", path.join(ROOT, "supabase/migrations", f)]);
psql("alter table auth.users add column if not exists last_sign_in_at timestamptz");
psql(`insert into auth.users (id, email) values (${lit(OWNER.id)}, ${lit(OWNER.email)}), (${lit(MEMBER.id)}, ${lit(MEMBER.email)}); insert into public.app_owner (user_id) values (${lit(OWNER.id)})`);
psql(`insert into public.members (user_id, email, full_name, status) values (${lit(MEMBER.id)}, ${lit(MEMBER.email)}, 'Member Two', 'approved')`);
fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify([OWNER, MEMBER]));
fs.writeFileSync(path.join(OUT, "pgrst.conf"), `db-uri = "postgres://authenticator:loadtest-only@/${DB}?host=${process.env.PGHOST || "/var/tmp/apn-pg"}&port=${process.env.PGPORT || 5433}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST}\ndb-pool = 10\n`);
start("postgrest", process.env.POSTGREST_BIN || "postgrest", [path.join(OUT, "pgrst.conf")]);
start("fullgate", process.execPath, [path.join(HERE, "fullgate.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(OUT, "users.json"), GATEWAY_PORT: String(GATE), PGRST_URL: `http://127.0.0.1:${PGRST}`, GATE_DB: DB, GATE_FILES: path.join(OUT, "files") });
start("panel", process.execPath, [path.join(ROOT, "node_modules/vite/bin/vite.js"), "dev", "--host", "127.0.0.1", "--port", String(PANEL_P), "--strictPort"], {
  VITE_SUPABASE_URL: REST, VITE_SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_URL: REST, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE,
  APN_TEST_STACK: "1", SEAL_KEY: "", GITHUB_TOKEN: "", ENGINE_API_KEY: "",
});
await until(() => fetch(`${REST}/rest/v1/`).then((r) => r.status < 500), 30000, "gateway");
await until(() => fetch(`${PANEL}/`).then((r) => r.status < 500), 240000, "panel");

const browser = await chromium.launch({ headless: true });
async function signIn(who, width, later = false) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 812 : 900 } });
  if (later) await ctx.addInitScript(() => sessionStorage.setItem("applynow-onboarding-later", "1"));
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e.message).slice(0, 200)));
  await ctx.route(/^https?:\/\//, (route) => (/^(127\.0\.0\.1|localhost)$/.test(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  await page.goto(`${PANEL}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector('input[type="email"]', { timeout: 180000 });
  await page.fill('input[type="email"]', who.email);
  await page.fill('input[type="password"]', who.password);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(6000);
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
const heading = async (page) => (await page.locator("h1").first().innerText({ timeout: 60000 }).catch(() => "")).trim();
const press = async (page, name) => {
  await page.getByRole("button", { name, exact: true }).first().click({ timeout: 30000 });
  await page.waitForTimeout(2500);
};
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

try {
  // 1. A new member (the owner, nothing on file yet), at phone width.
  const page = await signIn(OWNER, 375);
  await page.waitForURL(/\/onboarding/, { timeout: 60000 }).catch(() => {});
  check("a new member is sent to /onboarding", page.url().includes("/onboarding"), page.url().replace(PANEL, ""));
  check("it opens on Welcome", /welcome/i.test(await heading(page)), await heading(page));
  await shot(page, "01-welcome-375");
  check("no sideways scroll at 375px", await noHScroll(page));
  await press(page, "Get started");
  check("Continue moves to the contact step", /name and contact/i.test(await heading(page)), await heading(page));
  await page.fill("#full_name", "Jordan Example");
  await page.fill("#phone", "555-0100");
  await shot(page, "02-contact-375");
  await press(page, "Continue");
  check("the contact details were saved to the record", psql(`select full_name || '|' || phone from public.profile where user_id = ${lit(OWNER.id)}`) === "Jordan Example|555-0100");
  check("the step is saved on the server", psql(`select onboarding_step from public.member_setup where user_id = ${lit(OWNER.id)}`) === "home");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  check("a reload (or another device) resumes on the same step", /where you live/i.test(await heading(page)), await heading(page));
  await press(page, "Back");
  check("Back returns to the contact step, prefilled", (await page.inputValue("#full_name").catch(() => "")) === "Jordan Example");
  await press(page, "Continue");
  await press(page, "Continue");
  check("the resume step comes next", /your resume/i.test(await heading(page)), await heading(page));
  await press(page, "Continue");
  check("Continue without a resume is refused, with a reason", /upload your resume first/i.test(await page.innerText("body")));
  await shot(page, "03-resume-refused-375");
  check("no protected answer was written by the flow", psql(`select count(*) from public.review_marks where user_id = ${lit(OWNER.id)}`) === "0");

  // The resume is then on file (as an upload would leave it), and the flow is
  // moved to the search-mode step the way the server would after the steps between.
  const f = FIXTURES.find((x) => x.key === "cashier-manager-owner-70k");
  psql(`update public.profile set resume_text = ${lit(f.resume)}, salary_min = 70000 where user_id = ${lit(OWNER.id)}`);
  psql(`update public.search_config set titles = array['Store Manager'] where user_id = ${lit(OWNER.id)}`);
  psql(`update public.member_setup set onboarding_step = 'search_mode', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance}' where user_id = ${lit(OWNER.id)}`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(8000);
  check("step 10 shows the mode switch and the catalog", /targeted/i.test(await page.innerText("body")) && /operations manager/i.test(await page.innerText("body")));
  await shot(page, "04-step10-roles-375");
  check("no cashier role is offered to the $70k cashier-manager-owner", !/\bCashier\b/.test((await page.innerText("main")).split("Not suggested")[0]));

  // 2. Eligible Roles on its own page, desktop.
  // (A new browser session would be sent to the unfinished setup first: this
  // one has said "later", as Save and exit does.)
  const desk = await signIn(OWNER, 1440, true);
  await desk.goto(`${PANEL}/roles`, { waitUntil: "domcontentloaded" });
  await desk.waitForTimeout(8000);
  await shot(desk, "05-roles-desktop");
  const card = desk.locator("li").filter({ has: desk.getByText("Operations Manager", { exact: true }) }).first();
  await card.getByRole("button", { name: "Why" }).click();
  await desk.waitForTimeout(500);
  check("Why shows the resume lines behind a role", /“.+”/.test(await card.innerText()));
  await card.getByRole("button", { name: "Approve" }).click();
  await desk.waitForTimeout(3000);
  check("Targeted mode: approving changes nothing the engine reads", psql(`select array_to_string(titles, ',') from public.search_config where user_id = ${lit(OWNER.id)}`) === "Store Manager");
  await desk.getByRole("radio", { name: "Eligible" }).click();
  await desk.waitForTimeout(3000);
  check("Eligible mode: the approved role is the engine's title list", psql(`select array_to_string(titles, ',') from public.search_config where user_id = ${lit(OWNER.id)}`) === "Operations Manager");
  await desk.getByRole("radio", { name: "Both" }).click();
  await desk.waitForTimeout(3000);
  check("Both: the person's own titles and the approved roles", psql(`select array_to_string(titles, ',') from public.search_config where user_id = ${lit(OWNER.id)}`) === "Store Manager,Operations Manager");
  await desk.fill("#add-role", "Registered Nurse");
  await desk.getByRole("button", { name: "Add" }).click();
  await desk.waitForTimeout(3000);
  check("adding a role that needs a license the resume does not show is refused", /needs Registered Nurse/i.test(await desk.innerText("body")));
  await desk.getByRole("radio", { name: "Targeted" }).click();
  await desk.waitForTimeout(3000);
  check("Targeted puts the person's own titles back", psql(`select array_to_string(titles, ',') from public.search_config where user_id = ${lit(OWNER.id)}`) === "Store Manager");
  await shot(desk, "06-roles-desktop-after");
  await desk.goto(`${PANEL}/onboarding`, { waitUntil: "domcontentloaded" });
  await desk.waitForTimeout(6000);
  await shot(desk, "08-onboarding-step10-1440");
  check("no sideways scroll at 1440px", await noHScroll(desk));

  // 3. A member already set up: only "A few new things".
  // Their workspace is made at their first sign-in; what they had set up is then on file.
  const member = await signIn(MEMBER, 375);
  psql(`update public.profile set full_name = 'Member Two', resume_text = ${lit(f.resume)} where user_id = ${lit(MEMBER.id)}`);
  psql(`update public.search_config set titles = array['Store Manager'] where user_id = ${lit(MEMBER.id)}`);
  await member.goto(`${PANEL}/onboarding`, { waitUntil: "domcontentloaded" });
  await member.waitForTimeout(8000);
  const body = await member.innerText("body").catch(() => "");
  check("an existing member gets 'A few new things', not the whole flow", /a few new things/i.test(body) && !/\b\d+ of 18\b/.test(body), (body.match(/\d+ of \d+/) ?? [""])[0]);
  await shot(member, "07-existing-member-375");
  await press(member, "Save and exit");
  check("Save and exit goes Home and is not sent back this session", member.url().includes("/dashboard"), member.url().replace(PANEL, ""));
  for (const [who, p] of [["new", page], ["desk", desk], ["member", member]]) check(`no page errors (${who})`, p.errors.length === 0, p.errors.slice(0, 3).join(" | "));
} catch (e) {
  check("the run finished", false, String(e?.message ?? e).slice(0, 300));
}
await browser.close();
fs.writeFileSync(path.join(OUT, "rolesui.json"), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`roles ui: ${results.length - failed} of ${results.length} passed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
