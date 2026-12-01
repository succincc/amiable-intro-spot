// Discovery from controlled employer sources on the mock stack (called by
// mock2.mjs after START): each fictional candidate's two employers serve a
// Greenhouse-shaped board (boards-api list + one posting's text) and a
// Workday-shaped CXS list on loopback, under the employers' real-looking
// addresses (quick.mjs QUICK_MOCK_EMPLOYERS rewrites https://host/path to
// this server's /host/path; nothing else can be reached). The real reader
// (node forusers.mjs quick.mjs, the owner acting as each person who pressed
// START) reads them; then what was kept per person is counted against what
// was served: their titles near them kept, other titles and far-away places
// left out, nobody else's employers read for them. Prints one JSON line.
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CANDIDATES } from "./candidates.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const DB = process.env.E2E_DB;
const UIDS = JSON.parse(process.env.M2_UIDS || "[]");
const PORT = Number(process.env.M2_SOURCES_PORT || 56925);
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const psql = (q) => {
  const r = spawnSync("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr.slice(0, 300));
  return r.stdout.trim();
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ANON = (() => { const b = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "anon", iat: 1, exp: 4102444800 })}`; return `${b}.${crypto.createHmac("sha256", process.env.M2_SECRET).update(b).digest("base64url")}`; })();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const far = { NJ: ["Phoenix, AZ", "Phoenix-AZ"], PA: ["Denver, CO", "Denver-CO"], FL: ["Seattle, WA", "Seattle-WA"] };

// What each employer serves: [title, place, kind] where kind says what the reader should do with it.
const served = new Map(); // token -> { ats, candidate, postings: [{ id, title, where, expect }] }
for (const [i, c] of CANDIDATES.entries()) {
  const near = `${c.city}, ${c.state}`;
  const [farName] = far[c.state] ?? far.NJ;
  const list = (n0) => [
    { id: n0 + 1, title: c.titles[0], where: near, expect: "keep" },
    { id: n0 + 2, title: c.titles[1], where: near, expect: "keep" },
    { id: n0 + 3, title: c.titles[0], where: farName, expect: "far" },
    { id: n0 + 4, title: "Commercial Truck Driver (CDL-A)", where: near, expect: "other-title" },
  ];
  served.set(slug(c.employers[0]), { ats: "greenhouse", i, name: c.employers[0], postings: list(90000 + i * 100) });
  served.set(slug(c.employers[1]), { ats: "workday", i, name: c.employers[1], postings: list(90050 + i * 100) });
}
const asked = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  asked.push(`${req.method} ${u.pathname.split("/")[1]}`);
  const send = (code, o) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(o));
  let m = /^\/boards-api\.greenhouse\.io\/v1\/boards\/([^/]+)\/jobs(?:\/(\d+))?$/.exec(u.pathname);
  if (m) {
    const e = served.get(m[1]);
    if (!e || e.ats !== "greenhouse") return send(404, { status: 404, error: "Job board not found" });
    if (m[2]) { const p = e.postings.find((x) => String(x.id) === m[2]); return p ? send(200, { id: p.id, title: p.title, content: `&lt;p&gt;${e.name} is hiring a ${p.title} in ${p.where}. Full-time, on site.&lt;/p&gt;` }) : send(404, {}); }
    return send(200, { jobs: e.postings.map((p) => ({ id: p.id, title: p.title, absolute_url: `https://boards.greenhouse.io/${m[1]}/jobs/${p.id}`, location: { name: p.where }, first_published: new Date(Date.now() - 6 * 3_600_000).toISOString(), updated_at: new Date().toISOString() })), meta: { total: e.postings.length } });
  }
  m = /^\/([a-z0-9]+)\.wd1\.myworkdayjobs\.com\/wday\/cxs\/([^/]+)\/([^/]+)\/jobs$/.exec(u.pathname);
  if (m) {
    const e = served.get(m[1]);
    if (!e || e.ats !== "workday") return send(404, {});
    return send(200, { total: e.postings.length, jobPostings: e.postings.map((p) => ({ title: p.title, externalPath: `/job/${p.where.replace(/[^A-Za-z]+/g, "-")}/${p.title.replace(/[^A-Za-z]+/g, "-")}_R${p.id}`, locationsText: p.where, postedOn: "Posted Today", bulletFields: [`R${p.id}`] })) });
  }
  send(404, { error: "not a fixture" });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

// A fresh read each time (test database only): the reader without a state key reads once in four hours.
psql("delete from public.discovery_sweeps; delete from public.companies where ats in ('greenhouse', 'workday'); delete from public.jobs where source in ('greenhouse', 'workday')");
// Each person's own boards (companies rows are the person's own: RLS own_rows).
for (const [token, e] of served) {
  const uid = UIDS[e.i];
  if (!uid) continue;
  psql(`insert into public.companies (name, ats, token, enabled, pod, site, user_id) values (${lit(e.name)}, ${lit(e.ats)}, ${lit(token)}, true, ${e.ats === "workday" ? "'wd1'" : "null"}, ${e.ats === "workday" ? "'External'" : "null"}, ${lit(uid)})`);
}

const t0 = Date.now();
const run = await new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "forusers.mjs"), "quick.mjs"], {
    cwd: ROOT,
    env: { ...process.env, SUPABASE_URL: process.env.M2_REST, SUPABASE_ANON_KEY: ANON, APPLYPILOT_EMAIL: "person1@example.test", APPLYPILOT_PASSWORD: "synthetic-1", APPLY: "true", QUICK_MOCK_EMPLOYERS: `http://127.0.0.1:${PORT}`, QUICK_GAP_MS: "5", FORUSERS_PARALLEL: "1", GEMINI_API_KEY: "", GROQ_API_KEY: "", OPENROUTER_API_KEY: "", GITHUB_TOKEN: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  const kill = setTimeout(() => p.kill("SIGKILL"), 240000);
  p.on("close", (code) => { clearTimeout(kill); resolve({ code, out }); });
});
server.close();

const people = [];
for (const [i, c] of CANDIDATES.entries()) {
  const uid = UIDS[i];
  if (!uid) continue;
  const rows = psql(`select title || '|' || coalesce(location, '') || '|' || company || '|' || status || '|' || coalesce(score::text, '') || '|' || source from public.jobs where user_id = ${lit(uid)} and source in ('greenhouse', 'workday')`).split("\n").filter(Boolean).map((l) => { const [title, where, company, status, score, source] = l.split("|"); return { title, where, company, status, score, source }; });
  const mine = [...served.values()].filter((e) => e.i === i);
  const expectKeep = mine.flatMap((e) => e.postings.filter((p) => p.expect === "keep").map((p) => `${e.name}|${p.title}|${p.where}`));
  const got = rows.map((r) => `${r.company}|${r.title}|${r.where}`);
  // A person whose START was refused (no home and not remote only: the owner's rule of 1 Dec) is not
  // read for; nothing is expected of them but that nothing of anybody's is kept for them.
  const running = psql(`select coalesce(autopilot, false) from public.profile where user_id = ${lit(uid)}`) === "t";
  people.push({
    who: c.key,
    running,
    served: mine.reduce((a, e) => a + e.postings.length, 0),
    kept: rows.length,
    keptExpected: expectKeep.filter((k) => got.includes(k)).length,
    of: expectKeep.length,
    farKept: rows.filter((r) => mine.some((e) => e.postings.some((p) => p.expect === "far" && p.title === r.title && p.where === r.where))).length,
    otherTitleKept: rows.filter((r) => /Truck Driver/.test(r.title)).length,
    othersEmployers: rows.filter((r) => !mine.some((e) => e.name === r.company)).length,
    statuses: [...new Set(rows.map((r) => r.status))],
    scored: rows.filter((r) => r.score).length,
  });
}
const lines = run.out.split("\n").filter((l) => /^quick|person \d|kept|saved|boards|autopilot/i.test(l)).slice(0, 14);
const out = { exit: run.code, seconds: Math.round((Date.now() - t0) / 1000), requestsByHost: asked.reduce((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {}), people, lines };
out.ok = process.env.M2_EXPECT === "report" || (people.length > 0 && people.some((p) => p.running) && people.every((p) => (p.running ? p.keptExpected === p.of : p.kept === 0) && !p.othersEmployers && !p.otherTitleKept));
console.log(JSON.stringify(out));
if (process.env.M2_OUT) (await import("node:fs")).writeFileSync(`${process.env.M2_OUT}/disco-${process.env.M2_EXPECT || "all"}.json`, JSON.stringify(out, null, 2));
process.exit(0);
