// ============================================================================
// mailtransition.ts — one message, read and judged: the pure API the mailbox
// catch-up (agent RES: cursor, durable message ids, downtime reconciliation)
// and the reconciler (mailreconcile.mjs) call to learn what a message is and
// what, if anything, it may do to an application's status.
//
//   classifyMessage(subject, body)   what the message is (the corpus's classes)
//   decideTransition(input)          what it may do, with its evidence
//
// The mechanism (which messages, when, exactly once) is the caller's; the
// judgement is here. No database, no clock, no network: the same input gives
// the same answer, so a catch-up after downtime and the live reading agree.
//
// A STATUS MOVES ONLY ON EVIDENCE. Three things, all required:
//   1. a classified message: a reading of high confidence by the fixed rules
//      (classify.server.ts), in a class that decides something (rejection,
//      position_closed -> rejected; interview -> interview; offer -> offer);
//   2. a matched application, on firm evidence only (mailstatus.ts
//      placeDecisive: its conversation, its requisition number, its title, or
//      the only application at that employer), never moved from one
//      application to another;
//   3. the precedence: offer > interview > rejected > applied / waiting
//      (mailstatus.ts ruling for a rejection; below for interview and offer).
// Anything short of that is no change. Where the message plainly matters but
// the evidence does not settle it (several applications at one employer, a
// soft no against an interview, an interview after a rejection, a low
// confidence reading of hiring mail), the answer is "flag": no change, and
// the reason, for the person.
//
// ACCOUNT ISOLATION. The caller passes one person's mail and applications.
// An application or a message carrying another person's user_id is never a
// candidate: it is set aside and counted, never matched.
//
// Mail is untrusted text: nothing in it is followed, only read by fixed rules.
// ============================================================================

import {
  classifyEmail,
  emailKind,
  rejectionOf,
  type Category,
  type Kind,
} from "./classify.server.ts";
import { placeDecisive, ruling, type App, type Basis, type Mail } from "./mailstatus.ts";

/** What a message is, in the classes the labelled corpus uses (loadtest/mail-corpus*.mjs). */
export type MailClass =
  | "rejection"
  | "position_closed"
  | "receipt"
  | "status_update"
  | "interview"
  | "recruiter_inquiry"
  | "assessment"
  | "verification_code"
  | "offer"
  | "action_needed"
  | "other";

export type Reading = {
  cls: MailClass;
  category: Category;
  kind: Kind;
  why: string;
  confidence: "high" | "low";
  /** For a rejection: said in a strong phrasing (only that closes an interview); spoke of an interview held. */
  strong: boolean;
  afterInterview: boolean;
};

/** The corpus class of a category and kind (the same map as mailaudit.mjs classOf). */
export function classOf(
  category: string | null | undefined,
  kind: string | null | undefined,
): MailClass {
  switch (String(category ?? "")) {
    case "rejection":
      return kind === "position_closed" ? "position_closed" : "rejection";
    case "confirmation":
      return kind === "status_update" ? "status_update" : "receipt";
    case "interview":
      return kind === "recruiter_inquiry" ? "recruiter_inquiry" : "interview";
    case "offer":
      return "offer";
    case "action_needed":
      if (kind === "assessment") return "assessment";
      if (kind === "verification_code") return "verification_code";
      if (kind === "acknowledgement") return "receipt";
      if (kind === "status_update") return "status_update";
      return "action_needed";
    default:
      return kind === "status_update" ? "status_update" : "other";
  }
}

/** One message read by the fixed rules. */
export function classifyMessage(subject?: string | null, body?: string | null): Reading {
  const v = classifyEmail(subject, body);
  const kind = emailKind(v.category, subject, body);
  const no = v.category === "rejection" ? rejectionOf(subject, body) : null;
  return {
    cls: classOf(v.category, kind),
    category: v.category,
    kind,
    why: v.why,
    confidence: v.confidence,
    strong: no ? no.strong : false,
    afterInterview: no ? no.afterInterview : false,
  };
}

/** The status a class may move an application to; null for every class that decides nothing. */
export function targetOf(cls: MailClass): "rejected" | "interview" | "offer" | null {
  if (cls === "rejection" || cls === "position_closed") return "rejected";
  if (cls === "interview") return "interview";
  if (cls === "offer") return "offer";
  return null;
}

export type TransitionInput = {
  mail: Mail & { user_id?: string | null; to_addr?: string | null; kind?: string | null };
  /** The person's applications (any status); one person's only. */
  apps: Array<App & { user_id?: string | null }>;
  /** The mailbox's person (user id). Rows of anyone else are set aside. */
  owner?: string | null;
  /** The person's own address: mail they sent is never evidence. */
  own?: string | null;
  /** The applications other messages of its conversation are filed under. */
  threadJobs?: string[];
  /** The chosen application's other inbound messages (category, received_at, message_id). */
  history?: Array<{
    category?: string | null;
    received_at?: string | null;
    message_id?: string | null;
  }>;
  /** When the chosen application was last moved to interview (job_events), where known. */
  interviewAt?: string | null;
  /** When the chosen application was last moved to rejected (job_events), where known. */
  rejectedAt?: string | null;
  /** A reading already made (the caller's own, e.g. a stored one); read here when absent. */
  reading?: Reading;
};

export type Action = "move" | "file" | "flag" | "none";

export type Evidence = {
  by: string;
  message_id: string;
  class: MailClass;
  kind: Kind;
  rule: string;
  basis: Basis | null;
  placement: string;
  from: string;
  to: string;
  after_interview: boolean;
  strong: boolean;
  mail_at: string | null;
  confidence: "high" | "medium";
};

export type Transition = {
  message_id: string;
  reading: Reading;
  action: Action;
  /** The application it is about (firm evidence only), or null. */
  job_id: string | null;
  basis: Basis | null;
  placement: string;
  from: string | null;
  to: string | null;
  /** Why this action, in fixed words (never words of the message). */
  reason: string;
  /** For a move: everything it rests on, for the event row of that move. */
  evidence: Evidence | null;
  /** Rows of another person set aside (never candidates). */
  isolated: number;
};

const SENT = new Set(["applied", "needs_help"]);
const ms = (iso?: string | null) => {
  const x = Date.parse(String(iso ?? ""));
  return Number.isFinite(x) ? x : NaN;
};

/**
 * What one inbound message may do. Pure. `by` names the caller in the
 * evidence (the ingest, the catch-up, the reconciler).
 */
export function decideTransition(input: TransitionInput, by = "mailtransition"): Transition {
  const { mail } = input;
  const owner = input.owner ?? mail.user_id ?? null;
  const reading = input.reading ?? classifyMessage(mail.subject, mail.body);
  const base = {
    message_id: mail.message_id,
    reading,
    job_id: null as string | null,
    basis: null as Basis | null,
    placement: "",
    from: null as string | null,
    to: null as string | null,
    evidence: null as Evidence | null,
    isolated: 0,
  };
  // Isolation first: a message of another person is not this person's to judge.
  if (owner && mail.user_id && mail.user_id !== owner)
    return { ...base, action: "none", reason: "another person's message" };
  const apps = input.apps.filter((a) => !owner || !a.user_id || a.user_id === owner);
  base.isolated = input.apps.length - apps.length;

  // Mail the person sent, and the program's own notices, are never evidence.
  const sender = String(mail.from_addr ?? "")
    .trim()
    .toLowerCase();
  const ownAddr = String(input.own ?? "")
    .trim()
    .toLowerCase();
  if (
    (sender && ownAddr && sender === ownAddr) ||
    (sender &&
      sender ===
        String(mail.to_addr ?? "")
          .trim()
          .toLowerCase())
  )
    return { ...base, action: "none", reason: "sent by the person" };
  if (/^\s*(?:applypilot|applynow):/i.test(String(mail.subject ?? "")))
    return { ...base, action: "none", reason: "the program's own notice" };

  const to = targetOf(reading.cls);
  if (!to) {
    // Receipts, updates, assessments, codes, inquiries: filed, no status here
    // (receipt matching and the assessment agent own what they do).
    if (reading.cls === "other")
      return { ...base, action: "none", reason: "not about an application" };
    if (reading.cls === "recruiter_inquiry")
      return {
        ...base,
        job_id: null,
        action: "file",
        reason: "a recruiter's first word: filed with no application",
      };
    return {
      ...base,
      job_id: mail.job_id ?? null,
      action: "file",
      reason: `a ${reading.cls.replace("_", " ")}: no status change`,
    };
  }
  if (reading.confidence !== "high")
    return {
      ...base,
      action: "flag",
      reason: "a low-confidence reading of mail that would decide something",
    };

  const place = placeDecisive(
    mail,
    apps,
    (input.threadJobs ?? []).filter((j) => apps.some((a) => a.id === j)),
  );
  base.basis = place.basis;
  base.placement = place.why;
  // Never moved from one application to another.
  if (mail.job_id && place.id && place.id !== mail.job_id)
    return {
      ...base,
      job_id: mail.job_id,
      action: "flag",
      reason: "filed under one application, the evidence names another",
    };
  if (mail.job_id && !place.id && apps.some((a) => a.id === mail.job_id))
    return {
      ...base,
      job_id: mail.job_id,
      action: "flag",
      reason: `filed under an application the evidence does not name (${place.why})`,
    };
  if (!place.id) {
    if (place.candidates > 1)
      return {
        ...base,
        action: "flag",
        reason: "several applications at this employer, the message names none",
      };
    return {
      ...base,
      action: "file",
      reason: "names no employer applied to: filed with no application",
    };
  }
  const app = apps.find((a) => a.id === place.id)!;
  base.job_id = app.id;
  const status = String(app.status ?? "");
  base.from = status;
  const at = mail.received_at ?? null;
  const confidence: "high" | "medium" = place.basis === "only" ? "medium" : "high";
  const move = (toStatus: string, reason: string, afterInterview = false): Transition => ({
    ...base,
    action: "move",
    to: toStatus,
    reason,
    evidence: {
      by,
      message_id: mail.message_id,
      class: reading.cls,
      kind: reading.kind,
      rule: reading.why,
      basis: place.basis,
      placement: place.why,
      from: status,
      to: toStatus,
      after_interview: afterInterview,
      strong: reading.strong,
      mail_at: at,
      confidence,
    },
  });

  if (to === "rejected") {
    const r = ruling(
      app,
      at,
      input.history ?? [],
      input.interviewAt ?? null,
      mail.message_id,
      reading.strong,
    );
    if (r.to === "rejected")
      return move(
        "rejected",
        r.afterInterview
          ? "a rejection after interview, newer than every interview message"
          : "a rejection of a sent application",
        r.afterInterview,
      );
    if (r.held === "already rejected")
      return { ...base, action: "file", reason: "already rejected" };
    if (
      r.held === "an offer stands" ||
      r.held.startsWith("a softer wording") ||
      r.held === "the rejection's time is not known"
    )
      return { ...base, action: "flag", reason: r.held };
    return { ...base, action: "file", reason: r.held };
  }

  if (to === "interview") {
    if (SENT.has(status)) return move("interview", "an interview for a sent application");
    if (status === "interview") return { ...base, action: "file", reason: "already at interview" };
    if (status === "offer") return { ...base, action: "file", reason: "an offer stands" };
    if (status === "rejected") {
      // An employer coming back after a no happens, but so does an old
      // invitation read late: the person decides.
      const newer =
        Number.isFinite(ms(at)) &&
        Number.isFinite(ms(input.rejectedAt)) &&
        ms(at) > ms(input.rejectedAt);
      return {
        ...base,
        action: "flag",
        reason: newer
          ? "an interview after a rejection: for the person"
          : "an interview older than (or undated against) the rejection",
      };
    }
    return { ...base, action: "none", reason: "not an application that was sent" };
  }

  // Offer.
  if (SENT.has(status) || status === "interview")
    return move("offer", "an offer for this application");
  if (status === "offer") return { ...base, action: "file", reason: "already an offer" };
  if (status === "rejected")
    return {
      ...base,
      action: "flag",
      reason: "an offer for an application on file as rejected: for the person",
    };
  return { ...base, action: "none", reason: "not an application that was sent" };
}

/**
 * One move per application at most, from several decisions: an offer over
 * everything; otherwise the most recent of an interview and a rejection (a
 * rejection after an interview closes it). An interview newer than a
 * rejection of the same application is never a move: it is flagged for the
 * person, as decideTransition does against a status already rejected.
 */
export function oneMoveEach(moves: Transition[]): { moves: Transition[]; flagged: Transition[] } {
  const byJob = new Map<string, Transition[]>();
  for (const m of moves) {
    if (m.action !== "move" || !m.job_id || !m.to) continue;
    (byJob.get(m.job_id) ?? byJob.set(m.job_id, []).get(m.job_id)!).push(m);
  }
  const out: Transition[] = [];
  const flagged: Transition[] = [];
  for (const list of byJob.values()) {
    const offer = list
      .filter((m) => m.to === "offer")
      .sort((a, b) => ms(b.evidence?.mail_at) - ms(a.evidence?.mail_at))[0];
    if (offer) {
      out.push(offer);
      continue;
    }
    const latest = [...list].sort((a, b) => ms(b.evidence?.mail_at) - ms(a.evidence?.mail_at))[0]!;
    const earlierNo = list.some(
      (m) => m.to === "rejected" && ms(m.evidence?.mail_at) < ms(latest.evidence?.mail_at),
    );
    if (latest.to === "interview" && earlierNo) {
      flagged.push({
        ...latest,
        action: "flag",
        to: null,
        evidence: null,
        reason: "an interview after a rejection: for the person",
      });
      continue;
    }
    out.push(latest);
  }
  return { moves: out, flagged };
}
