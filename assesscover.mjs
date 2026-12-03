// What the assessment lane (assessrun.mjs) would do with each of the person's
// real open assessments, from the record alone (nothing opened): executed,
// opened and read, or handed to the person, with why; by provider and kind.
//
//   node forusers.mjs assesscover.mjs
//
// Reads only. Counts only: never a link, a quote, an employer or a name.
import "./quiet.mjs";
import { signedIn } from "./reporting.mjs";
import { beforeOpening, THEIRS, ABILITY, delegationAuthorized } from "./assessexec.mjs";

export const WORDS = {
  outcomes: "execute_if_facts_verified open_and_read handoff_unopened completed_by_applynow queued applying applied needs_help skipped failed own system board unconfirmed submitting",
  reasons: "questionnaire read_the_page both_permitted no_link measures_the_person delegation_not_stated ai_not_stated delegation_prohibited ai_prohibited video_interview_by_provider personality_by_provider background_check_by_provider reference_check_by_provider",
};

/** Each open assessment's lane outcome, from the record. Pure. */
export function coverage(assessments = [], { authorized = false } = {}) {
  const open = assessments.filter((a) => a.status === "invited" || a.status === "reminded");
  const by = {};
  const add = (k, outcome, reason) => {
    by[k] ??= { n: 0 };
    by[k].n++;
    by[k][`${outcome}:${reason}`] = (by[k][`${outcome}:${reason}`] ?? 0) + 1;
  };
  const totals = { execute_if_facts_verified: 0, open_and_read: 0, handoff_unopened: 0 };
  for (const a of open) {
    const first = beforeOpening({ ...a, link: a.has_link ? "https://link.invalid/x" : null, ...(a.provider_host ? { link: `https://${a.provider_host}/x` } : {}) }, { authorized });
    const kind = a.test_kind ?? "unknown";
    const outcome = !first.open ? "handoff_unopened" : kind === "screening_questionnaire" ? "execute_if_facts_verified" : "open_and_read";
    totals[outcome]++;
    add(`${a.provider_key ?? "none known"}/${kind}${a.source === "portal" ? "/portal" : ""}`, outcome, first.reason);
  }
  const done = assessments.filter((a) => a.status === "completed" && /^applynow_/.test(String(a.submission?.by ?? ""))).length;
  return { open: open.length, totals, by, done, theirs: open.filter((a) => THEIRS.has(a.test_kind)).length, ability: open.filter((a) => ABILITY.has(a.test_kind)).length };
}

/** The questionnaires' own job rows, in counts: status/why, and whether a timed round may open them (OWN_SITE_HOLD holds "own"). */
export function questionnaireJobs(jobs = [], scopeOf = () => "unknown") {
  const o = {};
  for (const j of jobs) {
    const k = `${j.status}${j.help_reason ? `/${j.help_reason}` : ""} ${scopeOf(j)}`;
    o[k] = (o[k] ?? 0) + 1;
  }
  return o;
}

export function coverageLines(c) {
  return [
    `assessment lane coverage (from the record; nothing opened): open ${c.open}; would be completed if the page's questions are all answered by verified facts ${c.totals.execute_if_facts_verified}; would be opened and read (kind decided by the page) ${c.totals.open_and_read}; handed to the person unopened ${c.totals.handoff_unopened}`,
    `  of the open: tests of ability ${c.ability}, the person's by nature (video, personality, background, references) ${c.theirs}; completed by ApplyNow so far ${c.done}`,
    `  by provider/kind ${JSON.stringify(c.by)}`,
  ];
}

async function main() {
  const { first } = await signedIn();
  const rows = (await first(
    "assessments?select=status,test_kind,provider_key,ai_stance,delegation,source,link,submission,queued_job_id&order=id.asc",
    "assessments?select=status,test_kind,provider_key,ai_stance,delegation,source,link&order=id.asc",
  )) ?? [];
  const ids = rows.filter((a) => (a.status === "invited" || a.status === "reminded") && a.queued_job_id).map((a) => a.queued_job_id);
  let jobs = [];
  if (ids.length) jobs = (await first(`jobs?select=id,status,help_reason,ats,url,apply_url&id=in.(${ids.join(",")})&order=id.asc`)) ?? [];
  const { trialScope } = await import("./agent.mjs");
  const held = questionnaireJobs(jobs, (j) => trialScope(j));
  for (const a of rows) {
    // Only whether there is a link, and the provider's host where it is one, leave this process.
    let host = null;
    try { host = a.link ? new URL(a.link).hostname : null; } catch { host = null; }
    a.has_link = Boolean(a.link);
    a.provider_host = host && a.provider_key ? host : null;
    delete a.link;
    if (a.submission) a.submission = { by: a.submission.by ?? null };
  }
  // gen/assess: the member's own authorization for delegated completion, as the lane reads it (absent: OFF).
  const [prof] = (await first("profile?select=*&order=id.asc")) ?? [];
  for (const line of coverageLines(coverage(rows, { authorized: delegationAuthorized(prof) }))) console.log(line);
  // "own": an employer's own site or an unknown system, which a timed round does not open while OWN_SITE_HOLD is set.
  console.log(`  open questionnaires' job rows (the form engine's way, and the lane's gate) ${ids.length}: ${JSON.stringify(held)}`);
}

if (process.argv[1]?.endsWith("assesscover.mjs")) main().catch((e) => { console.error(`assesscover: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
