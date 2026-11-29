// ============================================================================
// deadline.ts — the day an employer's message asks for something by, read
// from its own words, as the words and (where it can be worked out) a moment.
//
// The older readers stay as they were and are asked first: moments.ts
// deadlineIn ("by December 3", "within 5 days", "expires in 72 hours") and
// assessment.ts dueAt (those as a moment). This adds the ways invitations
// actually put it that those do not hear:
//
//   "within two business days", "in the next 48 hours"
//   "you have 5 days to complete it", "the link is active for 7 days"
//   "by Friday", "by end of day tomorrow", "by 5 PM on Thursday", "by noon"
//   "no later than close of business Wednesday"
//
// Only a deadline put to the reader counts. "We will be in touch by Friday"
// is the employer's own promise, and is not one. Pure; relative imports
// only, so the reporters read it as it is.
// ============================================================================

import { dueAt } from "./assessment.ts";
import { instantAt } from "./availability.ts";
import { deadlineIn } from "./moments.ts";

export type Deadline = { text: string; at: Date | null };

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14,
  "twenty-four": 24, "twenty four": 24, "forty-eight": 48, "forty eight": 48, "seventy-two": 72, "seventy two": 72, a: 1, an: 1,
};
const NUM = "\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|twenty[- ]four|forty[- ]eight|seventy[- ]two";
const UNIT = "hours?|hrs?|days?|business days?|working days?|calendar days?|weeks?";
const WEEKDAY = "mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?";
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const CLOCK = "(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)|noon|midnight";
const EOD = "(?:the )?(?:end of (?:the )?(?:business )?day|eod|cob|close of business|end of business)";

/** The employer speaking of what it will do, not of what the reader must. */
const THEIR_PROMISE =
  /\b(?:we|i|our (?:team|office|recruiters?)|the (?:team|hiring (?:manager|team)|recruiter)|someone|a member of (?:our|the) team|a recruiter)\b[^.?!]{0,80}\b(?:will|'ll|shall|expect|plan|hope|aim|intend|should|are going to|am going to)\b/i;
const TO_THE_READER = /\b(?:please|kindly|you (?:must|need|should|will need|have to|are (?:required|asked|expected))|your (?:response|reply|answer|decision|assessment|availability)|must be|needs to be|is due|are due|deadline|expires?|respond|reply|complete|submit|return|confirm|schedule|select|book|accept|sign|upload|finish)\b/i;

/** ...unless the same sentence plainly asks something of the reader ("we will need your response by Friday"). */
const REQUIRES_READER =
  /\b(?:please|kindly|you (?:must|need|should|will need|have to|are (?:required|asked|expected))|(?:need|require|ask for|expect|await) your|your (?:response|reply|answer|decision|availability) (?:is|by|no later))\b/i;

/** The reader's own availability being asked about, which is not a deadline. */
const THEIR_TIME = /\b(?:you|he|she|they)(?:'re| are| is| will be| would be)? (?:still |also )?(?:available|free)\b|\b(?:are|is|would|will) (?:you|he|she|they) (?:be )?(?:available|free)\b|\bavailable (?:to|for) (?:a |an |the )?(?:\d+[- ]?(?:minute|min|hour)s? )?(?:call|chat|interview|meeting|conversation|screen|talk|speak|meet)/i;

const sentencesOf = (text: string) =>
  String(text ?? "")
    .replace(/\r/g, "")
    .replace(/([^\n.!?])[ \t]*\n[ \t]*(?=[^\n])/g, "$1 ")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);

function localParts(zone: string, at: Date): { day: string; wd: number } {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(at)) p[part.type] = part.value;
  return { day: `${p["year"]}-${p["month"]}-${p["day"]}`, wd: WEEKDAYS.indexOf(String(p["weekday"] ?? "").toLowerCase().slice(0, 3)) };
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Minutes from midnight a clock phrase means; the end of the working day where none is given. */
function clockMinutes(phrase: string | undefined, fallback: number): number {
  const t = String(phrase ?? "").toLowerCase();
  if (/noon/.test(t)) return 12 * 60;
  if (/midnight/.test(t)) return 23 * 60 + 59;
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/);
  if (!m) return fallback;
  const h = (Number(m[1]) % 12) + (/^p/.test(m[3] ?? "") ? 12 : 0);
  return h * 60 + (m[2] ? Number(m[2]) : 0);
}

const count = (word: string) => (/^\d/.test(word) ? Number(word) : NUMBER_WORDS[word.toLowerCase().replace(/\s+/g, " ")] ?? NaN);

/** A span ("5 days", "48 hours") from when the message arrived, as a moment. */
function spanFrom(n: number, unit: string, received: Date): Date | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return dueAt(`${n} ${unit.replace(/^hrs?$/i, "hours").replace(/working|calendar/i, (w) => (/working/i.test(w) ? "business" : "")).trim()}`, received);
}

/**
 * The deadline a message puts to its reader, in its own words and as a
 * moment; null where it states none. `received` is when the message came;
 * `zone` is the person's (an end of day is theirs).
 */
export function deadlineOf(text: string | null | undefined, received: Date, zone = "America/New_York"): Deadline | null {
  const all = String(text ?? "");
  // Sentence by sentence, so the employer's own promises can be passed over.
  for (const s of sentencesOf(all)) {
    if (THEIR_PROMISE.test(s) && !REQUIRES_READER.test(s)) continue;

    // The older reader's shapes first, on this sentence alone. "Are you
    // available for 2 hours on Tuesday?" is about the reader's time, not a
    // time by which anything is wanted.
    const old = deadlineIn(s);
    if (old && !(/^\d/.test(old) && THEIR_TIME.test(s))) {
      return { text: old, at: dueAt(old, received) };
    }

    // "within two business days", "in the next 48 hours".
    let m = s.match(new RegExp(`\\b(?:within|in|over) (?:the )?(?:next |coming )?(${NUM}) (${UNIT})\\b`, "i"));
    if (m && TO_THE_READER.test(s)) return { text: `within ${m[1]} ${m[2]}`.toLowerCase(), at: spanFrom(count(m[1]!), m[2]!, received) };

    // "you have 5 days to complete it", "5 days to respond".
    m = s.match(new RegExp(`\\b(${NUM}) (${UNIT}) (?:from (?:today|now|the date of this (?:email|message|invitation)) )?(?:to|in which to) (?:complete|respond|reply|finish|submit|schedule|accept|take|return|decide|book|select)\\b`, "i"));
    if (m) return { text: `${m[1]} ${m[2]}`.toLowerCase(), at: spanFrom(count(m[1]!), m[2]!, received) };

    // "the link is active for 7 days", "expires after 72 hours".
    m = s.match(new RegExp(`\\b(?:valid|active|available|open|good|live) for (?:the next |only )?(${NUM}) (${UNIT})\\b|\\bexpires? (?:in|after|within) (${NUM}) (${UNIT})\\b`, "i"));
    if (m && !THEIR_TIME.test(s)) return { text: `${m[1] ?? m[3]} ${m[2] ?? m[4]}`.toLowerCase(), at: spanFrom(count((m[1] ?? m[3])!), (m[2] ?? m[4])!, received) };

    // "by 5 PM on Thursday", "by noon tomorrow", "by end of day Friday", "by Friday", "no later than COB Wednesday".
    m = s.match(
      new RegExp(
        `\\b(?:by|before|no later than|until|due(?: on| by)?)\\s+(?:(${CLOCK}|${EOD})\\s*(?:on |this |next )?)?(?:(?:this |next |the coming )?(${WEEKDAY})\\b|(tomorrow|today|tonight)\\b|(end of (?:the |this )?week)\\b)(?:\\s*(?:at|by|,)?\\s*(${CLOCK}|${EOD}))?`,
        "i",
      ),
    );
    // "by end of day" / "by 5 PM" with no day named means the day it arrived (or the next, if that hour had gone).
    const bare = m ? null : s.match(new RegExp(`\\b(?:by|before|no later than|until)\\s+(${EOD}|(?:${CLOCK})(?! on| this| next))`, "i"));
    if ((m || bare) && TO_THE_READER.test(s)) {
      const from = localParts(zone, received);
      let day = from.day;
      let clock: string | undefined;
      let words: string;
      if (m) {
        // Group 1 is a time or "end of day" before the day; group 8 is one after it.
        clock = m[1] ?? m[8];
        const wd = m[5] ? WEEKDAYS.indexOf(m[5].toLowerCase().slice(0, 3)) : -1;
        if (wd >= 0) day = addDays(from.day, ((wd - from.wd + 7) % 7) || 7);
        else if (/tomorrow/i.test(m[6] ?? "")) day = addDays(from.day, 1);
        else if (m[7]) day = addDays(from.day, ((5 - from.wd + 7) % 7) || 7);
        words = [m[5] ?? m[6] ?? "the end of the week", clock ? `(${clock.trim()})` : ""].filter(Boolean).join(" ");
      } else {
        clock = bare![1];
        words = clock!.trim();
      }
      let at = instantAt(zone, day, clockMinutes(clock, clock && new RegExp(EOD, "i").test(clock) ? 17 * 60 : 23 * 60 + 59));
      if (bare && at.getTime() <= received.getTime()) at = instantAt(zone, addDays(day, 1), clockMinutes(clock, 17 * 60));
      return { text: words.replace(/\s+/g, " ").slice(0, 80), at };
    }
  }
  return null;
}
