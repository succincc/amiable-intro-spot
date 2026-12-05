// ============================================================================
// availability-input.ts: what a person types on the "When can you work?"
// card, read forgivingly and checked before anything is saved (pure, so
// every rule has a test: availability-input.test.ts).
//
//   Hours a week   "40", "40 hrs", "40h", "30-40": a whole number from 1 to
//                  80 (the stored shape, workavailability.ts). Outside it,
//                  the number is brought inside and the card says so; a time
//                  typed here ("7:30", "8pm") is pointed to the time boxes.
//   Clock times    "730a", "7:30am", "7.30 AM", "0730", "19:30", "800p",
//                  "8p", "noon", "midnight": stored as 24-hour "HH:MM",
//                  shown as "7:30 AM". A bare "7" or "7:30" could be morning
//                  or evening: never guessed, the card offers both.
//
// Nothing here guesses what the person did not say: an unreadable entry is
// a hint and is never saved.
// ============================================================================

export const HOURS_MIN = 1;
export const HOURS_MAX = 80;

export type HoursParse =
  | { kind: "empty" }
  | { kind: "ok"; value: number; note?: string }
  | { kind: "range"; min: number; max: number; note?: string }
  | { kind: "bad"; hint: string };

const TIME_IN_HOURS_BOX =
  "This box is hours in a whole week (like 40), not a time of day. Put times in Earliest start / Latest end below.";
const NOT_A_NUMBER = "Type a number of hours, like 40.";

function clampHours(n: number): { value: number; note?: string } {
  if (n > HOURS_MAX)
    return {
      value: HOURS_MAX,
      note: `${HOURS_MAX} hours a week is the most you can enter, so this is ${HOURS_MAX}.`,
    };
  const r = Math.round(n);
  if (r < HOURS_MIN)
    return { value: HOURS_MIN, note: `1 hour a week is the fewest you can enter, so this is 1.` };
  if (r !== n) return { value: r, note: `Rounded to ${r} hours.` };
  return { value: r };
}

/** One "hours a week" box: "40", "40 hrs", "40h", "about 40", or a range "30-40" typed in one box. Pure. */
export function parseWeeklyHours(input: string): HoursParse {
  let s = String(input ?? "")
    .trim()
    .toLowerCase();
  if (!s) return { kind: "empty" };
  // A time of day typed where hours a week go (what a beta tester did): say where it belongs.
  if (/\d\s*:\s*\d|\d\s*(a|p)\.?(m\.?)?$|\b(am|pm|a\.m|p\.m|noon|midnight|o'?clock)\b/.test(s))
    return { kind: "bad", hint: TIME_IN_HOURS_BOX };
  s = s
    .replace(/(\d)\s*(hours?|hrs?|h)\b\.?/g, "$1")
    .replace(/\s*(\/|per|a|each)\s*(week|wk)\b|\bweekly\b|\bpw\b/g, "")
    .replace(
      /^(about|around|approx\.?|approximately|roughly|~|at least|at most|up to|min\.?|max\.?)\s*/,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
  const range = s.match(/^(\d{1,3}(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d{1,3}(?:\.\d+)?)$/);
  if (range) {
    const a = clampHours(Number(range[1]));
    const b = clampHours(Number(range[2]));
    const [min, max] = a.value <= b.value ? [a.value, b.value] : [b.value, a.value];
    const note = a.note ?? b.note;
    return note ? { kind: "range", min, max, note } : { kind: "range", min, max };
  }
  const one = s.match(/^(\d{1,4}(?:\.\d+)?)\s*\+?$/);
  if (!one) return { kind: "bad", hint: NOT_A_NUMBER };
  const c = clampHours(Number(one[1]));
  return c.note ? { kind: "ok", value: c.value, note: c.note } : { kind: "ok", value: c.value };
}

export type HoursCheck = {
  /** True when nothing stops saving: both boxes empty, or both read. */
  valid: boolean;
  /** What to save: undefined when both boxes are empty. */
  hours?: { min: number; max: number };
  /** The boxes as they should read once the person leaves them ("40 hrs" -> "40"). */
  minText: string;
  maxText: string;
  /** A friendly line for each box (a number brought inside 1-80, a time typed here). */
  minNote?: string;
  maxNote?: string;
  /** What stops saving, said once for the pair. */
  hint?: string;
};

/** The "At least" / "At most" pair, read together. A range typed in one box fills both. Pure. */
export function checkWeeklyHours(minInput: string, maxInput: string): HoursCheck {
  let a = parseWeeklyHours(minInput);
  let b = parseWeeklyHours(maxInput);
  // "30-40" in one box and nothing in the other: the range fills both.
  if (a.kind === "range" && b.kind === "empty") {
    b = { kind: "ok", value: a.max };
    a = a.note ? { kind: "ok", value: a.min, note: a.note } : { kind: "ok", value: a.min };
  } else if (b.kind === "range" && a.kind === "empty") {
    a = { kind: "ok", value: b.min };
    b = b.note ? { kind: "ok", value: b.max, note: b.note } : { kind: "ok", value: b.max };
  }
  const text = (p: HoursParse, raw: string) =>
    p.kind === "ok" ? String(p.value) : p.kind === "empty" ? "" : raw.trim();
  const out: HoursCheck = { valid: false, minText: text(a, minInput), maxText: text(b, maxInput) };
  const note = (p: HoursParse) =>
    p.kind === "ok" || p.kind === "range" ? p.note : p.kind === "bad" ? p.hint : undefined;
  const mn = note(a);
  const mx = note(b);
  if (mn) out.minNote = mn;
  if (mx) out.maxNote = mx;
  if (a.kind === "range" || b.kind === "range")
    return { ...out, hint: "Put one number in each box, like 30 and 40." };
  if (a.kind === "bad" || b.kind === "bad") return out;
  if (a.kind === "empty" && b.kind === "empty") return { ...out, valid: true };
  if (a.kind === "empty" || b.kind === "empty")
    return {
      ...out,
      hint: "Fill in both boxes (they can be the same number), or leave both empty.",
    };
  if (a.value > b.value)
    return {
      ...out,
      hint: `"At least" (${a.value}) is more than "At most" (${b.value}). Change one of them.`,
    };
  return { ...out, valid: true, hours: { min: a.value, max: b.value } };
}

/**
 * Hours a week to fill in when both boxes are empty and the person has just
 * said full-time (40 to 40) or part-time (20 to 30); null otherwise. Never
 * used over hours the person has typed or saved. Pure.
 */
export function defaultWeeklyHours(flags: {
  full_time?: boolean | null;
  part_time?: boolean | null;
}): { min: number; max: number } | null {
  if (flags.full_time === true) return { min: 40, max: 40 };
  if (flags.part_time === true) return { min: 20, max: 30 };
  return null;
}

// ---------------------------------------------------------------- clock times

export type ClockChoice = { value: string; label: string };
export type ClockParse =
  | { kind: "empty" }
  | ({ kind: "ok" } & ClockChoice)
  | { kind: "ambiguous"; options: [ClockChoice, ClockChoice]; hint: string }
  | { kind: "bad"; hint: string };

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BAD_TIME = "Try a time like 7:30 AM, 730a or 19:30.";

/** "19:30" -> "7:30 PM"; anything that is not a stored "HH:MM" -> "". Pure. */
export function clockLabel(value: string | null | undefined): string {
  const m = String(value ?? "").match(CLOCK);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Whether a value is a stored 24-hour "HH:MM". Pure. */
export function isClockValue(value: unknown): value is string {
  return typeof value === "string" && CLOCK.test(value);
}

const pad = (n: number) => String(n).padStart(2, "0");
const choice = (h: number, m: number): ClockChoice => {
  const value = `${pad(h)}:${pad(m)}`;
  return { value, label: clockLabel(value) };
};

/**
 * One time box, read forgivingly: "730a", "7:30am", "7.30 AM", "0730",
 * "19:30", "800p", "8p", "noon", "midnight". A bare 1-12 with no a/p and no
 * leading zero ("7", "730", "7:30") is either morning or evening: both are
 * offered, neither is chosen. Pure.
 */
export function parseClockTime(input: string): ClockParse {
  let s = String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!s) return { kind: "empty" };
  s = s.replace(/\s*o'?clock\b/, "").trim();
  if (/^(12 ?)?(noon|midday|mid-day)$/.test(s)) return { kind: "ok", ...choice(12, 0) };
  if (/^(12 ?)?midnight$/.test(s)) return { kind: "ok", ...choice(0, 0) };
  const mer = s.match(/^(.*?)\s*(a|p)\.?\s*(m\.?)?$/);
  const body = (mer ? (mer[1] ?? "") : s).trim();
  const half = mer ? (mer[2] ?? null) : null;
  const m = body.match(/^(\d{1,2})(?:\s*[:.h ]?\s*(\d{2}))?$/);
  if (!m) return { kind: "bad", hint: BAD_TIME };
  const hour = Number(m[1] ?? "");
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (min > 59) return { kind: "bad", hint: BAD_TIME };
  if (half) {
    // 1-12 with a or p; 13-23 only with p ("19:30pm" says the same twice).
    if (hour >= 1 && hour <= 12)
      return { kind: "ok", ...choice((hour % 12) + (half === "p" ? 12 : 0), min) };
    if (hour >= 13 && hour <= 23 && half === "p") return { kind: "ok", ...choice(hour, min) };
    return { kind: "bad", hint: BAD_TIME };
  }
  if (hour > 23) return { kind: "bad", hint: BAD_TIME };
  // A 24-hour time: a leading zero ("0730", "07:30"), four digits ("1930"), 0 or 13-23.
  const twentyFour = /^0\d/.test(body) || /^\d{4}$/.test(body) || hour === 0 || hour >= 13;
  if (twentyFour) return { kind: "ok", ...choice(hour, min) };
  const am = choice(hour % 12, min);
  const pm = choice((hour % 12) + 12, min);
  const typed = `${hour}${m[2] === undefined ? "" : `:${m[2]}`}`;
  return {
    kind: "ambiguous",
    options: [am, pm],
    hint: `Morning or evening? Tap one, or type ${typed}a or ${typed}p.`,
  };
}

export type TimesCheck = {
  valid: boolean;
  /** What to save: undefined when both boxes are empty. */
  times?: { earliest?: string; latest?: string };
  earliest: ClockParse;
  latest: ClockParse;
  /** What stops saving, said once for the pair (each box's own hint is on its parse). */
  hint?: string;
};

/** The "Earliest start" / "Latest end" pair: either may be left empty; the same time twice says nothing. Pure. */
export function checkTimes(earliestInput: string, latestInput: string): TimesCheck {
  const earliest = parseClockTime(earliestInput);
  const latest = parseClockTime(latestInput);
  const out: TimesCheck = { valid: false, earliest, latest };
  if (
    earliest.kind === "bad" ||
    latest.kind === "bad" ||
    earliest.kind === "ambiguous" ||
    latest.kind === "ambiguous"
  )
    return out;
  if (earliest.kind === "ok" && latest.kind === "ok" && earliest.value === latest.value)
    return {
      ...out,
      hint: "Earliest start and latest end are the same time. Change one, or clear both.",
    };
  const times: { earliest?: string; latest?: string } = {};
  if (earliest.kind === "ok") times.earliest = earliest.value;
  if (latest.kind === "ok") times.latest = latest.value;
  return times.earliest || times.latest ? { ...out, valid: true, times } : { ...out, valid: true };
}

/** "7:30 AM to 8:00 PM", "from 7:30 AM", "until 8:00 PM", or "" for a saved pair of times. Pure. */
export function timesLabel(t: { earliest?: string; latest?: string } | null | undefined): string {
  const e = clockLabel(t?.earliest);
  const l = clockLabel(t?.latest);
  if (e && l) return `${e} to ${l}`;
  if (e) return `from ${e}`;
  if (l) return `until ${l}`;
  return "";
}
