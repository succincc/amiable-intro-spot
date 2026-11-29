// ============================================================================
// assessment.ts — an assessment from invitation to done, in pure functions:
// whether a message says one was completed, when one is due as a date, when
// to remind, and practice material that costs nothing to give (written here,
// not asked of a model). The invitation itself is read by moments.ts
// (provider, kind, deadline in its own words, AI rule); the record and the
// reminders are moments.server.ts (assessmentsMoveOn).
// ============================================================================

import type { AssessmentType } from "@/lib/moments";

/** Whether a message says an assessment was completed or received. */
export function assessmentDone(
  subject: string | null | undefined,
  body: string | null | undefined,
): boolean {
  const t = `${subject ?? ""}\n${body ?? ""}`.replace(/\s+/g, " ");
  if (
    !/\b(assessment|test|questionnaire|survey|interview|challenge|exercise|evaluation)\b/i.test(t)
  )
    return false;
  // A reminder to finish is not a finish.
  if (
    /\b(not yet (?:completed|finished|started)|reminder|still (?:need|waiting|pending)|have not (?:completed|finished)|haven'?t (?:completed|finished)|incomplete|expires?|due (?:by|on))\b/i.test(
      t,
    )
  )
    return false;
  // "Your HireVue interview has been completed", "Assessment complete", "We received your completed assessment".
  if (
    /\byour [\w' -]{0,40}?(?:assessment|test|interview|questionnaire|survey|responses?|answers|submission|results?) (?:is|was|are|were|has been|have been) (?:now |successfully )?(?:complete|completed|submitted|received|recorded|finished)\b/i.test(
      t,
    ) ||
    /^[^\n]{0,60}\b(?:assessment|test|interview|questionnaire|survey) (?:is )?complete(?:d)?\b/i.test(String(subject ?? "")) ||
    /\b(?:(?:we have|we've|we) received your completed|your results (?:have been|were) (?:sent|shared|submitted|forwarded)|thank(?:s| you) for (?:recording|sending|sharing) your (?:video|answers|responses|interview)|completion (?:confirmation|receipt))\b/i.test(
      t,
    )
  )
    return true;
  return /\b(thank you for (?:completing|taking|finishing|submitting)|thanks for (?:completing|taking|finishing|submitting)|(?:we have|we've) received your (?:assessment|test|responses?|answers|submission|video|questionnaire)|your (?:assessment|test|responses?|submission|questionnaire|video interview) (?:is|was|has been) (?:complete|completed|submitted|received)|successfully (?:completed|submitted)|you (?:have|'ve) (?:completed|finished|submitted) (?:the|your|an?) )/i.test(
    t,
  );
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/**
 * A deadline in an invitation's own words ("December 3", "72 hours", "within
 * 5 days", "12/3") as a moment, counted from when the invitation arrived.
 * A date is taken as the end of that day. Null when it cannot be read.
 */
export function dueAt(due: string | null | undefined, received: Date): Date | null {
  const d = String(due ?? "")
    .trim()
    .toLowerCase();
  if (!d) return null;
  const span = d.match(/(\d{1,3})\s*(business days?|days?|hours?|weeks?)/);
  if (span) {
    const n = Number(span[1]);
    const unit = span[2]!;
    const days = unit.startsWith("hour")
      ? n / 24
      : unit.startsWith("week")
        ? n * 7
        : unit.startsWith("business")
          ? Math.ceil((n * 7) / 5)
          : n;
    return new Date(received.getTime() + days * 86_400_000);
  }
  const named = d.match(
    new RegExp(
      `(${MONTHS.map((m) => m.slice(0, 3)).join("|")})[a-z]*\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`,
    ),
  );
  const numeric = d.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  let month = -1;
  let day = 0;
  let year: number | null = null;
  if (named) {
    month = MONTHS.findIndex((m) => m.startsWith(named[1]!));
    day = Number(named[2]);
    year = named[3] ? Number(named[3]) : null;
  } else if (numeric) {
    month = Number(numeric[1]) - 1;
    day = Number(numeric[2]);
    year = numeric[3] ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3]) : null;
  }
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  let when = new Date(Date.UTC(year ?? received.getUTCFullYear(), month, day, 23, 59));
  // "December 3" read in late December means next year's.
  if (year === null && when.getTime() < received.getTime() - 7 * 86_400_000)
    when = new Date(Date.UTC(received.getUTCFullYear() + 1, month, day, 23, 59));
  return when;
}

/** Whether to remind now: due within a day, not yet past, not reminded, not done. */
export function reminderWanted(
  a: { status: string; due_at: string | null; reminded_at: string | null },
  now: Date,
): boolean {
  if (a.status !== "invited" || a.reminded_at || !a.due_at) return false;
  const left = Date.parse(a.due_at) - now.getTime();
  return left > 0 && left <= 24 * 3_600_000;
}

/**
 * Practice for an assessment of this kind: worked examples of the format,
 * written here (no model, no cost). Never the employer's own questions, and
 * nothing for a personality questionnaire, which has no right answers to
 * practise.
 */
export function practiceFor(
  kind: AssessmentType | string,
  provider: string | null | undefined,
): Array<{ q: string; a: string }> {
  const p = String(provider ?? "").toLowerCase();
  if (kind === "personality") return [];
  if (kind === "recorded_interview") {
    return [
      {
        q: "Tell us about a time you solved a problem at work that others had missed.",
        a: "Situation, what you did yourself, and the result with a number if there is one: about a minute and a half.",
      },
      {
        q: "Describe a time you dealt with a difficult customer or colleague.",
        a: "Keep it about what you did, not about them; end with what changed.",
      },
      {
        q: "Why do you want this role?",
        a: "Two things from the posting that match what you have done, and one thing you want to learn there.",
      },
    ];
  }
  if (kind === "skills_exam" && /coding/.test(p)) {
    return [
      {
        q: "Given a list of numbers, return the two that add up to a target.",
        a: "A map from value to index in one pass: for each number, check whether target minus it was seen.",
      },
      {
        q: "Reverse the words in a sentence without reversing the letters.",
        a: "Split on spaces, reverse the list, join with single spaces; trim repeated spaces first.",
      },
    ];
  }
  if (kind === "skills_exam") {
    return [
      {
        q: "A shirt costs $40 after a 20% discount. What was the original price?",
        a: "$50: the discounted price is 80% of the original, and 40 / 0.8 = 50.",
      },
      {
        q: "Which word does not belong: apple, banana, carrot, cherry?",
        a: "Carrot: the others are fruit.",
      },
      {
        q: "2, 6, 12, 20, 30, ? — what comes next?",
        a: "42: the gaps grow by 2 (4, 6, 8, 10, 12).",
      },
      {
        q: "If 5 workers pack 100 boxes in 4 hours, how many boxes do 8 workers pack in 3 hours?",
        a: "120: one worker packs 5 boxes an hour, so 8 × 3 × 5 = 120.",
      },
      { q: "SLOW is to FAST as QUIET is to ?", a: "LOUD: each pair are opposites." },
    ];
  }
  return [];
}

/**
 * Whether an invitation lets anyone but the candidate complete the
 * assessment — a separate question from whether AI tools may be used while
 * the candidate does it. "permitted" needs the invitation to say in so many
 * words that someone (or something) else may complete it on the candidate's
 * behalf; leave to use AI is never read as leave to hand the assessment
 * over. "prohibited" is any statement that the candidate must do it
 * personally. Silence is "not stated", which is treated as prohibited
 * everywhere this is acted on.
 */
export function delegationPolicy(text: string | null | undefined): {
  stance: "permitted" | "prohibited" | "not stated";
  quote: string | null;
} {
  const sentences = String(text ?? "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/);
  const personal =
    /\b(?:(?:must|should|needs? to|has to|is to|are to) be (?:completed|taken|done|answered) (?:by you|by the candidate|yourself|personally|alone|independently|on your own)|(?:complete|take|do|answer) (?:it|this|the (?:assessment|test|questionnaire|exercise)) (?:yourself|personally|on your own|independently|alone)|your own (?:work|answers|responses)|without (?:outside )?(?:help|assistance)|no one else|nobody else|not (?:be )?(?:completed|taken) (?:by|on behalf of) (?:anyone|someone|another|a third party)|(?:do not|don'?t|must not|may not) (?:share|let anyone|have someone|ask someone)|by the candidate (?:only|alone)|only by the candidate|personally complete)\b/i;
  const behalf =
    /\b(?:on your behalf|on behalf of the candidate|by (?:someone|another person|a representative|an agent|an assistant|a third party|a recruiter|a delegate))\b/i;
  const may =
    /\b(?:may|can|is (?:allowed|permitted|acceptable)|are (?:allowed|permitted)|permits?|allows?)\b/i;
  const negated = /\b(?:not|never|no one|nobody|cannot|can'?t|prohibit|forbid)\b/i;
  for (const s of sentences)
    if (personal.test(s)) return { stance: "prohibited", quote: s.trim().slice(0, 240) };
  // "may not be completed on your behalf", "nobody may submit it for you":
  // any sentence that speaks of someone else doing it and says no.
  for (const s of sentences)
    if (behalf.test(s) && negated.test(s))
      return { stance: "prohibited", quote: s.trim().slice(0, 240) };
  for (const s of sentences) {
    if (
      behalf.test(s) &&
      may.test(s) &&
      /\b(?:complete|completed|take|taken|submit|submitted)\b/i.test(s) &&
      !negated.test(s)
    )
      return { stance: "permitted", quote: s.trim().slice(0, 240) };
  }
  return { stance: "not stated", quote: null };
}
