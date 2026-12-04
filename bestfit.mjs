/**
 * bestfit.mjs: routine screening questions settled from the member's own established preferences and record
 * (owner's best-fit authorization, 4 Dec 2026, Vanguard final release verification).
 *
 * Deterministic and free (no model call). Each rule reads only what the member set or confirmed: the state on their
 * profile, the search radius, the kinds of employment and the remote setting of their search. It runs after every
 * other layer (the record, the person's statements and standing answers, the confirmed availability profile) has left
 * the question to the person, and never on a legally significant matter (legalguard.mjs fallbackMay), several
 * conditions in one (screening.mjs isCompound), pay, qualifications or self-identification (the caller's intelKind),
 * or a question a standing answer owns (the caller):
 *
 *   (commuting distance is NOT here: commutable.mjs answers it only from the posting's measured distance inside the
 *   member's radius, and unmeasured stays the member's. That evidence rule stands.)
 *   time zone            the member's own zone, from the state on their profile; a yes or no about one zone is Yes
 *                        only for their own. A state split between zones is the member's
 *   hours a week         40 where the search asks for full-time employment only and the form's range allows 40; "able
 *                        to work full time / 40 hours a week" Yes on the same ground
 *   on site, hybrid      "comfortable working on site N days a week", "open to a hybrid schedule": Yes where the search
 *                        is not remote-only (it applies to on-site postings inside the radius)
 *
 * { source: "derived", answer, why } or null. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { isCompound } from "./screening.mjs";
import { fallbackMay } from "./legalguard.mjs";

const ZONES = {
  Eastern: ["CT", "DE", "DC", "GA", "ME", "MD", "MA", "NH", "NJ", "NY", "NC", "OH", "PA", "RI", "SC", "VT", "VA", "WV"],
  Central: ["AL", "AR", "IL", "IA", "LA", "MN", "MS", "MO", "OK", "WI"],
  Mountain: ["AZ", "CO", "MT", "NM", "UT", "WY"],
  Pacific: ["CA", "WA"],
  Hawaii: ["HI"],
};
const STATE_NAMES = {
  connecticut: "CT", delaware: "DE", "district of columbia": "DC", georgia: "GA", maine: "ME", maryland: "MD", massachusetts: "MA", "new hampshire": "NH",
  "new jersey": "NJ", "new york": "NY", "north carolina": "NC", ohio: "OH", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", vermont: "VT",
  virginia: "VA", "west virginia": "WV", alabama: "AL", arkansas: "AR", illinois: "IL", iowa: "IA", louisiana: "LA", minnesota: "MN", mississippi: "MS",
  missouri: "MO", oklahoma: "OK", wisconsin: "WI", arizona: "AZ", colorado: "CO", montana: "MT", "new mexico": "NM", utah: "UT", wyoming: "WY",
  california: "CA", washington: "WA", hawaii: "HI",
};
const ZONE_WORDS = { Eastern: /\beastern\b|\bet\b|\best\b|\bedt\b/, Central: /\bcentral\b|\bct\b|\bcst\b|\bcdt\b/, Mountain: /\bmountain\b|\bmt\b|\bmst\b|\bmdt\b/, Pacific: /\bpacific\b|\bpt\b|\bpst\b|\bpdt\b/, Hawaii: /\bhawaii\b|\bhst\b/ };

/** The member's time zone from the state on their profile; null where it is not one zone (or not a U.S. state known here). Pure. */
export function zoneOf(state) {
  const s = String(state ?? "").trim();
  const code = s.length === 2 ? s.toUpperCase() : STATE_NAMES[s.toLowerCase()] ?? null;
  if (!code) return null;
  return Object.keys(ZONES).find((z) => ZONES[z].includes(code)) ?? null;
}

const fullTimeOnly = (search) => {
  const t = (Array.isArray(search?.employment_types) ? search.employment_types : []).map((x) => String(x).toLowerCase().replace(/[^a-z]/g, ""));
  return t.length > 0 && t.every((x) => x === "fulltime");
};
const remotePosting = (posting) => posting?.remote === true || /\bremote\b/i.test(String(posting?.location ?? ""));
const yesNo = (k) => /^(are|do|would|will|can|could|is|have) (you|your)\b/.test(k);
const OUT = /\b(how (far|long|many miles)|miles|minutes|describe|explain|why|relocat\w*|if (not|no)|travel)\b/;

/** The one switch back: repository variable QZ_BESTFIT=0 turns every best-fit answer off. Unset or anything else: on. */
export const bestFitOn = (env = process.env) => String(env?.QZ_BESTFIT ?? "").trim() !== "0";

export function bestFitAnswer(question, { profile = {}, search = null, posting = null, company = "", lines = [] } = {}) {
  if (!bestFitOn()) return null;
  const q = String(question ?? "").replace(/\s+/g, " ").trim();
  if (!q || q.length > 240 || isCompound(q) || !fallbackMay(q, company)) return null;
  const k = questionKey(q, company);
  if (k.split(" ").length > 40) return null;

  // Time zone.
  if (/\btime ?zones?\b/.test(k) && !/\b(other|outside|different|than)\b/.test(k)) {
    const own = zoneOf(profile?.state);
    if (!own) return null;
    const named = Object.keys(ZONE_WORDS).filter((z) => ZONE_WORDS[z].test(k));
    if (yesNo(k)) return named.length === 1 && named[0] === own ? { source: "derived", answer: "Yes", why: "the member's own time zone, from the state on their profile" } : null;
    if (/\b(which|what|select|choose|available|located|reside|based|work)\b/.test(k)) {
      // A list: the one line that names the member's zone (and no other), else none.
      const list = (lines ?? []).map((l) => String(l ?? "").trim()).filter(Boolean);
      const mine = list.filter((l) => { const lk = l.toLowerCase(); return ZONE_WORDS[own].test(lk) && !Object.keys(ZONE_WORDS).some((z) => z !== own && ZONE_WORDS[z].test(lk)); });
      if (list.length && mine.length !== 1) return null;
      return { source: "derived", answer: list.length ? mine[0] : own, pick: list.length ? mine[0] : undefined, why: "the member's own time zone, from the state on their profile" };
    }
    return null;
  }

  // Hours a week (a number, or yes or no to full time).
  if (fullTimeOnly(search) && !/\b(currently|now|last|previous|have you worked|did you|average|overtime)\b/.test(k)) {
    if (/\bhours\b/.test(k) && /\b(per|a|each) week\b|\bweekly\b/.test(k) && /\b(prefer|preferred|desire|desired|want|available|availability|willing|seeking|looking)\b/.test(k) && !yesNo(k)) {
      const range = k.match(/\bbetween (\d{1,3}) and (\d{1,3})\b/);
      if (range && !(Number(range[1]) <= 40 && Number(range[2]) >= 40)) return null;
      return { source: "derived", answer: "40", why: "the member's search asks for full-time employment only" };
    }
    if (yesNo(k) && /\b(able|available|willing|seeking|looking) (to work )?(for )?(a )?(full ?time|40 hours (per|a) week)\b/.test(k) && !/\bpart ?time\b/.test(k)) {
      return { source: "derived", answer: "Yes", why: "the member's search asks for full-time employment only" };
    }
  }

  // On site N days a week, or a hybrid schedule (yes or no).
  if (yesNo(k) && search && search.remote_only !== true && !remotePosting(posting) && !OUT.test(k)) {
    if (/\b(on ?site|in (the|our) office|in person)\b/.test(k) && /\b([1-5]|one|two|three|four|five) days (a|per|each) week\b/.test(k)) {
      return { source: "derived", answer: "Yes", why: "the member's search is not remote-only: it applies to on-site postings inside their radius" };
    }
    if (/\bhybrid\b/.test(k) && /\b(open|comfortable|willing|able|ok|okay)\b/.test(k)) {
      return { source: "derived", answer: "Yes", why: "the member's search is not remote-only: it applies to on-site postings inside their radius" };
    }
  }
  return null;
}
