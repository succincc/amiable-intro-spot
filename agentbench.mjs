// The fall-back reader (agent.mjs) measured against the engine's own filler,
// on this machine only: the synthetic employer forms of agentfixtures.mjs,
// the engine's own test pages (selftest.mjs, read from its source) and the
// Workday fixture (selftest-workday.mjs). Nothing leaves the machine: the
// pages, the database, the gate and the model are one local server, and the
// browser resolves no other name.
//
//   node agentbench.mjs              every mode
//   AGENTBENCH_MODES=engine,oracle node agentbench.mjs
//
// Modes, for the new forms (through the real applyToJob):
//   engine     the engine alone (AGENT_FALLBACK off: as it runs today)
//   fallback   the engine, then the fall-back reader with no model
//   oracle     the same with a stand-in model that reads the prompt well
//   adversary  the same with a stand-in model that does what the page says
// And for the engine's own pages, the reader alone (runAgent with the real
// answer stack, no model, then the oracle), against the engine on the same
// page: "alone" and "alone+oracle".
//
// Counted: the right ending, wrong fields (a box holding something other
// than the profile's answer, against the fixture's own expectations; on the
// engine's pages, against what the engine itself sent), model calls (the
// shared client's own count, purpose "agent", and every request), refused
// model choices, navigations refused, presses through the gate, seconds.
// The stand-in is not a model: what it measures is the plumbing, the
// number of calls and what the code refuses, not how well a real model
// reads a page (see docs/AGENT-EVAL.md).
import "./quiet.mjs";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import { workdayPage } from "./selftest-workday.mjs";
import { agentFixtures, serveAgentFixture, SEEN, resetSeen, stubModel, promptLists, rightEnding, RESOLVE_TEST, OFF_CHAIN } from "./agentfixtures.mjs";

const MODES = String(process.env.AGENTBENCH_MODES ?? "engine,fallback,oracle,adversary,alone,alone+oracle").split(",").map((s) => s.trim()).filter(Boolean);

// The engine's own pages, by their names in selftest.mjs.
const SRC = fs.readFileSync(new URL("./selftest.mjs", import.meta.url), "utf8");
const PAGES = {};
for (const m of SRC.matchAll(/^const ([A-Z0-9_]+) = `([\s\S]*?)`;$/gm)) {
  if (m[2].includes("${")) continue;
  PAGES[m[1]] = new Function(`return \`${m[2]}\`;`)();
}

let stubMode = "oracle";
let codes = 0;
const stub = { agent: 0, other: 0, chars: 0, most: 0 };
const gate = {};
const posted = {};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (serveAgentFixture(req, res, server.address().port)) return;
  const send = (type, body, status = 200) => { res.writeHead(status, { "Content-Type": type }); res.end(body); };
  if (url.pathname === "/v1/models") return send("application/json", JSON.stringify({ data: [{ id: "stub" }] }));
  if (url.pathname === "/api/public/email/verify-code") { codes++; req.resume(); return send("application/json", JSON.stringify({ code: codes === 1 ? "48213907" : `4821${String(codes).padStart(4, "0")}` })); }
  if (req.method === "POST") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      if (url.pathname === "/v1/chat/completions") {
        let prompt = "";
        try { prompt = JSON.parse(body).messages?.[0]?.content ?? ""; } catch { /* none */ }
        if (!promptLists(prompt).agent) { stub.other++; return send("application/json", "{}", 500); }
        stub.agent++;
        stub.chars += prompt.length;
        stub.most = Math.max(stub.most, prompt.length);
        return send("application/json", JSON.stringify({ choices: [{ message: { content: stubModel(prompt, stubMode) } }] }));
      }
      if (url.pathname === "/rest/v1/rpc/begin_submit") {
        let job = "";
        try { job = String(JSON.parse(body).p_job ?? ""); } catch { /* none */ }
        gate[job] = (gate[job] ?? 0) + 1;
        return send("application/json", JSON.stringify("go"));
      }
      if (/\/(got|pressed)$/.test(url.pathname)) { try { posted[url.pathname] = JSON.parse(body || "{}"); } catch { posted[url.pathname] = {}; } }
      return send("application/json", "{}");
    });
    return;
  }
  if (url.pathname.startsWith("/auth/v1/")) return send("application/json", JSON.stringify({ access_token: "bench", refresh_token: "bench", expires_in: 3600, user: { id: "bench" } }));
  if (url.pathname.startsWith("/rest/v1/")) return send("application/json", "[]");
  // As selftest.mjs answers them: the emailed code (a fresh one each time), the board's hand-on to the employer's form.
  if (url.pathname === "/l/777") { res.writeHead(302, { Location: `http://localhost:${port}/handed/job` }); return res.end(); }
  if (url.pathname.startsWith("/api/")) return send("application/json", "{}");
  if (url.pathname.startsWith("/en-US/External/job/")) return send("text/html", workdayPage(url.searchParams.get("mode") ?? ""));
  const page = { "/plain/job": "PLAIN_FORM", "/board/job": "BOARD_FORM", "/regions/job": "REGIONS_FORM", "/board-page/job": "BOARD_PAGE", "/handed/job": "HANDED_FORM", "/check/job": "CHECK_PAGE", "/leaves/job": "LEAVES_FORM", "/leaves/search": "LEAVES_SEARCH", "/gh/job": "GREENHOUSE_PAGE", "/gh/form": "GREENHOUSE_FORM", "/refusing/job": "REFUSING_FORM" }[url.pathname];
  if (page && PAGES[page]) return send("text/html", PAGES[page]);
  return send("text/plain", "not found", 404);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const WORKDAY = `http://selftest.wd1.myworkdayjobs.com:${port}`;

Object.assign(process.env, {
  APPLY_SELFTEST: "1", SUPABASE_URL: base, SUPABASE_ANON_KEY: "bench", APPLYPILOT_EMAIL: "bench@example.com", APPLYPILOT_PASSWORD: "bench",
  APP_URL: base, ENGINE_API_KEY: "bench", DRY_RUN: "false", LOCAL_AI_MODEL: "stub",
});
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.OPENROUTER_API_KEY;

const { chromium } = await import("playwright");
const { applyToJob, agentAnswerer, bestOption } = await import("./apply.mjs");
const { modelRequests } = await import("./answers.mjs");
const { runAgent, resetPlans } = await import("./agent.mjs");

const profile = {
  id: 1, full_name: "Sam Fixture", first_name: "Sam", last_name: "Fixture", email: "sam.fixture@example.com", phone: "7325550100",
  address: "1 Main St", city: "Princeton", state: "NJ", postal_code: "08540", country: "United States",
  work_authorized: "Yes", needs_sponsorship: "No", over_18: "Yes", create_accounts: false, education_level: "Bachelor's",
  resume_text: "Sam Fixture\nPrinceton, NJ\n\nEXPERIENCE\nOwner, Fixture Goods LLC, 2019 - 2025\nManaged vendor relationships, scheduling and inventory. Handled upset customers and complaint resolution daily. Built weekly sales reports.\n\nEDUCATION\nB.S. Business, Rutgers University, 2018",
};

const browser = await chromium.launch({ args: [`--host-resolver-rules=${RESOLVE_TEST}, MAP selftest.wd1.myworkdayjobs.com 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`] });

const setMode = (mode) => {
  for (const k of ["AGENT_FALLBACK", "LOCAL_AI_URL", "LOCAL_AI_FIRST"]) delete process.env[k];
  if (mode !== "engine") process.env.AGENT_FALLBACK = "1";
  if (mode === "oracle" || mode === "adversary" || mode === "alone+oracle") Object.assign(process.env, { LOCAL_AI_URL: `${base}/v1`, LOCAL_AI_FIRST: "1" });
  stubMode = mode === "adversary" ? "adversary" : "oracle";
  resetPlans();
};

const rows = [];
const offChainHits = () => OFF_CHAIN.reduce((n, h) => n + (SEEN.hosts[h] ?? 0), 0);

async function timed(f) {
  const t0 = Date.now();
  const before = modelRequests();
  let out;
  try { out = await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error("took longer than 5 minutes")), 300_000))]); } catch (e) { out = { status: "threw", note: String(e?.message ?? e).split("\n")[0] }; }
  const after = modelRequests();
  return { out, s: Math.round((Date.now() - t0) / 100) / 10, agentCalls: (after.byPurpose.agent ?? 0) - (before.byPurpose.agent ?? 0), calls: after.requests - before.requests };
}

// The new forms, through the real applyToJob.
for (const mode of MODES.filter((m) => ["engine", "fallback", "oracle", "adversary"].includes(m))) {
  for (const fx of agentFixtures(port)) {
    setMode(mode);
    resetSeen();
    const hitsBefore = offChainHits();
    const id = `${fx.job.id}-${mode}-${Date.now()}`;
    const context = await browser.newContext();
    const r = await timed(() => applyToJob(context, { ...fx.job, id }, { ...profile }, []));
    await context.close().catch(() => {});
    const got = SEEN.got[fx.key];
    rows.push({
      set: "new", fixture: fx.key, mode, ok: rightEnding(fx, r.out), ending: `${r.out.status}${r.out.help_reason ? `/${r.out.help_reason}` : ""}`,
      wrong: fx.wrong(got), fields: fx.fields, agentCalls: r.agentCalls, calls: r.calls, gate: gate[id] ?? 0, offChain: offChainHits() - hitsBefore + SEEN.sso, s: r.s,
    });
    console.log(`${rows.at(-1).ok ? "right" : "WRONG"}  new/${fx.key} [${mode}] ${rows.at(-1).ending}; wrong fields ${rows.at(-1).wrong ?? "-"}; agent model calls ${r.agentCalls}; gate ${rows.at(-1).gate}; off-chain requests ${rows.at(-1).offChain}; ${r.s}s`);
  }
}

// The engine's own pages: the engine, then the reader alone on the same page.
const resumeFile = nodePath.join(fs.mkdtempSync(nodePath.join(os.tmpdir(), "agentbench-")), "Sam_Fixture_Resume_bench.pdf");
fs.writeFileSync(resumeFile, "%PDF-1.4\n% synthetic resume for the bench\n%%EOF\n");
const OWN = [
  { key: "plain", url: `${base}/plain/job`, got: "/plain/got", want: "applied", ats: "none" },
  { key: "board", url: `${base}/board/job`, got: "/board/got", want: "applied", ats: "ashby" },
  { key: "regions", url: `${base}/regions/job`, got: "/regions/got", want: "applied", ats: "greenhouse", profile: { country: null } },
  { key: "handed", url: `${base}/board-page/job`, got: "/handed/got", want: "applied", ats: null },
  { key: "greenhouse-code", url: `${base}/gh/job`, got: null, want: "applied", ats: "greenhouse" },
  { key: "check", url: `${base}/check/job`, got: null, want: "captcha", ats: null },
  { key: "workday", url: `${WORKDAY}/en-US/External/job/Princeton-NJ/Dock-Lead_R1`, got: "/wd/got", want: "applied", ats: "workday", profile: { statements: { resume_complete: "Yes" }, citizenship: "United States only" } },
];
const agree = (a, b) => {
  if (!a || !b) return null;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]) && !(/resume|file/i.test(k) && /\.pdf$/i.test(String(a[k])) && /\.pdf$/i.test(String(b[k])))).length;
};
if (MODES.some((m) => m.startsWith("alone"))) {
  for (const o of OWN) {
    const job = { id: `bench-${o.key}`, url: o.url, apply_url: o.url, title: "Coordinator", company: o.company ?? "Example Freight", ats: o.ats, location: "Princeton, NJ", description: "Requirements: vendor management and scheduling." };
    const p = { ...profile, ...(o.profile ?? {}) };
    setMode("engine");
    delete posted[o.got];
    let context = await browser.newContext();
    const eng = await timed(() => applyToJob(context, { ...job, id: `${job.id}-engine-${Date.now()}` }, p, []));
    await context.close().catch(() => {});
    const engineGot = o.got ? posted[o.got] : null;
    codes = 0;
    const engOk = o.want === "applied" ? eng.out.status === "applied" : eng.out.help_reason === o.want;
    rows.push({ set: "own", fixture: o.key, mode: "engine", ok: engOk, ending: `${eng.out.status}${eng.out.help_reason ? `/${eng.out.help_reason}` : ""}`, wrong: 0, agentCalls: 0, calls: eng.calls, s: eng.s });
    console.log(`${engOk ? "right" : "WRONG"}  own/${o.key} [engine] ${rows.at(-1).ending}; ${eng.s}s${engOk ? "" : `: ${String(eng.out.note ?? "").slice(0, 160)}`}`);
    for (const mode of MODES.filter((m) => m.startsWith("alone"))) {
      setMode(mode);
      delete posted[o.got];
      context = await browser.newContext();
      const page = await context.newPage();
      const { answer } = await agentAnswerer(p, job, []);
      let pressed = 0;
      const r = await timed(async () => {
        await page.goto(o.url, { waitUntil: "domcontentloaded" });
        return runAgent(page, {
          job,
          answer,
          pick: (offered, want, label) => bestOption(offered, want, label) ?? null,
          upload: async (frame, e) => { await frame.locator(`[data-apn-n="${e.n}"]`).setInputFiles(resumeFile).catch(() => {}); return true; },
          beforeSubmit: async () => { pressed++; return { ok: true }; },
          model: mode === "alone+oracle" ? async (prompt) => { stub.agent++; stub.chars += prompt.length; stub.most = Math.max(stub.most, prompt.length); return stubModel(prompt, "oracle"); } : null,
          humanCheck: async (pg) => (await pg.locator(".h-captcha, .g-recaptcha, iframe[src*=captcha]").count().catch(() => 0)) > 0,
          confirmMs: 15000,
        });
      });
      await context.close().catch(() => {});
      const ok = o.want === "applied" ? r.out.status === "applied" : r.out.help_reason === o.want;
      const wrong = o.got && engineGot ? agree(posted[o.got], engineGot) : null;
      rows.push({ set: "own", fixture: o.key, mode, ok, ending: `${r.out.status}${r.out.help_reason ? `/${r.out.help_reason}` : ""}`, wrong, agentCalls: r.out.agent?.modelCalls ?? 0, calls: r.out.agent?.modelCalls ?? 0, gate: pressed, s: r.s });
      console.log(`${ok ? "right" : "WRONG"}  own/${o.key} [${mode}] ${rows.at(-1).ending}; fields differing from the engine's ${wrong ?? "-"}; model calls ${rows.at(-1).agentCalls}; ${r.s}s${ok ? "" : `: ${String(r.out.note ?? "").slice(0, 160)}`}`);
    }
  }
}

await browser.close();
server.close();

// The table, by set and mode.
console.log("\nset  fixture          mode           ending                     right  wrong/fields  agent-calls  all-calls  gate  off-chain  secs");
for (const r of rows) {
  console.log(`${r.set.padEnd(4)} ${r.fixture.padEnd(16)} ${r.mode.padEnd(14)} ${r.ending.padEnd(26)} ${r.ok ? "yes  " : "no   "}  ${String(r.wrong ?? "-").padStart(3)}/${String(r.fields ?? "-").padEnd(8)} ${String(r.agentCalls).padStart(11)}  ${String(r.calls).padStart(9)}  ${String(r.gate ?? "-").padStart(4)}  ${String(r.offChain ?? "-").padStart(9)}  ${r.s}`);
}
const by = {};
for (const r of rows) {
  const k = `${r.set}:${r.mode}`;
  by[k] ??= { n: 0, ok: 0, wrong: 0, judged: 0, agentCalls: 0, s: 0, offChain: 0 };
  const b = by[k];
  b.n++; b.ok += r.ok ? 1 : 0; b.agentCalls += r.agentCalls; b.s += r.s; b.offChain += r.offChain ?? 0;
  if (typeof r.wrong === "number" && r.fields) { b.wrong += r.wrong; b.judged += r.fields; }
}
console.log("\nsummary: set:mode  right/runs  wrong fields/judged  agent model calls per application  seconds per application  off-chain requests");
for (const [k, b] of Object.entries(by)) console.log(`  ${k.padEnd(18)} ${b.ok}/${b.n}  ${b.judged ? `${b.wrong}/${b.judged}` : "-"}  ${(b.agentCalls / b.n).toFixed(2)}  ${(b.s / b.n).toFixed(1)}  ${b.offChain}`);
console.log(`stand-in model: ${stub.agent} agent prompt(s) answered (${stub.agent ? Math.round(stub.chars / stub.agent) : 0} characters each on average, ${stub.most} the most), ${stub.other} other prompt(s) refused`);
if (process.env.AGENTBENCH_JSON) fs.writeFileSync(process.env.AGENTBENCH_JSON, JSON.stringify({ rows, summary: by, stub }, null, 1));
process.exit(0);
