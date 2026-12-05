// ============================================================================
// startprogress.ts — what ApplyNow is doing right now, after START, as three
// stages: Finding jobs, Checking fit, Applying. Pure: startprogress.server.ts
// reads the counts with the member's own session and hands them in; the Home
// card (start-progress.tsx) shows what deriveStages makes of them.
//
// The clock. START itself is not recorded anywhere (setRunning writes only the
// profile's switches), so the stages count from the start of the member's
// catch-up reading (runs kind "catch_up", written by the quick reader once a
// new or returning member's boards are first read) while that began within
// the last day or is still going; otherwise from the start of the member's
// own day ("today"). Every estimate is worded "about", never a promise.
// ============================================================================

const MIN = 60_000;
const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** A "running" apply round older than this is a row nobody closed, not a round at work. */
export const ROUND_FRESH_MS = 90 * MIN;
/** Reading samples kept for the observed pace, at most this old. */
export const SAMPLE_WINDOW_MS = 30 * MIN;

/** The latest catch-up reading (runs kind "catch_up"): boards read so far, of how many, postings saved. */
export type CatchUpRun = {
  status: string;
  /** Employer job boards read so far (runs.processed). */
  read: number;
  /** Boards to read in all (detail.total), where said. */
  total: number | null;
  /** Boards still to read (detail.left), where said. */
  left: number | null;
  /** Matching postings saved so far (runs.found). */
  found: number;
  startedAt: string;
  endedAt: string | null;
};

/** The latest application round (runs kind "apply"). */
export type ApplyRound = {
  status: string;
  processed: number;
  startedAt: string;
  endedAt: string | null;
};

/** What getStartProgress answers: counts only, never a posting, an employer or a person. */
export type ProgressCounts = {
  /** When the counts were read (the server's clock). */
  asOf: string;
  /** "start": counted since the catch-up reading began; "today": since the member's local midnight. */
  window: "start" | "today";
  since: string;
  catchUp: CatchUpRun | null;
  applyRound: ApplyRound | null;
  jobs: {
    /** Postings found in the window (found_at). */
    found: number;
    /** Of those, not yet checked for fit (status new). */
    unscored: number;
    /** Of those, held for the member's yes (status review). */
    review: number;
    /** Of those, set aside: not a fit, too far, or another reason (status skipped). */
    skipped: number;
    /** Lined up to apply to now (status queued; any time). */
    queued: number;
    /** Being applied to now (status applying; any time). */
    applying: number;
    /** Sent by ApplyNow in the window (applied_at; never the member's own or one found already there). */
    sent: number;
    /** Waiting on the member, parked in the window (needs_help, not sent; not the optional apply-yourself list). */
    needsYou: number;
  };
};

export type StageState = "done" | "active" | "waiting";
export type Stage = {
  key: "find" | "fit" | "apply";
  title: string;
  state: StageState;
  line: string;
  estimate: string | null;
  link: { to: "/jobs" | "/applications"; label: string } | null;
};
export type Progress = { sinceText: string; stages: Stage[] };
/** One reading of the catch-up's progress, kept by the page between refreshes for the observed pace. */
export type ReadSample = { at: number; read: number; startedAt: string };

const num = new Intl.NumberFormat("en-US");
const n = (x: number) => num.format(Math.max(0, Math.round(x)));
const plural = (k: number, one: string, many: string) => `${n(k)} ${k === 1 ? one : many}`;
const ms = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

/** The start of the member's local day (tzOffsetMinutes: the browser's getTimezoneOffset()). */
export function localMidnight(now: number, tzOffsetMinutes = 0): number {
  const off = tzOffsetMinutes * MIN;
  const local = new Date(now - off);
  local.setUTCHours(0, 0, 0, 0);
  return local.getTime() + off;
}

/** Which window the counts are for, and from when (see the clock above). */
export function progressWindow(
  catchUp: Pick<CatchUpRun, "status" | "startedAt"> | null,
  now: number,
  tzOffsetMinutes = 0,
): { window: "start" | "today"; since: string } {
  const began = ms(catchUp?.startedAt);
  if (
    catchUp &&
    began !== null &&
    began <= now &&
    (catchUp.status === "running" || now - began < DAY)
  )
    return { window: "start", since: new Date(began).toISOString() };
  return { window: "today", since: new Date(localMidnight(now, tzOffsetMinutes)).toISOString() };
}

/** "about 25 min", "about an hour", "about 3 hours": a duration as an estimate, never a promise. */
export function aboutDuration(msLeft: number): string {
  const min = msLeft / MIN;
  if (!Number.isFinite(min) || min < 0) return "";
  if (min < 1.5) return "about a minute";
  if (min < 10) return `about ${Math.round(min)} min`;
  if (min < 52.5) return `about ${Math.round(min / 5) * 5} min`;
  if (min < 90) return "about an hour";
  const h = min / 60;
  if (h < 23.5) return `about ${Math.round(h)} hours`;
  return "about a day or more";
}

/** "just now", "12 min ago", "about 3 hours ago". */
export function agoText(msAgo: number): string {
  const min = Math.max(0, msAgo) / MIN;
  if (min < 1) return "just now";
  if (min < 60) return `${Math.floor(min)} min ago`;
  const h = Math.round(min / 60);
  return h === 1 ? "about an hour ago" : `about ${h} hours ago`;
}

/** The samples to keep after a new reading: the same catch-up, the last half hour, oldest first, at most 40. */
export function rememberSample(
  samples: ReadSample[],
  c: Pick<ProgressCounts, "asOf" | "catchUp">,
): ReadSample[] {
  const at = ms(c.asOf);
  if (!c.catchUp || at === null) return [];
  const mine = samples.filter(
    (s) => s.startedAt === c.catchUp?.startedAt && at - s.at <= SAMPLE_WINDOW_MS && s.at < at,
  );
  return [...mine, { at, read: c.catchUp.read, startedAt: c.catchUp.startedAt }].slice(-40);
}

/**
 * Boards read per millisecond: observed between an earlier sample of the same catch-up (at most half an hour old)
 * and now, where boards were read in between; otherwise the average since the reading began (its waits between
 * rounds included). Null where nothing has been read yet.
 */
export function readingRate(c: CatchUpRun, now: number, prev?: ReadSample | null): number | null {
  if (prev && prev.startedAt === c.startedAt) {
    const span = now - prev.at;
    const delta = c.read - prev.read;
    if (delta > 0 && span >= 10_000 && span <= SAMPLE_WINDOW_MS) return delta / span;
  }
  const began = ms(c.startedAt);
  if (began === null || c.read <= 0) return null;
  const elapsed = now - began;
  return elapsed >= MIN ? c.read / elapsed : null;
}

const STARTING_UP = "Starting up — your first employers are being read now.";

/** The three stages from the counts. `prev`: an earlier sample of the same catch-up, for the observed pace. */
export function deriveStages(c: ProgressCounts, opts: { prev?: ReadSample | null } = {}): Progress {
  const now = ms(c.asOf) ?? Date.now();
  const j = c.jobs;
  const cu = c.window === "start" ? c.catchUp : null;
  const checked = Math.max(0, j.found - j.unscored);
  const notFit = Math.min(checked, j.skipped);
  const fits = Math.max(0, checked - notFit - j.review);
  // With no reading under way: no postings today and no round in the last day is a member who has just pressed START.
  const roundAt = ms(c.applyRound?.startedAt);
  const startingUp = j.found === 0 && (roundAt === null || now - roundAt > DAY);

  // 1. Finding jobs.
  let find: Stage;
  const seePostings = j.found > 0 ? ({ to: "/jobs", label: "See postings" } as const) : null;
  if (cu) {
    const total = cu.total ?? (cu.left !== null ? cu.read + cu.left : null);
    const left = cu.left ?? (total !== null ? Math.max(0, total - cu.read) : null);
    const saved = Math.max(cu.found, 0);
    if (cu.status === "done") {
      find = {
        key: "find",
        title: "Finding jobs",
        state: "done",
        line: `Read all ${n(total ?? cu.read)} employer job boards · ${plural(saved, "matching posting", "matching postings")}`,
        estimate: "Now watching them for new postings.",
        link: seePostings,
      };
    } else if (cu.read === 0 && saved === 0 && j.found === 0) {
      find = {
        key: "find",
        title: "Finding jobs",
        state: "active",
        line: STARTING_UP,
        estimate: total
          ? `${n(total)} employer job boards to read; time left shows once the first are read.`
          : "Time left shows once the first boards are read.",
        link: null,
      };
    } else {
      const reading = total !== null ? `${n(cu.read)} of ${n(total)}` : n(cu.read);
      const rate = cu.status === "running" ? readingRate(cu, now, opts.prev) : null;
      const estimate =
        cu.status !== "running"
          ? "Paused; reading picks up on the next round, usually within about an hour."
          : left === 0
            ? "Finishing up."
            : rate && left !== null
              ? `${aboutDuration(left / rate).replace(/^a/, "A")} left at the current pace.`
              : "Time left shows after a few more boards.";
      find = {
        key: "find",
        title: "Finding jobs",
        state: "active",
        line: `Reading ${reading} employer job boards · ${plural(saved, "matching posting", "matching postings")} so far`,
        estimate,
        link: seePostings,
      };
    }
  } else if (j.found > 0) {
    find = {
      key: "find",
      title: "Finding jobs",
      state: "done",
      line: `Watching your employers · ${plural(j.found, "new posting", "new postings")} today`,
      estimate: null,
      link: seePostings,
    };
  } else if (startingUp) {
    find = {
      key: "find",
      title: "Finding jobs",
      state: "active",
      line: STARTING_UP,
      estimate: "First postings usually show up within about an hour.",
      link: null,
    };
  } else {
    find = {
      key: "find",
      title: "Finding jobs",
      state: "active",
      line: "Watching your employers · no new postings yet today",
      estimate: "Busy employers are read about every hour, quieter ones less often.",
      link: null,
    };
  }

  // 2. Checking fit.
  const fitParts = [
    `${n(checked)} checked`,
    plural(fits, "good fit", "good fits"),
    ...(j.review > 0 ? [`${n(j.review)} for your yes`] : []),
    ...(notFit > 0 ? [`${n(notFit)} not a fit`] : []),
  ];
  let fit: Stage;
  if (j.found === 0) {
    fit = {
      key: "fit",
      title: "Checking fit",
      state: "waiting",
      line: "Starts as soon as postings arrive.",
      estimate: "Usually within about 15 minutes of them arriving.",
      link: null,
    };
  } else if (j.unscored > 0) {
    fit = {
      key: "fit",
      title: "Checking fit",
      state: "active",
      line: [...fitParts.slice(0, 2), `${n(j.unscored)} waiting`, ...fitParts.slice(2)].join(" · "),
      estimate: "Waiting postings are usually checked within about 15 minutes.",
      link: null,
    };
  } else {
    fit = {
      key: "fit",
      title: "Checking fit",
      state: "done",
      line: fitParts.join(" · "),
      estimate: null,
      link: null,
    };
  }

  // 3. Applying.
  const roundLive =
    c.applyRound?.status === "running" && roundAt !== null && now - roundAt < ROUND_FRESH_MS;
  const inProgress = j.applying > 0 || roundLive;
  const applyParts = [
    ...(j.applying > 0 ? [`${n(j.applying)} in progress`] : []),
    `${n(j.sent)} sent`,
    ...(j.needsYou > 0 ? [`${n(j.needsYou)} ${j.needsYou === 1 ? "needs" : "need"} you`] : []),
    ...(j.queued > 0 ? [`${n(j.queued)} lined up`] : []),
  ];
  const seeApplications =
    j.sent > 0 ? ({ to: "/applications", label: "See applications" } as const) : null;
  const firstWithin =
    "First applications usually go out within about an hour of the first good fits.";
  let apply: Stage;
  if (inProgress) {
    apply = {
      key: "apply",
      title: "Applying",
      state: "active",
      line: applyParts.join(" · "),
      estimate:
        j.queued > 0
          ? "About 2 minutes each; lined-up postings go in this round or the next."
          : "About 2 minutes each.",
      link: seeApplications,
    };
  } else if (j.queued > 0) {
    apply = {
      key: "apply",
      title: "Applying",
      state: "waiting",
      line: applyParts.join(" · "),
      estimate: j.sent > 0 ? "The next round usually starts within a few hours." : firstWithin,
      link: seeApplications,
    };
  } else if (j.sent > 0 || j.needsYou > 0) {
    apply = {
      key: "apply",
      title: "Applying",
      state: "done",
      line: applyParts.join(" · "),
      estimate: null,
      link: seeApplications,
    };
  } else if (fits > 0) {
    apply = {
      key: "apply",
      title: "Applying",
      state: "waiting",
      line: "Good fits found; applying starts with the next round.",
      estimate: firstWithin,
      link: null,
    };
  } else if (j.found > 0 && j.unscored === 0) {
    apply = {
      key: "apply",
      title: "Applying",
      state: "waiting",
      line: "No good fits yet; applying starts when one is found.",
      estimate: null,
      link: null,
    };
  } else {
    apply = {
      key: "apply",
      title: "Applying",
      state: "waiting",
      line: "Starts once good fits are found.",
      estimate: firstWithin,
      link: null,
    };
  }

  const began = ms(c.since);
  const sinceText =
    c.window === "start" && began !== null ? `Started ${agoText(now - began)}` : "Today";
  return { sinceText, stages: [find, fit, apply] };
}
