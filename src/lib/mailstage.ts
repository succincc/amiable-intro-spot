// ============================================================================
// mailstage.ts — where one application stands after it was sent, from its own
// mail, and the one next step (Workstream 17: the lifecycle after submission).
//
//   stageOf({ app, mail, now, zone, assessments })  -> Stage
//
// Pure: no database, no network, no sending. The existing mechanisms do the
// acting, each behind its own switches (docs/COMMS.md): receipts
// (spreadReceipts), replies (replykind.ts: acknowledge, scheduling,
// verified_facts, interview_details, follow_up, offer_details), scheduling
// (schedprefs.ts, calendar.server.ts free/busy, booking.server.ts, held),
// immediate notices (urgent.server.ts), assessments (assessagent.ts,
// assessexec.mjs: only with the employer's written permission for both AI help
// and delegation), outreach (outreach.mjs), calling (caller.ts: optional, paid,
// OFF). This says, for the panel and for those mechanisms, what the mail
// shows and what is next — and who must do it.
//
// What it never does: accept or decline an offer, agree to anything, write
// as the candidate, complete an assessment, or follow up more than once.
// A follow-up after silence is only ever "eligible" here: whether anything is
// sent is the person's switch (outreach / the follow_up reply kind) and the
// panel's limits. Where the person must take part (an interview, an offer,
// an assessment that is theirs), the step is a direct, minimal hand-off: the
// one thing to do, by when, and the link the employer gave.
//
// Mail is untrusted text: read only by the fixed rules (mailtransition.ts).
// ============================================================================

import { deadlineOf } from "./deadline.ts";
import { classifyMessage, type MailClass } from "./mailtransition.ts";
import { assessmentLink, bookingLink, meetingLink, statedTime } from "./moments.ts";

export type StageName =
  | "sent" // pressed, nothing back yet
  | "confirmed" // a receipt from the employer
  | "in_review" // an update with no decision
  | "assessment" // an assessment asked for
  | "interview_requested" // an invitation, no time agreed in the mail
  | "interview_scheduled" // a time stated (or confirmed) for an interview
  | "offer" // an offer of employment
  | "rejected" // a no, or the job withdrawn
  | "closed"; // the job withdrawn (kept apart from a no for counting)

export type NextStep =
  | { kind: "none"; who: "nobody"; why: string }
  | { kind: "wait"; who: "employer"; why: string; until: string | null }
  | {
      kind: "follow_up_eligible";
      who: "program";
      why: string;
      /** Only through the person's own switch (outreach or the follow_up reply kind); once. */
      gate: "the person's follow-up switch, once per application";
    }
  | {
      kind: "handoff";
      who: "person";
      what: "choose_time" | "attend_interview" | "complete_assessment" | "decide_offer" | "reply";
      why: string;
      due: string | null;
      link: string | null;
    };

export type Stage = {
  stage: StageName;
  /** The message the stage rests on (its id), or null for "sent". */
  evidence: string | null;
  /** When the employer last wrote; null when it never has. */
  lastHeard: string | null;
  next: NextStep;
  /** Readings by class, for counting. */
  seen: Partial<Record<MailClass, number>>;
};

export type StageMail = {
  message_id: string;
  direction?: string | null;
  subject?: string | null;
  body?: string | null;
  received_at?: string | null;
  /** A stored category, when the caller has one and no words (the reading is preferred). */
  category?: string | null;
};

export type StageInput = {
  app: { status?: string | null; applied_at?: string | null; submitted_at?: string | null };
  /** This application's own mail only (both directions). */
  mail: StageMail[];
  now: Date;
  zone?: string;
  /** The person's own follow-ups already sent for this application (outreach rows, follow_up replies). */
  followUpsSent?: number;
  /** Assessments of this application already completed (assessments.completed_by set). */
  assessmentsDone?: number;
};

const DAY = 86_400_000;
/** Silence after a receipt (or the press) before one polite check-in is eligible. */
export const FOLLOW_UP_AFTER_DAYS = 14;
/** After this long with nothing, the application is left to wait: no second nudge. */
export const QUIET_AFTER_DAYS = 45;

const t = (iso?: string | null) => {
  const x = Date.parse(String(iso ?? ""));
  return Number.isFinite(x) ? x : NaN;
};

const RANK: Record<StageName, number> = {
  sent: 0,
  confirmed: 1,
  in_review: 2,
  assessment: 3,
  interview_requested: 4,
  interview_scheduled: 5,
  offer: 9,
  rejected: 8,
  closed: 8,
};

/** Where an application stands, from its own mail. Pure. */
export function stageOf(input: StageInput): Stage {
  const zone = input.zone ?? "America/New_York";
  const now = input.now;
  const inbound = input.mail
    .filter((m) => (m.direction ?? "in") === "in")
    .map((m) => ({ m, at: t(m.received_at), r: classifyMessage(m.subject, m.body) }))
    .sort((a, b) => (a.at || 0) - (b.at || 0));
  const seen: Partial<Record<MailClass, number>> = {};
  for (const x of inbound) seen[x.r.cls] = (seen[x.r.cls] ?? 0) + 1;
  const hiring = inbound.filter(
    (x) =>
      x.r.cls !== "other" && x.r.cls !== "verification_code" && x.r.cls !== "recruiter_inquiry",
  );
  const lastHeard = hiring.length ? (hiring[hiring.length - 1]!.m.received_at ?? null) : null;

  // The decisive end states first: an offer outranks everything; then the latest of a no and an interview.
  const offer = [...hiring].reverse().find((x) => x.r.cls === "offer" && x.r.confidence === "high");
  if (offer) {
    const text = `${offer.m.subject ?? ""}\n${offer.m.body ?? ""}`;
    const due = deadlineOf(text, new Date(offer.at || now.getTime()), zone);
    return {
      stage: "offer",
      evidence: offer.m.message_id,
      lastHeard,
      seen,
      next: {
        kind: "handoff",
        who: "person",
        what: "decide_offer",
        why: "an offer is the person's own decision: the program never accepts, declines or negotiates it",
        due: due?.at ? due.at.toISOString() : null,
        link: null,
      },
    };
  }
  const decisive = hiring.filter(
    (x) =>
      x.r.confidence === "high" && ["rejection", "position_closed", "interview"].includes(x.r.cls),
  );
  const lastNo = [...decisive]
    .reverse()
    .find((x) => x.r.cls === "rejection" || x.r.cls === "position_closed");
  const lastInterview = [...decisive].reverse().find((x) => x.r.cls === "interview");
  if (
    lastNo &&
    (!lastInterview || lastNo.at >= lastInterview.at) &&
    (lastNo.r.strong || !lastInterview)
  ) {
    return {
      stage: lastNo.r.cls === "position_closed" ? "closed" : "rejected",
      evidence: lastNo.m.message_id,
      lastHeard,
      seen,
      next: { kind: "none", who: "nobody", why: "the employer has decided; nothing is sent" },
    };
  }
  if (lastInterview) {
    const text = `${lastInterview.m.subject ?? ""}\n${lastInterview.m.body ?? ""}`;
    const when = statedTime(text, zone, new Date(lastInterview.at || now.getTime()));
    if (when && when.getTime() > now.getTime()) {
      return {
        stage: "interview_scheduled",
        evidence: lastInterview.m.message_id,
        lastHeard,
        seen,
        next: {
          kind: "handoff",
          who: "person",
          what: "attend_interview",
          why: "an interview is the person's own: the program never attends or speaks for them",
          due: when.toISOString(),
          link: meetingLink(text),
        },
      };
    }
    if (!when) {
      return {
        stage: "interview_requested",
        evidence: lastInterview.m.message_id,
        lastHeard,
        seen,
        next: {
          kind: "handoff",
          who: "person",
          what: "choose_time",
          why: "a time is the person's to choose; the scheduling reply offers only times their availability, preferences and calendar allow, and books nothing without both of their switches",
          due: null,
          link: bookingLink(text),
        },
      };
    }
    // A stated time already past: the interview happened (or was missed); the employer decides next.
  }
  const assessment = [...hiring].reverse().find((x) => x.r.cls === "assessment");
  if (
    assessment &&
    (input.assessmentsDone ?? 0) === 0 &&
    (!lastInterview || assessment.at > lastInterview.at)
  ) {
    const text = `${assessment.m.subject ?? ""}\n${assessment.m.body ?? ""}`;
    const due = deadlineOf(text, new Date(assessment.at || now.getTime()), zone);
    return {
      stage: "assessment",
      evidence: assessment.m.message_id,
      lastHeard,
      seen,
      next: {
        kind: "handoff",
        who: "person",
        what: "complete_assessment",
        why: "the person's own unless the employer permits both AI help and delegation in writing (the assessment agent decides, with the words as evidence)",
        due: due?.at ? due.at.toISOString() : null,
        link: assessmentLink(text),
      },
    };
  }

  // No decision and nothing asked of the person: wait, and at most one check-in after a long silence.
  const best = hiring.reduce<{ name: StageName; id: string | null }>(
    (acc, x) => {
      const name: StageName | null =
        x.r.cls === "status_update"
          ? "in_review"
          : x.r.cls === "receipt"
            ? "confirmed"
            : lastInterview && x === lastInterview
              ? "interview_requested"
              : null;
      return name && RANK[name] >= RANK[acc.name] ? { name, id: x.m.message_id } : acc;
    },
    { name: "sent", id: null },
  );
  const sentAt = t(input.app.submitted_at ?? input.app.applied_at);
  const since = Math.max(
    Number.isFinite(t(lastHeard)) ? t(lastHeard) : -Infinity,
    Number.isFinite(sentAt) ? sentAt : -Infinity,
  );
  const silentDays = Number.isFinite(since) ? (now.getTime() - since) / DAY : NaN;
  let next: NextStep = {
    kind: "wait",
    who: "employer",
    why: "the employer has the application; nothing is asked of the person",
    until: Number.isFinite(since)
      ? new Date(since + FOLLOW_UP_AFTER_DAYS * DAY).toISOString()
      : null,
  };
  if ((input.followUpsSent ?? 0) > 0)
    next = {
      kind: "wait",
      who: "employer",
      why: "one check-in was already sent for this application: never a second",
      until: null,
    };
  else if (
    Number.isFinite(silentDays) &&
    silentDays >= FOLLOW_UP_AFTER_DAYS &&
    silentDays < QUIET_AFTER_DAYS &&
    best.name !== "sent"
  )
    next = {
      kind: "follow_up_eligible",
      who: "program",
      why: `${Math.floor(silentDays)} days without word since the employer last wrote`,
      gate: "the person's follow-up switch, once per application",
    };
  else if (Number.isFinite(silentDays) && silentDays >= QUIET_AFTER_DAYS)
    next = {
      kind: "wait",
      who: "employer",
      why: "a long silence: left to wait, no nudge",
      until: null,
    };
  return { stage: best.name, evidence: best.id, lastHeard, seen, next };
}
