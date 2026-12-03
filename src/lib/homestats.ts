// ============================================================================
// homestats.ts: the Home dashboard's numbers (GENESIS, GEN-PANEL, 3 Dec 2026),
// from the member's own records only. Pure: homestats.server.ts reads the
// rows with the member's own session (row-level security) and hands them in.
// Definitions (docs/genesis/panel.md "Stats definitions"):
//
//   application (submitted)  a posting the engine sent: jobs.status applied /
//                            interview / offer / rejected with applied_at set,
//                            and not the person's own (apply_mode by_hand) nor
//                            found already with the employer (found_applied);
//                            dated by applied_at. Those two are counted on
//                            their own (byYou, alreadyThere), never as sent.
//   confirmed                of the applications, the employer's receipt was
//                            matched (confirm_state confirmed); dated by
//                            confirmed_at.
//   interview / offer /      the employer's answer, from the posting's own
//   rejected                 status history (job_events), one per posting;
//                            the posting's current status where the history
//                            is not there.
//   no response              an application still at "applied": no interview,
//                            offer or rejection on record.
//   attempts / uncertain     NEVER applications: an attempt is a run that
//                            took a posting in hand; an uncertain send is one
//                            that may have gone but whose Submit was not seen
//                            to land (help_reason unconfirmed / interrupted,
//                            send_hold uncertain). Each is reported on its own.
//
// Rates are of the applications in the range, with a 95% Wilson interval, and
// "too few to tell" under MIN_FOR_RATE applications.
// ============================================================================

export type Range = "today" | "7d" | "30d" | "all";
export const RANGES: readonly Range[] = ["today", "7d", "30d", "all"];
export const MIN_FOR_RATE = 20;

// needs_help with applied_at: SENT, then held for more information (owner-approved, 3 Dec). It is one
// application, counted once; appstatus.ts names it "Submitted — additional information needed".
const SENT = new Set(["applied", "interview", "offer", "rejected", "needs_help"]);
const NOT_OURS = new Set(["by_hand", "found_applied"]);
const UNCERTAIN = new Set(["unconfirmed", "interrupted"]);

export type StatJob = {
  id: string;
  status: string | null;
  apply_mode?: string | null;
  applied_at: string | null;
  confirm_state: string | null;
  confirmed_at: string | null;
  help_reason?: string | null;
  send_hold?: string | null;
};
export type StatEvent = { job_id: string; kind: string; at: string };

/** The start of the range (inclusive), or null for "all". `tzOffsetMinutes`: the browser's getTimezoneOffset(). */
export function rangeStart(range: Range, now: number, tzOffsetMinutes = 0): number | null {
  if (range === "all") return null;
  const off = tzOffsetMinutes * 60_000;
  const local = new Date(now - off);
  local.setUTCHours(0, 0, 0, 0);
  const todayStart = local.getTime() + off;
  const days = range === "today" ? 0 : range === "7d" ? 6 : 29;
  return todayStart - days * 86_400_000;
}

/** The member's local calendar day (YYYY-MM-DD) of an instant. */
export function dayOf(at: string | number, tzOffsetMinutes = 0): string {
  const t = typeof at === "number" ? at : Date.parse(at);
  return new Date(t - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** A 95% Wilson interval for k of n, or null where n is 0. */
export function wilson(k: number, n: number): { low: number; high: number } | null {
  if (!(n > 0)) return null;
  const z = 1.959964;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  const r = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1000) / 1000;
  return { low: r(c - h), high: r(c + h) };
}

export type Rate = { of: number; count: number; rate: number | null; interval: { low: number; high: number } | null; tooFewToTell: boolean };
export function rateOf(count: number, of: number): Rate {
  const tooFew = of < MIN_FOR_RATE;
  return { of, count, rate: of > 0 ? Math.round((count / of) * 1000) / 1000 : null, interval: wilson(count, of), tooFewToTell: tooFew };
}

export type DayPoint = { day: string; submitted: number; confirmed: number; interviews: number; offers: number; rejections: number };

export type HomeStats = {
  range: Range;
  since: string | null;
  until: string;
  running: boolean | null;
  applications: {
    /** Sent by ApplyNow in the range (never an attempt, never an uncertain send). */
    submitted: number;
    /** Of all applications, the employer's receipt matched in the range. */
    confirmed: number;
    /** The person's own applications, recorded as theirs ("I applied"); never in submitted. */
    byYou: number;
    /** Found already with the employer when the posting was opened; never in submitted. */
    alreadyThere: number;
    /** Of submitted: sent, then held for more information (in submitted once, never twice). */
    moreInfo: number;
  };
  /** NEVER applications; labelled on their own. */
  notApplications: {
    /** Times a run took a posting in hand in the range (job_events attempted); null where the history is not readable. */
    attempts: number | null;
    /** Sends that may have gone but were not seen to land, now: never resent, never counted as sent. */
    uncertainNow: number;
  };
  employer: { interviews: number; offers: number; rejections: number };
  /** Of the applications submitted in the range, where each stands now. */
  outcomes: { submitted: number; confirmed: number; interview: number; offer: number; rejected: number; noResponse: number };
  rates: { confirmed: Rate; response: Rate; interview: Rate; offer: Rate };
  series: DayPoint[];
  /** This range against the one before it, of the same length; null for "all", or too few to tell. */
  trend: { previousSubmitted: number; change: number | null; tooFewToTell: boolean } | null;
  needsYou: { total: number; questions: number; assessments: number; signIns: number; humanChecks: number; uncertain: number };
  /** Where a number could not be read in full (a history not there, a list cut at its limit). */
  notes: string[];
};

export function computeHomeStats(input: {
  range: Range;
  now: number;
  tzOffsetMinutes?: number;
  jobs: StatJob[];
  /** interview / offer / rejected / attempted rows; null where job_events could not be read. */
  events: StatEvent[] | null;
  attempts: number | null;
  running: boolean | null;
  needs: { questions: number; assessments: number; signIns: number; humanChecks: number };
  notes?: string[];
}): HomeStats {
  const tz = input.tzOffsetMinutes ?? 0;
  const start = rangeStart(input.range, input.now, tz);
  const inRange = (at: string | null | undefined) => {
    if (!at) return false;
    const t = Date.parse(at);
    return Number.isFinite(t) && (start === null || t >= start) && t <= input.now;
  };
  const prevStart = start === null ? null : start - (input.now - start);
  const inPrev = (at: string | null | undefined) => {
    if (!at || start === null || prevStart === null) return false;
    const t = Date.parse(at);
    return t >= prevStart && t < start;
  };

  const series = new Map<string, DayPoint>();
  const point = (at: string) => {
    const d = dayOf(at, tz);
    let p = series.get(d);
    if (!p) series.set(d, (p = { day: d, submitted: 0, confirmed: 0, interviews: 0, offers: 0, rejections: 0 }));
    return p;
  };

  const seen = new Set<string>();
  const ours = (j: StatJob) => !NOT_OURS.has(String(j.apply_mode ?? ""));
  const sent = (j: StatJob) => SENT.has(String(j.status ?? "")) && Boolean(j.applied_at);
  let submitted = 0;
  let moreInfo = 0;
  let byYou = 0;
  let alreadyThere = 0;
  let confirmed = 0;
  let previousSubmitted = 0;
  let uncertainNow = 0;
  const submittedIds = new Set<string>();
  const outcomes = { submitted: 0, confirmed: 0, interview: 0, offer: 0, rejected: 0, noResponse: 0 };
  for (const j of input.jobs) {
    if (!j?.id || seen.has(j.id)) continue;
    seen.add(j.id);
    const status = String(j.status ?? "");
    if (status === "needs_help" && !j.applied_at && (UNCERTAIN.has(String(j.help_reason ?? "")) || j.send_hold === "uncertain")) uncertainNow++;
    if (!sent(j)) continue;
    if (inRange(j.applied_at)) {
      if (j.apply_mode === "by_hand") byYou++;
      else if (j.apply_mode === "found_applied") alreadyThere++;
      else {
        submitted++;
        submittedIds.add(j.id);
        point(j.applied_at as string).submitted++;
        outcomes.submitted++;
        if (j.confirm_state === "confirmed") outcomes.confirmed++;
        if (status === "interview") outcomes.interview++;
        else if (status === "offer") outcomes.offer++;
        else if (status === "rejected") outcomes.rejected++;
        else outcomes.noResponse++;
        if (status === "needs_help") moreInfo++;
      }
    }
    if (ours(j) && inPrev(j.applied_at)) previousSubmitted++;
    if (ours(j) && j.confirm_state === "confirmed" && inRange(j.confirmed_at)) {
      confirmed++;
      point(j.confirmed_at as string).confirmed++;
    }
  }

  // The employer's answers: one per posting and kind, dated by the move.
  const employer = { interviews: 0, offers: 0, rejections: 0 };
  const field = { interview: "interviews", offer: "offers", rejected: "rejections" } as const;
  if (input.events) {
    const once = new Set<string>();
    for (const e of input.events) {
      const f = field[e.kind as keyof typeof field];
      if (!f || !inRange(e.at)) continue;
      const k = `${e.job_id}:${e.kind}`;
      if (once.has(k)) continue;
      once.add(k);
      employer[f]++;
      point(e.at)[f]++;
    }
  } else {
    // No history readable: the postings' current status, without a date of the move.
    for (const j of input.jobs) {
      const f = field[String(j.status ?? "") as keyof typeof field];
      if (f && submittedIds.has(j.id)) employer[f]++;
    }
  }

  const responded = outcomes.interview + outcomes.offer + outcomes.rejected;
  const trendFew = start === null || (submitted < 10 && previousSubmitted < 10);
  const needs = input.needs;
  return {
    range: input.range,
    since: start === null ? null : new Date(start).toISOString(),
    until: new Date(input.now).toISOString(),
    running: input.running,
    applications: { submitted, confirmed, byYou, alreadyThere, moreInfo },
    notApplications: { attempts: input.attempts, uncertainNow },
    employer,
    outcomes,
    rates: {
      confirmed: rateOf(outcomes.confirmed, outcomes.submitted),
      response: rateOf(responded, outcomes.submitted),
      interview: rateOf(outcomes.interview + outcomes.offer, outcomes.submitted),
      offer: rateOf(outcomes.offer, outcomes.submitted),
    },
    series: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)),
    trend:
      start === null
        ? null
        : { previousSubmitted, change: trendFew ? null : submitted - previousSubmitted, tooFewToTell: trendFew },
    needsYou: {
      total: needs.questions + needs.assessments + needs.signIns + needs.humanChecks + uncertainNow,
      questions: needs.questions,
      assessments: needs.assessments,
      signIns: needs.signIns,
      humanChecks: needs.humanChecks,
      uncertain: uncertainNow,
    },
    notes: input.notes ?? [],
  };
}
