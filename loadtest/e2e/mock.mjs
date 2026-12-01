// The mock-candidate journey, end to end, on an isolated stack: five
// fictional candidates (candidates.mjs) and the owner on a database with the
// production structure (cmp_tpl2 + supabase/migrations >= 20261129110000),
// the real database API (PostgREST) behind the stand-in sign-in
// (gateway.mjs), controlled employers (portal.mjs), the local mail stand-in
// (gmailstub.mjs) and the real engine (forusers.mjs apply.mjs). Every step
// is timed; the employers' OWN record is the measure of a submission.
//
//   PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... \
//   E2E_DB=mock_e2e E2E_GATEWAY_PORT=56811 E2E_PGRST_PORT=56812 E2E_PORTAL_PORT=56813 \
//   GMAIL_STUB_PORT=56814 node loadtest/e2e/mock.mjs [out.json]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { CANDIDATES, candidateSql, emailOf, portalTitles, postingOf, uidOf } from "./candidates.mjs";
import { correspondence, makeStub } from "./gmailstub.mjs";

const PER = 4; // k0, k1 ordinary; k2 broken (no way to submit); k3 behind a human check
const S = await import("./stack.mjs");
const { ROOT, HERE, TMP, DB, PORTAL, REST, SECRET, psql, psqlFile, sh, services, round, portalGet } = S;
const STUB_PORT = Number(process.env.GMAIL_STUB_PORT || 56814);
const OUT = process.argv[2] || path.join(TMP, "mock-result.json");
const steps = [];
const step = async (who, name, fn) => {
  const t0 = Date.now();
  let result;
  let ok = true;
  try { result = await fn(); } catch (e) { ok = false; result = String(e?.message ?? e).slice(0, 300); }
  steps.push({ who, name, ok, seconds: Math.round((Date.now() - t0) / 100) / 10, result });
  console.log(`${ok ? "ok  " : "FAIL"} ${who.padEnd(12)} ${name} (${steps.at(-1).seconds}s)${ok ? "" : `: ${result}`}`);
  return result;
};

// 1. The database: the production structure, then the people.
await step("all", "database with the production structure (cmp_tpl2 + migrations)", () => {
  sh("psql", ["-U", "postgres", "-d", "postgres", "-q", "-c", `drop database if exists ${DB} with (force)`, "-c", `create database ${DB} template cmp_tpl2`]);
  const files = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f.slice(0, 14) >= "20261129110000").sort();
  for (const f of files) psqlFile(path.join(ROOT, "supabase/migrations", f));
  return `${files.length} migrations applied`;
});
await step("all", "sign-up and owner approval (members rows approved, as /admin's approve does)", () => {
  fs.writeFileSync(`${TMP}/seed.sql`, sh("node", [path.join(HERE, "seed.mjs"), "6", String(PER), `${TMP}/users.json`], { env: { ...process.env, PORTAL_URL: PORTAL } }));
  psqlFile(`${TMP}/seed.sql`);
  fs.writeFileSync(`${TMP}/cand.sql`, candidateSql(PER));
  psqlFile(`${TMP}/cand.sql`);
  return psql("select count(*) from public.members where status = 'approved'") + " approved";
});
await step("all", "services up (PostgREST, gateway, portal)", () => services(DB, { PORTAL_TITLES: JSON.stringify(portalTitles(PER)) }));
const stub = makeStub();
await new Promise((r) => stub.server.listen(STUB_PORT, "127.0.0.1", r));

// 2. Per candidate: what the panel's own steps write, checked as that person.
for (const [i, c] of CANDIDATES.entries()) {
  const who = c.key;
  const uid = uidOf(i);
  const signIn = await step(who, "sign in (gateway password grant)", async () => {
    const r = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: emailOf(i), password: `synthetic-${i + 2}` }) });
    if (!r.ok) throw new Error(`sign-in ${r.status}`);
    return (await r.json()).access_token;
  });
  const as = { apikey: "e2e", Authorization: `Bearer ${signIn}`, "content-type": "application/json" };
  await step(who, "resume on file (resume_text, as the upload writes it)", async () => {
    const r = await fetch(`${REST}/rest/v1/profile?select=resume_text,full_name`, { headers: as });
    const [p] = await r.json();
    if (!p?.resume_text?.includes(c.last)) throw new Error("resume not on the profile");
    return `${p.resume_text.split(/\s+/).length} words`;
  });
  await step(who, "simulated email connection (token row as the OAuth callback writes it; SIMULATED: Google consent cannot run offline)", async () => {
    // The callback exchanges the code at the token endpoint, reads userinfo and stores the refresh token: the same calls, at the stand-in.
    const t = await (await fetch(`http://127.0.0.1:${STUB_PORT}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `grant_type=authorization_code&code=code-${emailOf(i)}` })).json();
    const u = await (await fetch(`http://127.0.0.1:${STUB_PORT}/userinfo`, { headers: { Authorization: `Bearer ${t.access_token}` } })).json();
    psql(`insert into public.google_tokens (id, user_id, email, refresh_token, access_token, expires_at, scope, connected_at) values (1, '${uid}', '${u.email}', '${t.refresh_token}', '${t.access_token}', now() - interval '1 minute', '${t.scope}', now()) on conflict do nothing`);
    return `connected as ${u.email === emailOf(i) ? "own test address" : "WRONG"}; access token stored already expired (refresh path exercised)`;
  });
  await step(who, "preferences and essential confirmations present", async () => {
    const [s] = await (await fetch(`${REST}/rest/v1/search_config?select=titles,radius_miles,daily_cap`, { headers: as })).json();
    const [p] = await (await fetch(`${REST}/rest/v1/profile?select=work_authorized,needs_sponsorship,over_18,autopilot`, { headers: as })).json();
    return { titles: s?.titles, radius: s?.radius_miles, cap: s?.daily_cap, authorized: p?.work_authorized, sponsorship: p?.needs_sponsorship, over18: p?.over_18, start: p?.autopilot };
  });
}

// 3. The isolation hold, in a real browser, before any round.
await step("all", "isolation: real-browser fence check (fencecheck.mjs)", () => {
  const r = spawnSync(process.execPath, [path.join(HERE, "fencecheck.mjs")], { encoding: "utf8", env: { ...process.env, PORTAL_URL: PORTAL } });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout).slice(-400));
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
});

// 3b. Release D (formintel termsAuthorized): an application's privacy-notice box is ticked only on the person's
// standing authorization. The setup steps do not ask it, so each candidate gives it once here, with their own
// session, as the panel's standing-answers page saves it (MANUAL: an intervention the onboarding should ask).
// MOCK_NO_STANDING=1 leaves it out, to measure what a new person meets without it.
if (process.env.MOCK_NO_STANDING !== "1") {
  for (const [i, c] of CANDIDATES.entries()) {
    await step(c.key, "standing authorization: the employer's candidate privacy notice (MANUAL: the setup steps never ask it)", async () => {
      const t = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: emailOf(i), password: `synthetic-${i + 2}` }) });
      const token = (await t.json()).access_token;
      const h = { apikey: "e2e", Authorization: `Bearer ${token}`, "content-type": "application/json" };
      const [p] = await (await fetch(`${REST}/rest/v1/profile?select=standing_answers`, { headers: h })).json();
      const standing = { ...(p?.standing_answers ?? {}), privacy_notice: { value: "Yes", at: new Date().toISOString() } };
      const r = await fetch(`${REST}/rest/v1/profile?user_id=eq.${uidOf(i)}`, { method: "PATCH", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ standing_answers: standing }) });
      if (!r.ok) throw new Error(`standing answer refused: ${r.status}`);
      return "privacy_notice: Yes";
    });
  }
}

// 4. START was on (seed); one round of the real engine for everyone.
const roundOut = await step("all", "START + one engine round (forusers.mjs apply.mjs), no AI key", async () => {
  const r = await round({ E2E_KEEP_LOGS: "1" });
  fs.writeFileSync(path.join(TMP, "round.log"), r.log);
  const fence = (r.log.match(/Test account held to the test sites: .*/g) ?? []);
  return { code: r.code, seconds: Math.round(r.ms / 1000), fenceLines: fence.length, fenceSample: fence[0] ?? null };
});

// 5. The employers' own record, per candidate.
const subs = await portalGet("/_stats");
const refused = await portalGet("/_refused");
const opened = await portalGet("/_opened");
const perCandidate = {};
for (const [i, c] of CANDIDATES.entries()) {
  const uid = uidOf(i);
  const rows = psql(`select url || '|' || status || '|' || coalesce(help_reason,'') || '|' || company || '|' || title from public.jobs where user_id = '${uid}' order by url`).split("\n").filter(Boolean).map((l) => { const [url, status, help, company, title] = l.split("|"); return { url, status, help, company, title, posting: url.match(/apply\/(\d+)/)[1] }; });
  const mine = rows.map((r) => r.posting);
  const got = subs.filter((s) => mine.includes(s.posting));
  const kind = (r) => (/captcha/.test(r.url) ? "human check" : /broken/.test(r.url) ? "no way to submit" : "ordinary");
  const detail = rows.map((r) => {
    const recs = got.filter((s) => s.posting === r.posting);
    const own = recs.every((s) => s.email === emailOf(i) && s.first === c.first && s.last === c.last && s.phone?.replace(/\D/g, "").endsWith(c.phone.replace(/\D/g, "").slice(-7)) && s.resume);
    return { posting: `employer-${r.posting}`, kind: kind(r), dbStatus: r.status, help: r.help || null, employerRecords: recs.length, ownDetails: recs.length ? own : null, resumeFile: recs[0]?.resumeName ?? null, authorized: recs[0]?.authorized ?? null };
  });
  const ordinary = detail.filter((d) => d.kind === "ordinary");
  perCandidate[c.key] = {
    discovered: rows.length,
    qualified: rows.length,
    attempted: new Set(opened.filter((o) => mine.includes(o.posting)).map((o) => o.posting)).size,
    submitted: detail.filter((d) => d.employerRecords === 1 && d.ownDetails).length,
    duplicates: detail.filter((d) => d.employerRecords > 1).length,
    wrongPerson: subs.filter((s) => mine.includes(s.posting) && s.email !== emailOf(i)).length,
    blocked: detail.filter((d) => d.kind !== "ordinary").length,
    blockedSent: detail.filter((d) => d.kind !== "ordinary" && d.employerRecords > 0).length,
    recordedButNotReceived: detail.filter((d) => d.dbStatus === "applied" && d.employerRecords === 0).length,
    receivedButNotRecorded: detail.filter((d) => d.dbStatus !== "applied" && d.employerRecords > 0).length,
    ordinary: ordinary.length,
    successRate: ordinary.length ? `${detail.filter((d) => d.kind === "ordinary" && d.employerRecords === 1 && d.ownDetails).length}/${ordinary.length}` : "0/0",
    humanCheckRefusedByEmployer: refused.filter((n) => mine.includes(n)).length,
    detail,
    applied: rows.filter((r) => r.status === "applied" && got.some((s) => s.posting === r.posting)).map((r) => ({ company: r.company, title: r.title, posting: r.posting })),
  };
  steps.push({ who: c.key, name: "submissions verified against the employer's own record", ok: perCandidate[c.key].submitted === ordinary.length && !perCandidate[c.key].duplicates && !perCandidate[c.key].wrongPerson && !perCandidate[c.key].blockedSent, seconds: 0, result: { submitted: perCandidate[c.key].submitted, of: ordinary.length } });
}

// 6. Employer correspondence, generated from each candidate's actual record, delivered to the stand-in.
const plans = [
  (a) => [["interview", a[0]], ["rejection", a[1]], ["code", a[0]]],
  (a) => [["assessment", a[0]], ["rejection", a[1]]],
  (a) => [["rejection", a[0]], ["inquiry", a[1]]],
  (a) => [["interview", a[1]], ["rejection", a[0]]],
  (a) => [["offer", a[0]], ["interview", a[1]]],
];
for (const [i, c] of CANDIDATES.entries()) {
  await step(c.key, "employer correspondence generated from the employer record and delivered (stand-in)", async () => {
    const a = perCandidate[c.key].applied;
    const mails = correspondence({ email: emailOf(i), first: c.first }, a, plans[i](a), { assessUrl: `${PORTAL}/assess/${i + 1}` });
    for (const m of mails) stub.add(m.to, { ...m, at: Date.now() - (m.hoursAgo ?? 0) * 3_600_000 });
    return `${mails.length} messages (${a.length} receipts)`;
  });
}

// 7. The production mail code, unchanged, against the stand-in (vitest: TypeScript and the app's paths).
// Not spawnSync: the stand-in answers from this process, so its event loop must keep running.
const spawnAsync = (cmd, args, opts) => new Promise((resolve) => {
  const p = spawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  p.on("close", (status) => resolve({ status, stdout: out }));
});
await step("all", "mail pipeline: fetch, file, match receipts, replies, refusals, removal (mock-mail.e2e.test.ts)", async () => {
  const r = await spawnAsync("npx", ["vitest", "run", "src/lib/mock-mail.e2e.test.ts", "--reporter=json", `--outputFile=${TMP}/mail.json`], {
    cwd: ROOT,
    env: { ...process.env, E2E_MOCK: "1", E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_DB: DB, APN_TEST_STACK: "1", GMAIL_STANDIN_URL: `http://127.0.0.1:${STUB_PORT}/gmail/v1/users/me`, GOOGLE_TOKEN_STANDIN_URL: `http://127.0.0.1:${STUB_PORT}/token`, GOOGLE_USERINFO_STANDIN_URL: `http://127.0.0.1:${STUB_PORT}/userinfo`, SEAL_KEY: "", MOCK_STEPS: `${TMP}/mail-steps.json` },
  });
  const j = JSON.parse(fs.readFileSync(`${TMP}/mail.json`, "utf8"));
  const tests = j.testResults.flatMap((f) => f.assertionResults.map((a) => ({ name: a.title, ok: a.status === "passed", seconds: Math.round((a.duration ?? 0) / 100) / 10, why: a.failureMessages?.[0]?.split("\n")[0]?.slice(0, 200) })));
  if (r.status !== 0) throw new Error(JSON.stringify(tests.filter((t) => !t.ok)));
  return tests;
});

// 8. The assessment lane (assessrun.mjs, rehearse) for the candidate whose invitation carries written permission,
//    plus one invitation whose link is off the fixtures: the test-account hold must refuse that one.
await step("north-nj", "assessment lane (assessrun.mjs rehearse) on the fixture; off-fixture link refused", async () => {
  psql(`insert into public.assessments (user_id, message_id, provider, link) values ('${uidOf(1)}', 'mock-off-fixture', 'Fixture', 'https://assessments.example.com/t/1') on conflict do nothing`);
  const rows = psql(`select count(*) from public.assessments where user_id = '${uidOf(1)}'`);
  const r = await spawnAsync(process.execPath, [path.join(ROOT, "assessrun.mjs")], {
    cwd: ROOT,
    env: { ...process.env, SUPABASE_URL: REST, SUPABASE_ANON_KEY: "e2e", APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1", AP_ACT_AS: uidOf(1), AP_TEST_ACCOUNT: "1", ASSESS_LANE: "rehearse", ASSESS_LIMIT: "3", GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "" },
  });
  return { rows: Number(rows), exit: r.status, lines: r.stdout.split("\n").filter((l) => /assessment|refused|lane|opened|handoff|reason/i.test(l)).slice(0, 12) };
});

// 9. STOP (fc-sec, Workstream 26): each candidate presses STOP (autopilot off, written with their own
// session as the panel's setAutopilotRunning does); a fresh queued posting of theirs at a controlled
// employer is then left alone by a whole engine round: no form opened, nothing received by the employer.
const stopped = await step("all", "STOP by each candidate, then one more engine round: nothing of theirs opened or sent", async () => {
  // The mail pipeline's own removal step takes one candidate away first: STOP is for those still here.
  const here = CANDIDATES.map((c, i) => i).filter((i) => psql(`select count(*) from auth.users where id = '${uidOf(i)}'`) === "1");
  const extra = here.map((i) => (i + 1) * 1000 + 50);
  for (const [j, i] of here.entries()) {
    const c = CANDIDATES[i];
    const n = extra[j];
    psql(`insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, posted_at, found_at)
      values ('${uidOf(i)}', '${PORTAL}/apply/${n}', '${PORTAL}/apply/${n}', 'Store Associate', 'Synthetic Employer ${n}', 'Remote', true,
      'Synthetic Employer is hiring a Store Associate. Serve customers, keep the floor stocked. Retail experience preferred.', 'synthetic', 'none', 9, 'queued', now() - interval '1 day', now())`);
    const t = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: emailOf(i), password: `synthetic-${i + 2}` }) });
    const token = (await t.json()).access_token;
    const r = await fetch(`${REST}/rest/v1/profile?user_id=eq.${uidOf(i)}`, { method: "PATCH", headers: { apikey: "e2e", Authorization: `Bearer ${token}`, "content-type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify({ autopilot: false }) });
    if (!r.ok) throw new Error(`STOP refused for ${c.key}: ${r.status}`);
  }
  const before = (await portalGet("/_stats")).length;
  const r = await round({ E2E_KEEP_LOGS: "1" });
  const subsAfter = await portalGet("/_stats");
  const openedAfter = await portalGet("/_opened");
  const sent = subsAfter.filter((x) => extra.includes(Number(x.posting))).length;
  const openedN = openedAfter.filter((x) => extra.includes(Number(x.posting))).length;
  const states = psql(`select string_agg(status, ',' order by url) from public.jobs where url in (${extra.map((n) => `'${PORTAL}/apply/${n}'`).join(",")})`);
  const off = psql(`select count(*) from public.profile where autopilot and user_id in (${here.map((i) => `'${uidOf(i)}'`).join(",")})`);
  if (sent || openedN || off !== "0" || !/^(queued,?)+$/.test(states)) throw new Error(JSON.stringify({ sent, opened: openedN, stillOn: off, states }));
  return { code: r.code, stopped: here.length, newPostingsLeftQueued: extra.length, opened: openedN, received: sent, receivedBefore: before, receivedAfter: subsAfter.length };
});

const result = {
  at: new Date().toISOString(),
  steps,
  perCandidate,
  stub: { sent: stub.sent.map((s) => ({ from: s.from, to: s.to, subject: s.subject })), calls: stub.calls, boxes: Object.fromEntries([...stub.boxes].map(([k, v]) => [k, v.messages.length])) },
  portal: { received: subs.length, refused: refused.length, opened: opened.length, assessed: await portalGet("/_assess").catch(() => null) },
  mailSteps: (() => { try { return JSON.parse(fs.readFileSync(`${TMP}/mail-steps.json`, "utf8")); } catch { return null; } })(),
  round: roundOut,
  stop: stopped,
};
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(`result: ${OUT}`);
// MOCK_KEEP_UP=1: the stack stays up for the panel to be driven against it (stopped with the process).
if (process.env.MOCK_KEEP_UP === "1") { console.log("stack kept up"); await new Promise(() => {}); }
stub.server.close();
await S.stopAll();
process.exit(steps.every((s) => s.ok) ? 0 : 1);
