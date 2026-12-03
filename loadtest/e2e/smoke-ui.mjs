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
//   10 isolation     11 quality on every page (errors, overflow, 44px tap
//   targets, names, alt, jargon, bottom navigation)
//   12 START end to end: startcert.mjs     13 one count everywhere
//   14 old-UI detector (square bordered, opaque near-black, ALL-CAPS buttons,
//   lower-case labels) on every page   15 redirects: existing member free,
//   new member sent to setup once per session   16 Never show me assessments,
//   Set aside and Reopen (cert/assess)
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... \
//   SMOKE_BASE_PORT=57700 E2E_DB=gensmoke node loadtest/e2e/smoke-ui.mjs [out-dir]
import fs from "node:fs";
import path from "node:path";

import { FIXTURES } from "../roles/fixtures.mjs";
import { lit, startUiStack } from "./uistack.mjs";

const BASE = Number(process.env.SMOKE_BASE_PORT || 57700);
const DB = process.env.E2E_DB || "gensmoke";
const OUT = process.argv[2] || fs.mkdtempSync("/tmp/smokeui-");
fs.mkdirSync(OUT, { recursive: true });
const OWNER = { id: "00000000-0000-4000-8000-000000000001", email: "person1@example.test", password: "synthetic-1", name: "owner" };
const A = { id: "00000000-0000-4000-8000-0000000000a2", email: "member2@example.test", password: "synthetic-2", name: "memberA" };
const NEW = { id: "00000000-0000-4000-8000-0000000000a3", email: "member3@example.test", password: "synthetic-3", name: "new" };
const B = { id: "00000000-0000-4000-8000-0000000000a4", email: "member4@example.test", password: "synthetic-4", name: "memberB" };
// A second new member, for the onboarding run at desktop size.
const NEW2 = { id: "00000000-0000-4000-8000-0000000000a6", email: "member6@example.test", password: "synthetic-6", name: "new2" };
// Case 15: an existing member on the "A few new things" path (as the owner was in
// production), and a new member on the full path, each signed in fresh.
const EXIST = { id: "00000000-0000-4000-8000-0000000000a7", email: "member7@example.test", password: "synthetic-7", name: "existing" };
const NEW3 = { id: "00000000-0000-4000-8000-0000000000a8", email: "member8@example.test", password: "synthetic-8", name: "new3" };
const SIZES = [{ w: 375, h: 812 }, { w: 1440, h: 900 }];
// SMOKE_CASES=2,7 runs only those cases (seeding and stack are always made).
const ONLY = new Set(String(process.env.SMOKE_CASES ?? "").split(",").map((x) => x.trim()).filter(Boolean));
const want = (n) => ONLY.size === 0 || ONLY.has(String(n));

// results: { case, size, name, ok, detail }
const results = [];
const check = (kase, size, name, ok, detail = "") => {
  results.push({ case: kase, size, name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? "ok  " : "FAIL"} [${kase}@${size}] ${name}${detail ? `: ${String(detail).slice(0, 300)}` : ""}`);
};
const guard = async (kase, size, fn) => {
  if (!want(kase)) return;
  try {
    await fn();
  } catch (e) {
    check(kase, size, "the case ran to the end", false, String(e?.message ?? e).split("\n")[0]);
  }
};

// ---------------------------------------------------------------- the stack
const S = await startUiStack({ db: DB, base: BASE, out: OUT, people: [OWNER, A, NEW, B, NEW2, EXIST, NEW3], owner: OWNER, members: [A, NEW, B, NEW2, EXIST, NEW3] });
const { PANEL, psql, context, signIn, visit, shot, body } = S;
const h1 = async (page) => (await page.locator("h1").first().innerText({ timeout: 20000 }).catch(() => "")).trim();

const JARGON = /\b(lanes?|resolvers?|queue ids?|read (?:it )?back|adapters?)\b|\bCI\b/i;
// Quality on one page as it stands (case 11).
async function quality(page, label, width, member = true) {
  const size = String(width);
  const q = await page.evaluate(({ width, jargon }) => {
    // Collapsed panels (hidden="until-found") keep a layout box but are not shown: never counted.
    // So is the body of a closed <details> (settings sections fold this way).
    const folded = (el) => Boolean(el.closest("[hidden]")) || (Boolean(el.closest("details:not([open])")) && !el.closest("summary"));
    const vis = (el) => {
      if (folded(el)) return false;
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
      if (h < 44 && !inline) small.push(`${desc(el)} ${Math.round(h)}px`);
    }
    const unnamed = [...document.querySelectorAll('button, [role="button"]')].filter(vis).filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 120));
    const noAlt = [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).map((i) => i.getAttribute("src")?.slice(0, 80));
    const text = document.body.innerText;
    const jm = text.match(new RegExp(jargon, "i"));
    const jargonHit = jm ? text.slice(Math.max(0, jm.index - 40), jm.index + 40).replace(/\s+/g, " ") : null;
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    // The old-UI detector (case 14): square bordered boxes, opaque near-black
    // boxes, ALL-CAPS buttons, labels starting in lower case.
    const all = [...document.querySelectorAll("body *")].filter(vis);
    const px = (v) => parseFloat(v) || 0;
    const rgba = (c) => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
    const label = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}"${(el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 30)}"`;
    const square = [];
    const dark = [];
    for (const el of all) {
      if (/^(TABLE|TR|TD|TH|THEAD|TBODY|HR|HTML|BODY|svg|path|IMG|VIDEO|CANVAS)$/i.test(el.tagName)) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const sides = ["Top", "Right", "Bottom", "Left"];
      const bordered = sides.every((d) => px(cs[`border${d}Width`]) >= 1 && (rgba(cs[`border${d}Color`])?.a ?? 0) > 0.05);
      const radius = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].every((c) => px(cs[`border${c}Radius`]) === 0);
      if (bordered && radius && r.width >= 24 && r.height >= 24 && !(el.tagName === "INPUT" && /checkbox|radio/.test(el.type))) square.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      const bg = rgba(cs.backgroundColor);
      if (bg && bg.a >= 0.9 && r.width >= 40 && r.height >= 40 && !(r.width >= window.innerWidth * 0.9 && r.height >= window.innerHeight * 0.9)) {
        const lum = (0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b) / 255;
        if (lum < 0.1) dark.push(`${label(el)} ${cs.backgroundColor}`);
      }
    }
    const caps = all.filter((el) => el.matches('button, [role="button"], a[class*="button"], a[class*="btn"]') && !/^Beta/i.test(el.getAttribute("aria-label") ?? ""))
      .filter((el) => { const t = (el.innerText || "").trim(); return getComputedStyle(el).textTransform === "uppercase" || (/[A-Z]{3,}/.test(t) && !/[a-z]/.test(t)); })
      .map(label);
    const lower = all.filter((el) => el.matches("label, legend") && /^[a-z]/.test((el.innerText || "").trim())).map(label);
    return { small, unnamed, noAlt, jargonHit, overflow, square, dark, caps, lower };
  }, { width, jargon: JARGON.source });
  // \bCI\b must stay case-sensitive: re-check it on the raw text.
  let jargonHit = q.jargonHit;
  if (jargonHit && !/\b(lanes?|resolvers?|queue ids?|read (?:it )?back|adapters?)\b/i.test(jargonHit) && !/\bCI\b/.test(jargonHit)) jargonHit = null;
  if (page.devNotes) console.log(`     (dev-server note on ${label}: ${page.devNotes} Vite reload message(s), not counted)`);
  check(11, size, `${label}: no page or console errors`, page.errs.length === 0, page.errs.slice(0, 4).join(" | "));
  check(11, size, `${label}: every button has an accessible name`, q.unnamed.length === 0, q.unnamed.slice(0, 3).join(" | "));
  check(11, size, `${label}: images have alt`, q.noAlt.length === 0, q.noAlt.slice(0, 3).join(" | "));
  if (member) check(11, size, `${label}: no internal jargon`, !jargonHit, jargonHit ?? "");
  const old = [
    q.square.length ? `${q.square.length} square bordered: ${q.square.slice(0, 4).join("; ")}` : "",
    q.dark.length ? `${q.dark.length} opaque near-black: ${q.dark.slice(0, 3).join("; ")}` : "",
    q.caps.length ? `${q.caps.length} ALL-CAPS buttons: ${q.caps.slice(0, 4).join("; ")}` : "",
    q.lower.length ? `${q.lower.length} lower-case labels: ${q.lower.slice(0, 4).join("; ")}` : "",
  ].filter(Boolean);
  check(14, size, `${label}: no old-UI elements`, old.length === 0, old.join(" | "));
  if (want(14)) fs.appendFileSync(path.join(OUT, "old-ui.jsonl"), `${JSON.stringify({ page: label, size, square: q.square, dark: q.dark, caps: q.caps, lower: q.lower })}\n`);
  if (width < 500) {
    check(11, size, `${label}: no horizontal overflow at 375`, q.overflow <= 1, `scrollWidth exceeds viewport by ${q.overflow}px`);
    check(11, size, `${label}: tap targets >= 44px tall`, q.small.length === 0, `${q.small.length} offenders: ${q.small.slice(0, 8).join("; ")}`);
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
        // Visually hidden text (sr-only: 1px, clipped) is not content a person can lose behind the bar.
        if (r.height <= 2 || r.width <= 2 || s.position === "fixed" || s.visibility === "hidden" || el.closest("[hidden]") || (el.closest("details:not([open])") && !el.closest("summary"))) continue;
        // Scrolled to the bottom, anything still below the viewport is clipped by an inner container.
        if (r.bottom > window.innerHeight + 1) continue;
        if (!el.children.length || el.matches("button,a,p,h1,h2,h3,input,li")) {
          if (r.bottom > last) { last = r.bottom; who = `${el.tagName.toLowerCase()}"${(el.innerText || "").replace(/\s+/g, " ").slice(0, 30)}"`; }
        }
      }
      return { navH: Math.round(navH), last: Math.round(last), vh: window.innerHeight, who };
    });
    if (nav) check(11, size, `${label}: nothing hidden behind the bottom navigation`, nav.last <= nav.vh - nav.navH + 1, `last element ${nav.who} bottom ${nav.last}px vs limit ${nav.vh - nav.navH}px (nav ${nav.navH}px)`);
  } else {
    // Desktop: recorded, not failed (a pointer, not a finger; WCAG 2.5.8 asks 24px).
    check(11, size, `${label}: tap targets >= 44px tall (desktop, recorded only)`, true, q.small.length ? `${q.small.length} under 44px: ${q.small.slice(0, 6).join("; ")}` : "");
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
  // Set aside at a personal assessment (cert/assess), reopenable from Applications.
  if (tag === "Alpha") psql(`insert into public.jobs (url, title, company, location, status, skip_reason, help_reason, user_id) values ('https://jobs.example.test/Alpha/aside', 'Alpha Assessment Role', 'Alphaco', 'Newark, NJ', 'skipped', 'set aside: personal assessment required', 'assessment', ${lit(who.id)})`);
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

  // ---- 2. New member onboarding, at phone size (NEW) and desktop (NEW2).
  for (const [who, w] of [[NEW, 375], [NEW2, 1440]]) await guard(2, w, async () => {
    const page = await signIn(who, w);
    await page.waitForURL(/\/onboarding/, { timeout: 60000 }).catch(() => {});
    check(2, w, "a new member starts onboarding", page.url().includes("/onboarding"), page.url().replace(PANEL, ""));
    check(2, w, "no Skip on a required step (Welcome)", (await page.getByRole("button", { name: "Skip for now" }).count()) === 0);
    await shot(page, `02-onboarding-welcome-${w}`);
    await quality(page, "onboarding welcome", w);
    await page.getByRole("button", { name: "Get started", exact: true }).click();
    await page.waitForTimeout(2500);
    check(2, w, "Continue moves forward (contact step)", /name and contact/i.test(await h1(page)), await h1(page));
    await page.fill("#full_name", "Casey Example");
    await page.fill("#phone", "555-0101");
    await shot(page, `02-onboarding-contact-${w}`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(2500);
    const at = await h1(page);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForTimeout(2500);
    check(2, w, "Back returns to the previous step, prefilled", (await page.inputValue("#full_name").catch(() => "")) === "Casey Example", await h1(page));
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(2500);
    await page.getByRole("button", { name: "Save and exit", exact: true }).click();
    await page.waitForTimeout(3000);
    check(2, w, "Save and exit leaves the flow", !page.url().includes("/onboarding"), page.url().replace(PANEL, ""));
    await visit(page, "/onboarding", 6000);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    check(2, w, "reload resumes at the same step", (await h1(page)) === at, `${await h1(page)} vs ${at}`);
    // Optional steps: jump the server-side step (as the steps between would).
    psql(`update public.profile set resume_text = ${lit(resume)} where user_id = ${lit(who.id)}`);
    psql(`update public.member_setup set onboarding_step = 'boards', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance,search_mode,foundation,gmail}' where user_id = ${lit(who.id)}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    const optHead = await h1(page);
    check(2, w, "Skip is offered on an optional step", (await page.getByRole("button", { name: "Skip for now" }).count()) > 0, optHead);
    await shot(page, `02-onboarding-optional-${w}`);
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.waitForTimeout(2500);
    check(2, w, "Skip moves on and is recorded", psql(`select 'boards' = any(onboarding_skipped) from public.member_setup where user_id = ${lit(who.id)}`) === "t", await h1(page));
    psql(`update public.member_setup set onboarding_step = 'review', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance,search_mode,foundation,gmail,ai,calendar}' where user_id = ${lit(who.id)}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    check(2, w, "no Skip on a required step (Review)", (await page.getByRole("button", { name: "Skip for now" }).count()) === 0, await h1(page));
    await shot(page, `02-onboarding-review-${w}`);
    psql(`update public.member_setup set onboarding_step = 'intro', onboarding_done = '{welcome,contact,home,resume,history,background,pay,employment_types,distance,search_mode,foundation,gmail,ai,calendar,review}' where user_id = ${lit(who.id)}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    await shot(page, `02-onboarding-intro-step-${w}`);
    // At the intro step the introduction opens by itself; "Show me" reopens it.
    const autoOpened = await page.getByRole("button", { name: /^Next/ }).isVisible().catch(() => false);
    check(2, w, "the introduction opens at its step", autoOpened || (await page.getByRole("button", { name: "Show me", exact: true }).count()) > 0);
    if (!autoOpened) await page.getByRole("button", { name: "Show me", exact: true }).click({ timeout: 15000 });
    await page.waitForTimeout(1500);
    await shot(page, `02-onboarding-intro-card1-${w}`);
    for (let i = 0; i < 10; i++) {
      const next = page.getByRole("button", { name: /^Next/ });
      if (!(await next.count())) break;
      await next.first().click();
      await page.waitForTimeout(500);
    }
    await shot(page, `02-onboarding-intro-last-${w}`);
    await page.getByRole("button", { name: "Start", exact: true }).last().click();
    await page.waitForTimeout(4000);
    check(2, w, "finishing the introduction records it once", psql(`select intro_seen_at is not null from public.member_setup where user_id = ${lit(who.id)}`) === "t");
    const enter = page.getByRole("button", { name: "Enter ApplyNow", exact: true });
    if (await enter.count()) {
      await enter.click();
      await page.waitForTimeout(5000);
    }
    check(2, w, "then Home", page.url().includes("/dashboard"), page.url().replace(PANEL, ""));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(6000);
    const t = await body(page);
    check(2, w, "the introduction is not shown again", !/ApplyNow applies for you/.test(t) && page.url().includes("/dashboard"), page.url().replace(PANEL, ""));
    await page.context().close();
  });

  // ---- 15. Redirects: an existing member moves freely; a new member is sent to setup once per session.
  await guard(15, 375, async () => {
    const routes = ["/dashboard", "/applications", "/inbox", "/interviews", "/profile", "/settings", "/review", "/roles", "/about"];
    // The existing member: workspace made, resume and titles on file, setup on "A few new things", not finished.
    const first = await signIn(EXIST, 375, true);
    await first.context().close();
    psql(`update public.profile set full_name = 'Existing Member', phone = '555-0107', resume_text = ${lit(resume)} where user_id = ${lit(EXIST.id)}`);
    psql(`update public.search_config set titles = array['Store Manager'] where user_id = ${lit(EXIST.id)}`);
    psql(`insert into public.member_setup (user_id, onboarding_path, onboarding_step, onboarding_completed_at) values (${lit(EXIST.id)}, 'new_things', 'search_mode', null) on conflict (user_id) do update set onboarding_path = 'new_things', onboarding_step = 'search_mode', onboarding_completed_at = null`);
    // A fresh session (no "later" flag): every route stays where it was asked.
    const ex = await signIn(EXIST, 375);
    const sent = [];
    for (const r of routes) {
      await visit(ex, r, 5000);
      if (!ex.url().startsWith(`${PANEL}${r}`)) sent.push(`${r} -> ${ex.url().replace(PANEL, "")}`);
    }
    check(15, 375, "an existing member (A few new things) moves freely across every route", sent.length === 0, sent.join("; ") || `${routes.length} routes, none redirected`);
    await shot(ex, "15-existing-member-last-route-375");
    await ex.context().close();
    // The new member: sent to setup at sign-in, once; then free to move in that session.
    const nm = await signIn(NEW3, 375);
    await nm.waitForURL(/\/onboarding/, { timeout: 30000 }).catch(() => {});
    check(15, 375, "a new member is sent to setup at sign-in", nm.url().includes("/onboarding"), nm.url().replace(PANEL, ""));
    const again = [];
    for (const r of ["/dashboard", "/applications", "/settings", "/dashboard"]) {
      await visit(nm, r, 5000);
      if (!nm.url().startsWith(`${PANEL}${r}`)) again.push(`${r} -> ${nm.url().replace(PANEL, "")}`);
    }
    check(15, 375, "then moves freely: not redirected again in that session", again.length === 0, again.join("; ") || "4 visits, none redirected");
    await nm.context().close();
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
      {
        // Member A is deliberately not ready (no mailbox, no home city): Start
        // refuses and says why. START ON for a ready member: case 12 (startcert.mjs).
        const why = (await page.locator('section[aria-label="ApplyNow status"]').innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 260);
        check(4, w, "not ready: Start leaves the row OFF and shows its reasons", !isOn() && /Connect your email/i.test(why) && /home city/i.test(why), why);
        // ON set in the row, to test Stop from the panel.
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
      // Sent, then held by the employer's form for more (status needs_help with a send time): the state UI-SHELL adds in cert/ui.
      check(5, w, "a sent posting held for more shows 'Submitted — additional information needed'", /Submitted\s*[—-]\s*additional information needed/i.test(supervisor), supervisor ? supervisor.replace(/\s+/g, " ").slice(0, 160) : "the posting (Alpha Shift Supervisor) is not listed on Applications");
      const chip = page.locator('[role="group"][aria-label="Show"] button').filter({ hasText: /^Interview/ });
      await chip.first().click();
      await page.waitForTimeout(800);
      // The application list only (not the Set aside list below it).
      const after = await page.locator("main li").evaluateAll((els) => els.filter((el) => !el.closest('section[aria-labelledby="set-aside-title"]')).map((el) => el.innerText));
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

    // ---- 16. "Never show me assessments" persists; Set aside renders once and Reopen works (cert/assess).
    await guard(16, w, async () => {
      await visit(page, "/applications", 8000);
      const sections = await page.locator("#set-aside-title").count();
      const asideText = await page.locator('section[aria-labelledby="set-aside-title"]').first().innerText().catch(() => "");
      await shot(page, `16-set-aside-${w}`);
      // At 375 the application is listed, then reopened below; at 1440 (after that Reopen) it must stay out of Set aside.
      const listed = /Alpha Assessment Role/.test(asideText);
      check(16, w, w === 375 ? "Set aside renders once on Applications, listing the set-aside application" : "Set aside renders once on Applications; the application reopened at 375 stays out", sections === 1 && (w === 375 ? listed : !listed), `${sections} "Set aside" section(s); ${asideText.replace(/\s+/g, " ").slice(0, 160)}`);
      if (w === 375) {
        const reopen = page.locator('section[aria-labelledby="set-aside-title"]').first().getByRole("button", { name: /Reopen/ }).first();
        if (await reopen.count()) {
          await reopen.click();
          await page.waitForTimeout(4000);
          const row = psql(`select status || '|' || coalesce(skip_reason, '') from public.jobs where user_id = ${lit(A.id)} and title = 'Alpha Assessment Role'`);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForTimeout(8000);
          const after = await page.locator('section[aria-labelledby="set-aside-title"]').first().innerText().catch(() => "");
          check(16, w, "Reopen puts the application back and it leaves Set aside", !/^skipped/.test(row) && !/Alpha Assessment Role/.test(after), `row ${row}; Set aside after reload: ${after.replace(/\s+/g, " ").slice(0, 120)}`);
        } else check(16, w, "Reopen puts the application back and it leaves Set aside", false, "no Reopen button");
        await visit(page, "/settings", 6000);
        await page.locator('nav[aria-label="Settings sections"] button').filter({ hasText: "Search preferences" }).first().click();
        await page.waitForTimeout(3500);
        const sw = page.locator("#assess-never-show");
        if (await sw.count()) {
          // Its fold opened, as a person would.
          await sw.evaluate((el) => { const d = el.closest("details"); if (d) d.open = true; });
          const before = await sw.getAttribute("aria-checked");
          await sw.scrollIntoViewIfNeeded();
          await sw.click();
          await page.waitForTimeout(3000);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForTimeout(6000);
          await page.locator('nav[aria-label="Settings sections"] button').filter({ hasText: "Search preferences" }).first().click().catch(() => {});
          await page.waitForTimeout(3500);
          const after = await page.locator("#assess-never-show").getAttribute("aria-checked").catch(() => null);
          const db = psql(`select assess_never_show from public.profile where user_id = ${lit(A.id)}`);
          await shot(page, `16-never-show-${w}`);
          check(16, w, "\"Never show me assessments\" persists after reload", before === "false" && after === "true" && db === "t", `switch ${before} -> ${after} after reload; profile.assess_never_show ${db}`);
          // Put it back for the rest of the run.
          await page.locator("#assess-never-show").evaluate((el) => { const d = el.closest("details"); if (d) d.open = true; }).catch(() => {});
          await page.locator("#assess-never-show").click().catch(() => {});
          await page.waitForTimeout(2500);
        } else check(16, w, "\"Never show me assessments\" persists after reload", false, "no #assess-never-show switch in Search preferences");
      }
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
      // A role not yet decided (each size takes the next one; 375's choice carries over).
      const card = page.locator("li").filter({ has: page.getByRole("button", { name: "Approve", exact: true }) }).filter({ has: page.getByRole("button", { name: /^Exclude/ }) }).nth(w < 500 ? 0 : 1);
      const title = (await card.locator("h3, h2, p").first().innerText().catch(() => "")).trim();
      const roleRow = () => {
        const roles = JSON.parse(psql(`select roles::text from public.member_setup where user_id = ${lit(A.id)}`) || "[]");
        return roles.find((r) => String(r.title).toLowerCase() === title.toLowerCase()) ?? null;
      };
      if (title) {
        await card.getByRole("button", { name: "Approve", exact: true }).click();
        await page.waitForTimeout(2500);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(7000);
        const r1 = roleRow();
        check(7, w, `approve persists (${title})`, /approved/i.test(JSON.stringify(r1 ?? {})), JSON.stringify(r1 ?? "not in member_setup.roles").slice(0, 200));
        const card2 = page.locator("li").filter({ has: page.getByText(title, { exact: true }) }).first();
        const ex = card2.getByRole("button", { name: /^(Exclude|Not for me|Remove|Hide)/ });
        if (await ex.count()) {
          await ex.first().click();
          await page.waitForTimeout(2500);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForTimeout(7000);
          const r2 = roleRow();
          check(7, w, `exclude persists (${title})`, /excluded|rejected/i.test(JSON.stringify(r2 ?? {})), JSON.stringify(r2 ?? "not in member_setup.roles").slice(0, 200));
        } else check(7, w, `exclude persists (${title})`, false, "no Exclude button on the card after approving");
      } else check(7, w, "approve persists", false, "no role card with Approve and Exclude");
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

    // ---- 9b. Every other route a member can open.
    for (const r of ["/jobs", "/answers", "/practice", "/advanced", "/privacy"]) {
      await guard(9, w, async () => {
        await visit(page, r, 7000);
        await shot(page, `09-${r.slice(1)}-${w}`);
        const t = await body(page);
        check(9, w, `${r} renders with no errors`, t.length > 50 && page.errs.length === 0 && !/Something went wrong|Not Found/i.test(t), `${page.url().replace(PANEL, "")} ${page.errs.slice(0, 2).join(" | ")}`);
        await quality(page, r.slice(1), w);
      });
    }

    // ---- 13. One number everywhere: Home badge = Needs your attention = Resolve all waiting = Questions total.
    await guard(13, w, async () => {
      await visit(page, "/dashboard", 9000);
      const navHome = page.locator('nav[aria-label="Main navigation"] a[href$="/dashboard"]').filter({ visible: true }).first();
      const badge = Number(((await navHome.innerText().catch(() => "")).match(/\d+/) ?? [NaN])[0]);
      const needs = Number(((await page.locator("#home-needs").innerText().catch(() => "")).match(/\((\d+)\)/) ?? [0, NaN])[1]);
      const questionsHome = Number(((await body(page)).match(/(\d+) questions? to answer/) ?? [0, NaN])[1]);
      await visit(page, "/applications", 8000);
      const resolveText = (await body(page)).match(/(\d+) (?:questions?|jobs?|applications?|postings?) (?:are |is )?waiting[^\n]*/i)?.[0] ?? "";
      const resolve = Number((resolveText.match(/\d+/) ?? [NaN])[0]);
      await visit(page, "/review", 8000);
      const qText = (await body(page)).match(/(\d+) questions? need you[^\n]*/i)?.[0] ?? "";
      const questions = Number((qText.match(/\d+/) ?? [NaN])[0]);
      const vals = { homeBadge: badge, needsYourAttention: needs, homeQuestionsLine: questionsHome, resolveAllWaiting: resolve, questionsTotal: questions };
      const nums = Object.values(vals).filter((v) => Number.isFinite(v));
      const said = `${JSON.stringify(vals)}; Resolve all says "${resolveText.slice(0, 80)}"; Questions says "${qText.slice(0, 80)}"`;
      // Two units on the panel: what needs the member (questions counted once, plus each other item) and the questions themselves.
      check(13, w, "Home badge = Needs your attention", Number.isFinite(badge) && badge === needs, said);
      check(13, w, "Resolve all waiting = Questions total = Home's questions line", Number.isFinite(resolve) && resolve === questions && questions === questionsHome, said);
      // The approved rule (owner, Certification): two labelled units, not one number. Home's count holds every question plus
      // each other item needing the member, so it is never below the question count and every unit is labelled where shown.
      check(13, w, "Home's count covers every question (questions + other items, each labelled)", Number.isFinite(badge) && Number.isFinite(questions) && badge >= questions, said);
    });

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
      await visit(op, "/admin", 8000);
      await shot(op, `09-admin-owner-${w}`);
      check(9, w, "/admin renders for the owner with no errors", (await body(op)).length > 100 && op.errs.length === 0, op.errs.slice(0, 2).join(" | "));
      await quality(op, "admin (owner)", w, false);
      await op.context().close();
    });
  }
} catch (e) {
  check(0, "-", "the run finished", false, String(e?.message ?? e).slice(0, 300));
}
await S.stop();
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
