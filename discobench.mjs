// The quick reader against mock employers: how many requests it asks, how
// often a list answers "not modified", how gently it treats each host, and
// how long a new posting waits to be found, set against the readers as they
// were (every employer every four hours, nothing remembered between runs).
//
//   node discobench.mjs                 (BENCH_HOURS, default 72; BENCH_SCALE, default 1)
//
// A local server plays every employer: Workday lists (newest first, most of
// them; some only nearly so; one host that now and then asks to wait),
// Greenhouse boards that answer If-None-Match, Ashby boards that answer
// If-Modified-Since, and Lever boards that answer neither. Postings go up
// at each employer's own rate, on a seeded random clock, so two runs give
// the same figures. Nothing leaves this machine; counts only.
import "./quiet.mjs";
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { emptyState, politeClient } from "./cadence.mjs";
import { median, quantile } from "./reporting.mjs";

process.env.QUICK_IMPORT_ONLY = "1";
const { sweepDue, boardKey } = await import("./quick.mjs");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A seeded random number source (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The mock employers: per system, how many, and their relevant postings a
 * week (a fifth of all they put up is relevant). Hot, warm and cold, in
 * about the proportions the fresh reader's counts show (a few employers
 * put up most of what is wanted).
 */
export function world({ seed = 7, start, hours, scale = 1 }) {
  const rand = rng(seed);
  const employers = [];
  const mix = [["workday", 60], ["greenhouse", 20], ["lever", 10], ["ashby", 10]].map(([a, n]) => [a, Math.max(1, Math.round(n * scale))]);
  for (const [ats, n] of mix) {
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const rate = u < 0.15 ? 14 : u < 0.45 ? 3 : u < 0.75 ? 0.7 : 0.15; // relevant a week
      const token = `${ats.slice(0, 2)}${i}`;
      const c = { ats, token, site: ats === "workday" ? "Careers" : null, pod: ats === "workday" ? "wd5" : null, name: `Mockco ${token}`, rate, sorted: ats !== "workday" || rand() > 0.3, limits: ats === "workday" && i === 1, postings: [] };
      c.key = boardKey(c);
      // Ten days of history, then the run's hours; all postings at five times the relevant rate.
      let t = start - 10 * DAY;
      const perMs = (rate * 5) / (7 * DAY);
      let n2 = 0;
      while (true) {
        t += -Math.log(1 - rand()) / perMs;
        if (t > start + hours * HOUR) break;
        // US working hours mostly: a posting drawn at night is moved to the morning half the time.
        const hr = new Date(t).getUTCHours();
        const at = hr >= 4 && hr < 12 && rand() < 0.5 ? t + (12 - hr) * HOUR : t;
        const relevant = rand() < 0.2;
        // One Workday posting in ten is dated a day back by the provider (shown late).
        const back = ats === "workday" && rand() < 0.1 ? DAY : 0;
        c.postings.push({ id: `${token}-${n2++}`, at, dated: at - back, closes: at + 20 * DAY, title: relevant ? "Store Manager" : "Registered Nurse", where: rand() < 0.7 ? "Edison, NJ" : "Dallas, TX", relevant });
      }
      c.postings.sort((a, b) => b.dated - a.dated);
      employers.push(c);
    }
  }
  return employers;
}

/** Whole calendar days between two times, as Workday's "Posted N Days Ago" counts them (UTC here). */
const calendarDays = (from, to) => Math.floor(to / DAY) - Math.floor(from / DAY);
const postedOn = (d) => (d <= 0 ? "Posted Today" : d === 1 ? "Posted Yesterday" : d > 30 ? "Posted 30+ Days Ago" : `Posted ${d} Days Ago`);

/** The mock server: every employer's list as the system's own address would answer, at the clock `clock.now`. */
export function serve(employers, clock) {
  const byHost = new Map();
  for (const c of employers) {
    const host = c.ats === "workday" ? `${c.token}.wd5.myworkdayjobs.com` : c.ats === "greenhouse" ? "boards-api.greenhouse.io" : c.ats === "lever" ? "api.lever.co" : "api.ashbyhq.com";
    byHost.set(`${host}|${c.token}`, c);
  }
  const inFlight = new Map();
  const seen = { maxInFlight: 0, maxWorkday: 0, workday: 0, requests: 0, limited: 0 };
  const server = http.createServer(async (req, res) => {
    const [, host, ...rest] = req.url.split("/");
    const path = `/${rest.join("/")}`;
    seen.requests++;
    inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
    seen.maxInFlight = Math.max(seen.maxInFlight, inFlight.get(host));
    const wd = host.endsWith(".myworkdayjobs.com");
    if (wd) seen.maxWorkday = Math.max(seen.maxWorkday, ++seen.workday);
    const done = (status, body, headers = {}) => {
      setTimeout(() => {
        inFlight.set(host, inFlight.get(host) - 1);
        if (wd) seen.workday--;
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(body === null ? undefined : JSON.stringify(body));
      }, 3);
    };
    let chunks = "";
    for await (const ch of req) chunks += ch;
    const now = clock.now;
    let token = null;
    if (host.endsWith(".myworkdayjobs.com")) token = host.split(".")[0];
    else token = decodeURIComponent((path.match(/\/(?:boards|postings|job-board)\/([^/?]+)/) ?? [])[1] ?? "");
    const c = byHost.get(`${host}|${token}`);
    if (!c) return done(404, { error: "no such board" });
    if (c.limits && Math.floor(now / HOUR) % 9 === 4) { seen.limited++; return done(429, null, { "Retry-After": "120" }); }
    const open = c.postings.filter((p) => p.at <= now && p.closes > now);
    if (c.ats === "workday") {
      const { offset = 0, limit = 20 } = JSON.parse(chunks || "{}");
      let list = open;
      if (!c.sorted) { list = [...open]; for (let i = 0; i + 1 < list.length; i += 3) [list[i], list[i + 1]] = [list[i + 1], list[i]]; }
      const page = list.slice(offset, offset + limit).map((p) => ({ title: p.title, externalPath: `/job/${p.id}`, locationsText: p.where, postedOn: postedOn(calendarDays(p.dated, now)) }));
      return done(200, { total: list.length, jobPostings: page });
    }
    const body = c.ats === "greenhouse"
      ? { jobs: open.map((p) => ({ id: p.id, title: p.title, location: { name: p.where }, absolute_url: `https://example.test/${p.id}`, first_published: new Date(p.dated).toISOString(), updated_at: new Date(p.dated).toISOString() })) }
      : c.ats === "lever"
        ? open.map((p) => ({ id: p.id, text: p.title, categories: { location: p.where }, hostedUrl: `https://example.test/${p.id}`, createdAt: p.dated }))
        : { jobs: open.map((p) => ({ id: p.id, title: p.title, location: p.where, jobUrl: `https://example.test/${p.id}`, publishedAt: new Date(p.dated).toISOString() })) };
    if (c.ats === "greenhouse") {
      const etag = `"${crypto.createHash("sha1").update(open.map((p) => p.id).join(",")).digest("hex").slice(0, 16)}"`;
      if (req.headers["if-none-match"] === etag) return done(304, null, { ETag: etag });
      return done(200, body, { ETag: etag });
    }
    if (c.ats === "ashby") {
      const changed = Math.max(0, ...open.map((p) => p.at), ...c.postings.filter((p) => p.closes <= now).map((p) => p.closes));
      const lm = new Date(Math.floor(changed / 1000) * 1000).toUTCString();
      const since = Date.parse(req.headers["if-modified-since"] ?? "");
      if (Number.isFinite(since) && changed <= since + 999) return done(304, null, { "Last-Modified": lm });
      return done(200, body, { "Last-Modified": lm });
    }
    return done(200, body);
  });
  return { server, seen };
}

/**
 * One strategy over the hours: `every` hours between runs, and whether the
 * state is kept between runs (the quick reader) or not (as before).
 */
export async function simulate({ employers, port, clock, start, hours, every, keep, warmup = 12 }) {
  const state = emptyState();
  const found = new Map();
  const runs = [];
  const bySystem = {};
  const rewrite = (u) => { const x = new URL(u); return `http://127.0.0.1:${port}/${x.host}${x.pathname}${x.search}`; };
  const byKey = new Map(employers.map((c) => [c.key, c]));
  for (let h = 0; h <= hours; h += every) {
    clock.now = start + h * HOUR;
    const realStart = Date.now();
    const client = politeClient({ perHost: 2, gapMs: 2, total: 8, rewrite, now: () => clock.now + (Date.now() - realStart) });
    const st = keep ? state : emptyState();
    const r = await sweepDue({
      employers: employers.map(({ key, ats, token, site, pod, name }) => ({ key, ats, token, site, pod, name })),
      state: st, client, now: clock.now, budget: 1500,
      relevant: (c, p) => p.title === "Store Manager" && p.where.endsWith("NJ"),
      onFresh: async (c, list) => {
        for (const p of list) {
          const id = String(p.url ?? "").split("/").pop();
          if (!found.has(id)) found.set(id, clock.now);
        }
        return 0;
      },
    });
    for (const [ats, t] of Object.entries(r.by)) bySystem[ats] = (bySystem[ats] ?? 0) + t.requests;
    runs.push({ h, requests: client.counts.requests, conditional: client.counts.conditional, notModified: client.counts.notModified, limited: client.counts.limited, read: r.planned, tiers: r.tiers });
  }
  // The wait for each relevant posting that went up after the warm-up, by system.
  const lat = {};
  const missed = {};
  for (const c of byKey.values()) {
    for (const p of c.postings) {
      if (!p.relevant || !p.where.endsWith("NJ") || p.at < start + warmup * HOUR || p.at > start + (hours - 4) * HOUR) continue;
      const f = found.get(p.id);
      if (f === undefined) { missed[c.ats] = (missed[c.ats] ?? 0) + 1; continue; }
      (lat[c.ats] ??= []).push((f - p.at) / HOUR);
    }
  }
  return { runs, lat, missed, bySystem };
}

const say = (xs) => (xs?.length ? `median ${median(xs).toFixed(2)} h, p90 ${quantile(xs, 0.9).toFixed(2)} h, n=${xs.length}` : "none");

/**
 * A mock of the database's own addresses, enough for one person's run of
 * quick.mjs: sign-in, the person's profile, settings and boards, the held
 * postings, saving, and the run's row. Answers what was saved.
 */
export function mockDatabase(boards) {
  const saved = [];
  const sweeps = [];
  const asked = { companies: 0, heads: 0, held: 0 };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const ch of req) body += ch;
    const u = new URL(req.url, "http://x");
    const send = (status, data, headers = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }); res.end(data === undefined ? "" : JSON.stringify(data)); };
    if (u.pathname === "/auth/v1/token") return send(200, { access_token: "mock" });
    if (u.pathname === "/rest/v1/rpc/workspaces_ready") return send(200, false);
    if (u.pathname === "/rest/v1/profile") return send(200, [{ autopilot: true, home_state: "NJ" }]);
    if (u.pathname === "/rest/v1/search_config") return send(200, [{ titles: ["store manager"], exclude_titles: [], sources: ["workday", "greenhouse", "lever", "ashby"] }]);
    if (u.pathname === "/rest/v1/companies") {
      if (req.method === "HEAD") { asked.heads++; return send(206, undefined, { "Content-Range": `0-0/${boards.length}` }); }
      asked.companies++;
      return send(200, Number(u.searchParams.get("offset") ?? 0) ? [] : boards.map((c, i) => ({ id: String(i), name: c.name, ats: c.ats, token: c.token, pod: c.pod, site: c.site })));
    }
    if (u.pathname === "/rest/v1/jobs" && req.method === "GET") { asked.held++; return send(200, []); }
    if (u.pathname === "/rest/v1/jobs" && req.method === "POST") {
      const rows = JSON.parse(body);
      const fresh = rows.filter((r) => !saved.some((x) => x.url === r.url));
      saved.push(...fresh);
      return send(201, fresh.map((_, i) => ({ id: `${saved.length}-${i}` })));
    }
    if (u.pathname === "/rest/v1/discovery_sweeps") {
      if (req.method === "POST") { sweeps.push(JSON.parse(body)); return send(201); }
      return send(200, []);
    }
    return send(404, { message: "not mocked" });
  });
  return { server, saved, sweeps, asked };
}

/** quick.mjs run whole, as the workflow runs it, against the mocks. */
function runQuick(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [new URL("./quick.mjs", import.meta.url).pathname], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code) => resolve({ code, out }));
  });
}

/**
 * Two whole runs an hour apart: the first cold, the second from the state
 * the first sealed. The second must ask fewer requests, save nothing twice,
 * and both must record their row; the state file must hold no employer's
 * name in a readable form.
 */
export async function wholeRuns({ employers, port, clock, start }) {
  const boards = employers.filter((_, i) => i % 5 === 0);
  const { server, saved, sweeps, asked } = mockDatabase(boards);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quick-"));
  const env = {
    SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_ANON_KEY: "mock", APPLYPILOT_EMAIL: "runner@example.test", APPLYPILOT_PASSWORD: "mock",
    APPLY: "true", QUICK_STATE_FILE: path.join(dir, "state.bin"), QUICK_STATE_KEY: "a key for the mock only", QUICK_OUT: path.join(dir, "out.txt"),
    QUICK_MOCK_EMPLOYERS: `http://127.0.0.1:${port}`, QUICK_GAP_MS: "2", BUDGET_MINUTES: "2", QUICK_IMPORT_ONLY: "",
  };
  clock.now = Date.now();
  const first = await runQuick(env);
  const savedFirst = saved.length;
  const sealed = fs.existsSync(env.QUICK_STATE_FILE) ? fs.readFileSync(env.QUICK_STATE_FILE) : Buffer.alloc(0);
  const second = await runQuick(env);
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  return {
    codes: [first.code, second.code], requests: sweeps.map((x) => x.requests), cold: sweeps.map((x) => x.cold), savedFirst, savedSecond: saved.length - savedFirst,
    readable: boards.some((c) => sealed.includes(Buffer.from(c.name))), sealedKb: Math.round(sealed.length / 1024), companiesRead: asked.companies, heads: asked.heads,
    out: [first.out, second.out],
  };
}

export async function main() {
  const hours = Number(process.env.BENCH_HOURS || 72);
  const start = Date.UTC(2026, 10, 30, 0);
  // BENCH_SCALE=7.5 is about the owner's list (some 450 Workday employers).
  const employers = world({ start, hours, scale: Number(process.env.BENCH_SCALE || 1) });
  const clock = { now: start };
  const { server, seen } = serve(employers, clock);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const out = {};
  for (const [name, every, keep] of [["before: every 4 h, nothing kept", 4, false], ["quick: hourly, adaptive, kept", 1, true]]) {
    seen.maxInFlight = 0;
    seen.maxWorkday = 0;
    const t0 = Date.now();
    const r = await simulate({ employers, port, clock, start, hours, every, keep });
    const total = r.runs.reduce((a, x) => a + x.requests, 0);
    const cond = r.runs.reduce((a, x) => a + x.conditional, 0);
    const nm = r.runs.reduce((a, x) => a + x.notModified, 0);
    out[name] = { total, perDay: Math.round((total * 24) / hours), cond, nm };
    console.log(`${name}: ${r.runs.length} runs, ${total} requests (${Math.round((total * 24) / hours)} a day, ${Math.round(total / r.runs.length)} a run), conditional ${cond}, not modified ${nm}, asked to wait ${r.runs.reduce((a, x) => a + x.limited, 0)}, most at once to one host ${seen.maxInFlight}, to Workday's hosts together ${seen.maxWorkday}, ${Math.round((Date.now() - t0) / 1000)}s`);
    for (const ats of ["workday", "greenhouse", "lever", "ashby"]) console.log(`  ${ats}: ${Math.round(((r.bySystem[ats] ?? 0) * 24) / hours)} requests a day; posted -> found ${say(r.lat[ats])}${r.missed[ats] ? `; not found ${r.missed[ats]}` : ""}`);
    if (keep) console.log(`  employers by hours between reads, at the end: ${JSON.stringify(r.runs[r.runs.length - 1].tiers)}`);
    out[name].lat = r.lat;
    out[name].bySystem = r.bySystem;
    out[name].maxInFlight = seen.maxInFlight;
    out[name].maxWorkday = seen.maxWorkday;
  }
  // Two whole runs of quick.mjs, as the workflow runs it, against a mock database too.
  const whole = await wholeRuns({ employers, port, clock, start });
  console.log(`whole runs: exit ${whole.codes.join(", ")}; requests ${whole.requests.join(" then ")}; cold ${whole.cold.join(", ")}; saved ${whole.savedFirst} then ${whole.savedSecond}; state ${whole.sealedKb} KB sealed, readable ${whole.readable}; boards list read ${whole.companiesRead} time(s), counted ${whole.heads}`);
  server.close();
  // What the quick reader must hold to, said as a verdict (and a failed
  // check when it does not): never more than two at once to a host or
  // three to Workday's together, each system's median wait below before,
  // a Workday posting found within three hours nine times in ten, and no
  // more than half as many requests again as before for that.
  const [was, now] = Object.values(out);
  const med = (xs) => (xs?.length ? median(xs) : null);
  const problems = [];
  if (now.maxInFlight > 2) problems.push("more than two at once to one host");
  if (now.maxWorkday > 3) problems.push("more than three at once to Workday");
  for (const ats of ["workday", "greenhouse", "lever", "ashby"]) if ((now.lat[ats]?.length ?? 0) >= 5 && !(med(now.lat[ats]) < med(was.lat[ats]))) problems.push(`${ats}: no faster`);
  if (!(quantile(now.lat.workday ?? [], 0.9) <= 3)) problems.push("workday: p90 over three hours");
  if (now.perDay > was.perDay * 1.5) problems.push("over half as many requests again");
  if (whole.codes.some((c) => c !== 0) || whole.requests.length !== 2 || !(whole.requests[1] < whole.requests[0]) || whole.cold.join() !== "true,false" || whole.readable || whole.savedFirst < 1 || whole.companiesRead !== 1) {
    problems.push("the whole runs did not hold (see above)");
    for (const o of whole.out) console.log(o.split("\n").slice(0, 12).join("\n"));
  }
  console.log(problems.length ? `discobench: ${problems.join("; ")}` : "discobench: within its limits (hosts, speed, requests).");
  if (problems.length) process.exitCode = 1;
  return out;
}

if (process.argv[1]?.endsWith("discobench.mjs")) main().catch((e) => { console.error(`discobench: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
