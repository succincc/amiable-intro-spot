#!/usr/bin/env node
// dispatchguard.mjs: no workflow is started more often than it ever needs to be (owner, 5 Dec 2026, after a
// self-chaining reader started itself every 30 seconds for five hours and took the database down: "how do we
// ensure that never happens again ... with 30 beta testers").
//
// Every automatic start of a workflow (watch.yml's clock, a reader handing on to measuring, a chained read) asks
// here first: how many runs of that workflow began in the last hour? Over its cap, the start is skipped and said
// so; the workflow's own timer brings it back. The caps sit well above any normal hour and far below a runaway.
//
//   node dispatchguard.mjs <workflow.yml>    exit 0: may start; exit 1: over its cap (reason printed)
//
// Free: one GitHub REST call. Where GitHub cannot be asked, the start goes ahead (a guard that blocks on its own
// failure would stop applying altogether); the database breaker (breaker.mjs) is the second line.

import { guardLogs } from "./quiet.mjs";

/** Most starts of each workflow in any hour. Normal hours use a fraction of these. */
export const CAPS = {
  "quick.yml": 12, // hourly, plus a catch-up chain of at most 12 (quick.mjs MAX_CHAIN)
  "measure.yml": 4, // every 3 h, plus hand-ons at most every 30 min (quick.mjs HANDON.minGapMs)
  "quickscore.yml": 12, // at most one per quick read that saved something (quick.yml, speed of 5 Dec 2026)
  "apply.yml": 8,
  "mail.yml": 12,
  "discover.yml": 4,
  "sweep.yml": 2,
  "watch.yml": 20, // the clock: every 10 min, plus hand-ons on a breaker change
  "outreach.yml": 4,
  "tailor.yml": 4,
};
export const DEFAULT_CAP = 6;

/** Whether a workflow that started `count` runs in the last hour may start one more. Pure. */
export function mayStart(workflow, count) {
  const cap = CAPS[workflow] ?? DEFAULT_CAP;
  return { ok: !(Number(count) >= cap), cap };
}

async function runsLastHour(repo, workflow, token) {
  const since = new Date(Date.now() - 60 * 60_000).toISOString().slice(0, 19) + "Z";
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs?per_page=1&created=%3E%3D${since}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "applynow-dispatchguard" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return Number((await res.json()).total_count ?? 0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  guardLogs();
  const workflow = String(process.argv[2] ?? "").replace(/^.*\//, "");
  const repo = process.env.REPO || process.env.GITHUB_REPOSITORY;
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!/^[\w.-]+\.ya?ml$/.test(workflow) || !repo || !token) {
    console.log(`dispatch guard: ${workflow || "no workflow"} not checked (nothing to ask with); starting it`);
    process.exit(0);
  }
  try {
    const n = await runsLastHour(repo, workflow, token);
    const v = mayStart(workflow, n);
    if (!v.ok) {
      console.log(`dispatch guard: ${workflow} already started ${n} time(s) in the last hour (at most ${v.cap}); not started again now, its own timer brings it back`);
      process.exit(1);
    }
    console.log(`dispatch guard: ${workflow} started ${n} time(s) in the last hour (at most ${v.cap}); starting it`);
  } catch (e) {
    console.log(`dispatch guard: ${workflow} not checked (${String(e?.message ?? e).slice(0, 60)}); starting it`);
  }
  process.exit(0);
}
