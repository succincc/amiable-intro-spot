/**
 * Did any application ACTUALLY SENT carry an open-ended answer written by the
 * old professional-response fallback? (fc-int2, 1 Dec 2026; report only.)
 *
 * The fallback is ats.mjs composeAnswer, which apply.mjs types into an
 * open-ended box when neither the in-house writer (prose.mjs, release D) nor
 * a free model gave an answer ("wrote an answer for ... without the model").
 * On the synthetic benchmark (fc-prose.md) 641 of its 660 answers held a
 * claim the record does not support (913 in all, prose.mjs sentence checks).
 * It has been the live path from the first commit (25 Nov) and still is on
 * main (release B) whenever the free models refuse; answerpath.mjs
 * writtenSound has checked each before typing (figures, commitments,
 * disclosures), not the sentence checks. Its answers are never saved (only
 * a model's cacheable ones are), so the evidence is the public run logs.
 *
 *   node fallbackaudit.mjs logs [--since 2026-11-25] [--max-runs 400]
 *     reads the public logs of the apply workflow's runs (GitHub API, gh);
 *     per lane, a posting is followed from its first line to its outcome
 *     ("-> applied", "-> needs_help", ...); prints counts only: runs read,
 *     postings with a fallback answer typed, of them sent (applied), the
 *     date range, and each sent one's reference as run id / job id / lane
 *     (public references; no question, answer, employer or person).
 *   A run's "-> applied" is the applier's own record that Submit was pressed and the
 *   portal confirmed it; the employer hash and the run time locate the posting
 *   in the person's own jobs for the owner, by hand, if a correction is wanted.
 *
 * Nothing is corrected, withdrawn or sent: the owner decides what follows.
 */
import "./quiet.mjs";
import { execFileSync } from "node:child_process";

const REPO = process.env.GITHUB_REPOSITORY || "succincc/amiable-intro-spot";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };

/** One job's log, read lane by lane: [{ lane, fallback: n, outcome, employer }] per posting. Pure. */
export function postingsOf(log) {
  const out = [];
  const open = new Map();
  for (const raw of String(log ?? "").split("\n")) {
    const line = raw.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, "");
    const m = line.match(/^\[(\d+)\]\s+(.*)$/);
    if (!m) continue;
    const lane = m[1];
    const text = m[2];
    let cur = open.get(lane);
    if (!cur) { cur = { lane, fallback: 0, outcome: null, employer: null }; open.set(lane, cur); }
    const emp = text.match(/\bemployer-[0-9a-f]{5}\b/);
    if (emp && !cur.employer) cur.employer = emp[0];
    if (/^wrote an answer for ".*" without the model/.test(text)) cur.fallback++;
    const o = text.match(/^-> (applied|needs_help|failed|skipped|queued|registered)\b/);
    if (o) { cur.outcome = o[1]; out.push(cur); open.delete(lane); }
  }
  return out;
}

async function logs() {
  const since = arg("--since", "2026-11-25");
  const maxRuns = Number(arg("--max-runs", "400"));
  const gh = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 << 20 }));
  const runs = [];
  for (let page = 1; runs.length < maxRuns && page <= 20; page++) {
    const r = gh(`repos/${REPO}/actions/workflows/apply.yml/runs?per_page=100&page=${page}&created=>=${since}`);
    runs.push(...(r.workflow_runs ?? []));
    if ((r.workflow_runs ?? []).length < 100) break;
  }
  let jobsRead = 0, postings = 0, withFallback = 0, sentWithFallback = 0, unread = 0;
  const refs = [];
  let first = null, last = null;
  for (const run of runs.slice(0, maxRuns)) {
    let jobs = [];
    try { jobs = gh(`repos/${REPO}/actions/runs/${run.id}/jobs?per_page=100`).jobs ?? []; } catch { unread++; continue; }
    for (const j of jobs.filter((x) => /^apply/.test(x.name))) {
      let log = "";
      try { log = execFileSync("gh", ["api", `repos/${REPO}/actions/jobs/${j.id}/logs`], { encoding: "utf8", maxBuffer: 256 << 20 }); } catch { unread++; continue; }
      jobsRead++;
      for (const p of postingsOf(log)) {
        postings++;
        if (!p.fallback) continue;
        withFallback++;
        if (p.outcome === "applied") {
          sentWithFallback++;
          refs.push(`${run.id}/${j.id}/lane${p.lane}/${p.employer ?? "employer-unknown"}/${run.created_at}`);
          first = !first || run.created_at < first ? run.created_at : first;
          last = !last || run.created_at > last ? run.created_at : last;
        }
      }
    }
  }
  console.log(`fallback audit: apply runs read ${Math.min(runs.length, maxRuns)} since ${since}; job logs read ${jobsRead} (not readable ${unread}); postings followed ${postings}; with an answer typed by the old fallback ${withFallback}; of them SENT ${sentWithFallback}${first ? ` (${first.slice(0, 10)} to ${last.slice(0, 10)})` : ""}`);
  for (const r of refs) console.log(`fallback audit: sent with a fallback answer: ${r}`);
}

if (/fallbackaudit\.mjs$/.test(process.argv[1] ?? "") && process.argv[2] === "logs") logs().catch((e) => { console.error(`fallback audit: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
