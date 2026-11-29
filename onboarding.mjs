// How complete one person's record is for applying unattended, and what each
// gap costs: the answers on file that forms ask for, which are blank, and
// how many postings are waiting on the person because of each. Field names
// and counts only: no value, no employer, no title.
//
//   node forusers.mjs onboarding.mjs
//
// A blank is reported as settled where the record already settles it by
// rule (eligibility.mjs, fromprofile.mjs): a date of birth answers "over
// 18", a citizenship of the United States answers sponsorship. Self-ID
// answers are listed apart: blank there is a choice, and forms are given
// "decline to self-identify" — never a guess.
import "./quiet.mjs";
process.env.STUCK_IMPORT_ONLY = "1";
const { stoppedOn } = await import("./stuck.mjs");
const { ageFrom } = await import("./eligibility.mjs");
const { conditionsOf, OTHER_COUNTRY } = await import("./screening.mjs");
const { questionKey } = await import("./normalize.mjs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

const blank = (v) => v === null || v === undefined || String(v).trim() === "";
const us = (p) => /^united states|^usa?$|^u\.s\.?/i.test(String(p.citizenship ?? "").trim());

/** What forms ask for, and whether the record answers it: "on file", "settled by rule", or "blank". */
export function essentials(p, now = new Date()) {
  const has = (k) => !blank(p[k]);
  const settled = (cond) => (cond ? "settled by rule" : "blank");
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
    over_18: has("over_18") ? "on file" : settled(ageFrom(p.date_of_birth, now) !== null),
    date_of_birth: has("date_of_birth") ? "on file" : "blank",
    background_check: has("can_background_check") ? "on file" : "blank",
    earliest_start: has("earliest_start") ? "on file" : "blank",
    availability: has("availability") || (Array.isArray(p.availability_slots) && p.availability_slots.length) ? "on file" : "blank",
    education_level: has("education_level") ? "on file" : "blank",
    years_experience: has("years_experience") ? "on file" : "blank",
    willing_to_relocate: has("willing_to_relocate") ? "on file" : "blank",
    salary: has("salary_expectation") || has("salary_min") ? "on file" : "blank",
  };
}

const SELF_ID = ["veteran_status", "disability_status", "gender", "race_ethnicity", "hispanic_latino"];

/** Which record field (or the saved answers) a stopped-on question shape would come from. */
export function fieldFor(shape) {
  // Shapes come lowercased from stuck.mjs, digits as "n".
  const s = String(shape ?? "").toLowerCase();
  // Two questions in one, or another country's work status: never one of
  // the profile's facts (screening.mjs).
  if (conditionsOf(questionKey(s.replace(/\bn\b/g, "18")))) return "a saved answer (two questions in one)";
  if (/citizen|sponsor|visa|authori[sz]ed|eligible to work|right to work/.test(s) && OTHER_COUNTRY.test(questionKey(s))) return "a saved answer (another country)";
  if (/\b(n|eighteen|twenty-one)\b.{0,20}\b(older|over)\b|\bage\b|years of age|years old/.test(s)) return "over_18 / date_of_birth";
  // F-1 or J-1 status: settled for a citizen of the United States, so it waits on citizenship.
  if (/citizen|\bf-n\b|\bj-n\b/.test(s)) return "citizenship";
  if (/sponsor|visa/.test(s)) return "needs_sponsorship";
  if (/authori[sz]ed|eligible to work|right to work/.test(s)) return "work_authorized";
  if (/shift|weekend|nights?|days? (of the week|available)|schedule|hours (per|a) week|how many hours|full.?time|part.?time/.test(s)) return "availability";
  if (/start date|when can you start|available to start/.test(s)) return "earliest_start";
  if (/salary|pay|compensation|wage/.test(s)) return "salary";
  if (/background|drug/.test(s)) return "background_check";
  if (/relocat/.test(s)) return "willing_to_relocate";
  if (/degree|education|diploma|gpa/.test(s)) return "education_level (GPA: a saved answer)";
  if (/experience|years/.test(s)) return "years_experience, or a saved answer";
  if (/first.?generation|veteran|disabilit|gender|race|ethnic|hispanic/.test(s)) return "self-ID (never guessed)";
  return "a saved answer";
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const [p] = await get("profile?id=eq.1&select=*");
  if (!p) {
    console.log("no profile yet: nothing to report");
    return;
  }
  const e = essentials(p);
  const missing = Object.entries(e).filter(([, v]) => v === "blank").map(([k]) => k);
  const byRule = Object.entries(e).filter(([, v]) => v === "settled by rule").map(([k]) => k);
  const total = Object.keys(e).length;
  console.log(`record: ${total - missing.length} of ${total} answers forms ask for are on file or settled by rule${byRule.length ? ` (by rule: ${byRule.join(", ")})` : ""}`);
  console.log(`blank: ${missing.length ? missing.join(", ") : "none"}`);
  console.log(`self-ID left blank (forms get "decline to self-identify"): ${SELF_ID.filter((k) => blank(p[k])).join(", ") || "none"}`);
  const answers = await get("answers?select=confirmed,reusable&limit=5000");
  console.log(`saved answers: ${answers.length}, confirmed by the person ${answers.filter((a) => a.confirmed).length}`);
  const waiting = await get("jobs?status=eq.needs_help&help_reason=eq.incomplete&select=last_error&limit=2000");
  const byField = {};
  for (const j of waiting) {
    const f = fieldFor(stoppedOn(j.last_error) ?? "");
    byField[f] = (byField[f] ?? 0) + 1;
  }
  const sorted = Object.entries(byField).sort((a, b) => b[1] - a[1]);
  console.log(`postings waiting on an answer: ${waiting.length}`);
  for (const [f, n] of sorted) console.log(`  ${String(n).padStart(3)} x ${f}${missing.some((m) => f.includes(m)) ? "  <- blank on the record" : ""}`);
}

if (process.env.ONBOARDING_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`onboarding: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
