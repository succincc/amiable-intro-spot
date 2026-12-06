/**
 * The person's work availability, confirmed once by them, and the one place
 * a form's availability question is answered from (decision 1 of 1 Dec: no
 * more "Any Day / Any Time" assumed for anybody).
 *
 * Stored on the person's own profile (migration 20261203100000:
 * profile.work_availability, a JSON object, and work_availability_at, when
 * they confirmed it; written only by src/lib/workavailability.functions.ts
 * with their own session). Until it is confirmed, nothing here answers: a
 * form that asks waits for the person, as any question only they can answer.
 *
 * Shape (every part optional; a part not given answers nothing):
 *   days:      ["mon","tue","wed","thu","fri","sat","sun"]  the days they can work
 *   shifts:    ["morning","afternoon","evening","overnight"] the times of day they can work
 *   hours:     { min, max }                                   hours a week they want
 *   full_time: true | false;  part_time: true | false        the kinds of job they take
 *   overtime:  true | false;  travel: "none" | "some" | "frequent"
 *   rotating:  true | false   (a rotating or changing schedule)
 *   times:     { earliest, latest }   24-hour "HH:MM": the earliest start and
 *              latest end on a work day (either may be left out; written by
 *              the card through src/lib/availability-input.ts, never guessed)
 * The earliest start stays where it is (profile.earliest_start).
 *
 * Pure, so unit.mjs checks it; the same answers on every hiring system.
 */

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const SHIFTS = ["morning", "afternoon", "evening", "overnight"];
const DAY_WORDS = { mon: /\bmon(day)?s?\b/, tue: /\btue(s|sday)?s?\b/, wed: /\bwed(nesday)?s?\b/, thu: /\bthu(r|rs|rsday)?s?\b/, fri: /\bfri(day)?s?\b/, sat: /\bsat(urday)?s?\b/, sun: /\bsun(day)?s?\b/ };
const SHIFT_WORDS = {
  morning: /\b(morning|mornings|day shift|days?\b(?! ?(a|per) week)|1st|first shift|early|opening|am\b)/,
  afternoon: /\b(afternoon|afternoons|mid ?day|midday)\b/,
  evening: /\b(evening|evenings|2nd|second shift|swing|closing|pm\b|late)\b/,
  overnight: /\b(overnight|overnights|night|nights|night shift|3rd|third shift|graveyard)\b/,
};

/** The person's confirmed availability, or null: a profile row (or the applier's copy of it). Pure. */
export function workAvailability(profile) {
  const a = profile?.work_availability;
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  if (!profile?.work_availability_at) return null;
  return a;
}

/** Whether a question or a list asks when the person can work (days, times, shifts, hours, weekends, overtime, travel). Pure. */
export function asksAvailability(question) {
  const q = String(question ?? "").toLowerCase();
  if (/\b(start|begin|join)\b/.test(q) && !/\b(shift|time|day)s? (do|would|can)\b/.test(q)) return false;
  // fc/answers: a vehicle, a car or transportation is not when the person can work or travel.
  if (/\b(vehicle|car|automobile|transportation|driver|drivers|licen[cs]e)\b/.test(q)) return false;
  // fc/answers: a day by name ("able to work on Sundays?") is asked the same way.
  if (/\bwork\b/.test(q) && /\b(mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)\b/.test(q)) return true;
  return /\b(availab\w*|which days|what days|days (of the week )?(are|can|would)|what times?|which times?|time of day|shifts?|weekends?|overnight|nights?|evenings?|overtime|hours (per|a|each) week|weekly hours|desired hours|full[- ]?time|part[- ]?time|travel)\b/.test(q);
}

const allOf = (list, want) => want.every((x) => (list ?? []).includes(x));
const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/** For one line of a list of days, whether the person's days say tick it. Null: the line is not a day. Pure. */
export function dayLine(line, a) {
  const l = norm(line);
  const days = a?.days;
  if (!Array.isArray(days)) return null;
  if (/^(none|not available|unavailable|n\/?a)\b/.test(l)) return false;
  if (/\b(any|all|every) ?days?\b|\b7 days\b|^open availability$|^fully available$|^flexible$/.test(l)) return allOf(days, DAYS);
  if (/\bweekdays?\b|monday ?(-|through|to|–) ?friday/.test(l)) return allOf(days, ["mon", "tue", "wed", "thu", "fri"]);
  if (/\bweekends?\b|saturday (and|&) sunday/.test(l)) return allOf(days, ["sat", "sun"]);
  const named = DAYS.filter((d) => DAY_WORDS[d].test(l));
  if (named.length === 1) return days.includes(named[0]);
  return null;
}

/** For one line of a list of times or shifts, whether the person's shifts say tick it. Null: not a time. Pure. */
export function shiftLine(line, a) {
  const l = norm(line);
  const shifts = a?.shifts;
  if (!Array.isArray(shifts)) return null;
  if (/^(none|not available|unavailable|n\/?a)\b/.test(l)) return false;
  if (/\b(any|all) ?(time|shifts?)\b|^open availability$|^fully available$|^flexible$|^anytime$/.test(l)) return allOf(shifts, SHIFTS);
  if (/\brotating\b|\bvaries\b|\bvariable\b/.test(l)) return a?.rotating === true;
  const named = SHIFTS.filter((s) => SHIFT_WORDS[s].test(l));
  if (named.length === 1) return shifts.includes(named[0]);
  if (named.length > 1) return allOf(shifts, named);
  return null;
}

/**
 * The lines of a list to tick for an availability question, from the
 * person's confirmed availability: [] where none fits, null where this is
 * not a list about days or times or the person has not said. Pure.
 */
export function availabilityPicks(question, options, a) {
  if (!a || !asksAvailability(question)) return null;
  const lines = (options ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  if (!lines.length) return null;
  const q = norm(question);
  const aboutTimes = /\b(times?|shifts?|time of day|hours of the day)\b/.test(q) && !/\bdays?\b/.test(q.replace(/\bdays? shift\b/, ""));
  const picks = [];
  let read = 0;
  for (const line of lines) {
    const v = aboutTimes ? shiftLine(line, a) ?? dayLine(line, a) : dayLine(line, a) ?? shiftLine(line, a);
    if (v === null) continue;
    read++;
    if (v) picks.push(line);
  }
  if (!read) return null;
  // An "any" line ticked says it all: the single lines beside it are left as they are.
  const any = picks.find((p) => /\b(any|all|every)\b|^open availability$|^fully available$|^flexible$|^anytime$/i.test(p));
  return any ? [any] : picks;
}

/**
 * A yes/no or short answer to an availability question, from the person's
 * confirmed availability; null where it does not say (the person answers).
 * Pure.
 */
export function availabilityAnswer(question, a) {
  if (!a || !asksAvailability(question)) return null;
  const q = norm(question);
  if (/\b(or|and)\b.*\?.*\?/.test(q)) return null;
  const yn = (v) => (v === true ? "Yes" : v === false ? "No" : null);
  const hasDays = Array.isArray(a.days);
  const hasShifts = Array.isArray(a.shifts);
  // How many hours a week.
  if (/\bhours\b/.test(q) && /\b(per|a|each) week\b|\bweekly\b|desired hours/.test(q) && !/^(are|can|will|would|do)\b/.test(q)) {
    const h = a.hours;
    if (h && Number.isFinite(Number(h.min)) && Number.isFinite(Number(h.max))) return Number(h.min) === Number(h.max) ? String(h.min) : `${h.min}-${h.max}`;
    if (h != null && typeof h !== "object" && Number.isFinite(Number(h)) && Number(h) > 0) return String(h);
    return null;
  }
  if (!/^(are|can|will|would|do|is|have)\b/.test(q)) return null;
  if (/\bovertime\b/.test(q)) return yn(a.overtime);
  if (/\btravel\b/.test(q)) return a.travel === "none" ? "No" : a.travel === "some" || a.travel === "frequent" ? "Yes" : null;
  if (/\bfull[- ]?time\b/.test(q) && !/\bpart[- ]?time\b/.test(q)) return yn(a.full_time);
  if (/\bpart[- ]?time\b/.test(q) && !/\bfull[- ]?time\b/.test(q)) return yn(a.part_time);
  if (/\b(rotating|varied|variable|changing)\b/.test(q)) return yn(a.rotating);
  const wantShift = SHIFTS.filter((s) => s !== "morning" && SHIFT_WORDS[s].test(q));
  const wantDays = [];
  if (/\bweekends?\b/.test(q)) wantDays.push("sat", "sun");
  if (/\bweekdays?\b|\bmon(day)? ?(-|–|through|thru|to) ?fri(day)?\b/.test(q)) wantDays.push("mon", "tue", "wed", "thu", "fri");
  for (const d of DAYS) if (DAY_WORDS[d].test(q) && !wantDays.includes(d)) wantDays.push(d);
  if (/\b(any|all) (shifts?|days?|hours|times?)\b|\bflexible (schedule|hours)\b|\bopen availability\b/.test(q)) {
    if (!hasDays || !hasShifts) return null;
    return allOf(a.days, DAYS) && allOf(a.shifts, SHIFTS) ? "Yes" : "No";
  }
  if (!wantShift.length && !wantDays.length) return null;
  if (wantShift.length && !hasShifts) return null;
  if (wantDays.length && !hasDays) return null;
  const okShift = wantShift.every((s) => a.shifts.includes(s));
  const okDays = wantDays.every((d) => a.days.includes(d));
  return okShift && okDays ? "Yes" : "No";
}

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** "19:30" -> "7:30 PM"; anything else -> null. Pure. */
export function clockWords(v) {
  const m = String(v ?? "").match(CLOCK);
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * A written question about the hours of the day the person can work ("What
 * hours are you available to work?", "What times are you available?", "What
 * is the latest time you are available?", "What time can you start your
 * shift?"), answered from the start and end times they confirmed
 * (`times`): "7:30 AM - 8:00 PM", "From 7:30 AM", "Until 8:00 PM", or one
 * of them where only that end is asked. Null where they said neither, where
 * the end asked is the one they did not say, or where the question is about
 * hours a week, days, a yes or no, or a start date. Free text only: never a
 * pick from a list. Pure.
 */
export function availabilityTimes(question, a) {
  if (!a || !asksAvailability(question)) return null;
  const t = a.times;
  if (!t || typeof t !== "object") return null;
  const from = clockWords(t.earliest);
  const until = clockWords(t.latest);
  if (!from && !until) return null;
  const q = norm(question);
  if (/^(are|can|will|would|do|is|have|could)\b/.test(q)) return null;
  if (/\b(per|a|each) (week|day|month)\b|\bweekly\b|\bdaily\b|\bhow (many|much|long|soon)\b|desired hours|\b(start|begin) date\b|\bwhen\b/.test(q)) return null;
  // Asked as the hours of the day, not as a count ("Hours available" alone may be hours a week: the person's).
  if (!/\b(what|which) (hours|times?)\b|\b(what|which) are your (available |working |work )?(hours|times)\b|\b(earliest|latest) (time|hour)s?\b|\b(earliest|latest) you\b/.test(q)) return null;
  // Days, shifts or weekends asked alongside: more than the times say.
  if (/\b(days?|weekends?|weekdays?|shifts?)\b/.test(q.replace(/\b(work ?days?|days? shifts?|shifts? start|start (of )?(your |the )?shifts?|your shift)\b/g, ""))) return null;
  const endAsked = /\b(latest|end|ends|finish|stop|leave|off)\b/.test(q);
  const startAsked = /\b(earliest|start|begin|arrive)\b/.test(q);
  if (endAsked && !startAsked) return until;
  if (startAsked && !endAsked) return from;
  if (from && until) return `${from} - ${until}`;
  return from ? `From ${from}` : `Until ${until}`;
}

/**
 * One box of a Workday availability screen: its own words, and the words of
 * its row or group (a day's row of time slots, or the question over a list).
 * true: the person's confirmed availability says tick it; false: it says
 * not to; null: nothing here reads it (left as it is). Pure.
 */
export function boxDecision(own, group, a) {
  if (!a) return null;
  const g = norm(group);
  const dayRow = DAYS.filter((d) => DAY_WORDS[d].test(g));
  // A day's row of time slots: "Monday" over "Any Time", "Morning"...
  if (dayRow.length === 1 && g.replace(DAY_WORDS[dayRow[0]], "").replace(/[^a-z]/g, "").length < 12) {
    if (!Array.isArray(a.days)) return null;
    if (!a.days.includes(dayRow[0])) return /^(none|not available|unavailable)\b/.test(norm(own));
    return shiftLine(own, a);
  }
  const picks = availabilityPicks(group || own, [own], a);
  if (picks === null) return null;
  return picks.length > 0;
}

const DAY_NAMES = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const SHIFT_NAMES = { morning: "mornings", afternoon: "afternoons", evening: "evenings", overnight: "overnights" };
const listWords = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The person's days in words: a run of days as "Monday to Saturday", others listed. Pure. */
export function daysWords(days) {
  const on = DAYS.filter((d) => (days ?? []).includes(d));
  if (!on.length) return null;
  if (on.length === 7) return "Any day";
  const i0 = DAYS.indexOf(on[0]);
  const run = on.every((d, i) => DAYS.indexOf(d) === i0 + i);
  return run && on.length >= 3 ? `${DAY_NAMES[on[0]]} to ${DAY_NAMES[on[on.length - 1]]}` : listWords(on.map((d) => DAY_NAMES[d]));
}

/**
 * "Please enter the days and times you are available to work" (a tester's form, 6 Dec 2026), asked as free text:
 * the days and the hours (or shifts) the person confirmed, in words. Only where the question asks days (and times or
 * shifts) together and is not a yes or no; null where either part is not confirmed. Pure.
 */
export function availabilityDaysTimes(question, a) {
  if (!a || !asksAvailability(question)) return null;
  const q = norm(question);
  if (/^(are|can|will|would|do|is|have|could)\b/.test(q)) return null;
  if (!/\b(days?|schedule|availability)\b/.test(q) || !/\b(times?|hours|shifts?|when|schedule|availability)\b/.test(q)) return null;
  if (/\b(per|a|each) (week|day|month)\b|\bhow (many|much|long|soon)\b|\b(start|begin) date\b/.test(q)) return null;
  const days = daysWords(a.days);
  if (!days) return null;
  const from = clockWords(a.times?.earliest);
  const until = clockWords(a.times?.latest);
  const when = from && until ? `${from} - ${until}` : Array.isArray(a.shifts) && a.shifts.length ? (allOf(a.shifts, SHIFTS) ? "any shift" : listWords(SHIFTS.filter((s) => a.shifts.includes(s)).map((s) => SHIFT_NAMES[s]))) : null;
  return when ? `${days}, ${when}` : null;
}

/**
 * How much the person will travel, from their confirmed "none" / "some" / "frequent": a list's line (the least
 * travel the answer covers: "some" is up to a quarter of the time, "frequent" up to half) or, asked as text, the same
 * in words. A yes or no is availabilityAnswer's. Null where the travel is not confirmed or nothing fits. Pure.
 */
export function travelAnswer(question, options, a) {
  const q = norm(question);
  if (!a || !/\btravel\w*\b/.test(q) || /\b(expenses?|reimburs\w*|vehicle|car|time to work|commute)\b/.test(q)) return null;
  if (/^(are|can|will|would|do|is|have|could)\b/.test(q)) return null;
  const t = a.travel;
  if (!["none", "some", "frequent"].includes(t)) return null;
  const cap = t === "none" ? 0 : t === "some" ? 25 : 50;
  const lines = (options ?? []).map((o) => String(o ?? "")).filter((o) => o.trim());
  if (!lines.length) return t === "none" ? "None" : t === "some" ? "Up to 25% of the time" : "Up to 50% of the time";
  const pct = (l) => { const m = norm(l).match(/(\d{1,3})\s*%/g); return m ? Math.max(...m.map((x) => Number(x.replace(/\D/g, "")))) : null; };
  if (t === "none") return lines.find((l) => /^(none|no travel|0\s*%|not willing|no\b|never)/i.test(norm(l)) || pct(l) === 0) ?? null;
  // The smallest bracket that covers the cap, else the largest under it.
  const withPct = lines.map((l) => [l, pct(l)]).filter(([, p]) => p !== null && p > 0);
  if (withPct.length) {
    const over = withPct.filter(([, p]) => p >= cap).sort((x, y) => x[1] - y[1]);
    if (over.length) return over[0][0];
    return withPct.sort((x, y) => y[1] - x[1])[0][0];
  }
  const words = t === "some" ? /\b(occasional\w*|some|minimal|limited|light|rarely|sometimes)\b/i : /\b(frequent\w*|regular\w*|often|moderate)\b/i;
  return lines.find((l) => words.test(norm(l))) ?? null;
}
