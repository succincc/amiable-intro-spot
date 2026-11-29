// Whether the scheduler kept time, from GitHub's own record of runs: how
// steadily the panel's clock (watch.yml woken by repository_dispatch) ran,
// how often GitHub's timer actually fired a scheduled run, and the longest
// gap between discovery sweeps against how far back the readers look. A gap
// longer than the look-back could have let a posting open and close unseen:
// that is said, not assumed away.
//
//   GITHUB_REPOSITORY=owner/repo GH_TOKEN=... node schedule.mjs
//
// Counts and minutes only.
import "./quiet.mjs";

const REPO = process.env.GITHUB_REPOSITORY;
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
const LOOK_BACK_H = 72; // the fresh reader: postings of the last 3 days (wdfresh.mjs)

/** Gaps in minutes between sorted times, with their median and largest. */
export function gaps(times) {
  const t = [...times].map((x) => Date.parse(x)).filter(Number.isFinite).sort((a, b) => a - b);
  const g = t.slice(1).map((x, i) => (x - t[i]) / 60000).sort((a, b) => a - b);
  return { n: t.length, median: g.length ? Math.round(g[Math.floor(g.length / 2)]) : null, max: g.length ? Math.round(g[g.length - 1]) : null };
}

/** The verdict on discovery: whether any gap between sweeps exceeded the readers' look-back. */
export function discoveryVerdict(sweepTimes, lookBackHours = LOOK_BACK_H) {
  const g = gaps(sweepTimes);
  if (g.max === null) return "not measured (fewer than two sweeps in the window)";
  return g.max > lookBackHours * 60
    ? `a gap of ${Math.round(g.max / 60)} h between sweeps exceeded the ${lookBackHours} h look-back: postings could have been missed`
    : `longest gap between sweeps ${Math.round(g.max / 60 * 10) / 10} h, inside the ${lookBackHours} h look-back: no window was lost`;
}

async function runs(workflow) {
  const out = [];
  for (let page = 1; page <= 3; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/runs?per_page=100&page=${page}`, {
      headers: { Accept: "application/vnd.github+json", ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) },
    });
    // Not read is said as not read: a refusal is never counted as no runs.
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${workflow}`);
    const j = await res.json();
    out.push(...(j.workflow_runs ?? []));
    if ((j.workflow_runs ?? []).length < 100) break;
  }
  const since = Date.now() - 24 * 3_600_000;
  return out.filter((r) => Date.parse(r.created_at) >= since);
}

async function main() {
  const watch = await runs("watch.yml");
  const chain = gaps(watch.filter((r) => r.event === "repository_dispatch").map((r) => r.created_at));
  const timerFired = watch.filter((r) => r.event === "schedule").length;
  console.log(`panel clock, last 24 h: ${chain.n} runs, gap median ${chain.median ?? "-"} min, longest ${chain.max ?? "-"} min`);
  console.log(`GitHub's own timer for watch (every 10 min, 144 a day): fired ${timerFired}`);
  const sweep = await runs("sweep.yml");
  const sweepTimes = sweep.map((r) => r.created_at);
  console.log(`sweeps, last 24 h: ${sweepTimes.length} (by timer ${sweep.filter((r) => r.event === "schedule").length}, by watch or by hand ${sweep.filter((r) => r.event !== "schedule").length})`);
  console.log(`discovery: ${discoveryVerdict(sweepTimes)}`);
  // The quick reader (quick.yml), hourly: how steadily it came round. A
  // workflow not there yet is said so, and the rest still reported.
  const quick = await runs("quick.yml").catch(() => null);
  if (quick === null) console.log("quick reader, last 24 h: not read (not there yet)");
  else {
    const q = gaps(quick.map((r) => r.created_at));
    console.log(`quick reader, last 24 h: ${q.n} runs, gap median ${q.median ?? "-"} min, longest ${q.max ?? "-"} min; ${q.max !== null && q.max > 120 ? "a gap over two hours" : "no gap over two hours"}`);
  }
  const apply = await runs("apply.yml");
  const rounds = gaps(apply.map((r) => r.created_at));
  console.log(`applying rounds, last 24 h: ${rounds.n}, gap median ${rounds.median ?? "-"} min, longest ${rounds.max ?? "-"} min`);
}

if (process.env.SCHEDULE_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`schedule: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
