/**
 * recordanswer.mjs: candidate-information questions the person's own record
 * answers and no reader read (Operation Renaissance, coverage; beside
 * fieldanswer.mjs, under the same release gate).
 *
 *   residence      "Do you live in Texas?": Yes or No from the profile's state, for a state whose name is not
 *                  also a city or a country (New York, Washington, Georgia stay the person's)
 *   city, street   "What city do you live in?", "Street address": the profile's own
 *   preferred name only where the profile holds one (never the first name in its place)
 *   employer, title "Current employer", "Most recent job title": from the dated roles; "current" only where exactly
 *                  one role runs to now
 *   duration       "How many years did you work at X?", "How long have you worked for your current employer?":
 *                  whole years (and months) over that role's own dates; X must be an employer on the record
 *   education      "Highest level of education": the profile's level, in the list's own line; "Do you have a high
 *                  school diploma or GED?": Yes where the record names one or a college degree in words (never letters: "MS Office" is no master's); never a No
 *
 * An employer or a title comes back marked `block`: on a live form those boxes belong to the work-history section, which
 * the applier types block by block from the person's roles (its own path); the engine settles the question for the
 * pass and never hands the applier a value for the box.
 *
 * From the record only: an empty field, a role without dates, two roles running to now, a list without the line,
 * or a question that asks anything more, is null and stays the person's. Never pay (the record's own reading,
 * intel.mjs), never a legally significant fact. { answer, why } or null. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { fitAnswer } from "./options.mjs";
import { STATES } from "./quiet.mjs";
import { labelKey } from "./fieldanswer.mjs";

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());
const NAMES = Object.fromEntries(Object.entries(STATES).map(([a, n]) => [n.toLowerCase(), a]));
/** State names that are also a city or a country: one alone says too little. */
const AMBIGUOUS = new Set(["new york", "washington", "georgia"]);
const US = /^(united states( of america)?|usa|us|u s a|u s)?$/;

function stateOf(p) {
  const s = text(p.state || p.home_state);
  if (/^[A-Za-z]{2}$/.test(s) && STATES[s.toUpperCase()]) return s.toUpperCase();
  return NAMES[s.toLowerCase()] ?? "";
}

/** "2017-01" or "2017-01-15" as months since year 0; null where it is not a year and a month. */
function monthOf(d) {
  const m = text(d).match(/^(\d{4})-(\d{1,2})/);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
}
const flat = (t) => questionKey(String(t ?? "")).replace(/\b(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\b/g, " ").replace(/\s+/g, " ").trim();
const running = (r) => !text(r?.end_date) || /^(present|current|now)$/i.test(text(r.end_date));

/** The one role that runs to now, or null where none or several do. */
export function currentRole(roles = []) {
  const now = (roles ?? []).filter((r) => text(r?.company) && running(r));
  return now.length === 1 ? now[0] : null;
}
/** The role that started last, among those with a start date; null where two started the same month. */
export function latestRole(roles = []) {
  const dated = (roles ?? []).filter((r) => text(r?.company) && monthOf(r.start_date) !== null).sort((a, b) => monthOf(b.start_date) - monthOf(a.start_date));
  if (!dated.length || (dated[1] && monthOf(dated[1].start_date) === monthOf(dated[0].start_date))) return null;
  return dated[0];
}
/** Whole months a role lasted (to `now` where it runs on), or null without its dates. */
export function roleMonths(role, now = new Date()) {
  const a = monthOf(role?.start_date);
  const b = running(role) ? now.getUTCFullYear() * 12 + now.getUTCMonth() : monthOf(role?.end_date);
  return a === null || b === null || b < a ? null : b - a;
}

export function recordAnswer(question, lines = [], p = {}, roles = [], now = new Date()) {
  const k = labelKey(question);
  if (!k) return null;
  const L = (lines ?? []).map(text).filter(Boolean);
  const yn = L.length > 0 && L.every((o) => /^(yes|no)$/i.test(o));
  const fit = (v, why) => { if (!v) return null; if (!L.length) return { answer: v, why }; const pick = fitAnswer(v, L, question); return pick ? { answer: pick, why } : null; };
  // Residence in one state.
  {
    const m = k.match(/^(?:do you|are you) (?:currently |presently )?(?:live|reside|living|residing|located|based|a resident)(?: in| of)? (?:the state of )?([a-z ]+?)(?: state)?$/);
    const name = m ? m[1].trim() : "";
    const code = NAMES[name] ?? null;
    if (code && (!AMBIGUOUS.has(name) || / state of /.test(` ${k} `)) && (!L.length || yn)) {
      const s = stateOf(p ?? {});
      if (!s || !US.test(questionKey(p?.country ?? ""))) return null;
      return fit(s === code ? "Yes" : "No", "the state on the person's profile, against the state asked");
    }
  }
  // Residence in the United States (5 Dec 2026, a beta tester's rounds: "Are you currently based in the U.S. or Canada?"
  // went to the member with the country on file): Yes from a United States country on the profile; never a No (another
  // country is the person's to say).
  {
    const m = k.match(/^(?:do you|are you) (?:currently |presently )?(?:live|reside|living|residing|located|based|a resident)(?: in| of| within)? (?:the )?(?:us|u s|usa|u s a|united states(?: of america)?)(?: or [a-z ]{2,30})?$/);
    if (m && (!L.length || yn) && US.test(questionKey(p?.country ?? ""))) return fit("Yes", "the country on the person's profile (the United States)");
  }
  if (/^(what|which) (city|town) do you (currently )?(live|reside) in$|^(current )?city of residence$/.test(k)) return fit(text(p.city), "the city on the person's profile");
  if (/^((current |home |street |mailing )?address( line 1)?|street|what is your (current |home |mailing )?address)$/.test(k) && !L.length) return fit(text(p.address || p.street), "the street address on the person's profile");
  if (/^(preferred (first )?name|nickname|what (name )?do you (prefer|go by)|name you go by)$/.test(k) && !L.length) return fit(text(p.preferred_name), "the preferred name on the person's profile");
  // The current or the latest employer and title, from the dated roles.
  if (!L.length) {
    const cur = /^(who is your )?(current|present) (employer|company)( name)?$|^(name of )?(your )?current employer$|^where do you (currently )?work$/.test(k);
    const last = /^(most recent|last|latest) (employer|company)( name)?$|^(name of )?(your )?most recent employer$/.test(k);
    const curT = /^(what is your )?(current|present) (job )?(title|position)$/.test(k);
    const lastT = /^(what (is|was) your )?(most recent|last|latest) (job )?(title|position)( held)?$/.test(k);
    if (cur || curT) { const r = currentRole(roles); const v = r ? text(cur ? r.company : r.title) : ""; return v ? { answer: v, why: "the one role on the person's work history that runs to now", block: true } : null; }
    if (last || lastT) { const r = currentRole(roles) ?? latestRole(roles); const v = r ? text(last ? r.company : r.title) : ""; return v ? { answer: v, why: "the latest role on the person's work history", block: true } : null; }
  }
  // How long at one employer on the record.
  {
    const m = k.match(/^how (many years|long) (?:have you (?:been )?(?:worked|working|employed|been)|did you work|were you employed|have you been) (?:at|for|with|by) (.+)$/);
    if (m && !L.length) {
      const who = m[2].replace(/\b(so far|in total|total)\b/g, " ").replace(/\s+/g, " ").trim();
      const hit = /^(your )?(current|present) (employer|company|job|position|role)$/.test(who) ? [currentRole(roles)].filter(Boolean) : (roles ?? []).filter((r) => flat(r?.company) && flat(r.company) === flat(who));
      if (hit.length !== 1) return null;
      const n = roleMonths(hit[0], now);
      if (n === null) return null;
      const y = Math.floor(n / 12);
      const mo = n % 12;
      const why = "that role's own dates on the person's work history";
      if (m[1] === "many years") return { answer: String(y), why };
      const parts = [y ? `${y} year${y === 1 ? "" : "s"}` : "", mo ? `${mo} month${mo === 1 ? "" : "s"}` : ""].filter(Boolean);
      return parts.length ? { answer: parts.join(", "), why } : null;
    }
  }
  // Education, as the record says it.
  if (/^(what is (your|the) )?highest (level|degree) of education( completed| attained| achieved| you have completed)?$|^highest (education|degree)( level)?( completed| attained)?$|^education level$/.test(k)) return fit(text(p.education_level), "the education level on the person's profile");
  if (/^(do you have|have you (earned|obtained|received|completed)) (a |your )?high school (diploma|degree|education)( or (a )?(ged|equivalent|equivalency|ged equivalent|general education(al)? (development|diploma)))?$|^(did you graduate( from)? high school|are you a high school graduate|have you graduated( from)? high school)( or (earn|obtain|receive|have) (a |your )?(ged|equivalent))?$/.test(k) && (!L.length || yn)) {
    const rec = `${text(p.education_level)}\n${text(p.resume_text)}`;
    if (/\b(high school diploma|h\.?s\.? diploma|ged|general educational? development|associate'?s? degree|associate (of|in) (arts|science|applied \w+)|bachelor'?s? degree|bachelor of (arts|science|\w+ administration|engineering|fine arts|applied \w+)|master'?s? degree|master of (arts|science|\w+ administration|engineering|education|fine arts|public \w+|social work))\b/i.test(rec)) return fit("Yes", "the education on the person's record");
  }
  return null;
}
