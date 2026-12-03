// Smoke and quality test of the consumer panel (Genesis GEN-SMOKE): the REAL
// panel (vite dev of this checkout) over the isolated stack rolesui.mjs uses
// (cmp_tpl2 + supabase/migrations, PostgREST, fullgate.mjs), driven with
// Playwright at 375x812 and 1440x900. Fictional members only, loopback only:
// every request off 127.0.0.1 is aborted, nothing is ever sent to an employer.
//
// Cases (each pass/fail with a reason; see the GEN-SMOKE brief):
//   1 sign-in page   2 new member onboarding   3 completed member not forced
//   4 Home           5 Applications            6 Questions (Confirm these once)
//   7 Eligible Roles 8 Settings                9 Inbox/Interviews/Profile/About
//   10 isolation     11 quality on every page (errors, overflow, tap targets,
//   names, alt, jargon, bottom navigation)
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... \
//   SMOKE_BASE_PORT=57700 E2E_DB=gensmoke node loadtest/e2e/smoke-ui.mjs [out-dir]
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { FIXTURES } from "../roles/fixtures.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BASE = Number(process.env.SMOKE_BASE_PORT || 57700);
const [GATE, PGRST, PANEL_P] = [BASE, BASE + 1, BASE + 5];
const DB = process.env.E2E_DB || "gensmoke";
const OUT = process.argv[2] || fs.mkdtempSync("/tmp/smokeui-");
fs.mkdirSync(OUT, { recursive: true });
const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
const PANEL = `http://127.0.0.1:${PANEL_P}`;
const REST = `http://127.0.0.1:${GATE}`;
const OWNER = { id: "00000000-0000-4000-8000-000000000001", email: "person1@example.test", password: "synthetic-1", name: "owner" };
const A = { id: "00000000-0000-4000-8000-0000000000a2", email: "member2@example.test", password: "synthetic-2", name: "memberA" };
const NEW = { id: "00000000-0000-4000-8000-0000000000a3", email: "member3@example.test", password: "synthetic-3", name: "new" };
const B = { id: "00000000-0000-4000-8000-0000000000a4", email: "member4@example.test", password: "synthetic-4", name: "memberB" };
const SIZES = [{ w: 375, h: 812 }, { w: 1440, h: 900 }];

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

// results: { case, size, name, ok, detail }
const results = [];
const procs = [];
const check = (kase, size, name, ok, detail = "") => {
  results.push({ case: kase, size, name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? "ok  " : "FAIL"} [${kase}@${size}] ${name}${detail ? `: ${String(detail).slice(0, 300)}` : ""}`);
};
const guard = async (kase, size, fn) => {
  try {
    await fn();
  } catch (e) {
    check(kase, size, "the case ran to the end", false, String(e?.message ?? e).split("\n")[0]);
  }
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
const PEOPLE = [OWNER, A, NEW, B];
psql(`insert into auth.users (id, email) values ${PEOPLE.map((p) => `(${lit(p.id)}, ${lit(p.email)})`).join(", ")}; insert into public.app_owner (user_id) values (${lit(OWNER.id)})`);
psql(`insert into public.members (user_id, email, full_name, status) values ${[A, NEW, B].map((p) => `(${lit(p.id)}, ${lit(p.email)}, ${lit(p.name)}, 'approved')`).join(", ")}`);
fs.writeFileSync(path.join(OUT, "users.json"), JSON.stringify(PEOPLE.map(({ id, email, password }) => ({ id, email, password }))));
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
async function context(width, later = false) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 812 : 900 } });
  if (later) await ctx.addInitScript(() => sessionStorage.setItem("applynow-onboarding-later", "1"));
  await ctx.route(/^https?:\/\//, (route) => (/^(127\.0\.0\.1|localhost)$/.test(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
  const page = await ctx.newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // A request aborted by this harness's loopback-only guard is not the panel's error.
    if (/ERR_FAILED|net::ERR_ABORTED/.test(t)) return;
    // The isolated stack has no realtime server (Supabase realtime websocket): not the panel's error.
    if (/WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/realtime/.test(t)) return;
    // Vite dev re-optimizing dependencies mid-run (a dev-server reload, never in a build): kept apart.
    if (/Failed to fetch dynamically imported module|status of 404 \(Not Found\)|Outdated Optimize Dep/.test(t)) { page.devNotes = (page.devNotes ?? 0) + 1; return; }
    page.errs.push(`console: ${t.slice(0, 200)}`);
  });
  return page;
}
async function signIn(who, width, later = false) {
  const page = await context(width, later);
  await page.goto(`${PANEL}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector('input[type="email"]', { timeout: 180000 });
  await page.fill('input[type="email"]', who.email);
  await page.fill('input[type="password"]', who.password);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(6000);
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
const body = (page) => page.innerText("body").catch(() => "");
const visit = async (page, route, wait = 6000) => {
  page.errs.length = 0;
  await page.goto(`${PANEL}${route}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForTimeout(wait);
};
const h1 = async (page) => (await page.locator("h1").first().innerText({ timeout: 20000 }).catch(() => "")).trim();

const JARGON = /\b(lanes?|resolvers?|queue ids?|read (?:it )?back|adapters?)\b|\bCI\b/i;
// Quality on one page as it stands (case 11).
async function quality(page, label, width, member = true) {
  const size = String(width);
  const q = await page.evaluate(({ width, jargon }) => {
    // Collapsed panels (hidden="until-found") keep a layout box but are not shown: never counted.
    const vis = (el) => {
      if (el.closest("[hidden]")) return false;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const nameOf = (el) => {
      const lb = el.getAttribute("aria-labelledby");
      const byId = lb ? lb.split(/\s+/).map((id) => document.getElementById(id)?.innerText ?? "").join(" ") : "";
      const byLabel = el.labels && el.labels.length ? [...el.labels].map((l) => l.innerText).join(" ") : "";
      return (el.getAttribute("aria-label") || byId || byLabel || el.innerText || el.textContent || el.getAttribute("title") || el.querySelector("img[alt],svg[aria-label]")?.getAttribute("alt") || el.querySelector("svg[aria-label]")?.getAttribute("aria-label") || "").trim();
    };
    const desc = (el) => `${el.tagName.toLowerCase()}"${nameOf(el).replace(/\s+/g, " ").slice(0, 40)}"`;
    const controls = [...document.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="radio"]')].filter(vis);
    const small = [];
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      let h = r.height;
      const before = getComputedStyle(el, "::before");
      if (before.content && before.content !== "none" && before.position === "absolute") {
        const top = parseFloat(before.top) || 0;
        const bottom = parseFloat(before.bottom) || 0;
        h = Math.max(h, h - top - bottom);
      }
      // Links inside running text are exempt (WCAG 2.5.8 inline exception).
      const inline = el.tagName === "A" && getComputedStyle(el).display === "inline" && el.parentElement && /^(P|SPAN|LI)$/.test(el.parentElement.tagName) && el.parentElement.innerText.trim().length > el.innerText.trim().length + 10;
      // Visually hidden until focused (the skip link) is not a tap target.
      if (r.width <= 2 || r.height <= 2) continue;
      if (h < 40 && !inline) small.push(`${desc(el)} ${Math.round(h)}px`);
    }
    const unnamed = [...document.querySelectorAll('button, [role="button"]')].filter(vis).filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 120));
    const noAlt = [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).map((i) => i.getAttribute("src")?.slice(0, 80));
    const text = document.body.innerText;
    const jm = text.match(new RegExp(jargon, "i"));
    const jargonHit = jm ? text.slice(Math.max(0, jm.index - 40), jm.index + 40).replace(/\s+/g, " ") : null;
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    return { small, unnamed, noAlt, jargonHit, overflow };
  }, { width, jargon: JARGON.source });
  // \bCI\b must stay case-sensitive: re-check it on the raw text.
  let jargonHit = q.jargonHit;
  if (jargonHit && !/\b(lanes?|resolvers?|queue ids?|read (?:it )?back|adapters?)\b/i.test(jargonHit) && !/\bCI\b/.test(jargonHit)) jargonHit = null;
  if (page.devNotes) console.log(`     (dev-server note on ${label}: ${page.devNotes} Vite reload message(s), not counted)`);
  check(11, size, `${label}: no page or console errors`, page.errs.length === 0, page.errs.slice(0, 4).join(" | "));
  check(11, size, `${label}: every button has an accessible name`, q.unnamed.length === 0, q.unnamed.slice(0, 3).join(" | "));
  check(11, size, `${label}: images have alt`, q.noAlt.length === 0, q.noAlt.slice(0, 3).join(" | "));
  if (member) check(11, size, `${label}: no internal jargon`, !jargonHit, jargonHit ?? "");
  if (width < 500) {
    check(11, size, `${label}: no horizontal overflow at 375`, q.overflow <= 1, `scrollWidth exceeds viewport by ${q.overflow}px`);
    check(11, size, `${label}: tap targets >= 40px tall`, q.small.length === 0, `${q.small.length} offenders: ${q.small.slice(0, 8).join("; ")}`);
    // Nothing hidden behind the bottom navigation.
    const nav = await page.evaluate(async () => {
      const bar = [...document.querySelectorAll("nav")].find((n) => getComputedStyle(n).position === "fixed" && n.getBoundingClientRect().bottom >= window.innerHeight - 1 && n.getBoundingClientRect().height > 0);
      if (!bar) return null;
      // A full-screen overlay (onboarding) covering the bar: nothing is behind it.
      const br = bar.getBoundingClientRect();
      const top = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
      if (!top || !bar.contains(top)) return null;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 400));
      const navH = bar.getBoundingClientRect().height;
      const main = document.querySelector("main") ?? document.body;
      let last = 0;
      let who = "";
      for (const el of main.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (r.height === 0 || r.width === 0 || s.position === "fixed" || s.visibility === "hidden" || el.closest("[hidden]")) continue;
        // Scrolled to the bottom, anything still below the viewport is clipped by an inner container.
        if (r.bottom > window.innerHeight + 1) continue;
        if (!el.children.length || el.matches("button,a,p,h1,h2,h3,input,li")) {
          if (r.bottom > last) { last = r.bottom; who = `${el.tagName.toLowerCase()}"${(el.innerText || "").replace(/\s+/g, " ").slice(0, 30)}"`; }
        }
      }
      return { navH: Math.round(navH), last: Math.round(last), vh: window.innerHeight, who };
    });
    if (nav) check(11, size, `${label}: nothing hidden behind the bottom navigation`, nav.last <= nav.vh - nav.navH + 1, `last element ${nav.who} bottom ${nav.last}px vs limit ${nav.vh - nav.navH}px (nav ${nav.navH}px)`);
  } else if (q.small.length) {
    console.log(`     (desktop small targets on ${label}: ${q.small.length})`);
  }
}

// ---------------------------------------------------------------- seeds
const resume = FIXTURES.find((x) => x.key === "cashier-manager-owner-70k").resume;
const ago = (h) => `now() - interval '${h} hours'`;
function seedCompleted(who, tag) {
  psql(`update public.profile set full_name = ${lit(`${tag} Person`)}, phone = '555-0100', resume_text = ${lit(resume)}, salary_min = 70000 where user_id = ${lit(who.id)}`);
  psql(`update public.search_config set titles = array['Store Manager'] where user_id = ${lit(who.id)}`);
  psql(`insert into public.member_setup (user_id, onboarding_path, onboarding_step, onboarding_completed_at, intro_seen_at) values (${lit(who.id)}, 'full', 'enter', now(), now()) on conflict (user_id) do update set onboarding_path = 'full', onboarding_step = 'enter', onboarding_completed_at = now(), intro_seen_at = now()`);
  const jobs = [
    // [title, status, applied_at, confirm_state, help_reason]
    [`${tag} Store Manager`, "applied", ago(5), "confirmed", null],
    [`${tag} Assistant Manager`, "applied", ago(20), null, null],
    [`${tag} Operations Lead`, "interview", ago(30), "confirmed", null],
    // sent, then flagged needs_help: must never read "Needs you"
    [`${tag} Shift Supervisor`, "needs_help", ago(10), null, "unknown_question"],
    // not sent, waiting on the person
    [`${tag} Retail Lead`, "needs_help", null, null, "captcha"],
  ];
  for (const [i, [title, status, at, cs, help]] of jobs.entries()) {
    psql(`insert into public.jobs (url, title, company, location, status, applied_at, submitted_at, confirm_state, confirmed_at, help_reason, user_id) values (${lit(`https://jobs.example.test/${tag}/${i}`)}, ${lit(title)}, ${lit(`${tag}co`)}, 'Newark, NJ', ${lit(status)}, ${at ?? "null"}, ${at ?? "null"}, ${cs ? lit(cs) : "null"}, ${cs ? "now() - interval '2 hours'" : "null"}, ${help ? lit(help) : "null"}, ${lit(who.id)})`);
  }
  // The last Resolve All pass left two one-time yes/no questions ("Confirm these once").
  psql(`insert into public.resolve_passes (user_id, source, at, detail) values (${lit(who.id)}, 'round', now() - interval '1 hour', ${lit(JSON.stringify({ foundation: [{ ask: "standing:drug_screen", label: "Drug screen", postings: 2, alone: 2 }, { ask: "standing:background_check", label: "Background check", postings: 1, alone: 1 }] }))}::jsonb)`);
  psql(`insert into public.answers (q_key, question, answer, confirmed, user_id) values (${lit(`${tag}-q1`)}, ${lit(`${tag} favourite shift question?`)}, ${lit(`${tag} mornings`)}, true, ${lit(who.id)})`);
}
const pages = ["/dashboard", "/applications", "/review", "/roles", "/settings", "/inbox", "/interviews", "/profile", "/about"];

try {
  // ---- 1. Sign-in page (both sizes)
  for (const { w } of SIZES) {
    await guard(1, w, async () => {
      const page = await context(w);
      await visit(page, "/", 8000);
      await page.waitForSelector('input[type="email"]', { timeout: 120000 });
      const t = await body(page);
      check(1, w, "sign-in renders (email, password, Sign in)", (await page.locator('input[type="password"]').count()) > 0 && /Sign in/.test(t));
      check(1, w, "signature present", t.includes("Powered by Powerhouse-grade technology."));
      check(1, w, "Beta pill present", (await page.getByRole("button", { name: /^Beta/ }).count()) > 0);
      await shot(page, `01-signin-${w}`);
      await quality(page, "sign-in", w);
      await page.getByRole("button", { name: /^Beta/ }).first().click();
      await page.waitForTimeout(1200);
      const sheet = await page.locator('[role="dialog"]').first().innerText().catch(() => "");
      check(1, w, "Beta sheet opens with the exact text", sheet.includes("This app is currently in beta testing. Some bugs may occur. If you experience an issue, please let us know."), sheet.replace(/\s+/g, " ").slice(0, 160));
      await shot(page, `01-signin-beta-sheet-${w}`);
      await page.getByRole("button", { name: "Report a problem" }).click();
      await page.waitForTimeout(1200);
      const dlg = await page.locator('[role="dialog"]').first().innerText().catch(() => "");
      check(1, w, "Report a problem opens", /Report a problem/.test(dlg), dlg.replace(/\s+/g, " ").slice(0, 120));
      await shot(page, `01-signin-report-${w}`);
      await page.context().close();
    });
  }

  // ---- 2. New member onboarding (375; the desktop pass screenshots the same steps)
  await guard(2, 375, async () => {
    const page = await signIn(NEW, 375);
    await page.waitForURL(/\/onboarding/, { timeout: 60000 }).catch(() => {});
    check(2, 375, "a new member starts onboarding", page.url().includes("/onboarding"), page.url().replace(PANEL, ""));
    check(2, 375, "no Skip on a required step (Welcome)", (await page.getByRole("button", { name: "Skip for now" }).count()) === 0);
    await shot(page, "02-onboarding-welcome-375");
    await quality(page, "onboarding welcome", 375);
    await page.getByRole("button", { name: "Get started", exact: true }).click();
    await page.waitForTimeout(2500);
    check(2, 375, "Continue moves forward (contact step)", /name and contact/i.test(await h1(page)), await h1(page));
    await page.fill("#full_name", "Casey Example");
    await page.fill("#phone", "555-0101");
    await shot(page, "02-onboarding-contact-375");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(2500);
    const at = await h1(page);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForTimeout(2500);
    check(2, 375, "Back returns to the previous step, prefilled", (await page.inputValue("#full_name").catch(() => "")) === "Casey Example", await h1(page));
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(2500);
    await page.getByRole("button", { name: "Save and exit", exact: true }).click();
    await page.waitForTimeout(3000);
    check(2, 375, "Save and exit leaves the flow", !page.url().includes("/onboarding"), page.url().replace(PANEL, ""));
    await visit(page, "/onboarding", 6000);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    check(2, 375, "reload resumes at the same step", (await h1(page)) === at, `${await h1(page)} vs ${at}`);
    // Optional steps: jump the server-side step (as the steps between would).
    psql(`update public.profile set resume_text = ${lit(resume)} where user_id = ${lit(NEW.id)}`);
    psql(`update public.member_setup set onboarding_step = 'boards', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance,search_mode,foundation,gmail}' where user_id = ${lit(NEW.id)}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    const optHead = await h1(page);
    check(2, 375, "Skip is offered on an optional step", (await page.getByRole("button", { name: "Skip for now" }).count()) > 0, optHead);
    await shot(page, "02-onboarding-optional-375");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.waitForTimeout(2500);
    check(2, 375, "Skip moves on and is recorded", psql(`select 'boards' = any(onboarding_skipped) from public.member_setup where user_id = ${lit(NEW.id)}`) === "t", await h1(page));
    psql(`update public.member_setup set onboarding_step = 'review', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance,search_mode,foundation,gmail,ai,calendar}' where user_id = ${lit(NEW.id)}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    check(2, 375, "no Skip on a required step (Review)", (await page.getByRole("button", { name: "Skip for now" }).count()) === 0, await h1(page));
    await shot(page, "02-onboarding-review-375");
    psql(`update public.member_setup set onboarding_step = 'intro', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance,search_mode,foundation,gmail,ai,calendar,review}' where user_id = ${lit(NEW.id)}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    await shot(page, "02-onboarding-intro-step-375");
    // At the intro step the introduction opens by itself; "Show me" reopens it.
    const autoOpened = await page.getByRole("button", { name: /^Next/ }).isVisible().catch(() => false);
    check(2, 375, "the introduction opens at its step", autoOpened || (await page.getByRole("button", { name: "Show me", exact: true }).count()) > 0);
    if (!autoOpened) await page.getByRole("button", { name: "Show me", exact: true }).click({ timeout: 15000 });
    await page.waitForTimeout(1500);
    await shot(page, "02-onboarding-intro-card1-375");
    for (let i = 0; i < 10; i++) {
      const next = page.getByRole("button", { name: /^Next/ });
      if (!(await next.count())) break;
      await next.first().click();
      await page.waitForTimeout(500);
    }
    await shot(page, "02-onboarding-intro-last-375");
    await page.getByRole("button", { name: "Start", exact: true }).last().click();
    await page.waitForTimeout(4000);
    check(2, 375, "finishing the introduction records it once", psql(`select intro_seen_at is not null from public.member_setup where user_id = ${lit(NEW.id)}`) === "t");
    const enter = page.getByRole("button", { name: "Enter ApplyNow", exact: true });
    if (await enter.count()) {
      await enter.click();
      await page.waitForTimeout(5000);
    }
    check(2, 375, "then Home", page.url().includes("/dashboard"), page.url().replace(PANEL, ""));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    const t = await body(page);
    check(2, 375, "the introduction is not shown again", !/ApplyNow applies for you/.test(t) && page.url().includes("/dashboard"), page.url().replace(PANEL, ""));
    await page.context().close();
  });

  // ---- Members A and B are made at their first sign-in, then completed with seeds.
  for (const [who, tag] of [[A, "Alpha"], [B, "Bravo"], [OWNER, "Owner"]]) {
    const p = await signIn(who, 375, true);
    await p.context().close();
    seedCompleted(who, tag);
  }
  const homeCounts = {};

  for (const { w } of SIZES) {
    // ---- 3. Completed member: no forced onboarding
    const page = await signIn(A, w);
    await guard(3, w, async () => {
      await page.waitForTimeout(3000);
      check(3, w, "a completed member lands on Home, not onboarding", page.url().includes("/dashboard") && !page.url().includes("/onboarding"), page.url().replace(PANEL, ""));
    });

    // ---- 4. Home
    await guard(4, w, async () => {
      let statsBody = "";
      const onResp = async (r) => { if (/_serverFn/.test(r.url()) && r.request().method() === "POST") { const t = await r.text().catch(() => ""); if (/submitted/.test(t) && /employer/.test(t)) statsBody = t; } };
      page.on("response", onResp);
      await visit(page, "/dashboard", 9000);
      page.off("response", onResp);
      const t = await body(page);
      await shot(page, `04-home-${w}`);
      const title = await h1(page);
      const polish = /Let's work/i.test(title);
      check(4, w, "title copy 'Let's work' (owner spec; lands with polish)", polish, `h1 is "${title}"`);
      const running = psql(`select autopilot from public.profile where user_id = ${lit(A.id)}`) === "t";
      check(4, w, `subtitle copy (${running ? "running" : "stopped"})`, running ? /We're working our magic and currently applying/.test(t) : /Opportunities are waiting for you\. Press start to begin/.test(t), (t.split("\n").slice(0, 8).join(" / ")).slice(0, 200));
      // Tiles vs getHomeStats (the server function's own response) and the DB.
      const tiles = await page.locator("main div.grid.grid-cols-3").filter({ hasText: "Applications" }).filter({ hasText: "Offers" }).first().innerText({ timeout: 15000 }).catch(() => "");
      fs.writeFileSync(path.join(OUT, `homestats-response-${w}.txt`), statsBody.slice(0, 4000));
      const nums = (tiles.match(/\d+/g) ?? []).map(Number);
      // The response is seroval: {"k":["submitted",...],"v":[{"t":0,"s":N},...]}.
      const m = statsBody.match(/"k":\["submitted"[^\]]*\],"v":\[\{"t":\d+,"s":(\d+)/);
      const dbSent = Number(psql(`select count(*) from public.jobs where user_id = ${lit(A.id)} and applied_at is not null`));
      homeCounts[w] = nums[0];
      check(4, w, "Applications tile equals getHomeStats", m ? nums[0] === Number(m[1]) : false, `tile ${nums[0]} vs getHomeStats ${m ? m[1] : "(response not parsed)"}; DB sent ${dbSent}; tiles text "${tiles.replace(/\s+/g, " ")}"`);
      check(4, w, "Applications tile equals the member's sent rows", nums[0] === dbSent, `tile ${nums[0]} vs ${dbSent}`);
      check(4, w, "chart renders", (await page.locator('section[aria-labelledby="home-progress"] svg.recharts-surface').count()) > 0 || /applications? sent/.test(t), "");
      check(4, w, "Needs your attention visible", /Needs your attention/.test(t));
      // Start / Stop against the database row.
      const statusLine = async () => (await page.locator('section[aria-label="ApplyNow status"] [role="status"]').first().innerText().catch(() => "")).trim();
      const startBtn = page.getByRole("button", { name: "Start", exact: true });
      const isOn = () => psql(`select autopilot from public.profile where user_id = ${lit(A.id)}`) === "t";
      if ((await startBtn.count()) && (await startBtn.first().isEnabled())) {
        await startBtn.first().click();
        await page.waitForTimeout(4000);
      }
      if (isOn()) check(4, w, "Start switches autopilot ON in the row", true);
      else {
        const why = (await page.locator('section[aria-label="ApplyNow status"]').innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 220);
        check(4, w, "Start switches autopilot ON in the row", false, `not ON after Start: the seeded member's START preconditions are unmet on the isolated stack (no connected Gmail, no home city, unconfirmed facts); START refused as designed. Panel says: ${why}. Set ON in the row to test Stop.`);
        psql(`update public.profile set autopilot = true where user_id = ${lit(A.id)}`);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(8000);
      }
      const t2 = await body(page);
      const s2 = await statusLine();
      check(4, w, "status text follows (running)", /running|applying|working/i.test(s2) && !/stopped/i.test(s2), s2);
      if (polish) check(4, w, "running subtitle", /We're working our magic and currently applying/.test(t2), (t2.match(/We're[^\n]*/) ?? [""])[0]);
      await shot(page, `04-home-running-${w}`);
      const stop = page.getByRole("button", { name: "Stop", exact: true });
      await stop.first().click({ timeout: 15000 });
      await page.waitForTimeout(1000);
      await page.locator('[role="dialog"]').getByRole("button", { name: "Stop", exact: true }).click({ timeout: 15000 });
      await page.waitForTimeout(4000);
      check(4, w, "Stop switches autopilot OFF in the row", psql(`select autopilot from public.profile where user_id = ${lit(A.id)}`) === "f");
      const s3 = await statusLine();
      check(4, w, "status text follows (stopped)", /Ready to start|Stopped/.test(s3), s3);
      await quality(page, "home", w);
    });

    // ---- 5. Applications
    await guard(5, w, async () => {
      await visit(page, "/applications", 7000);
      await shot(page, `05-applications-${w}`);
      const t = await body(page);
      const tile = Number((await page.locator('section[aria-label="Summary"]').innerText().catch(() => "")).match(/\d+/)?.[0]);
      check(5, w, "Applications count equals Home's", tile === homeCounts[w], `applications ${tile} vs home ${homeCounts[w]}`);
      // Every row with a "Sent ..." time must not carry the Needs you badge.
      const rows = await page.locator("main li").allInnerTexts();
      const bad = rows.filter((r) => /Needs you/.test(r) && /\bSent\b|Confirmed \d|Confirmed/.test(r.replace("Needs you", "")) && /Supervisor|Store Manager|Assistant/.test(r));
      const supervisor = rows.find((r) => /Shift Supervisor/.test(r)) ?? "";
      check(5, w, "a sent posting is never labelled Needs you", !/Needs you/.test(supervisor) && bad.length === 0, supervisor.replace(/\s+/g, " ").slice(0, 120));
      const chip = page.locator('[role="group"][aria-label="Show"] button').filter({ hasText: /^Interview/ });
      await chip.first().click();
      await page.waitForTimeout(800);
      const after = await page.locator("main li").allInnerTexts();
      check(5, w, "the Interview filter shows only interviews", after.length === 1 && /Operations Lead/.test(after[0]), `${after.length} rows`);
      await page.locator('[role="group"][aria-label="Show"] button').filter({ hasText: /^All/ }).first().click();
      await page.waitForTimeout(600);
      // Resolve all: on Applications, else wherever the panel puts it (Home, Questions).
      let where = /Resolve all/i.test(t) ? "/applications" : null;
      for (const r of ["/dashboard", "/review"]) {
        if (where) break;
        await visit(page, r, 7000);
        if (/Resolve all/i.test(await body(page))) where = r;
      }
      check(5, w, "Resolve all present", Boolean(where), where ? `on ${where}` : "on none of Applications, Home, Questions");
      const protectedCount = () => [
        psql(`select count(*) from public.review_marks where user_id = ${lit(A.id)} and item ~* '(gender|race|ethnic|veteran|disab|sex|orientation|pronoun|hispanic|religion|birth|selfid)'`),
        psql(`select count(*) from public.answers where user_id = ${lit(A.id)} and question ~* '(gender|race|ethnic|veteran|disab|sexual|orientation|hispanic|religion|date of birth)'`),
      ].join("/");
      const before = protectedCount();
      if (where) {
        if (!page.url().includes(where)) await visit(page, where, 7000);
        const btn = page.getByRole("button", { name: /^Resolve all/i });
        let pressed = "no Resolve all button (a link only)";
        if (await btn.count()) {
          await btn.first().click();
          await page.waitForTimeout(5000);
          pressed = "pressed";
        } else {
          const link = page.getByRole("link", { name: /Resolve all/i });
          if (await link.count()) {
            await link.first().click();
            await page.waitForTimeout(6000);
            const b2 = page.getByRole("button", { name: /^Resolve all/i });
            if (await b2.count()) { await b2.first().click(); await page.waitForTimeout(5000); pressed = `pressed on ${page.url().replace(PANEL, "")}`; }
          }
        }
        await shot(page, `05-resolve-all-${w}`);
        const after = protectedCount();
        check(5, w, "Resolve all writes no protected-class answer", after === "0/0", `${pressed}; protected marks/answers before ${before}, after ${after}`);
      }
      await visit(page, "/applications", 6000);
      await quality(page, "applications", w);
    });

    // ---- 6. Questions / Confirm these once
    await guard(6, w, async () => {
      await visit(page, "/review", 8000);
      await shot(page, `06-questions-${w}`);
      const sect = page.locator('section[aria-labelledby="confirm-these-once-title"]');
      check(6, w, "Confirm these once renders", (await sect.count()) > 0);
      const groups = sect.locator('[role="radiogroup"]');
      const n = await groups.count();
      let order = true;
      const orders = [];
      for (let i = 0; i < n; i++) {
        const labels = (await groups.nth(i).innerText()).split("\n").map((s) => s.trim()).filter(Boolean);
        const y = labels.findIndex((l) => /^Yes\b/.test(l));
        const no = labels.findIndex((l) => /^No\b/.test(l));
        orders.push(labels.join("|").slice(0, 60));
        if (y >= 0 && no >= 0 && y > no) order = false;
      }
      // Also the Yes/No pairs rendered as buttons or selects inside the section.
      const pairs = await sect.evaluate((s) => {
        const out = [];
        for (const el of s.querySelectorAll("*")) {
          const kids = [...el.children].map((c) => (c.innerText || c.textContent || "").trim());
          const y = kids.findIndex((k) => /^Yes\b/.test(k));
          const n = kids.findIndex((k) => /^No\b/.test(k));
          if (y >= 0 && n >= 0) out.push(y < n);
        }
        for (const sel of s.querySelectorAll("select")) {
          const o = [...sel.options].map((x) => x.text.trim());
          const y = o.findIndex((k) => /^Yes\b/.test(k));
          const n = o.findIndex((k) => /^No\b/.test(k));
          if (y >= 0 && n >= 0) out.push(y < n);
        }
        return out;
      }).catch(() => []);
      check(6, w, "Yes comes before No", order && pairs.every(Boolean) && (n > 0 || pairs.length > 0), `${n} radio groups, ${pairs.length} Yes/No pairs, ${pairs.filter((x) => !x).length} with No first`);
      if (w === 375) {
        // Save one answer (a yes/no standing answer), reload, and see it kept.
        const before = psql(`select coalesce(standing_answers::text, '') from public.profile where user_id = ${lit(A.id)}`);
        const yes = sect.getByRole("button", { name: "Yes", exact: true }).first();
        let saved = false;
        let detail = "";
        if (await yes.count()) {
          await yes.click();
          await page.waitForTimeout(3500);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForTimeout(8000);
          const after = psql(`select coalesce(standing_answers::text, '') from public.profile where user_id = ${lit(A.id)}`);
          const text1 = await page.locator('section[aria-labelledby="confirm-these-once-title"]').innerText().catch(() => "");
          saved = after !== before && /drug_screen|background_check/.test(after) && /Saved/.test(text1);
          detail = `standing_answers ${before.slice(0, 60) || "(empty)"} -> ${after.slice(0, 120)}; after reload: ${text1.replace(/\s+/g, " ").slice(0, 140)}`;
        } else detail = "no Yes button in Confirm these once";
        check(6, w, "saving one answer persists after reload", saved, detail);
        await shot(page, `06-questions-after-save-${w}`);
      }
      await quality(page, "questions", w);
    });

    // ---- 7. Eligible Roles
    await guard(7, w, async () => {
      await visit(page, "/roles", 9000);
      await shot(page, `07-roles-${w}`);
      for (const mode of ["Eligible", "Both", "Targeted"]) {
        await page.getByRole("radio", { name: mode }).click();
        await page.waitForTimeout(2500);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(7000);
        const checked = await page.getByRole("radio", { name: mode }).getAttribute("aria-checked").catch(() => null);
        const dbMode = psql(`select search_mode from public.member_setup where user_id = ${lit(A.id)}`);
        check(7, w, `mode ${mode} persists after reload`, checked === "true" && dbMode === mode.toLowerCase(), `aria-checked ${checked}, db ${dbMode}`);
      }
      const card = page.locator("li").filter({ has: page.getByText("Operations Manager", { exact: true }) }).first();
      const excl = card.getByRole("button", { name: /^(Approve|Approved)$/ });
      if (await card.count()) {
        await excl.first().click();
        await page.waitForTimeout(2500);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(7000);
        const roles = psql(`select roles::text from public.member_setup where user_id = ${lit(A.id)}`);
        check(7, w, "approve persists", /Operations Manager[^}]*approved|approved[^}]*Operations Manager/i.test(roles), roles.slice(0, 200));
        const card2 = page.locator("li").filter({ has: page.getByText("Operations Manager", { exact: true }) }).first();
        const ex = card2.getByRole("button", { name: /^(Exclude|Not for me|Remove|Hide)/ });
        if (await ex.count()) {
          await ex.first().click();
          await page.waitForTimeout(2500);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForTimeout(7000);
          const roles2 = psql(`select roles::text from public.member_setup where user_id = ${lit(A.id)}`);
          check(7, w, "exclude persists", /Operations Manager[^}]*(excluded|rejected)|(excluded|rejected)[^}]*Operations Manager/i.test(roles2), roles2.slice(0, 200));
        } else check(7, w, "exclude persists", false, "no Exclude button on the card");
      } else check(7, w, "approve persists", false, "no Operations Manager card");
      const main = (await page.innerText("main").catch(() => "")).split("Not suggested")[0];
      check(7, w, "a licensed role the member lacks is not offered", !/Registered Nurse|\bPharmacist\b|\bElectrician\b|Commercial Driver/i.test(main), (main.match(/Registered Nurse|Pharmacist|Electrician|Commercial Driver/i) ?? [""])[0]);
      await quality(page, "roles", w);
    });

    // ---- 8. Settings (member)
    await guard(8, w, async () => {
      await visit(page, "/settings", 7000);
      await shot(page, `08-settings-${w}`);
      const t = await body(page);
      check(8, w, "Administration hidden for a member", !/Administration/.test(t));
      check(8, w, "no browser-extension block for a member", !/browser extension|Chrome extension|extension/i.test(t), (t.match(/[^\n]*extension[^\n]*/i) ?? [""])[0]);
      await quality(page, "settings", w);
      for (const s of ["Account", "Search preferences", "Connected Intelligence", "Notifications", "Calling", "About"]) {
        if (w < 500 && !(await page.locator('nav[aria-label="Settings sections"]').isVisible().catch(() => false))) {
          await page.getByRole("button", { name: "All settings" }).click().catch(() => {});
          await page.waitForTimeout(800);
        }
        page.errs.length = 0;
        await page.locator('nav[aria-label="Settings sections"] button').filter({ hasText: s }).first().click();
        await page.waitForTimeout(3500);
        const head = await page.locator("#settings-section-title").innerText().catch(() => "");
        const st = await body(page);
        const slug = s.toLowerCase().replace(/\s+/g, "-");
        await shot(page, `08-settings-${slug}-${w}`);
        check(8, w, `section ${s} opens`, head.trim() === s && page.errs.length === 0, `${head}${page.errs.length ? `; errors: ${page.errs.slice(0, 2).join(" | ")}` : ""}`);
        if (s === "Connected Intelligence") check(8, w, "Connected Intelligence renders", st.length > 200 && !/Something went wrong/i.test(st));
        if (s === "Account") check(8, w, "no browser-extension block (Account)", !/extension/i.test(st), (st.match(/[^\n]*extension[^\n]*/i) ?? [""])[0]);
        await quality(page, `settings/${slug}`, w);
      }
    });

    // ---- 9. Inbox, Interviews, Profile, About
    for (const r of ["/inbox", "/interviews", "/profile", "/about"]) {
      await guard(9, w, async () => {
        await visit(page, r, 7000);
        await shot(page, `09-${r.slice(1)}-${w}`);
        const t = await body(page);
        check(9, w, `${r} renders with no errors`, t.length > 100 && page.errs.length === 0 && !/Something went wrong|Not Found/i.test(t), page.errs.slice(0, 2).join(" | "));
        await quality(page, r.slice(1), w);
      });
    }

    // ---- 10. Isolation: A never sees B's records on any page; B never sees A's.
    await guard(10, w, async () => {
      const leaks = [];
      for (const r of pages) {
        await visit(page, r, 5000);
        const t = await body(page);
        if (/Bravo/.test(t)) leaks.push(`A sees B on ${r}`);
      }
      const pb = await signIn(B, w, true);
      for (const r of ["/dashboard", "/applications", "/review", "/inbox", "/interviews", "/profile"]) {
        await visit(pb, r, 5000);
        const t = await body(pb);
        if (/Alpha/.test(t)) leaks.push(`B sees A on ${r}`);
        if (r === "/applications" && w === 375) await shot(pb, `10-memberB-applications-${w}`);
      }
      await pb.context().close();
      check(10, w, "member A never sees member B (and back) on any page", leaks.length === 0, leaks.join("; "));
    });
    await page.context().close();

    // ---- 8 (owner). Administration visible for the owner.
    await guard(8, w, async () => {
      const op = await signIn(OWNER, w, true);
      await visit(op, "/settings", 7000);
      const t = await body(op);
      check(8, w, "Administration visible for the owner", /Administration/.test(t));
      await op.locator('nav[aria-label="Settings sections"] button').filter({ hasText: "Administration" }).first().click().catch(() => {});
      await op.waitForTimeout(2500);
      await shot(op, `08-settings-administration-owner-${w}`);
      await op.context().close();
    });
  }
} catch (e) {
  check(0, "-", "the run finished", false, String(e?.message ?? e).slice(0, 300));
}
await browser.close();
fs.writeFileSync(path.join(OUT, "smoke-ui.json"), JSON.stringify(results, null, 2));
// Per case, per size: pass when every check passed.
const table = {};
for (const r of results) {
  const k = `${r.case}`;
  table[k] ??= {};
  table[k][r.size] ??= { pass: 0, fail: 0 };
  table[k][r.size][r.ok ? "pass" : "fail"] += 1;
}
console.log("\ncase | 375 | 1440");
for (const [k, v] of Object.entries(table)) console.log(`${k} | ${v["375"] ? `${v["375"].fail ? "FAIL" : "pass"} ${v["375"].pass}/${v["375"].pass + v["375"].fail}` : "-"} | ${v["1440"] ? `${v["1440"].fail ? "FAIL" : "pass"} ${v["1440"].pass}/${v["1440"].pass + v["1440"].fail}` : "-"}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`smoke ui: ${results.length - failed} of ${results.length} checks passed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
