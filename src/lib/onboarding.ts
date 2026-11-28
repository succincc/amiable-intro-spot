// ============================================================================
// onboarding.ts — how complete a person's record is for applying unattended:
// the answers forms ask for, each "on file", "settled by rule" (a date of
// birth answers over 18; United States citizenship answers sponsorship and
// work authorization) or "blank". The same rules as the engine's
// onboarding.mjs, for the dashboard. Nothing is guessed; self-ID answers are
// listed apart, and blank there is a choice.
// ============================================================================

export type Completeness = "on file" | "settled by rule" | "blank";

/** Age in whole years from a typed date of birth (YYYY-MM-DD or MM/DD/YYYY); null when unreadable. */
export function ageFrom(dob: unknown, now = new Date()): number | null {
  const m = String(dob ?? "")
    .trim()
    .match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$|^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = m[3]
    ? [Number(m[3]), Number(m[1]), Number(m[2])]
    : [Number(m[4]), Number(m[5]), Number(m[6])];
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCMonth() !== mo - 1 || born.getTime() > now.getTime()) return null;
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < mo || (now.getUTCMonth() + 1 === mo && now.getUTCDate() < d)) age--;
  return age;
}

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
const us = (p: Record<string, unknown>) =>
  /^united states|^usa?$|^u\.s\.?/i.test(String(p["citizenship"] ?? "").trim());

/** Each answer forms ask for, and whether the record has it. */
export function essentials(
  p: Record<string, unknown>,
  now = new Date(),
): Record<string, Completeness> {
  const has = (k: string) => !blank(p[k]);
  const settled = (cond: boolean): Completeness => (cond ? "settled by rule" : "blank");
  const slots = p["availability_slots"];
  return {
    name: has("full_name") ? "on file" : "blank",
    email: has("email") ? "on file" : "blank",
    phone: has("phone") ? "on file" : "blank",
    street_address: has("address") ? "on file" : "blank",
    city_state_zip: has("city") && has("state") && has("postal_code") ? "on file" : "blank",
    resume: has("resume_text") || has("resume_file_path") ? "on file" : "blank",
    work_authorized: has("work_authorized") ? "on file" : settled(us(p)),
    needs_sponsorship: has("needs_sponsorship") ? "on file" : settled(us(p)),
    citizenship: has("citizenship") ? "on file" : "blank",
    over_18: has("over_18") ? "on file" : settled(ageFrom(p["date_of_birth"], now) !== null),
    date_of_birth: has("date_of_birth") ? "on file" : "blank",
    background_check: has("can_background_check") ? "on file" : "blank",
    earliest_start: has("earliest_start") ? "on file" : "blank",
    availability:
      has("availability") || (Array.isArray(slots) && slots.length > 0) ? "on file" : "blank",
    education_level: has("education_level") ? "on file" : "blank",
    years_experience: has("years_experience") ? "on file" : "blank",
    willing_to_relocate: has("willing_to_relocate") ? "on file" : "blank",
    salary: has("salary_expectation") || has("salary_min") ? "on file" : "blank",
  };
}

export const SELF_ID = [
  "veteran_status",
  "disability_status",
  "gender",
  "race_ethnicity",
  "hispanic_latino",
] as const;
