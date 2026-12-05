// ============================================================================
// workavailability.ts: the person's work availability (decision 1 of 1 Dec
// 2026), as it is stored on their profile (migration 20261203100000:
// profile.work_availability, work_availability_at) and as the applier reads
// it (availprofile.mjs). Pure: the shape, its normalisation, and which
// parked postings wait on a question about when the person can work.
//
// Nothing is assumed for anybody: until the person confirms it, a form that
// asks waits for them. Confirmed once, it is used on every hiring system.
// ============================================================================

export const WORK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const WORK_SHIFTS = ["morning", "afternoon", "evening", "overnight"] as const;
export const TRAVEL = ["none", "some", "frequent"] as const;

export type WorkDay = (typeof WORK_DAYS)[number];
export type WorkShift = (typeof WORK_SHIFTS)[number];

export type WorkAvailability = {
  days?: WorkDay[];
  shifts?: WorkShift[];
  hours?: { min: number; max: number };
  full_time?: boolean;
  part_time?: boolean;
  overtime?: boolean;
  rotating?: boolean;
  travel?: (typeof TRAVEL)[number];
  /** The earliest start and latest end on a work day, 24-hour "HH:MM" (either may be left out). */
  times?: { earliest?: string; latest?: string };
};

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The parts of what a page sends that make a valid availability: anything else is dropped. Pure. */
export function normalizeAvailability(input: unknown): WorkAvailability {
  const d = (input ?? {}) as Record<string, unknown>;
  const out: WorkAvailability = {};
  const days = d["days"];
  if (Array.isArray(days)) {
    const said = (days as unknown[]).map((v) => String(v).toLowerCase().slice(0, 3));
    out.days = WORK_DAYS.filter((x) => said.includes(x));
  }
  const shifts = d["shifts"];
  if (Array.isArray(shifts)) {
    const said = (shifts as unknown[]).map((v) => String(v).toLowerCase());
    out.shifts = WORK_SHIFTS.filter((x) => said.includes(x));
  }
  const h = d["hours"] as Record<string, unknown> | undefined;
  if (h && typeof h === "object") {
    const min = Number(h["min"]);
    const max = Number(h["max"]);
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 1 && max <= 80 && min <= max)
      out.hours = { min: Math.round(min), max: Math.round(max) };
  }
  for (const k of ["full_time", "part_time", "overtime", "rotating"] as const)
    if (typeof d[k] === "boolean") out[k] = d[k] as boolean;
  const travel = d["travel"];
  if (typeof travel === "string" && (TRAVEL as readonly string[]).includes(travel))
    out.travel = travel as (typeof TRAVEL)[number];
  // The earliest start and latest end on a work day: only a 24-hour "HH:MM"
  // (availability-input.ts parseClockTime makes it); the same time twice says nothing.
  const t = d["times"] as Record<string, unknown> | undefined;
  if (t && typeof t === "object" && !Array.isArray(t)) {
    const earliest =
      typeof t["earliest"] === "string" && CLOCK.test(t["earliest"]) ? t["earliest"] : undefined;
    const latest =
      typeof t["latest"] === "string" && CLOCK.test(t["latest"]) ? t["latest"] : undefined;
    if ((earliest || latest) && earliest !== latest)
      out.times = { ...(earliest ? { earliest } : {}), ...(latest ? { latest } : {}) };
  }
  return out;
}

/** Whether a saved availability says enough to answer the commonest questions (days and times of day). Pure. */
export function availabilityComplete(a: WorkAvailability | null | undefined): boolean {
  return Boolean(
    a &&
    Array.isArray(a.days) &&
    a.days.length > 0 &&
    Array.isArray(a.shifts) &&
    a.shifts.length > 0,
  );
}

// The same reading as availprofile.mjs asksAvailability, on a stop note's items.
const ASKS =
  /\b(availab\w*|which days|what days|what times?|which times?|time of day|shifts?|weekends?|overnight|nights?|evenings?|overtime|hours (per|a|each) week|weekly hours|desired hours|full[- ]?time|part[- ]?time|travel)\b/i;
const START = /\b(start|begin|join)\b/i;

/** Whether a parked posting's note names a question about when the person can work. Pure. */
export function waitsOnAvailability(note: string | null | undefined): boolean {
  const n = String(note ?? "");
  const list =
    n.match(
      /(?:stopped (?:before clicking|on):|refused to move past this screen over:)\s*([\s\S]*)$/i,
    )?.[1] ?? "";
  return list.split(/\s*;\s*/).some((item) => ASKS.test(item) && !START.test(item));
}
