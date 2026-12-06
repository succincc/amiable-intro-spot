// ============================================================================
// journey.ts — the default journey, for the simplified panel: six steps from
// a new account to START, the preconditions START is held to, and the short
// activity feed shown once it is on. Pure: the facts come from the person's
// own rows (journey.server.ts), read with their own session.
//
//   1 account        signed in, and let in by the owner
//   2 resume         a resume on file (every application is written from it)
//   3 email          Gmail connected, as the address applications are sent as
//   4 preferences    what to look for and from where
//   5 confirm        name, email and phone, and every fact said on the
//                    person's behalf confirmed in the review (review.ts)
//   6 start          autopilot on (START switches on start.ts's STARTED)
//
// Nothing here sends, schedules or changes anything; it says what is true.
// ============================================================================

export type Standing = "owner" | "approved" | "pending" | "denied" | "unknown";

export type StepKey = "account" | "resume" | "email" | "preferences" | "confirm" | "start";

export type JourneyStep = {
  n: 1 | 2 | 3 | 4 | 5 | 6;
  key: StepKey;
  label: string;
  done: boolean;
  /** The first step not done: the one the page opens on. */
  current: boolean;
  /** One line, in the person's words: what is there, or what is missing. */
  detail: string;
  /** What is still missing, one short phrase each; empty when done. */
  missing: string[];
  /** The page where it is done today (the simplified pages may replace these). */
  to: "/settings" | "/review" | "/answers" | "/dashboard";
};

/** What the journey is read from. Booleans and counts only: no value of the record. */
export type JourneyFacts = {
  standing: Standing;
  profile: {
    exists: boolean;
    hasName: boolean;
    hasEmail: boolean;
    hasPhone: boolean;
    /** Characters of resume text on file (start.ts asks for more than 200). */
    resumeChars: number;
    hasResumeFile: boolean;
    /** A home the geo code can place: a city (or a geocoded point) with its state (placeOnFile). */
    hasPlace: boolean;
    /**
     * The two U.S. questions START asks once (the owner's decision 4b):
     * the person's own answer, or null where they have not said it
     * (provenance.ts unknown). Absent counts as not said.
     */
    workAuth?: { authorized: string | null; sponsorship: string | null };
    autopilot: boolean;
    autoReply: boolean;
  };
  mail: {
    connected: boolean;
    /** The connected mailbox is not the address applications are sent as. */
    mismatch: boolean;
    lastReadAt: string | null;
    connectedAt: string | null;
  };
  prefs: {
    exists: boolean;
    titles: number;
    /** "Remote ok" (default true): remote postings welcome. Never read as remote only. */
    remoteOk: boolean;
    /** The person's explicit choice of remote work only (search_config.remote_only, 20261203120000); false where absent. */
    remoteOnly?: boolean;
    /** Employment types chosen; null where every type is wanted (never filtered). */
    employmentTypes: string[] | null;
    radiusMiles: number | null;
    dailyCap: number | null;
  };
  review: {
    /** False where the database cannot yet say who said each answer. */
    ready: boolean;
    /** Facts and statements on file that the person has not confirmed. */
    factsToConfirm: number;
    /** Of those, ones that contradict another thing they said. */
    conflicting: number;
    /** Questions parked postings wait on (answered later, from the feed). */
    questionsWaiting: number;
    postingsWaiting: number;
  };
  /** Whether a writing key of their own is saved (optional, Advanced Settings); undefined where not known. */
  ownKey: boolean | undefined;
  /**
   * Kept for callers that still pass it; START no longer reads it. Nobody
   * brings a key: the shared free pool (provision.mjs) serves everyone, each
   * with a fair share, and where it is spent the engine works on without a
   * model (the record, the list's own lines; what needs writing waits).
   */
  mustHaveOwnKey?: boolean;
};

export const RESUME_MIN_CHARS = 200;

const STATE_IN_CITY = /[,\s]([A-Za-z]{2})\s*$/;
const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
const coordinate = (v: unknown) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));

/**
 * Whether the profile holds a home the geo code can place (the owner's
 * decision of 1 Dec 2026): a city, or a geocoded point, with its state —
 * "Edison, NJ" as the home city, or a home city beside a home state, or the
 * profile's own city and state. A city alone, or a state alone, is not one:
 * the readers keep on-site postings by the home state and measure by the
 * point (quick.mjs placeOf, discover.server.ts). Pure.
 */
export function placeOnFile(p: Record<string, unknown> | null | undefined): boolean {
  const q = p ?? {};
  const city = filled(q["home_city"]) || filled(q["city"]) || (coordinate(q["home_lat"]) && coordinate(q["home_lon"]));
  const state = STATE_IN_CITY.test(String(q["home_city"] ?? "").trim()) || filled(q["home_state"]) || filled(q["state"]);
  return city && state;
}

/** What a person without a placeable home is asked for. */
export const HOME_MISSING = "your home city and state (or choose remote only)";

/**
 * The two one-time U.S. questions (the owner's decision 4b of 1 Dec 2026),
 * asked apart and never combined into one inferred answer. A U.S. answer
 * answers no other country's question (screening.mjs aboutUS).
 */
export const WORK_AUTH_QUESTIONS = {
  work_authorized: "Are you currently authorized to work in the United States?",
  needs_sponsorship: "Will you now or in the future require employer sponsorship for employment authorization?",
} as const;

/** The two U.S. questions the person has not answered yet, in order. Pure. */
export function workAuthMissing(f: JourneyFacts): string[] {
  const w = f.profile.workAuth;
  return [
    ...(w?.authorized ? [] : [WORK_AUTH_QUESTIONS.work_authorized]),
    ...(w?.sponsorship ? [] : [WORK_AUTH_QUESTIONS.needs_sponsorship]),
  ];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The six steps, in order, each with what it still needs. */
export function journeySteps(f: JourneyFacts): JourneyStep[] {
  const accountIn = f.standing === "owner" || f.standing === "approved";
  const resumeIn = f.profile.resumeChars > RESUME_MIN_CHARS;
  const mailIn = f.mail.connected && !f.mail.mismatch;
  const prefsMissing = [
    ...(f.prefs.titles > 0 ? [] : ["at least one job title to look for"]),
    // "Remote ok" is everybody's default and never stands in for a home:
    // only the person's own choice of remote work only does (20261203120000).
    ...(f.profile.hasPlace || f.prefs.remoteOnly === true ? [] : [HOME_MISSING]),
  ];
  const contactMissing = [
    ...(f.profile.hasName ? [] : ["your full name"]),
    ...(f.profile.hasEmail ? [] : ["your email address"]),
    ...(f.profile.hasPhone ? [] : ["your phone number (a working U.S. number)"]),
  ];
  const confirmMissing = [
    ...contactMissing,
    ...workAuthMissing(f),
    ...(f.review.factsToConfirm > 0
      ? [
          `${plural(f.review.factsToConfirm, "fact")} we would otherwise assume for you${f.review.conflicting ? ` (${f.review.conflicting} contradicting another answer)` : ""}`,
        ]
      : []),
  ];
  // Running is autopilot: the switch every round and every Submit asks. The
  // replies switch (auto_reply) is START's too, but may be turned off on its
  // own in Advanced without stopping applications.
  const started = f.profile.autopilot;

  const steps: Array<Omit<JourneyStep, "current">> = [
    {
      n: 1,
      key: "account",
      label: "Your account",
      done: accountIn,
      detail: accountIn
        ? "signed in and approved"
        : f.standing === "pending"
          ? "your sign-up is waiting for the owner's approval"
          : f.standing === "denied"
            ? "this sign-up was not approved"
            : "access could not be checked; try again in a minute",
      missing: accountIn ? [] : ["the owner's approval"],
      to: "/dashboard",
    },
    {
      n: 2,
      key: "resume",
      label: "Upload your resume",
      done: resumeIn,
      detail: resumeIn
        ? "resume on file; every application is written from it"
        : f.profile.hasResumeFile
          ? "a file is uploaded but its text could not be read; upload a PDF or Word file with selectable text"
          : "every application is written from it",
      missing: resumeIn ? [] : ["a resume"],
      to: "/settings",
    },
    {
      n: 3,
      key: "email",
      label: "Connect your email",
      done: mailIn,
      detail: mailIn
        ? f.mail.lastReadAt
          ? "connected; confirmations, codes and replies are read from it"
          : "connected; its first reading is on the way"
        : f.mail.connected
          ? "the connected mailbox is not the address applications are sent as, so confirmations would never be seen"
          : "confirmations, verification codes and employers' replies arrive there",
      missing: mailIn
        ? []
        : [f.mail.connected ? "the mailbox applications are sent as" : "a connected Gmail account"],
      to: "/settings",
    },
    {
      n: 4,
      key: "preferences",
      label: "Employment preferences",
      done: prefsMissing.length === 0,
      detail: prefsMissing.length
        ? "what to look for, and from where"
        : `${plural(f.prefs.titles, "job title")}${f.prefs.employmentTypes?.length ? `, ${plural(f.prefs.employmentTypes.length, "employment type")}` : ", every employment type"}${f.prefs.remoteOnly ? ", remote only" : `${f.prefs.radiusMiles ? `, within ${f.prefs.radiusMiles} miles` : ""}${f.prefs.remoteOk ? ", remote welcome" : ""}`}`,
      missing: prefsMissing,
      to: "/settings",
    },
    {
      n: 5,
      key: "confirm",
      label: "Confirm your information",
      done: confirmMissing.length === 0,
      detail: confirmMissing.length
        ? "nothing is sent on your behalf that you have not said"
        : f.review.ready
          ? "confirmed; nothing is assumed for you"
          : "contact details on file",
      missing: confirmMissing,
      to: f.review.factsToConfirm > 0 ? "/review" : "/settings",
    },
    {
      n: 6,
      key: "start",
      label: "START",
      done: started,
      detail: started
        ? "on: finding, applying and answering every hour"
        : "one button switches everything on; STOP switches it off",
      missing: started ? [] : ["press START"],
      to: "/dashboard",
    },
  ];
  const first = steps.findIndex((s) => !s.done);
  return steps.map((s, i) => ({ ...s, current: i === first }));
}

export type Precondition = {
  key: StepKey | "aikey";
  met: boolean;
  why: string;
  /** For an unmet one: the step's name and each missing thing on its own, for a short bullet list. */
  label?: string;
  missing?: string[];
};

/**
 * What START is held to, each with why: steps 1 to 5, nothing else. A key
 * of one's own is never asked for (zero technical configuration): the shared
 * free pool serves every approved person with a fair share of it, and where
 * it is spent the engine carries on without a model. A person's own key,
 * where they choose to save one in Advanced Settings, only adds to their own
 * allowance.
 */
export function startPreconditions(f: JourneyFacts): Precondition[] {
  const steps = journeySteps(f).filter((s) => s.key !== "start");
  return steps.map((s) => ({
    key: s.key,
    met: s.done,
    why: s.done ? s.detail : `${s.label}: ${s.missing.join(", ")}`,
    ...(s.done ? {} : { label: s.label, missing: s.missing }),
  }));
}

export const canStart = (pre: Precondition[]) => pre.every((p) => p.met);

/**
 * What a person already running is asked to add, without being stopped:
 * START is held to the preconditions only when it is pressed, so somebody
 * who started before a precondition existed keeps running and is shown it
 * here instead (the owner's decision of 1 Dec 2026: a home city). Empty for
 * somebody not running (START itself says what is missing). Pure.
 */
export function stillToAdd(f: JourneyFacts): string[] {
  if (!f.profile.autopilot) return [];
  const out: string[] = [];
  if (!f.profile.hasPlace && f.prefs.remoteOnly !== true)
    out.push("Add your home city and state in Settings (or choose remote only): on-site jobs near you are found only once it is on file.");
  if (workAuthMissing(f).length)
    out.push("Answer two questions once: whether you are authorized to work in the United States, and whether you will need employer sponsorship. Applications that ask wait for your answer and go on by themselves once you give it; the rest are not held.");
  return out;
}

/** What START switches on and what STOP switches off, said plainly. */
export const START_SAYS =
  "Switches on: finding and applying every hour (up to your daily limit), replies to interview requests with your open times, a summary each morning, and an email to you for an interview, an assessment or an offer. Follow-up notes to employers stay off unless you switch them on.";
export const STOP_SAYS =
  "Switched off: no new application is sent and no reply goes out. A round already working stops before its next Submit. Postings keep being found and your mail keeps being read, so receipts are still matched; nothing is lost, and START carries on from here.";

// ---------------------------------------------------------------------------
// The activity feed.
// ---------------------------------------------------------------------------

export type FeedKind =
  | "sent"
  | "confirmed"
  | "question"
  | "more_info"
  | "handoff"
  | "uncertain"
  | "message"
  | "assessment"
  | "interview"
  | "offer";

export type FeedItem = {
  kind: FeedKind;
  /**
   * Who sent it, on a "sent" or "confirmed" item: "applynow" (the engine),
   * "you" (applied by the person themselves and recorded as such), or
   * "already" (the employer's page said an application was already there).
   */
  by?: SentBy;
  /** The person has something to do. */
  needsYou: boolean;
  at: string | null;
  title: string;
  /** The employer, as on the person's own posting; null where none. */
  employer: string | null;
  jobId: string | null;
  /** What to do, in the person's words; null where nothing. */
  action: string | null;
  /** Where the person does it: the posting's own page, or a panel page. */
  link: string | null;
  /**
   * One of the few things that cannot wait (urgent.ts): an interview
   * request, a link to pick an interview time, a message with a deadline.
   * These come first in the feed. Absent on everything else.
   */
  urgent?: true;
  /** For an urgent item: when it is wanted by, as the employer worded it and as a moment; and its notice, for "done". */
  dueText?: string | null;
  due?: string | null;
  noticeId?: string;
  /** On an item for one assessment: its id (assessments.id), the one key it is shown under. */
  assessmentId?: string;
};

export type FeedCounts = Record<FeedKind, number>;
/**
 * Applications that are on record and were not sent by ApplyNow: the
 * person's own (sent, and of those confirmed by the employer), and those an
 * employer's page said were already there. Never part of FeedCounts.sent.
 */
export type OtherCounts = { sentByYou: number; confirmedByYou: number; alreadyThere: number };

export type JobRow = {
  id: string;
  title: string | null;
  company: string | null;
  status: string | null;
  help_reason: string | null;
  send_hold?: string | null;
  /** jobs.apply_mode: how the application went (BY_HAND, FOUND_APPLIED), empty for the engine's own. */
  apply_mode?: string | null;
  applied_at: string | null;
  confirm_state: string | null;
  confirmed_at: string | null;
  updated_at: string | null;
  url: string | null;
  apply_url: string | null;
};
/** An open notice of something that cannot wait (urgent_notices), as the feed reads it. */
export type NoticeRow = {
  id: string;
  message_id: string | null;
  kind: string | null;
  asked: string | null;
  action: string | null;
  link: string | null;
  due_text: string | null;
  due_at: string | null;
  received_at: string | null;
  job_id: string | null;
};
export type EmailRow = {
  id: string;
  /** Present where the feed was read with it: joins a message to its notice. */
  message_id?: string | null;
  subject: string | null;
  category: string | null;
  reply_state: string | null;
  received_at: string | null;
  job_id: string | null;
};
export type AssessmentRow = {
  id: string;
  status: string | null;
  due_at: string | null;
  due_text: string | null;
  invited_at: string | null;
  link: string | null;
  job_id: string | null;
  provider: string | null;
};

/** help_reason values whose posting waits on a check or sign-in only the person can pass, in their own browser. */
export const HANDOFF_REASONS = ["captcha", "login"] as const;
/**
 * help_reason values of a posting the person may apply to themselves and then
 * record ("I applied" / "Not applying"): the two above, and a job board's
 * posting that is only ever applied to on the board itself (apply_yourself,
 * the "Apply yourself" list).
 */
export const BY_HAND_REASONS = [...HANDOFF_REASONS, "apply_yourself"] as const;

/**
 * Who sent an application, kept on the posting (jobs.apply_mode) and copied
 * into its "sent" event by the database:
 *   BY_HAND        the person applied themselves and said so (or a job
 *                  board's own receipt said they applied there). Never
 *                  counted as sent by ApplyNow.
 *   FOUND_APPLIED  the employer's page said an application was already
 *                  there; nothing was sent in that round, and by whom it
 *                  was first sent is not on record.
 *   ASSISTED       the optional extension's by-hand list: the person passed
 *                  the human check, the extension filled and pressed.
 * Empty (every row before this, and every send of the engine's): ApplyNow.
 */
export const BY_HAND = "by_hand";
export const FOUND_APPLIED = "found_applied";
export const ASSISTED = "assisted";
export type SentBy = "applynow" | "you" | "already";
export const sentBy = (j: { apply_mode?: string | null }): SentBy =>
  j.apply_mode === BY_HAND ? "you" : j.apply_mode === FOUND_APPLIED ? "already" : "applynow";
/** help_reason values whose posting waits on an answer from the person. */
export const QUESTION_REASONS = ["incomplete", "unknown_question", "private_detail"] as const;
/** The owner-approved words for a sent application later held for a question. */
export const MORE_INFO_LABEL = "Submitted — additional information needed";
const UNCERTAIN_REASONS = ["unconfirmed", "interrupted"];
const SENT = new Set(["applied", "interview", "offer", "rejected"]);

const clip = (s: string | null | undefined, n = 140) => {
  const t = String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const httpOnly = (u: string | null | undefined) =>
  /^https?:\/\//i.test(String(u ?? "")) ? String(u) : null;
const role = (j: JobRow) => clip(j.title) || "a posting";

/**
 * The essential feed after START: applications sent and confirmed, and the
 * few things that need the person: a question, a check only they can pass,
 * a send that may already have gone, an employer's message, an assessment,
 * an interview, an offer. What needs them comes first, then the newest.
 */
export function buildFeed(input: {
  jobs: JobRow[];
  emails: EmailRow[];
  assessments: AssessmentRow[];
  /** Questions to answer, and the postings answering those shown sends now (the review's counts). */
  questions: { waiting: number; postings: number };
  since: string;
  limit?: number;
  /** Open notices of what cannot wait; each replaces its message's ordinary item and comes first. */
  notices?: NoticeRow[];
}): { counts: FeedCounts; others: OtherCounts; items: FeedItem[] } {
  const items: FeedItem[] = [];
  const noticeOf = new Map((input.notices ?? []).filter((n) => n.message_id).map((n) => [String(n.message_id), n]));
  const shown = new Set<string>();
  const urgentItem = (n: NoticeRow, employer: string | null): FeedItem => {
    shown.add(n.id);
    const who = clip(employer, 60) || "An employer";
    return {
      kind: n.kind === "offer" ? "offer" : n.kind === "deadline" ? "message" : n.kind === "assessment" ? "assessment" : "interview",
      needsYou: true,
      at: n.received_at,
      title: clip(`${who} ${n.asked ?? "needs an answer"}`, 160),
      employer,
      jobId: n.job_id,
      action: clip(`${n.action ?? "Read it and answer"}${n.due_text ? ` (by ${clip(n.due_text, 40)})` : ""}`, 200),
      link: httpOnly(n.link) ?? "/inbox",
      urgent: true,
      dueText: n.due_text,
      due: n.due_at,
      noticeId: n.id,
    };
  };
  const byId = new Map(input.jobs.map((j) => [j.id, j]));
  const seenJob = new Set<string>();
  const after = (at: string | null) => Boolean(at) && String(at) >= input.since;

  for (const j of input.jobs) {
    if (seenJob.has(j.id)) continue;
    seenJob.add(j.id);
    const reason = String(j.help_reason ?? "");
    const status = String(j.status ?? "");
    if (status === "offer") {
      items.push({
        kind: "offer",
        needsYou: true,
        at: j.updated_at,
        title: `Offer: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action: "Read the offer and answer the employer",
        link: "/inbox",
      });
      continue;
    }
    if (status === "interview") {
      items.push({
        kind: "interview",
        needsYou: true,
        at: j.updated_at,
        title: `Interview: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action: "See the time and the brief",
        link: "/inbox",
      });
      continue;
    }
    // Owner-approved state (3 Dec): SENT (it has a send time) and later held for a question.
    // It stays one application (appstatus.ts, homestats.ts) and is listed here once, with this label.
    if (status === "needs_help" && j.applied_at && (QUESTION_REASONS as readonly string[]).includes(reason)) {
      items.push({
        kind: "more_info",
        needsYou: true,
        at: j.updated_at,
        title: `${MORE_INFO_LABEL}: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action: "Answer the question so the application can be completed",
        link: "/review",
      });
      continue;
    }
    if (
      status === "needs_help" &&
      (j.send_hold === "uncertain" || UNCERTAIN_REASONS.includes(reason))
    ) {
      items.push({
        kind: "uncertain",
        needsYou: true,
        at: j.updated_at,
        title: `May already be sent: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action: "Look for a receipt; it is never sent again unless you say so",
        link: "/dashboard",
      });
      continue;
    }
    if (status === "needs_help" && (HANDOFF_REASONS as readonly string[]).includes(reason)) {
      // Owner (5 Dec 2026): the person presses Start and answers employers, nothing else. A posting behind a human
      // check (or a sign-in ApplyNow could not make) is set aside and the next match applied to instead, so it is
      // listed as optional, never counted as waiting on the person.
      items.push({
        kind: "handoff",
        needsYou: false,
        at: j.updated_at,
        title: `Optional, ${reason === "login" ? "sign-in needed" : "human check"}: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action:
          reason === "login"
            ? "ApplyNow moved on to other jobs. If you want this one, sign in on the employer's site and apply, then tell us it is done"
            : "ApplyNow moved on to other jobs. If you want this one, open it, pass the check and apply, then tell us it is done",
        link: httpOnly(j.apply_url) ?? httpOnly(j.url),
      });
      continue;
    }
    if (status === "needs_help" && reason === "assessment") {
      // Shown from the invitation itself where one is on file.
      if (
        input.assessments.some(
          (a) => a.job_id === j.id && (a.status === "invited" || a.status === "reminded"),
        )
      )
        continue;
      items.push({
        kind: "assessment",
        needsYou: true,
        at: j.updated_at,
        title: `Assessment: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action: "Yours to take; open the posting",
        link: httpOnly(j.apply_url) ?? httpOnly(j.url),
      });
      continue;
    }
    if (
      SENT.has(status) &&
      j.confirm_state === "confirmed" &&
      after(j.confirmed_at ?? j.applied_at)
    ) {
      items.push({
        kind: "confirmed",
        by: sentBy(j),
        needsYou: false,
        at: j.confirmed_at ?? j.applied_at,
        title: `Confirmed by the employer: ${role(j)}${sentBy(j) === "you" ? " (you applied)" : ""}`,
        employer: j.company,
        jobId: j.id,
        action: null,
        link: null,
      });
      continue;
    }
    if (SENT.has(status) && after(j.applied_at)) {
      const who = sentBy(j);
      items.push({
        kind: "sent",
        by: who,
        needsYou: false,
        at: j.applied_at,
        // Said as it happened: an application the person made is never
        // shown as one ApplyNow sent.
        title:
          who === "you"
            ? `Applied by you: ${role(j)}`
            : who === "already"
              ? `Already with the employer: ${role(j)}`
              : `Applied: ${role(j)}`,
        employer: j.company,
        jobId: j.id,
        action: null,
        link: null,
      });
    }
  }

  if (input.questions.waiting > 0) {
    items.push({
      kind: "question",
      needsYou: true,
      at: null,
      title: `${plural(input.questions.waiting, "question")} to answer`,
      employer: null,
      jobId: null,
      // postings: what answering the questions shown sends now (review.ts unlockedByShown).
      action:
        input.questions.postings > 0
          ? `Answer once; ${plural(input.questions.postings, "application")} then go${input.questions.postings === 1 ? "es" : ""} out`
          : "Answer once; each application waiting on them goes out when all its questions are answered",
      link: "/review",
    });
  }

  for (const e of input.emails) {
    const cat = String(e.category ?? "");
    const job = e.job_id ? byId.get(e.job_id) : undefined;
    // What cannot wait is shown as that, whatever else the message is.
    const notice = e.message_id ? noticeOf.get(String(e.message_id)) : undefined;
    if (notice && notice.kind !== "assessment") {
      items.push(urgentItem(notice, job?.company ?? null));
      continue;
    }
    // An interview or offer already shown from its posting is not shown twice.
    if (
      (cat === "interview" || cat === "offer") &&
      job &&
      (job.status === "interview" || job.status === "offer")
    )
      continue;
    const state = String(e.reply_state ?? "none");
    if (cat === "action_needed" && (state === "sent" || state === "approved")) continue;
    if (cat !== "action_needed" && cat !== "interview" && cat !== "offer") continue;
    items.push({
      kind: cat === "offer" ? "offer" : cat === "interview" ? "interview" : "message",
      needsYou: true,
      at: e.received_at,
      title: clip(e.subject) || "A message from an employer",
      employer: job?.company ?? null,
      jobId: e.job_id,
      action:
        state === "draft"
          ? "A reply is drafted: read it and send it, or change it"
          : state === "failed"
            ? "A reply could not be sent: open it"
            : "Read it and answer",
      link: "/inbox",
    });
  }

  // A notice whose message the feed did not read (older than its window) is still shown.
  for (const n of input.notices ?? []) {
    if (shown.has(n.id) || n.kind === "assessment") continue;
    items.push(urgentItem(n, (n.job_id ? byId.get(n.job_id)?.company : null) ?? null));
  }

  // One item per assessment, however many times its row was read.
  const seenAssessment = new Set<string>();
  for (const a of input.assessments) {
    if (a.status !== "invited" && a.status !== "reminded") continue;
    if (!a.id || seenAssessment.has(a.id)) continue;
    seenAssessment.add(a.id);
    const job = a.job_id ? byId.get(a.job_id) : undefined;
    items.push({
      assessmentId: a.id,
      kind: "assessment",
      needsYou: true,
      at: a.invited_at,
      title: `Assessment${job ? `: ${role(job)}` : ""}${a.due_text ? ` (due ${clip(a.due_text, 40)})` : ""}`,
      employer: job?.company ?? null,
      jobId: a.job_id,
      action: "Yours to take; open the invitation",
      link: httpOnly(a.link) ?? "/inbox",
    });
  }

  const counts: FeedCounts = {
    sent: 0,
    confirmed: 0,
    question: 0,
    more_info: 0,
    handoff: 0,
    uncertain: 0,
    message: 0,
    assessment: 0,
    interview: 0,
    offer: 0,
  };
  // "sent" and "confirmed" are ApplyNow's own; what the person sent
  // themselves, and what was found already with the employer, are counted
  // apart and never added in.
  const others: OtherCounts = { sentByYou: 0, confirmedByYou: 0, alreadyThere: 0 };
  for (const i of items) {
    if ((i.kind === "sent" || i.kind === "confirmed") && i.by && i.by !== "applynow") {
      if (i.by === "you") others[i.kind === "sent" ? "sentByYou" : "confirmedByYou"] += 1;
      else others.alreadyThere += 1;
      continue;
    }
    counts[i.kind] += i.kind === "question" ? input.questions.waiting : 1;
  }
  items.sort(
    (a, b) =>
      // What cannot wait first, the soonest wanted first among those.
      Number(b.urgent === true) - Number(a.urgent === true) ||
      (a.urgent && b.urgent ? String(a.due ?? "9").localeCompare(String(b.due ?? "9")) : 0) ||
      Number(b.needsYou) - Number(a.needsYou) ||
      String(b.at ?? "9").localeCompare(String(a.at ?? "9")),
  );
  return { counts, others, items: items.slice(0, Math.max(1, input.limit ?? 50)) };
}

/**
 * How many things need the person: the ONE definition behind the Home nav badge, the "Needs your
 * attention" heading and getActivity's needsYou (attention.ts, attention.test.ts). Questions count as the
 * Questions page's unique questions; every other item counts once.
 */
export function needsYouTotal(counts: FeedCounts): number {
  return (
    counts.question +
    counts.more_info +
    // Hand-offs (a human check, a sign-in) are optional since 5 Dec 2026: ApplyNow moves on to the next match.
    counts.uncertain +
    counts.message +
    counts.assessment +
    counts.interview +
    counts.offer
  );
}

/**
 * The same total from the feed's items, as Home lists them: assessment rows read on their own
 * (openAssessments) replace the feed's assessment items, so nothing is counted twice.
 */
export function attentionCount(items: FeedItem[], questions: number, openAssessments: number): number {
  let n = openAssessments;
  let questionsCounted = false;
  for (const i of items) {
    if (!i.needsYou) continue;
    if (openAssessments > 0 && i.kind === "assessment") continue;
    if (i.kind === "question") {
      // The feed holds one question item; the questions are counted once whatever it holds.
      if (!questionsCounted) n += questions;
      questionsCounted = true;
      continue;
    }
    n += 1;
  }
  return n;
}
