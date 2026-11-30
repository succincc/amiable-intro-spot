/**
 * Whether discovery may save what it finds, decided from its own record.
 *
 * Discovery beyond the known systems (discover.mjs) starts by reporting
 * only: it reads, counts, and saves no posting. The owner approved saving
 * once report-only runs had been validated (29 Nov). This is that
 * validation, written down as a rule a run applies to itself, so that
 * saving does not wait on a setting nobody can reach, and does not start on
 * anybody's say-so either.
 *
 * A kind of source STARTS saving only when its last report rounds, as
 * recorded in discovery_rounds, show all of:
 *   - at least two report rounds for the kind, the newest within 36 hours
 *   - at least one posting eligible for this person (title, age, type,
 *     place) across them
 *   - and that its rounds are sound:
 *       no reader stopped by an error of its own, and no run recorded as
 *       stopped (crashed 0);
 *       the robots file kept to: every address asked was checked against
 *       its site's file first and none asked that a file forbade
 *       (violations 0), never more than two requests at once to a host;
 *       failures (no answer, a server's error, a list that could not be
 *       read) at most a quarter of what was asked, and answers asking it
 *       to slow down at most a tenth.
 * A kind that is saving GOES ON saving while its rounds stay sound; one
 * that stops being sound goes back to reporting and has to earn it again.
 *
 * Each kind is judged on its own, so a new reader whose first rounds find
 * nothing, or whose list turns out not to read, never saves, whatever the
 * others do.
 *
 * Three settings, in order:
 *   1. a run started by hand may ask for "report" (save nothing) or "save"
 *      (the owner's own act: it saves whatever the gate says, and says so);
 *   2. DISCOVER_SAVE=false is the off switch: report only, whatever else;
 *   3. otherwise the shipped default decides what a passing kind does:
 *      WHEN_VALIDATED below. "report" keeps every run report-only;
 *      "save" (as shipped) lets a kind that passes the gate save.
 *
 * Pure.
 */

/**
 * THE SWITCH. What a kind of source does once its report rounds pass the
 * gate: "report" (save nothing) or "save". One line to change.
 *
 * "save" since 30 Nov 2026: the security migration (20261130160000) is
 * published and verified, and the owner approved saving once report-only
 * rounds validate. The gate still decides, kind by kind: a kind saves only
 * after two sound report rounds of its own with something eligible in them,
 * and goes back to reporting when its rounds stop being sound. The
 * repository variable DISCOVER_SAVE=false still turns all of it off.
 */
export const WHEN_VALIDATED = "save";

/** The rule's numbers. */
export const GATE = {
  rounds: 4, // the rounds looked at, newest first
  minRounds: 2,
  newestWithinH: 36,
  windowH: 96,
  minEligible: 1,
  maxFailShare: 0.25,
  maxLimitedShare: 0.1,
  maxPerHost: 2,
};

const HOUR = 3_600_000;
const n = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const at = (r) => Date.parse(r?.started_at ?? "");

/**
 * The kinds of source a round's record holds. Each kind's count carries the
 * run's own audit (`run`: what the gate it ran under counted). A run that
 * stopped leaves a record with nothing but "stopped", which is not a kind.
 */
export const kindsOf = (round) => Object.keys(round?.by_source ?? {}).filter((k) => k !== "stopped");
/** The run's own audit, as a kind's count carries it; null for a record written before the gate. */
export const auditOf = (round, kind) => { const a = round?.by_source?.[kind]?.run; return a && typeof a === "object" ? a : null; };
/** What a kind did in a round: its own mode where the record says, else the round's. */
export const modeOf = (round, kind) => round?.by_source?.[kind]?.mode ?? round?.mode ?? "report";

/**
 * The gate, for every kind seen in the rounds given.
 *
 *   rounds  discovery_rounds rows of one person: { started_at, mode, by_source }
 *
 * Answers { kinds: { kind: { pass, saving, why: [what failed], rounds
 * (audited, judged), unaudited (written before the gate, not counted),
 * eligible, asked, fail_share } }, rounds: how many were looked at }.
 */
export function gateFor(rounds, { now = Date.now(), gate = GATE } = {}) {
  const recent = (rounds ?? [])
    .filter((r) => Number.isFinite(at(r)) && now - at(r) <= gate.windowH * HOUR && now - at(r) >= -HOUR)
    .sort((a, b) => at(b) - at(a));
  // A run that stopped writes a record with nothing but that: it counts
  // against every kind for as long as it is among the newest rounds.
  const stopped = recent.slice(0, gate.rounds).some((r) => n(r.by_source?.stopped?.crashed) > 0);
  const kinds = {};
  for (const kind of new Set(recent.flatMap(kindsOf))) {
    // A round written before the gate carries no audit of its own: it is
    // evidence of nothing, either way, so it is not counted (30 Nov: the
    // round of 29 Nov 21:00, unaudited, failed every kind as "a round
    // without the run's own audit" for as long as it stayed among the four
    // newest, whatever the audited rounds after it showed: 5 eligible at
    // 12:30 on the 30th). Only audited rounds are judged; two are needed.
    const withKind = recent.filter((r) => n(r.by_source?.[kind]?.sources) > 0);
    const mine = withKind.filter((r) => auditOf(r, kind)).slice(0, gate.rounds);
    const unaudited = withKind.slice(0, gate.rounds).filter((r) => !auditOf(r, kind)).length;
    const reports = mine.filter((r) => modeOf(r, kind) === "report");
    const saving = mine.length > 0 && modeOf(mine[0], kind) === "save";
    const why = [];
    const sum = (list, f) => list.reduce((a, r) => a + n(f(r.by_source[kind], auditOf(r, kind))), 0);
    if (!mine.length && unaudited) why.push("only rounds without the run's own audit (written before the gate): not counted");
    else if (!mine.length || now - at(mine[0]) > gate.newestWithinH * HOUR) why.push(`no round within ${gate.newestWithinH} h`);
    // Sound: judged on every audited recent round, saving or not.
    const audited = mine;
    if (stopped || sum(mine, (t) => t.crashed)) why.push("a reader or a run stopped by an error");
    if (sum(mine, (t, run) => run?.violations)) why.push("an address asked that a robots file forbade");
    if (audited.some((r) => n(auditOf(r, kind).robots_asked) === 0 && n(auditOf(r, kind).requests) > 0)) why.push("requests made with no robots file consulted");
    if (audited.some((r) => n(auditOf(r, kind).max_per_host) > gate.maxPerHost)) why.push(`more than ${gate.maxPerHost} requests at once to a host`);
    const asked = sum(mine, (t) => t.asked);
    const failed = sum(mine, (t) => n(t.failed) + n(t.unreadable));
    const limited = sum(mine, (t) => t.limited);
    const failShare = asked ? failed / asked : 0;
    if (failShare > gate.maxFailShare) why.push(`failures ${Math.round(failShare * 100)}% of what was asked (at most ${Math.round(gate.maxFailShare * 100)}%)`);
    if (asked && limited / asked > gate.maxLimitedShare) why.push(`asked to slow down on ${Math.round((limited / asked) * 100)}% of requests`);
    // To start: the report rounds' own evidence.
    const eligible = sum(reports, (t) => t.eligible);
    if (!saving) {
      if (reports.length < gate.minRounds) why.push(`${reports.length} report round(s), ${gate.minRounds} needed`);
      if (eligible < gate.minEligible) why.push("no eligible posting in its report rounds");
    }
    kinds[kind] = { pass: why.length === 0, saving, why, rounds: mine.length, unaudited, eligible, asked, fail_share: Math.round(failShare * 1000) / 1000 };
  }
  return { kinds, rounds: Math.min(recent.length, gate.rounds), stopped };
}

/**
 * What this run does.
 *
 *   asked           "auto" (a scheduled run), "report" or "save" (by hand)
 *   off             the off switch (DISCOVER_SAVE=false)
 *   whenValidated   WHEN_VALIDATED, or the checks' own value
 *   gate            gateFor()'s answer
 *
 * Answers { mode: "report" | "save", saves: null (every kind) or a list of
 * the kinds that save, why }.
 */
export function decideMode({ asked = "auto", off = false, whenValidated = WHEN_VALIDATED, gate = null } = {}) {
  if (off) return { mode: "report", saves: [], why: "switched off (DISCOVER_SAVE=false)" };
  if (asked === "report") return { mode: "report", saves: [], why: "asked to report only" };
  if (asked === "save") return { mode: "save", saves: null, why: "asked to save, by hand" };
  const passing = Object.entries(gate?.kinds ?? {}).filter(([, v]) => v.pass).map(([k]) => k).sort();
  if (whenValidated !== "save") return { mode: "report", saves: [], why: `report only as shipped (${passing.length} kind(s) of source pass the gate)` };
  if (!passing.length) return { mode: "report", saves: [], why: "no kind of source passes the gate yet" };
  return { mode: "save", saves: passing, why: `the gate passes for ${passing.length} kind(s) of source` };
}

/** Whether a kind saves under a decision. */
export const savesKind = (decision, kind) => decision?.mode === "save" && (decision.saves === null || decision.saves.includes(kind));
