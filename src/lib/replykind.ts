// ============================================================================
// replykind.ts — which few kinds of employer mail may be answered without the
// person reading the reply first, what such a reply says, and nothing more.
//
// Six kinds, each switched on by the person on its own (reply_switches,
// migration 20261129160000), each off until they do:
//
//   acknowledge         "thank you, received" to a message that asks for that
//                       and nothing else
//   scheduling          proposing interview times from the calendar's free/busy
//                       and the person's own stated availability, or confirming
//                       one the employer proposed that falls inside it
//   verified_facts      answering "are you authorised to work...", "do you need
//                       sponsorship", "when could you start" — only from facts
//                       the person said or confirmed (review.ts factClass
//                       "verified"), and only an answer that does not count
//                       against them
//   interview_details   asking for the format, length and who the interview is
//                       with, where the employer has not said
//   follow_up           "yes, I remain interested" to an employer's check-in on
//                       an application still open
//   offer_details       asking for the written offer and when an answer is
//                       wanted; never accepting, declining or negotiating
//
// Everything else is a draft for the person. The reading here is deliberately
// narrow: one message is one kind or none, every question in it must be one
// the kind answers, and anything that asks for money, documents, a signature,
// a decision, a code or a private detail is never answered by itself. When in
// doubt, it is a draft.
//
// Replies are fixed sentences, filled only from the person's own record (name,
// phone, verified facts), the application's own row (role, employer) and the
// times worked out from their calendar. Nothing from the employer's text is
// repeated except a time it proposed, read and checked. No model writes them.
//
// Pure, so every rule has a test (replykind.test.ts) and the reporter
// (actionable.mjs) counts with the same code.
// ============================================================================

import { kindOf, type Kind as InterviewKind } from "./availability.ts";
import { bookingLink, meetingLink, streetAddress } from "./moments.ts";
import { isReplyable } from "./classify.server.ts";

export const REPLY_KINDS = [
  "acknowledge",
  "scheduling",
  "verified_facts",
  "interview_details",
  "follow_up",
  "offer_details",
] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
export type Switches = Record<ReplyKind, boolean>;

export const isReplyKind = (v: unknown): v is ReplyKind => REPLY_KINDS.includes(v as ReplyKind);

/** A stored row of switches, as switches: anything not plainly true is off. */
export function readSwitches(row: unknown): Switches {
  const r = (row ?? {}) as Record<string, unknown>;
  const out = {} as Switches;
  for (const k of REPLY_KINDS) out[k] = r[k] === true;
  return out;
}

/** What each switch does and will never do, in the words the settings page shows. */
export const KIND_COPY: Record<
  ReplyKind,
  { title: string; summary: string; will: string[]; never: string[] }
> = {
  acknowledge: {
    title: "Say thank you, received",
    summary: "When an employer only asks you to confirm you got their message, reply that you did.",
    will: ['Reply "Thank you, I have received your message about the role."'],
    never: ["Promise to do anything", "Answer any other question in the message"],
  },
  scheduling: {
    title: "Arrange interview times",
    summary:
      "When an employer asks when you are free, offer a few times; when they propose a time, confirm it if it suits you.",
    will: [
      "Offer only times inside the availability you set, that your Google calendar shows free",
      "Confirm a time the employer proposed only if it is inside your availability and free on your calendar",
      "Hold the times offered, so two employers are never offered the same hour",
    ],
    never: [
      "Offer or accept a time outside your availability",
      "Turn down a time the employer proposed (that is left for you)",
      "Book through a scheduling link (you pick from those yourself)",
    ],
  },
  verified_facts: {
    title: "Confirm details you have confirmed",
    summary:
      "When an employer asks a simple question about you, such as whether you can work in the United States, answer it from what you confirmed.",
    will: [
      "Answer only from details you entered or confirmed yourself: work authorisation, sponsorship, age over 18, start date, relocation, background check",
      "Answer only where the answer does not count against you",
    ],
    never: [
      "Use a detail that is only a default you have not confirmed",
      "Answer about pay, references, documents or anything private",
      "Give an answer that might rule you out (that is left for you)",
    ],
  },
  interview_details: {
    title: "Ask for interview details",
    summary:
      "When an employer invites you to interview without saying how, ask them for the format, length and who you will meet.",
    will: ["Thank them, say you would be glad to interview, and ask for what is missing"],
    never: ["Agree to a time", "Answer any other question"],
  },
  follow_up: {
    title: "Answer check-ins",
    summary:
      "When an employer asks whether you are still interested in a role you applied to, reply that you are.",
    will: ["Reply that you remain interested and would be glad to hear about next steps"],
    never: ["Reply about an application that was turned down", "Answer any other question"],
  },
  offer_details: {
    title: "Ask for the written offer",
    summary:
      "When an employer tells you about an offer, thank them and ask for the full offer in writing and when they need your answer.",
    will: ["Thank them and ask for the written offer and the date they need an answer by"],
    never: [
      "Accept, decline or negotiate an offer",
      "Answer a message that asks you to accept or sign",
      "Say anything about pay",
    ],
  },
};

// ---------------------------------------------------------------------------
// The words the employer wrote in this message, without what it quotes
// ---------------------------------------------------------------------------

/** The message's own words: quoted history, forwarded headers and the footer cut away. */
export function ownWords(body: string | null | undefined): string {
  const lines = String(body ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    // Where the quoted conversation begins, the message has ended.
    if (/^on .{4,160}\bwrote:\s*$/i.test(l)) break;
    if (/^-{2,}\s*(original message|forwarded message)\s*-{2,}/i.test(l)) break;
    if (/^from:\s.+/i.test(l) && out.length > 0) break;
    if (
      /^(unsubscribe|this e-?mail (and any|is confidential)|confidentiality notice|privacy (policy|notice))\b/i.test(
        l,
      )
    )
      break;
    // The addresses kept beneath a message (maillinks.ts) are not its words.
    if (/^\[links in this message\]$/i.test(l)) break;
    if (/^>/.test(l)) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

/** Sentences, split as a reader would. */
function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The sentences that ask the reader something. */
export function asks(text: string): string[] {
  return sentences(text).filter(
    (s) =>
      /\?\s*$/.test(s) ||
      /^(?:please|kindly|can you|could you|would you|will you|let (?:me|us) know|reply|respond|send|provide|share|confirm|advise|tell (?:me|us))\b/i.test(
        s,
      ) ||
      /\b(?:please|kindly) (?:let (?:me|us) know|reply|respond|send|provide|share|confirm|advise|tell (?:me|us)|fill|complete|sign|submit|upload|call)\b/i.test(
        s,
      ),
  );
}

// What is asked of everyone and needs no answer.
const NOT_A_QUESTION =
  /\b(?:(?:if|should) you have (?:any )?(?:other |further |additional )?questions|any questions\??$|feel free to (?:reach out|contact|call|email)|do(?:n't| not) hesitate|let (?:me|us) know if (?:you )?(?:have|need) (?:any(?:thing)?|questions|help|assistance)|reach out (?:to (?:me|us) )?(?:with|if) (?:any )?questions|happy to answer (?:any )?questions)\b/i;

// ---------------------------------------------------------------------------
// What is never answered without the person
// ---------------------------------------------------------------------------

const NEVER: Array<[RegExp, string]> = [
  [
    /\b(?:social security|\bssn\b|bank (?:account|details|information)|routing number|direct deposit|date of birth|\bdob\b|driver'?s licen[sc]e|passport|photo id|government id|password|passcode|verification code|one[- ]time (?:code|pass)|credit card|debit card|gift cards?|wire (?:transfer|the)|western union|zelle|venmo|cash ?app|bitcoin|crypto|telegram|whatsapp|signal app)\b/i,
    "asks for something private or for money",
  ],
  [
    /\b(?:purchase|buy) (?:the |your |a )?(?:equipment|laptop|supplies)|(?:deposit|cash) (?:the|a|this) check\b/i,
    "asks for money or a purchase",
  ],
  [
    /\b(?:what (?:are|is|were) your (?:salary|pay|compensation|rate|wage)|(?:salary|pay|compensation|wage|rate) (?:expectations?|requirements?|range you|history)|desired (?:salary|pay|compensation|rate|wage)|expected (?:salary|pay|compensation)|current (?:salary|pay|compensation)|how much (?:are you|do you|would you)|negotiat)/i,
    "asks about pay",
  ],
  [
    /\b(?:sign(?:ed|ing)?\b(?! up\b)(?! in\b)|signature|e-?sign|docusign|adobe sign|hellosign)/i,
    "asks for a signature",
  ],
  [
    /\b(?:fill (?:out|in)|complete (?:the |this |your |a |an )?(?:attached |enclosed |online )?(?:form|forms|paperwork|application|questionnaire|survey|assessment|test|profile)|upload|attach (?:your|a|the)|submit (?:your|the|a) (?:documents?|forms?|references?|transcripts?|portfolio|work samples?|application|id)|send (?:us |me )?(?:your |a |the )?(?:references?|transcripts?|portfolio|work samples?|documents?|resume|r[ée]sum[ée]|cv|cover letter|writing sample|id)\b)/i,
    "asks for a form or documents",
  ],
  [/\breferences?\b/i, "asks about references"],
  [
    /\b(?:background (?:check )?(?:authori[sz]ation|consent|form|disclosure)|drug (?:test|screen)|\bi-?9\b|\bw-?4\b|e-?verify)\b/i,
    "asks for consent or employment paperwork",
  ],
  [
    /\b(?:accommodations?|disabilit|medical|criminal|convict|felony|arrest|lawyer|attorney|legal (?:action|counsel)|lawsuit)\b/i,
    "a sensitive or legal matter",
  ],
  [
    /\b(?:accept(?:ing|ance)?|decline|declining|reject|rejecting|counter[- ]?offer|turn(?:ing)? down)\b.{0,40}\boffer\b|\boffer\b.{0,40}\b(?:accept|acceptance|decline)\b|\b(?:verbal(?:ly)?|formally) accept|\bconfirm (?:your )?(?:acceptance|decision)|\byour decision\b/i,
    "asks for a decision on an offer",
  ],
  [
    /\b(?:are you|have you been) (?:interviewing|talking) (?:with|elsewhere)|other (?:offers|companies|opportunities)|competing offer/i,
    "asks about other employers",
  ],
  [
    /\bwhy (?:did|do|are|would|should)\b|\btell (?:me|us) (?:about|more about) (?:yourself|your|a time)|\bdescribe\b|\bexplain\b|\bwhat (?:interests|excites|motivates) you/i,
    "asks for an answer only the person can give",
  ],
];

/** Why this message is never answered without the person, or null. */
export function neverAlone(text: string): string | null {
  for (const [re, why] of NEVER) if (re.test(text)) return why;
  return null;
}

// ---------------------------------------------------------------------------
// Times an employer proposes
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};
const MONTH_RE =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const WEEKDAY_RE =
  "mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?";
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const CLOCK = "(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)";

/** Zone words an employer may put after a time, and the zone each means. */
const ZONES: Array<[RegExp, string]> = [
  [/^(?:e[sd]?t|eastern(?: (?:standard |daylight )?time)?)$/i, "America/New_York"],
  [/^(?:c[sd]?t|central(?: (?:standard |daylight )?time)?)$/i, "America/Chicago"],
  [/^(?:m[sd]?t|mountain(?: (?:standard |daylight )?time)?)$/i, "America/Denver"],
  [/^(?:p[sd]?t|pacific(?: (?:standard |daylight )?time)?)$/i, "America/Los_Angeles"],
  [/^(?:utc|gmt)$/i, "UTC"],
];
// Right after a time: "10:00 AM ET", "2pm (Pacific Time)".
const AFTER_CLOCK =
  /^\s*\(?\s*(E[SD]?T|C[SD]?T|M[SD]?T|P[SD]?T|UTC|GMT|BST|CET|CEST|IST|AEST|[Ee]astern(?: [Ss]tandard| [Dd]aylight)?(?: [Tt]ime)?|[Cc]entral(?: [Ss]tandard| [Dd]aylight)?(?: [Tt]ime)?|[Mm]ountain(?: [Ss]tandard| [Dd]aylight)?(?: [Tt]ime)?|[Pp]acific(?: [Ss]tandard| [Dd]aylight)?(?: [Tt]ime)?)\b\s*\)?/;
// Anywhere: only what cannot be a state's initials ("Hartford, CT").
const ANYWHERE =
  /\b(E[SD]T|C[SD]T|M[SD]T|P[SD]T|UTC|GMT|BST|CET|CEST|IST|AEST|(?:[Ee]astern|[Cc]entral|[Mm]ountain|[Pp]acific)(?: [Ss]tandard| [Dd]aylight)? [Tt]ime)\b/g;

/** The instant a zone's clock reads the given date and time. */
export function instantIn(
  zone: string,
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
): Date {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 3; i++) {
    const p = wall(zone, new Date(t));
    t += want - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  }
  return new Date(t);
}

/** The wall clock of an instant in a zone. */
export function wall(
  zone: string,
  at: Date,
): {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  wd: string;
  day: string;
  minutes: number;
} {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(at))
    p[part.type] = part.value;
  const y = Number(p["year"]);
  const mo = Number(p["month"]);
  const d = Number(p["day"]);
  const h = Number(p["hour"]) % 24;
  const mi = Number(p["minute"]);
  return {
    y,
    mo,
    d,
    h,
    mi,
    wd: String(p["weekday"] ?? "")
      .toLowerCase()
      .slice(0, 3),
    day: `${p["year"]}-${p["month"]}-${p["day"]}`,
    minutes: h * 60 + mi,
  };
}

export type Proposed = { at: Date; zone: string; stated: boolean };

/**
 * Every date-and-time the text proposes, read in the one zone it names (or
 * the person's own where it names none). `ok` is false where the text cannot
 * be read with certainty: a weekday that is not the date's, a zone this does
 * not know, two different zones, a time named by weekday alone, a time gone
 * by or too far ahead.
 */
export function proposedTimes(
  text: string,
  personZone: string,
  now: Date,
): { ok: boolean; why: string; times: Proposed[] } {
  const t = String(text ?? "").replace(/\s+/g, " ");
  const fail = (why: string) => ({ ok: false, why, times: [] as Proposed[] });
  // A date: "Tuesday, December 2", "Dec 2, 2026", "2 December", "12/2/2026".
  const dateRe = new RegExp(
    `(?:\\b(${WEEKDAY_RE})\\.?,? )?(?:\\b(${MONTH_RE})\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4})\\b)?|\\b(\\d{1,2})(?:st|nd|rd|th)? (${MONTH_RE})\\b\\.?(?:,? (\\d{4})\\b)?|\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?\\b)`,
    "gi",
  );
  const clockRe = new RegExp(
    `^,?\\s*(?:at|@|from|between|-|–)?\\s*${CLOCK}(?:\\s*(?:-|–|to|until)\\s*${CLOCK})?`,
    "i",
  );
  const moreRe = new RegExp(
    `^\\s*(?:,\\s*or|,|or|and)\\s*(?:at\\s*)?${CLOCK}(?:\\s*(?:-|–|to|until)\\s*${CLOCK})?`,
    "i",
  );
  const found: Array<{
    y: number | null;
    mo: number;
    d: number;
    wd: string | null;
    h: number;
    mi: number;
  }> = [];
  const zones = new Set<string>();
  const noteZone = (word: string) => zones.add(zoneOf(word) ?? `?${word}`);
  for (const m of t.matchAll(ANYWHERE)) noteZone(m[1]!);
  for (const m of t.matchAll(dateRe)) {
    const wd = m[1] ? m[1].toLowerCase().slice(0, 3) : null;
    const monthWord = m[2] ?? m[6];
    const mo = monthWord ? MONTHS[monthWord.toLowerCase().replace(/\.$/, "")]! : Number(m[8]);
    const d = m[3] ? Number(m[3]) : m[5] ? Number(m[5]) : Number(m[9]);
    const yy = m[4] ?? m[7] ?? m[10];
    const y = yy ? (Number(yy) < 100 ? 2000 + Number(yy) : Number(yy)) : null;
    if (!mo || mo < 1 || mo > 12 || !d || d < 1 || d > 31) continue;
    let rest = t.slice((m.index ?? 0) + m[0].length);
    let c = rest.match(clockRe);
    // A date with no time after it is not an appointment ("by December 3").
    while (c) {
      const h12 = Number(c[1]);
      const mi = c[2] ? Number(c[2]) : 0;
      if (h12 < 1 || h12 > 12 || mi > 59) return fail("a time that cannot be read");
      found.push({ y, mo, d, wd, h: (h12 % 12) + (/^p/i.test(c[3] ?? "") ? 12 : 0), mi });
      rest = rest.slice(c[0].length);
      const z = rest.match(AFTER_CLOCK);
      if (z) {
        noteZone(z[1]!);
        rest = rest.slice(z[0].length);
      }
      c = rest.match(moreRe);
    }
  }
  if ([...zones].some((z) => z.startsWith("?"))) return fail("a time zone this cannot read");
  if (zones.size > 1) return fail("times in more than one zone");
  const zone = zones.size ? [...zones][0]! : personZone;
  // "Tuesday at 10" with no date: which Tuesday is a guess.
  const bare = new RegExp(
    `\\b(?:${WEEKDAY_RE}|tomorrow|today|tonight|this (?:morning|afternoon|evening)|next week)\\b,?\\s*(?:at|@)?\\s*${CLOCK}`,
    "i",
  );
  if (bare.test(t.replace(dateRe, " "))) return fail("a time named by weekday alone");
  const thisYear = wall(zone, now).y;
  const times: Proposed[] = [];
  for (const f of found) {
    let at = instantIn(zone, f.y ?? thisYear, f.mo, f.d, f.h, f.mi);
    if (f.y === null && at.getTime() < now.getTime() - 86_400_000)
      at = instantIn(zone, thisYear + 1, f.mo, f.d, f.h, f.mi);
    const w = wall(zone, at);
    if (w.mo !== f.mo || w.d !== f.d) return fail("a date that does not exist");
    if (f.wd && w.wd !== f.wd) return fail("a weekday that is not the date's");
    if (at.getTime() <= now.getTime()) return fail("a time already gone");
    if (at.getTime() - now.getTime() > 60 * 86_400_000)
      return fail("a time too far ahead to be sure of");
    times.push({ at, zone, stated: zones.size > 0 });
  }
  return { ok: true, why: "", times };
}

function zoneOf(word: string): string | null {
  for (const [re, zone] of ZONES) if (re.test(word.trim())) return zone;
  return null;
}

/** How long the interview is said to be, in minutes; an hour where it does not say. */
export function minutesOf(text: string): number {
  const t = String(text ?? "").toLowerCase();
  const m = t.match(/\b(\d{2,3})[- ]?(?:minute|min)s?\b/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 15 && n <= 120) return Math.ceil(n / 15) * 15;
  }
  if (/\bhalf[- ]an?[- ]hour\b|\bhalf[- ]hour\b/.test(t)) return 30;
  return 60;
}

// ---------------------------------------------------------------------------
// The person's stated availability, in words
// ---------------------------------------------------------------------------

/**
 * The hours and days the person wrote they can interview — "weekdays 9am to
 * 5pm", "Mon, Wed, Fri between 10 AM and 3 PM". Null unless both ends of the
 * day are written: a window that is only assumed is not theirs.
 */
export function statedWindow(
  text: string | null | undefined,
): { from: number; to: number; days: string[] } | null {
  const t = String(text ?? "").toLowerCase();
  const clocks = [...t.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/g)].map((m) => {
    const h = (Number(m[1]) % 12) + (/^p/.test(m[3] ?? "") ? 12 : 0);
    return h * 60 + (m[2] ? Number(m[2]) : 0);
  });
  if (clocks.length !== 2) return null;
  const from = Math.min(clocks[0]!, clocks[1]!);
  const to = Math.max(clocks[0]!, clocks[1]!);
  if (to - from < 60 || from < 7 * 60 || to > 21 * 60) return null;
  const named = WEEKDAYS.filter((d) => new RegExp(`\\b${d}(?:[a-z]*)?s?\\b`).test(t));
  let days: string[];
  if (/\b(?:any ?day|every ?day|seven days|7 days|all week)\b/.test(t)) days = [...WEEKDAYS];
  else if (named.length) days = named;
  else days = ["mon", "tue", "wed", "thu", "fri"];
  if (/\bweekends?\b/.test(t) && !/\b(?:no|not|except|excluding) (?:on )?weekends?\b/.test(t))
    days = [...new Set([...days, "sat", "sun"])];
  return { from, to, days };
}

/** A stated window laid over the coming days as marked windows (availability.ts Slot), for one way of offering times. */
export function windowSlots(
  w: { from: number; to: number; days: string[] },
  zone: string,
  now: Date,
  days = 14,
): Array<{ day: string; from: number; to: number; kinds: InterviewKind[] }> {
  const out: Array<{ day: string; from: number; to: number; kinds: InterviewKind[] }> = [];
  for (let i = 1; i <= days; i++) {
    const p = wall(zone, new Date(now.getTime() + i * 86_400_000));
    if (!w.days.includes(p.wd)) continue;
    out.push({ day: p.day, from: w.from, to: w.to, kinds: ["in_person", "phone", "virtual"] });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Facts an employer asks the person to confirm
// ---------------------------------------------------------------------------

export const FACT_FIELDS = [
  "work_authorized",
  "needs_sponsorship",
  "over_18",
  "earliest_start",
  "willing_to_relocate",
  "can_background_check",
] as const;
export type FactField = (typeof FACT_FIELDS)[number];

const FACT_ASK: Record<FactField, RegExp> = {
  work_authorized:
    /\b(?:(?:legally )?(?:authori[sz]ed|eligible|permitted|able) to work|work authori[sz]ation|right to work)\b/i,
  needs_sponsorship: /\bsponsor(?:ship)?\b/i,
  over_18:
    /\b(?:at least|over|older than) (?:18|eighteen)\b|\b18 (?:years (?:of age|old)|or older)\b/i,
  earliest_start:
    /\b(?:when (?:could|can|would) you (?:start|begin)|(?:earliest|possible|available) start(?:ing)? date|how soon (?:could|can|would) you (?:start|begin)|when (?:are|would) you (?:be )?available to (?:start|begin))\b/i,
  willing_to_relocate: /\brelocat/i,
  can_background_check:
    /\b(?:pass|clear|complete|undergo) (?:a |the )?background (?:check|screening)\b/i,
};

/** Which facts a question asks, by its words; empty where it asks none of them. */
export function factsAsked(question: string): FactField[] {
  return FACT_FIELDS.filter((f) => FACT_ASK[f].test(question));
}

/** The sentence a verified fact is answered with, or null where it is not one to give by itself. */
export function factSentence(field: FactField, value: unknown, question: string): string | null {
  const v = String(value ?? "").trim();
  const yes = /^yes\b/i.test(v);
  const no = /^no\b/i.test(v);
  switch (field) {
    case "work_authorized":
      // Another country than the one on file is not a question this answers.
      if (
        /\b(?:canada|uk|united kingdom|europe|eu|australia|india|mexico|germany|france)\b/i.test(
          question,
        )
      )
        return null;
      return yes ? "I am authorized to work in the United States." : null;
    case "needs_sponsorship":
      return no ? "I do not require visa sponsorship." : null;
    case "over_18":
      return yes ? "I am over 18." : null;
    case "earliest_start": {
      if (!/^[a-z0-9 ,.'’/-]{3,60}$/i.test(v)) return null;
      const said = v.replace(/[.]+$/, "");
      return /^immediately$/i.test(said)
        ? "I could start immediately."
        : `I could start ${said.charAt(0).toLowerCase()}${said.slice(1)}.`;
    }
    case "willing_to_relocate":
      return yes ? "I am willing to relocate for this role." : null;
    case "can_background_check":
      return yes ? "I am able to complete a background check." : null;
  }
}

// ---------------------------------------------------------------------------
// Which kind a message is
// ---------------------------------------------------------------------------

export type Intent =
  | { kind: null; why: string }
  | { kind: "acknowledge"; why: string }
  | {
      kind: "scheduling";
      mode: "propose";
      minutes: number;
      format: InterviewKind | null;
      why: string;
    }
  | {
      kind: "scheduling";
      mode: "confirm";
      proposed: Proposed[];
      minutes: number;
      format: InterviewKind | null;
      why: string;
    }
  | { kind: "verified_facts"; facts: FactField[]; attachResume?: boolean; why: string }
  | { kind: "interview_details"; missing: Array<"format" | "who" | "time">; why: string }
  | { kind: "follow_up"; why: string }
  | { kind: "offer_details"; why: string };

export type Message = {
  category: string | null | undefined;
  /** emails.kind (classify.server.ts emailKind), where known. */
  mailKind?: string | null | undefined;
  confidence?: string | null | undefined;
  subject?: string | null | undefined;
  body?: string | null | undefined;
  from_addr?: string | null | undefined;
};

const none = (why: string): Intent => ({ kind: null, why });

const ASK_RECEIPT =
  /\b(?:(?:please |kindly )?(?:confirm|acknowledge) (?:the )?receipt|(?:confirm|acknowledge|let (?:me|us) know) (?:that )?you(?:'ve| have)? (?:received|got|seen) (?:this|it|the|my|our)|reply to (?:confirm|acknowledge) (?:receipt|that you))\b/i;
const ASK_AVAILABILITY =
  /\b(?:(?:share|send|provide|let (?:me|us) know|tell (?:me|us)) (?:me |us )?(?:your|of your|a few|some|what) ?(?:availability|available times|times? (?:that )?(?:work|suit)|days? and times?)|what (?:times?|days?|dates?)(?: and times?)? (?:work|suit|are good|would work|are you (?:available|free))|when (?:are|would) you (?:be )?(?:available|free)|are you (?:available|free) (?:to|for|this|next|in|during|on|over)|your availability|(?:what|which) (?:is|are) (?:your|a good) (?:availability|time))\b/i;
const ASK_CONFIRM_TIME =
  /\b(?:would|does|will|can|could) (?:any|either|one|that|this|these|those|the following|.{0,120}?) (?:time|times|slot|slots|options?)? ?(?:work|suit|be convenient)|(?:are|would) you (?:be )?(?:available|free) (?:on|at)|please (?:confirm|let (?:me|us) know) (?:if|whether|which)|(?:let (?:me|us) know|tell (?:me|us)) (?:if|whether|which)|can you (?:do|make)|could you (?:do|make)|please confirm (?:your )?(?:attendance|availability)|(?:reply|respond) to confirm|confirm (?:that )?(?:this|the) time\b/i;
const SETTLED =
  /\b(?:confirm(?:ed|ation)|(?:is|are|been|was) (?:now )?scheduled|has been (?:booked|set|arranged)|is (?:set|booked) for|see you (?:on|at|then))\b/i;
const INVITE =
  /\b(?:invite you to (?:an? )?(?:interview|phone|video|call|conversation|meet)|(?:like|love|want) to (?:invite you|schedule|set up|arrange|speak|talk|chat|meet|interview)|move (?:you )?forward (?:to|with) (?:an? |the )?(?:interview|next (?:step|round|stage))|next step (?:is|would be) (?:an? |the )?(?:interview|phone|video|call|conversation|screen)|selected (?:you )?(?:for|to) (?:an? )?interview|interview (?:you|with you))\b/i;
const CHECK_IN =
  /\b(?:(?:are you|if you are|whether you are|you're) still interested|still (?:interested|considering|available|looking)|continued interest|remain interested|still (?:open to|keen on)|checking in|check in (?:to|on|with)|following up|follow up (?:on|regarding|about)|circl(?:e|ing) back|touch(?:ing)? base)\b/i;
// What a check-in asks, and nothing else: whether the person is still interested.
const INTEREST_Q =
  /\b(?:(?:are you|if you are|whether you are|you're|you are) still (?:interested|considering|looking|available|open|keen)|(?:continued|still have an?) interest|remain interested|still interested)\b/i;
const ASK_RESUME =
  /\b(?:(?:send|share|attach|forward|provide|email) (?:me |us |over )?(?:a |an |your )?(?:copy of (?:your )?)?(?:updated |latest |current )?(?:resume|r[ée]sum[ée]|cv)|(?:copy of )?your (?:updated |latest |current )?(?:resume|r[ée]sum[ée]|cv))\b/i;
// A request still left in a question once what a kind answers is taken out
// of it: "confirm you received this and let us know your availability".
const REQUEST_LEFT =
  /\b(?:let (?:me|us) know|send|provide|share|confirm|tell (?:me|us)|advise|complete|fill|attend|bring|call (?:me|us)|availability|available|interest(?:ed)?|sponsor|authori[sz]ed|relocat\w*|start|salary|pay|when|which|what|why|how|where|who)\b/i;

/** Whether a question asks only what `re` answers: it says that, and once that is taken out, asks nothing more. */
export function covered(question: string, re: RegExp): boolean {
  if (!re.test(question)) return false;
  const rest = question.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`), " ");
  return !REQUEST_LEFT.test(rest);
}

const OFFER_IN_HAND =
  /\b(?:attached|enclosed|below)\b.{0,40}\boffer\b|\boffer (?:letter )?(?:is )?(?:attached|enclosed|below)\b|\bwritten offer (?:is |has been )?(?:attached|sent|enclosed)\b|\bdocusign\b|\breview and sign\b/i;
const FORMAT_SAID =
  /\b(?:zoom|teams|google meet|webex|video (?:call|interview|chat|conference)|phone (?:call|screen|interview)|by phone|on[- ]?site|in[- ]person|at our (?:office|store|location|facility)|virtual(?:ly)?|dial|call you)\b/i;
const WHO_SAID =
  /\b(?:with (?:me|our|the|my|[A-Z][a-z]+ [A-Z][a-z]+|[A-Z][a-z]+,)|hiring manager|recruiter|panel|team lead|supervisor|store manager|you(?:'ll| will) (?:meet|speak|talk) (?:with )?)\b/;

/**
 * Which of the six kinds a message is, and what it asks; kind null (a draft
 * for the person) wherever there is any doubt.
 */
export function replyIntent(m: Message, zone: string, now: Date): Intent {
  const category = String(m.category ?? "");
  if (!["interview", "offer", "action_needed", "other"].includes(category))
    return none("nothing to answer");
  // "other" is always low (no rule fired): its own reading below decides.
  if (m.confidence === "low" && category !== "other") return none("not sure what the message is");
  if (!isReplyable(m.from_addr)) return none("an automated sender, which reads no reply");
  if (
    ["verification_code", "account_notice", "assessment", "acknowledgement", "rejection"].includes(
      String(m.mailKind ?? ""),
    )
  )
    return none("not a message an automatic reply is for");
  const words = ownWords(m.body);
  const text = `${String(m.subject ?? "").replace(/^\s*(?:re|fwd?):\s*/gi, "")}\n${words}`;
  if (!words || words.length < 20) return none("too little to read");
  if (words.length > 3000) return none("too long to be a routine message");
  const flag = neverAlone(text);
  const pureResumeAsk =
    flag === "asks for a form or documents" &&
    ASK_RESUME.test(words) &&
    !/\b(?:references?|transcripts?|portfolio|work samples?|cover letter|writing sample|forms?|paperwork|questionnaire|survey|assessment|test|upload|fill (?:out|in)|complete|id)\b/i.test(text);
  if (flag && !pureResumeAsk) return none(flag);
  const questions = asks(words).filter((q) => !NOT_A_QUESTION.test(q));
  const only = (re: RegExp) => questions.every((q) => covered(q, re));

  // 1. Only asked to say it was received.
  if (questions.length && ASK_RECEIPT.test(words) && only(ASK_RECEIPT))
    return { kind: "acknowledge", why: "asks only to confirm receipt" };

  // 2. An offer: the written offer asked for, never anything decided.
  if (category === "offer") {
    if (OFFER_IN_HAND.test(text)) return none("the written offer is already in hand");
    if (questions.length) return none("the offer message asks something");
    return { kind: "offer_details", why: "an offer announced, nothing asked" };
  }

  // 3. Interviews.
  if (category === "interview") {
    // In its words, or behind one of its buttons.
    if (bookingLink(text) || bookingLink(m.body)) return none("a link to pick a time: the person picks");
    const format = kindOf(text);
    const minutes = minutesOf(text);
    const read = proposedTimes(words, zone, now);
    if (!read.ok) return none(read.why);
    const asksTime = ASK_CONFIRM_TIME.test(words);
    const asksWindow = ASK_AVAILABILITY.test(words);
    const scheduleQ = new RegExp(`${ASK_CONFIRM_TIME.source}|${ASK_AVAILABILITY.source}`, "i");
    if (read.times.length) {
      if (!(asksTime || asksWindow)) {
        if (!SETTLED.test(words) || questions.length)
          return none("times stated, but not plainly asked or settled");
        // Settled by the employer: only the details may be asked.
        const missing = missingDetails(text, true);
        return missing.length
          ? { kind: "interview_details", missing, why: "a time settled without its details" }
          : none("settled and complete: nothing to answer");
      }
      if (!only(scheduleQ)) return none("asks something besides the time");
      return {
        kind: "scheduling",
        mode: "confirm",
        proposed: read.times,
        minutes,
        format,
        why: "times proposed",
      };
    }
    if (asksWindow) {
      if (!only(scheduleQ)) return none("asks something besides availability");
      return { kind: "scheduling", mode: "propose", minutes, format, why: "availability asked" };
    }
    if (INVITE.test(text)) {
      const interestQ =
        /\b(?:interested|still interested|would you like|are you open|let (?:me|us) know if you(?:'d| would)? (?:like|be interested))\b/i;
      if (!only(interestQ)) return none("asks something besides interest");
      const missing = missingDetails(text, false);
      return missing.length
        ? { kind: "interview_details", missing, why: "an invitation without its details" }
        : none("an invitation with nothing missing");
    }
    if (questions.length && CHECK_IN.test(text) && only(INTEREST_Q))
      return { kind: "follow_up", why: "a check-in on interest" };
    return none("an interview message of no routine shape");
  }

  // 4. Everything else from an employer: facts, or a check-in.
  if (!questions.length) return none("asks nothing");
  if (ASK_RESUME.test(words) && only(ASK_RESUME))
    return { kind: "verified_facts", facts: [], attachResume: true, why: "asks for a copy of the resume" };
  const facts = new Set<FactField>();
  let allFacts = true;
  for (const q of questions) {
    const f = factsAsked(q);
    // Every question one of the facts, and nothing else asked in it.
    const rest = f.reduce((left, x) => left.replace(new RegExp(FACT_ASK[x].source, "gi"), " "), q);
    if (!f.length || REQUEST_LEFT.test(rest)) allFacts = false;
    for (const x of f) facts.add(x);
  }
  if (allFacts && facts.size)
    return { kind: "verified_facts", facts: [...facts], why: "asks only facts on file" };
  if (CHECK_IN.test(text) && only(INTEREST_Q))
    return { kind: "follow_up", why: "a check-in on interest" };
  return none("asks something no automatic reply answers");
}

function missingDetails(text: string, timeKnown: boolean): Array<"format" | "who" | "time"> {
  const out: Array<"format" | "who" | "time"> = [];
  if (!FORMAT_SAID.test(text) && !meetingLink(text) && !streetAddress(text)) out.push("format");
  if (!WHO_SAID.test(text)) out.push("who");
  if (!timeKnown) out.push("time");
  return out;
}

// ---------------------------------------------------------------------------
// The replies
// ---------------------------------------------------------------------------

export type Person = { full_name?: string | null; phone?: string | null };
export type Job = { company?: string | null; title?: string | null } | null | undefined;

const clean = (s: unknown) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .replace(/[<>[\]{}]/g, "")
    .trim()
    .slice(0, 120);

function about(job: Job): string {
  const role = clean(job?.title);
  const company = clean(job?.company);
  return role
    ? `the ${role} role${company ? ` at ${company}` : ""}`
    : company
      ? `the role at ${company}`
      : "my application";
}

function letter(person: Person, paragraphs: string[]): string | null {
  const name = clean(person.full_name);
  if (!name) return null;
  const phone = String(person.phone ?? "")
    .replace(/[^\d+()\-. ]/g, "")
    .trim()
    .slice(0, 30);
  return [
    "Hello,",
    "",
    ...paragraphs.flatMap((p, i) => (i ? ["", p] : [p])),
    "",
    "Thank you,",
    name,
    ...(phone ? [phone] : []),
  ].join("\n");
}

/** "Tuesday, December 2 at 10:00 AM Eastern Time" */
export function sayAt(at: Date, zone: string): string {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(at);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
  return `${day} at ${time} ${zoneName(zone, at)}`;
}

function zoneName(zone: string, at: Date): string {
  if (zone === "UTC") return "UTC";
  return (
    new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value ?? zone
  );
}

/** Several times, by day: "Tuesday, December 2 at 10:00 AM or 2:00 PM; Wednesday, December 3 at 10:00 AM (Eastern Time)" */
export function sayTimesList(times: Date[], zone: string): string {
  if (!times.length) return "";
  const dayOf = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const timeOf = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
  });
  const byDay = new Map<string, string[]>();
  for (const s of times)
    byDay.set(dayOf.format(s), [...(byDay.get(dayOf.format(s)) ?? []), timeOf.format(s)]);
  return `${[...byDay.entries()].map(([d, ts]) => `${d} at ${ts.join(" or ")}`).join("; ")} (${zoneName(zone, times[0]!)})`;
}

const DETAIL_WORDS: Record<"format" | "who" | "time", string> = {
  format: "whether it will be by phone, by video or in person, and how long it will take",
  who: "who I will be speaking with",
  time: "what times you have in mind",
};

function listOf(parts: string[]): string {
  return parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export type Composed =
  | { kind: "acknowledge" }
  | { kind: "scheduling"; mode: "propose"; offers: Date[]; zone: string }
  | { kind: "scheduling"; mode: "confirm"; at: Date; zone: string; askFormat: boolean }
  | { kind: "verified_facts"; answers: string[]; attachResume?: boolean }
  | { kind: "interview_details"; missing: Array<"format" | "who" | "time"> }
  | { kind: "follow_up" }
  | { kind: "offer_details" };

/** The reply itself, from fixed sentences; null where it cannot be written (no name to sign with, nothing to say). */
export function composeReply(c: Composed, job: Job, person: Person): string | null {
  const role = about(job);
  switch (c.kind) {
    case "acknowledge":
      return letter(person, [`Thank you for your message about ${role}. I have received it.`]);
    case "scheduling":
      if (c.mode === "propose") {
        if (c.offers.length < 2) return null;
        return letter(person, [
          `Thank you for getting in touch about ${role}. I would be glad to speak with you.`,
          `I am available ${sayTimesList(c.offers, c.zone)}. Please let me know which of these suits you and I will confirm. If none of them does, please send me a few times that work for you and I will check them.`,
        ]);
      }
      return letter(person, [
        `Thank you for the invitation to interview for ${role}. ${sayAt(c.at, c.zone)} works for me, and I look forward to speaking with you then.`,
        ...(c.askFormat
          ? [
              "Could you let me know whether it will be by phone, by video or in person, and who I will be speaking with?",
            ]
          : []),
      ]);
    case "verified_facts":
      if (c.attachResume && !c.answers.length) {
        return letter(person, [
          `Thank you for your message about ${role}. I have attached a copy of my resume for your review.`,
        ]);
      }
      if (!c.answers.length) return null;
      return letter(person, [
        `Thank you for your message about ${role}. To answer your question${c.answers.length > 1 ? "s" : ""}: ${c.answers.join(" ")}`,
      ]);
    case "interview_details":
      if (!c.missing.length) return null;
      return letter(person, [
        `Thank you for the invitation to interview for ${role}. I would be glad to take part.`,
        `So that I can prepare, could you let me know ${listOf(c.missing.map((k) => DETAIL_WORDS[k]))}?`,
      ]);
    case "follow_up":
      return letter(person, [
        `Thank you for following up about ${role}. I remain interested in the position and would be glad to hear about the next steps.`,
      ]);
    case "offer_details":
      return letter(person, [
        `Thank you very much for the offer for ${role}. I am glad to receive it.`,
        "Could you send me the full offer in writing — including compensation, location, employment type, start date, and any conditions — and let me know by when you would like my answer?",
      ]);
  }
}

/** A short fingerprint of a draft, so a later pass can tell one the person has not touched. Not for security. */
export function draftMark(text: string | null | undefined): string {
  let h = 2166136261;
  for (const ch of String(text ?? "")) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}
