// ============================================================================
// schedprefs.ts — the person's own limits on when an interview may be
// offered, confirmed or booked for them (scheduling_prefs, migration
// 20261130221000).
//
// The preferences only ever narrow. A time is offered, confirmed or booked
// only if it is, as before, inside the availability the person stated and
// free on their calendar and held for nobody else (availability.ts), AND:
//
//   - on one of their days, between their earliest and latest minute;
//   - no sooner than their least notice;
//   - with their gap kept clear around anything busy or held;
//   - on a day that does not already hold their most interviews.
//
// Somebody with no saved preferences is treated exactly as before they
// existed: every function here takes `null` for "no row" and then changes
// nothing. Pure, so every rule has a test.
// ============================================================================

import { cleanSlots, instantAt, type Busy, type Hold, type Kind, type Slot } from "./availability.ts";

export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Day = (typeof DAYS)[number];

export type SchedPrefs = {
  /** Minutes from midnight: no interview starts before this. */
  earliest_min: number;
  /** Minutes from midnight: every interview has ended by this. */
  latest_min: number;
  days: Day[];
  min_notice_hours: number;
  buffer_min: number;
  max_per_day: number;
  /** The zone the hours and days are read in; null is the profile's own. */
  timezone: string | null;
  /** The sub-switch for booking through a scheduling link. Off unless the person turns it on. */
  book_from_links: boolean;
};

/** What a new row holds (the migration's own defaults). Not applied to anybody who has no row. */
export const DEFAULT_PREFS: SchedPrefs = {
  earliest_min: 540,
  latest_min: 1020,
  days: ["mon", "tue", "wed", "thu", "fri"],
  min_notice_hours: 18,
  buffer_min: 15,
  max_per_day: 2,
  timezone: null,
  book_from_links: false,
};

export function validZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : NaN);

/** What was asked to be saved, checked; the first thing wrong, in the person's words. */
export function validatePrefs(input: Partial<Record<keyof SchedPrefs, unknown>>, base: SchedPrefs = DEFAULT_PREFS): { ok: true; prefs: SchedPrefs } | { ok: false; error: string } {
  const pick = <K extends keyof SchedPrefs>(k: K) => (input[k] === undefined ? base[k] : input[k]);
  const earliest = whole(pick("earliest_min"));
  const latest = whole(pick("latest_min"));
  if (!(earliest >= 0 && earliest <= 1380)) return { ok: false, error: "The earliest time must be a time of day." };
  if (!(latest >= 60 && latest <= 1440)) return { ok: false, error: "The latest time must be a time of day." };
  if (latest - earliest < 60) return { ok: false, error: "Leave at least an hour between the earliest and the latest time." };
  const rawDays = pick("days");
  const days = DAYS.filter((d) => Array.isArray(rawDays) && (rawDays as unknown[]).includes(d));
  if (!days.length) return { ok: false, error: "Choose at least one day." };
  if (Array.isArray(rawDays) && (rawDays as unknown[]).some((d) => !DAYS.includes(d as Day))) return { ok: false, error: "Days are sun, mon, tue, wed, thu, fri or sat." };
  const notice = whole(pick("min_notice_hours"));
  if (!(notice >= 2 && notice <= 336)) return { ok: false, error: "Notice is between 2 hours and 14 days." };
  const buffer = whole(pick("buffer_min"));
  if (!(buffer >= 0 && buffer <= 240)) return { ok: false, error: "The gap around other things is between 0 and 240 minutes." };
  const perDay = whole(pick("max_per_day"));
  if (!(perDay >= 1 && perDay <= 8)) return { ok: false, error: "Interviews in one day: between 1 and 8." };
  const zone = pick("timezone");
  if (zone !== null && zone !== "" && !validZone(zone)) return { ok: false, error: "That is not a time zone this knows (for example America/New_York)." };
  return {
    ok: true,
    prefs: {
      earliest_min: earliest,
      latest_min: latest,
      days,
      min_notice_hours: notice,
      buffer_min: buffer,
      max_per_day: perDay,
      timezone: zone ? String(zone) : null,
      book_from_links: pick("book_from_links") === true,
    },
  };
}

/** A stored row as preferences that can be relied on; null for no row, or one that cannot be read (then nothing is narrowed, and nothing is booked from links). */
export function cleanPrefs(row: unknown): SchedPrefs | null {
  if (!row || typeof row !== "object") return null;
  const v = validatePrefs(row as Partial<Record<keyof SchedPrefs, unknown>>);
  return v.ok ? v.prefs : null;
}

/** The zone scheduling is read in: the preferences' own, else the profile's, else Eastern. */
export function zoneFor(prefs: SchedPrefs | null, profileZone: string | null | undefined): string {
  if (prefs?.timezone && validZone(prefs.timezone)) return prefs.timezone;
  const z = String(profileZone ?? "").trim();
  return validZone(z) ? z : "America/New_York";
}

/** The weekday of a calendar day ("2026-12-01"), which is the same in every zone. */
export function weekdayOf(day: string): Day {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

/** The person's windows, cut down to their days and hours. With no preferences: as they were. */
export function narrowSlots(slots: Slot[], prefs: SchedPrefs | null): Slot[] {
  if (!prefs) return slots;
  const out: Slot[] = [];
  for (const s of slots) {
    if (!prefs.days.includes(weekdayOf(s.day))) continue;
    const from = Math.max(s.from, prefs.earliest_min);
    const to = Math.min(s.to, prefs.latest_min);
    if (to - from < 30) continue;
    out.push({ ...s, from, to });
  }
  return out;
}

function localDay(zone: string, at: Date): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at)) p[part.type] = part.value;
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
}

/**
 * How many interviews each day already holds: every booked time, and one for
 * each other employer with times on offer that day (they will take one).
 */
export function dayLoad(holds: Hold[], zone: string): Map<string, number> {
  const seen = new Set<string>();
  const load = new Map<string, number>();
  for (const h of holds) {
    const day = localDay(zone, new Date(h.start));
    const key = h.state === "booked" ? `${day}|booked|${h.start}` : `${day}|offered|${h.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    load.set(day, (load.get(day) ?? 0) + 1);
  }
  return load;
}

/** What availability.ts offerable() is told, from the preferences; with none, its own defaults. */
export function offerOptions(prefs: SchedPrefs | null, holds: Hold[], zone: string): { noticeHours?: number; padMinutes?: number; maxPerDay?: number; dayLoad?: Map<string, number> } {
  if (!prefs) return {};
  return { noticeHours: prefs.min_notice_hours, padMinutes: prefs.buffer_min, maxPerDay: prefs.max_per_day, dayLoad: dayLoad(holds, zone) };
}

/**
 * Whether one time an employer proposed may be confirmed: inside a window
 * (already narrowed by narrowSlots), after the notice, clear of busy and
 * held times by the gap, and on a day with room. `windows` and `others` are
 * what the caller would have used without preferences.
 */
export function allows(
  at: Date,
  minutes: number,
  ctx: { windows: Slot[]; busy: Busy[]; others: Hold[]; prefs: SchedPrefs | null; now: Date; zone: string; format?: Kind | null; noticeHours?: number },
): { ok: true } | { ok: false; why: string } {
  const prefs = ctx.prefs;
  const notice = prefs?.min_notice_hours ?? ctx.noticeHours ?? 18;
  const pad = (prefs?.buffer_min ?? 15) * 60_000;
  const s = at.getTime();
  const e = s + minutes * 60_000;
  if (s < ctx.now.getTime() + notice * 3_600_000) return { ok: false, why: "sooner than the notice asked for" };
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone: ctx.zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(at)) p[part.type] = part.value;
  const day = `${p["year"]}-${p["month"]}-${p["day"]}`;
  const mins = (Number(p["hour"]) % 24) * 60 + Number(p["minute"]);
  const windows = narrowSlots(ctx.windows, prefs);
  const inside = windows.some((w) => w.day === day && w.from <= mins && mins + minutes <= w.to && (!ctx.format || w.kinds.includes(ctx.format)));
  if (!inside) return { ok: false, why: "outside the availability" };
  const taken = [...ctx.busy, ...ctx.others].map((b) => [Date.parse(b.start) - pad, Date.parse(b.end) + pad] as const);
  if (taken.some(([bs, be]) => s < be && e > bs)) return { ok: false, why: "not free" };
  if (prefs && (dayLoad(ctx.others, ctx.zone).get(day) ?? 0) >= prefs.max_per_day) return { ok: false, why: "the day already holds the most interviews wanted" };
  return { ok: true };
}

/**
 * Every start time, on the hour and the half hour, that the person may be
 * booked into over the coming days: inside their windows (narrowed by their
 * preferences), after the notice, clear of busy and held times by the gap,
 * on a day with room. This is the whole of what a booking page may be asked
 * for (booking.server.ts stores it; the database refuses any other time).
 */
export function acceptableStarts(
  slots: Slot[],
  busy: Busy[],
  others: Hold[],
  prefs: SchedPrefs | null,
  opts: { now: Date; zone: string; minutes: number; format?: Kind | null; days?: number; most?: number; noticeHours?: number },
): Date[] {
  const horizon = opts.now.getTime() + (opts.days ?? 14) * 86_400_000;
  const windows = narrowSlots(cleanSlots(slots), prefs);
  const out: Date[] = [];
  for (const w of windows) {
    for (let m = Math.ceil(w.from / 30) * 30; m + opts.minutes <= w.to; m += 30) {
      const at = instantAt(opts.zone, w.day, m);
      if (at.getTime() > horizon) continue;
      // Narrowing is the same twice over, so the preferences are asked whole.
      const ok = allows(at, opts.minutes, { windows: [w], busy, others, prefs, now: opts.now, zone: opts.zone, format: opts.format ?? null, ...(opts.noticeHours !== undefined ? { noticeHours: opts.noticeHours } : {}) });
      if (ok.ok && !out.some((o) => o.getTime() === at.getTime())) out.push(at);
      if (out.length >= (opts.most ?? 400)) return out.sort((a, b) => a.getTime() - b.getTime());
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** What the preferences do and never do, in the words the settings page shows. */
export const PREFS_COPY = {
  title: "Scheduling preferences",
  summary: "Limits on when an interview may be offered, confirmed or booked for you. They only narrow the availability you set: they never add a time.",
  will: [
    "Keep every offered or confirmed time on your chosen days, between your earliest and latest time",
    "Leave the notice you ask for before any interview",
    "Keep your gap clear around anything on your Google calendar and around other interviews",
    "Stop offering times on a day once it holds your most interviews",
  ],
  never: [
    "Offer, confirm or book a time outside the availability you set",
    "Offer a time that is busy on your calendar or held for another employer",
    "Turn down a time an employer proposed (that is left for you)",
  ],
};

export const BOOK_LINKS_COPY = {
  title: "Book from scheduling links",
  summary:
    "When an employer sends a plain public booking page (pick a time, enter your name and email), pick a time inside your availability and book it for you. Off unless you turn it on, and only while \"Arrange interview times\" is on.",
  will: [
    "Pick only a time inside your availability and preferences that your Google calendar shows free",
    "Hold the time first, so nobody else is offered it",
    "Enter only your name, your email and, if asked, your phone number",
    "Tell you at once what was booked, or that it is yours to pick",
  ],
  never: [
    "Sign in to anything as you, or create an account",
    "Get round a human check, a verification code or any other check on the page: it stops and the link comes to you",
    "Answer any other question on the page: it stops and the link comes to you",
    "Press confirm twice, or try again after a booking that may have gone through",
    "Open a page of a scheduling system that is not on the owner's allow-list (as shipped, none is)",
  ],
};
