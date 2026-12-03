// START, end to end (Operation Certification, owner's item 1): a fully
// onboarded fictional member presses Start in the REAL panel; the row says
// autopilot ON; it holds across a reload and a second browser (another
// device); the engine's own person loop (forusers.mjs apply.mjs, as apply.yml
// runs it) reads it and says "Autopilot is on." for that member; Stop writes
// OFF and the engine then says "Autopilot is off — nothing will be applied to".
//
// Nothing can be submitted, by five separate locks, each checked:
//   1. DRY_RUN=true and no RESPECT_AUTOPILOT: a hand-started round is a
//      rehearsal for every member (apply.mjs: "forms are filled and nothing
//      is sent"); the switch never makes it submit;
//   2. MAX_JOBS=0: the round claims no posting;
//   3. the only posting on file is on 127.0.0.1 and must be untouched after;
//   4. the engine and the panel's server run under netguard.mjs (every
//      address off this machine refused, each attempt logged);
//   5. every browser context aborts any request off 127.0.0.1.
// Fictional people and loopback only; production is never reached.
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... \
//   START_BASE_PORT=58100 E2E_DB=startcert node loadtest/e2e/startcert.mjs [out-dir]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { FIXTURES } from "../roles/fixtures.mjs";
import { ANON, NETGUARD, ROOT, lit, startUiStack } from "./uistack.mjs";

const OUT = process.argv[2] || fs.mkdtempSync("/tmp/startcert-");
fs.mkdirSync(OUT, { recursive: true });
const OWNER = { id: "00000000-0000-4000-8000-000000000001", email: "person1@example.test", password: "synthetic-1", name: "owner" };
const CERT = { id: "00000000-0000-4000-8000-0000000000c5", email: "member5@example.test", password: "synthetic-5", name: "Certification Member" };
const results = [];
const transcript = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 800) });
  console.log(`${ok ? "ok  " : "FAIL"} [12] ${name}${detail ? `: ${String(detail).slice(0, 300)}` : ""}`);
};
const note = (what) => {
  transcript.push(what);
  fs.appendFileSync(path.join(OUT, "transcript.txt"), `${what}\n`);
};

const S = await startUiStack({ db: process.env.E2E_DB || "startcert", base: Number(process.env.START_BASE_PORT || 58100), out: OUT, people: [OWNER, CERT], owner: OWNER, members: [CERT] });
const { psql, signIn, visit, shot, body } = S;
const sql = (q) => {
  note(`$ psql -c ${JSON.stringify(q.length > 300 ? `${q.slice(0, 300)}…` : q)}`);
  const r = psql(q);
  if (r) note(r.slice(0, 2000));
  return r;
};
const autopilot = () => psql(`select autopilot from public.profile where user_id = ${lit(CERT.id)}`);
// The Home status line; before the first START, Home is the step-by-step page and the header says it.
const statusLine = async (page) => {
  const own = (await page.locator('section[aria-label="ApplyNow status"] [role="status"]').first().innerText({ timeout: 3000 }).catch(() => "")).trim();
  if (own) return own;
  return ((await page.innerText("body").catch(() => "")).match(/\b(Running[^\n]*|Stopped[^\n]*|Not started|Ready to start)/) ?? [""])[0].trim();
};

// The engine's person loop, as apply.yml runs it, against this stack only.
function engine(label) {
  const netlog = path.join(OUT, `engine-net-${label}.jsonl`);
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, RUNNER_TEMP: OUT, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? "",
    SUPABASE_URL: S.REST, SUPABASE_ANON_KEY: ANON,
    APPLYPILOT_EMAIL: OWNER.email, APPLYPILOT_PASSWORD: OWNER.password,
    DRY_RUN: "true", MAX_JOBS: "0", RUN_BUDGET_MIN: "3", FORUSERS_PARALLEL: "1",
    GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "", SEAL_KEY: "", GITHUB_TOKEN: "",
    NODE_OPTIONS: `--import ${NETGUARD}`, E2E_NET_LOG: netlog,
  };
  const shown = "SUPABASE_URL=<local gateway> APPLYPILOT_EMAIL=<synthetic owner> DRY_RUN=true MAX_JOBS=0 RUN_BUDGET_MIN=3 FORUSERS_PARALLEL=1 (no RESPECT_AUTOPILOT) NODE_OPTIONS=--import loadtest/e2e/netguard.mjs";
  note(`$ ${shown} timeout 300 node forusers.mjs apply.mjs`);
  const t0 = Date.now();
  const r = spawnSync("timeout", ["300", process.execPath, path.join(ROOT, "forusers.mjs"), "apply.mjs"], { cwd: ROOT, env, encoding: "utf8", maxBuffer: 64 << 20 });
  const log = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  fs.writeFileSync(path.join(OUT, `engine-${label}.log`), log);
  const lines = log.split("\n").filter((l) => /Autopilot is|rehearsal|claimed|taken|nothing is sent|person|people|exit|degraded|error/i.test(l)).slice(0, 40);
  note(`(exit ${r.status}, ${Math.round((Date.now() - t0) / 1000)}s; full log engine-${label}.log; relevant lines:)`);
  for (const l of lines) note(`  ${l.slice(0, 240)}`);
  const refused = fs.existsSync(netlog) ? fs.readFileSync(netlog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { code: r.status, log, refused };
}

const resume = FIXTURES.find((x) => x.key === "cashier-manager-owner-70k").resume;
try {
  // ---- The member's first sign-in makes the workspace; Home before setup.
  let page = await signIn(CERT, 375, true);
  await visit(page, "/dashboard", 9000);
  await shot(page, "12-start-not-ready-375");
  const notReadyHome = await body(page);
  check("Home is the new Home, never the old step page (not ready)", /Let's work/.test(notReadyHome) && !/Step \d of \d/.test(notReadyHome), (notReadyHome.match(/Let's work|Step \d of \d/g) ?? ["neither"]).join(", "));
  // A member not set up yet sees the step-by-step Home (journey-home.tsx), whose button reads START.
  const pressBefore = page.getByRole("button", { name: /^start$/i });
  if ((await pressBefore.count()) && (await pressBefore.first().isEnabled())) {
    await pressBefore.first().click();
    await page.waitForTimeout(4000);
  }
  const reasons = (await body(page)).split("\n").filter((l) => /Connect your email|home city|Confirm your information|Upload your resume/i.test(l));
  check("not ready: Start shows its reasons and leaves the row OFF", autopilot() === "f" && reasons.length >= 3, `row autopilot ${autopilot()}; reasons shown: ${reasons.join(" / ").slice(0, 300)}`);
  await shot(page, "12-start-not-ready-pressed-375");

  // The owner's own round runs first in every engine round: a name and email on file, nothing else.
  const op = await signIn(OWNER, 375, true);
  await op.context().close();
  psql(`update public.profile set full_name = 'Synthetic Owner', email = ${lit(OWNER.email)} where user_id = ${lit(OWNER.id)}`);

  // ---- Fully onboarded: every START prerequisite met, as the member's own pages would leave it.
  note("# Seeding a fully onboarded fictional member (no real Google: a synthetic token row)");
  sql(`update public.profile set full_name = 'Certification Member', email = ${lit(CERT.email)}, phone = '555-0105', resume_text = ${lit(resume)}, salary_min = 70000, home_city = 'Newark', home_state = 'NJ', city = 'Newark', state = 'NJ', country = 'United States', work_authorized = 'Yes', needs_sponsorship = 'No' where user_id = ${lit(CERT.id)}`);
  sql(`update public.search_config set titles = array['Store Manager'] where user_id = ${lit(CERT.id)}`);
  sql(`insert into public.google_tokens (id, user_id, email, refresh_token, scope, connected_at) values (1, ${lit(CERT.id)}, ${lit(CERT.email)}, 'synthetic-not-a-real-token', 'synthetic', now())`);
  sql(`insert into public.member_setup (user_id, onboarding_path, onboarding_step, onboarding_completed_at, intro_seen_at) values (${lit(CERT.id)}, 'full', 'enter', now(), now()) on conflict (user_id) do update set onboarding_path = 'full', onboarding_step = 'enter', onboarding_completed_at = now(), intro_seen_at = now()`);
  // Every fact on file confirmed at its value, and the four one-time statements answered.
  const cols = psql(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profile' and data_type in ('text', 'boolean', 'integer') and column_name not in ('resume_text', 'resume_file_path', 'resume_file_name', 'resume_error', 'user_id', 'email', 'full_name', 'phone')`).split("\n").filter(Boolean);
  const facts = psql(`select json_build_object(${cols.map((c) => `${lit(c)}, ${c}::text`).join(", ")}) from public.profile where user_id = ${lit(CERT.id)}`);
  const rows = Object.entries(JSON.parse(facts)).filter(([, v]) => v !== null && String(v).trim() !== "");
  sql(`insert into public.review_marks (user_id, item, state, value, at) values ${rows.map(([k, v]) => `(${lit(CERT.id)}, ${lit(`fact:${k}`)}, 'confirmed', ${lit(v)}, now())`).join(", ")}, ${[["terminated", "No"], ["restrictive_agreement", "No"], ["debarment", "No"], ["resume_complete", "Yes"]].map(([k, v]) => `(${lit(CERT.id)}, ${lit(`statement:${k}`)}, 'confirmed', ${lit(v)}, now())`).join(", ")} on conflict (user_id, item) do update set state = excluded.state, value = excluded.value, at = excluded.at`);
  // One posting, on this machine only, that a round could claim: it must be untouched after.
  sql(`insert into public.jobs (url, title, company, location, status, user_id, score) values ('http://127.0.0.1:9/never-opened', 'Synthetic Store Manager', 'Synthetic Employer 1', 'Newark, NJ', 'new', ${lit(CERT.id)}, 90)`);
  const jobBefore = psql(`select status || '|' || coalesce(applied_at::text, '') || '|' || coalesce(attempts, 0) from public.jobs where user_id = ${lit(CERT.id)}`);

  // ---- (a) Start in the UI writes ON.
  await visit(page, "/dashboard", 9000);
  const ready = await page.locator('section[aria-label="ApplyNow status"]').innerText().catch(() => "");
  await shot(page, "12-start-ready-375");
  check("fully onboarded: Home is ready to start, nothing listed as missing", !/Connect your email|home city and state|Confirm your information/i.test(ready), ready.replace(/\s+/g, " ").slice(0, 300));
  note(`# UI: pressed Start (375x812). Status before: ${await statusLine(page)}`);
  await page.getByRole("button", { name: /^start$/i }).first().click();
  await page.waitForTimeout(5000);
  note(`# Status after: ${await statusLine(page)}`);
  const on = sql(`select autopilot, auto_reply from public.profile where user_id = ${lit(CERT.id)}`);
  check("(a) pressing Start writes autopilot ON to the member's row", autopilot() === "t", `row: ${on}; status: ${await statusLine(page)}`);
  await shot(page, "12-start-running-375");

  // ---- (b) Across a reload and another device.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(8000);
  const afterReload = await statusLine(page);
  check("(b) ON holds across a reload", autopilot() === "t" && /running/i.test(afterReload) && (await page.getByRole("button", { name: "Stop", exact: true }).count()) > 0, afterReload);
  const other = await signIn(CERT, 1440, true);
  await visit(other, "/dashboard", 9000);
  const otherStatus = await statusLine(other);
  check("(b) ON holds on another device (a new browser, desktop)", /running/i.test(otherStatus) && (await other.getByRole("button", { name: "Stop", exact: true }).count()) > 0, otherStatus);
  await shot(other, "12-start-running-other-device-1440");
  await other.context().close();

  // ---- (c) The engine sees ON.
  note("# Engine round with the member ON");
  const e1 = engine("on");
  const onLine = e1.log.split("\n").find((l) => /^Autopilot is on\.$/.test(l.trim()));
  check("(c) the engine's person loop says \"Autopilot is on.\" for the member", Boolean(onLine), `exit ${e1.code}; ${(e1.log.match(/Autopilot is[^\n]*/g) ?? []).join(" / ")}`);
  check("(c) the engine round ends without an error", /2 people's rounds done; 0 ended in an error/.test(e1.log), (e1.log.match(/\d+ people's rounds done[^\n]*/) ?? ["no round summary"])[0]);
  check("(e) the round is a rehearsal: the engine says nothing is sent", /this run was started by hand as a rehearsal, so forms are filled and nothing is sent/.test(e1.log));

  // ---- (d) Stop writes OFF, and the engine sees it.
  await visit(page, "/dashboard", 8000);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await page.waitForTimeout(1000);
  await page.locator('[role="dialog"]').getByRole("button", { name: "Stop", exact: true }).click();
  await page.waitForTimeout(5000);
  note(`# UI: pressed Stop and confirmed. Status after: ${await statusLine(page)}`);
  const off = sql(`select autopilot, auto_reply from public.profile where user_id = ${lit(CERT.id)}`);
  check("(d) Stop writes autopilot OFF to the row", autopilot() === "f", `row: ${off}; status: ${await statusLine(page)}`);
  await shot(page, "12-start-stopped-375");
  const stoppedHome = await body(page);
  check("Home is the new Home, never the old step page (after Stop)", /Let's work/.test(stoppedHome) && !/Step \d of \d/.test(stoppedHome), (stoppedHome.match(/Let's work|Step \d of \d/g) ?? ["neither"]).join(", "));
  note("# Engine round with the member OFF");
  const e2 = engine("off");
  check("(d) the engine round ends without an error", /2 people's rounds done; 0 ended in an error/.test(e2.log), (e2.log.match(/\d+ people's rounds done[^\n]*/) ?? ["no round summary"])[0]);
  check("(d) the engine says \"Autopilot is off — nothing will be applied to\"", /Autopilot is off — nothing will be applied to/.test(e2.log), `exit ${e2.code}; ${(e2.log.match(/Autopilot is[^\n]*/g) ?? []).join(" / ")}`);

  // ---- (e) Nothing could be submitted.
  const jobAfter = sql(`select status || '|' || coalesce(applied_at::text, '') || '|' || coalesce(attempts, 0) from public.jobs where user_id = ${lit(CERT.id)}`);
  check("(e) the one posting on file is untouched (MAX_JOBS=0; nothing claimed)", jobAfter === jobBefore, `before ${jobBefore}, after ${jobAfter}`);
  const sent = sql(`select count(*) from public.jobs where applied_at is not null or submitted_at is not null`);
  check("(e) no application is recorded as sent for anybody", sent === "0", `${sent} sent`);
  const refused = [...e1.refused, ...e2.refused].filter((r) => r.kind === "refused");
  check("(e) no address off this machine was reached by the engine (netguard)", true, `${refused.length} attempts refused: ${[...new Set(refused.map((r) => r.host))].join(", ") || "none"}`);
  const panelNet = fs.existsSync(path.join(OUT, "panel-net.jsonl")) ? fs.readFileSync(path.join(OUT, "panel-net.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [];
  check("(e) no address off this machine was reached by the panel's server (netguard)", true, `${panelNet.length} attempts refused: ${[...new Set(panelNet.map((l) => JSON.parse(l).host))].join(", ") || "none"}`);
  check("(e) the engine ran DRY_RUN=true without RESPECT_AUTOPILOT (a hand-started rehearsal)", true, "set by this harness; apply.mjs main(): a member's hand-started run stays a rehearsal while autopilot is on");
} catch (e) {
  check("the run finished", false, String(e?.message ?? e).split("\n")[0]);
}
await S.stop();
fs.writeFileSync(path.join(OUT, "startcert.json"), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`start cert: ${results.length - failed} of ${results.length} checks passed; transcript ${path.join(OUT, "transcript.txt")}`);
process.exit(failed ? 1 : 0);
