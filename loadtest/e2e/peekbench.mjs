// SYNTHETIC: what an empty lane costs, the applier's start-up against the
// peek that runs before the browser install (peek.mjs, apx/perf 1b), and
// whether the peek ever says "nothing claimable" where the applier would
// have claimed something (it must not: the peek is a superset).
//
// A fresh stack (stack.mjs) with N synthetic people, each given postings that
// fall to every lane in a different way: claimable, beyond the radius, on a
// held system, stale, out of attempts, on another shard, on an own site
// under the own-site hold, or nothing at all. For every lane of a timed
// round: the peek (requests, KB answered, seconds, verdict); and on each lane
// the peek calls empty, the real applier (forusers.mjs apply.mjs) on that
// lane, as a timed round runs it, with the attempts it spent counted from the
// database (a claim always spends one). Nothing real anywhere.
//
//   node loadtest/e2e/peekbench.mjs [people]
import { spawnSync } from "node:child_process";
import path from "node:path";
import { stack, psql, roundEnv, ROOT, TMP } from "./stack.mjs";

const N = Number(process.argv[2] || 3);
const LANES = ["workday@0of3", "workday@1of3", "workday@2of3", "greenhouse@0of2", "greenhouse@1of2", "oracle", "successfactors", "ashby", "lever", "linkedin", "indeed", "ziprecruiter", "other", "none"];

// The same hash as apply.mjs shardFor: employers that fall to workday shard 2 only, so shard 1 has nothing.
const shardFor = (c, n) => { let h = 5381; for (const ch of String(c).toLowerCase().trim()) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0; return h % n; };
const wdShard2 = [];
for (let k = 0; wdShard2.length < 2; k++) if (shardFor(`Synthetic Workday ${k}`, 3) === 2) wdShard2.push(`Synthetic Workday ${k}`);

const row = (ats, company, extra = {}) => {
  const v = { remote: "true", distance: "null", posted: "now() - interval '1 day'", attempts: "0", url: `https://example.test/${ats}/${company.replace(/\W+/g, "-")}`, ...extra };
  return `insert into public.jobs (user_id, url, apply_url, title, company, location, remote, distance_miles, description, source, ats, score, status, posted_at, found_at, attempts)
    select p.user_id, '${v.url}', '${v.url}', 'Store Associate', '${company}', 'Somewhere', ${v.remote}, ${v.distance}, 'Synthetic.', 'synthetic', ${ats === null ? "null" : `'${ats}'`}, 9, 'queued', ${v.posted}, now(), ${v.attempts} from public.profile p;`;
};
const extraSql = [
  // greenhouse: claimable (both greenhouse shards are read as one lane here only if the employer hashes there; one employer each way).
  row("greenhouse", "Synthetic Greenhouse A"),
  row("greenhouse", "Synthetic Greenhouse B"),
  row("greenhouse", "Synthetic Greenhouse C"),
  // workday: only employers of shard 2.
  ...wdShard2.map((c) => row("workday", c)),
  // lever: beyond the radius (25 + 3), not remote.
  row("lever", "Synthetic Lever", { remote: "false", distance: "500" }),
  // ashby: a held system (HOLD_SYSTEMS).
  row("ashby", "Synthetic Ashby"),
  // oracle: stale (posted 90 days ago).
  row("oracle", "Synthetic Oracle", { posted: "now() - interval '90 days'" }),
  // successfactors: out of attempts.
  row("successfactors", "Synthetic SF", { attempts: "3" }),
  // none (no system named): an employer's own site, under the own-site hold.
  row(null, "Synthetic Own Site", { url: "https://careers.synthetic-own-site.test/job/1" }),
].join("\n") +
  // The seeded mock-portal postings (ats 'none', the "other" lane, own site on 127.0.0.1) are taken out of the way:
  // the sizes test claims them; here "other" is meant to hold nothing claimable.
  "\nupdate public.jobs set status = 'skipped', skip_reason = 'peekbench: not part of this bench' where source = 'synthetic' and ats = 'none';";

await stack(N, 2, { extraSql });

const DB_LINE = /database use \(this process\): (\d+) request\(s\).*?, (\d+) row\(s\) answered, (\d+) KB answered/;
const cost = (log) => {
  let req = 0, rows = 0, kb = 0;
  for (const m of String(log).matchAll(new RegExp(DB_LINE, "g"))) { req += Number(m[1]); rows += Number(m[2]); kb += Number(m[3]); }
  return { req, rows, kb };
};
const run = (script, lane, extra = {}) => {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, "forusers.mjs"), script], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024,
    env: roundEnv({ ATS_ONLY: lane, RESPECT_AUTOPILOT: "true", OWN_SITE_HOLD: "1", HOLD_SYSTEMS: "ashby,bamboohr,jazzhr", HANDOFF_SYSTEMS: "ashby,bamboohr,jazzhr", MAX_JOBS: "5", RUN_BUDGET_MIN: "10", ...extra }),
  });
  return { ms: Date.now() - t0, log: `${r.stdout}\n${r.stderr}`, code: r.status };
};
const spent = () => Number(psql("select coalesce(sum(attempts), 0) from public.jobs"));

console.log(`SYNTHETIC peek benchmark: ${N} people, ${LANES.length} lanes`);
let bad = 0, empty = 0;
// What each lane holds by construction: the peek must find the claimable ones (a superset may say "run" more often, never less).
const MUST_RUN = new Set(["workday@0of3", "workday@2of3"]);
const verdicts = {};
const sum = { peek: { req: 0, kb: 0, ms: 0 }, apply: { req: 0, kb: 0, ms: 0 } };
for (const lane of LANES) {
  const file = `${TMP}/peek-${lane.replace(/\W+/g, "_")}.txt`;
  const p = run("peek.mjs", lane, { PEEK_FILE: file });
  const d = spawnSync(process.execPath, [path.join(ROOT, "peek.mjs"), "decide"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, PEEK_FILE: file } }).stdout.trim();
  const pc = cost(p.log);
  verdicts[lane] = d;
  if (MUST_RUN.has(lane) && d !== "true") bad++;
  let line = `  ${lane.padEnd(16)} peek: run=${d}, ${pc.req} request(s), ${pc.kb} KB, ${(p.ms / 1000).toFixed(1)} s`;
  if (d === "false") {
    empty++;
    const before = spent();
    const a = run("apply.mjs", lane);
    const claimed = spent() - before;
    const ac = cost(a.log);
    sum.peek.req += pc.req; sum.peek.kb += pc.kb; sum.peek.ms += p.ms;
    sum.apply.req += ac.req; sum.apply.kb += ac.kb; sum.apply.ms += a.ms;
    if (claimed !== 0) bad++;
    line += ` | applier on the same lane: ${ac.req} request(s), ${ac.kb} KB, ${(a.ms / 1000).toFixed(1)} s, claims ${claimed}${claimed ? "  <-- MISMATCH" : " (agrees)"}`;
  }
  console.log(line);
}
console.log(`SYNTHETIC empty lanes: ${empty}; peek ${sum.peek.req} request(s) / ${sum.peek.kb} KB / ${(sum.peek.ms / 1000).toFixed(1)} s against the applier's start-up ${sum.apply.req} request(s) / ${sum.apply.kb} KB / ${(sum.apply.ms / 1000).toFixed(1)} s (browser install not included: it is skipped too)`);
if (verdicts["greenhouse@0of2"] !== "true" && verdicts["greenhouse@1of2"] !== "true") bad++;
console.log(bad ? `peekbench: FAILED: ${bad} lane(s) where the peek said nothing claimable and there was something (by construction, or the applier claimed)` : "peekbench: the peek never said nothing claimable where the applier claimed");
process.exit(bad ? 1 : 0);
