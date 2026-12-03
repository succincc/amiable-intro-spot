/**
 * The candidate-information items production parked on that the person's
 * own profile already answers (Operation Zero Blockers, agent 1; the answer
 * side only: which fact a label asks for and which line of the employer's
 * list says it. The controls themselves are the applier's, agent RUN's).
 *
 *   first / last / full name    the profile's name (first and last words of full_name where no parts are kept)
 *   email, phone                the profile's own
 *   city, state, postal code,   the profile's address; a list takes its own line for it (fitAnswer)
 *   country
 *   where do you reside         "City, ST" from the profile
 *   are you located in A, B or C  Yes where the profile's state is one of the states listed, No where every
 *                               item listed is a U.S. state and the profile's is none of them
 *   are you an EU resident      from the profile's country: No for the United States (or any country named
 *                               outside the EU), Yes for an EU member state
 *   legally eligible / authorized for employment in the United States
 *                               the person's own confirmed work-authorization fact only (`facts`, provenance.mjs),
 *                               never a column nobody confirmed; anything else about work rights is not read here
 *
 * Each { answer, why } or null. Never a guess: an empty profile field, a
 * list without the line, or a question that asks anything more is null and
 * stays the person's. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { fitAnswer } from "./options.mjs";
import { STATES } from "./quiet.mjs";
import { cleanLabel } from "./formintel.mjs";

const EU = new Set(["austria", "belgium", "bulgaria", "croatia", "cyprus", "czechia", "czech republic", "denmark", "estonia", "finland", "france", "germany", "greece", "hungary", "ireland", "italy", "latvia", "lithuania", "luxembourg", "malta", "netherlands", "poland", "portugal", "romania", "slovakia", "slovenia", "spain", "sweden"]);
const US = /^(united states( of america)?|usa|us|u s a|u s)$/;
const text = (v) => (v === null || v === undefined ? "" : String(v).trim());
const NAMES = Object.fromEntries(Object.entries(STATES).map(([a, n]) => [n.toLowerCase(), a]));

/** The label as a key, read once, with a field id or a repeated label taken off ("first name first_name" -> "first name"). */
export function labelKey(question) {
  const c = cleanLabel(question) || String(question ?? "");
  let k = questionKey(c);
  const w = k.split(" ");
  for (let n = 1; n <= w.length / 2; n++) {
    const head = w.slice(0, n).join(" ");
    const rest = w.slice(n).join(" ");
    if (rest === head || rest.replace(/\s/g, "") === head.replace(/\s/g, "")) { k = head; break; }
  }
  return k.replace(/\s*\*$/, "").trim();
}

function nameParts(p) {
  const full = text(p.full_name).split(/\s+/).filter(Boolean);
  return { first: text(p.first_name) || (full.length >= 2 ? full[0] : ""), last: text(p.last_name) || (full.length >= 2 ? full[full.length - 1] : ""), full: text(p.full_name) };
}

/** The profile's state as its two letters ("NJ" or "New Jersey" -> "NJ"), or "". */
function stateOf(p) {
  const s = text(p.state || p.home_state);
  if (/^[A-Za-z]{2}$/.test(s) && STATES[s.toUpperCase()]) return s.toUpperCase();
  return NAMES[s.toLowerCase()] ?? "";
}

const free = (v, why, lines) => {
  if (!v) return null;
  if (!lines.length) return { answer: v, why };
  const pick = fitAnswer(v, lines);
  return pick ? { answer: pick, why } : null;
};

/** The states a "located in A, B, or C" question lists, as two letters each, or null where any item is not a state. */
export function statesListed(k) {
  const m = k.match(/^(?:are you|do you (?:currently )?(?:live|reside)) (?:currently )?(?:located |living |based |residing )?in (?:the state of |one of the following states )?(.+)$/);
  if (!m) return null;
  // Read word by word: the longest state name at each place (the key has no commas), "or" and "and" between.
  const w = m[1].split(" ").filter(Boolean);
  const out = [];
  for (let i = 0; i < w.length;) {
    if (w[i] === "or" || w[i] === "and") { i++; continue; }
    let hit = null;
    for (let n = 3; n >= 1 && !hit; n--) {
      const t = w.slice(i, i + n).join(" ");
      if (n === 1 && /^[a-z]{2}$/.test(t) && STATES[t.toUpperCase()] && !["in", "or", "me", "hi", "ok", "oh"].includes(t)) hit = [t.toUpperCase(), 1];
      else if (NAMES[t]) hit = [NAMES[t], n];
    }
    if (!hit) return null;
    out.push(hit[0]);
    i += hit[1];
  }
  // One name alone may be a city or a region ("New York", "Washington"): only a list of states, or "the state of".
  if (out.length < 2 && !/ in (?:the state of|one of the following states) /.test(` ${k} `)) return null;
  return out;
}

export function fieldAnswer(question, lines = [], p = {}, facts = {}) {
  // asr/qz (production resolve run 47087550507, "Legal Address - Country" on 9 postings): the person's own address named
  // as such ("legal / home / current / mailing / residential / permanent address") before one of its parts is that
  // part. Never a bare "address" (an employer's address block may be labelled so) and never a work history's.
  const k = workHistoryAddressAsked(question) ? labelKey(question) : labelKey(question).replace(/^(?:(?:your|the) )?(?:legal|home|current|mailing|residential|permanent|primary) (?:home |residential |street )?address (?=(?:country|country region|city|town|state|state province|province|zip|zip code|postal code|zip postal code|postcode)$)/, "");
  if (!k) return null;
  const L = (lines ?? []).map(text).filter(Boolean);
  const n = nameParts(p ?? {});
  if (/^(legal )?(first|given) name$/.test(k)) return L.length ? null : free(n.first, "the first name on the person's profile", []);
  if (/^(legal )?(last|family) name$|^surname$/.test(k)) return L.length ? null : free(n.last, "the last name on the person's profile", []);
  if (/^(full|legal|your) name$|^(full )?legal name$/.test(k)) return L.length ? null : free(n.full, "the name on the person's profile", []);
  if (/^(e ?mail|email address)$/.test(k)) return L.length ? null : free(text(p.email), "the email on the person's profile", []);
  if (/^(phone|phone number|mobile|mobile phone|cell phone|telephone)$/.test(k)) return L.length ? null : free(text(p.phone), "the phone on the person's profile", []);
  if (/^(city|town|city town)$/.test(k)) return free(text(p.city), "the city on the person's profile", L);
  if (/^(state|state province|province|state region)$/.test(k)) {
    const s = stateOf(p ?? {});
    if (!s) return null;
    if (!L.length) return { answer: s, why: "the state on the person's profile" };
    const pick = fitAnswer(STATES[s], L) ?? fitAnswer(s, L);
    return pick ? { answer: pick, why: "the state on the person's profile" } : null;
  }
  if (/^(zip|zip code|postal code|zip postal code|postcode)$/.test(k)) return L.length ? null : free(text(p.postal_code), "the postal code on the person's profile", []);
  if (/^(country|country region|country of residence)$/.test(k)) return free(text(p.country), "the country on the person's profile", L);
  // asr/qz: the person's own links, as the applier types them (apply.mjs fromProfile); only where one is on the profile.
  if (/^(your )?(github|github gitlab|github or gitlab)( profile)?( url| link)?$/.test(k) && /^https?:\/\//i.test(text(p.github_url))) return L.length ? null : free(text(p.github_url), "the GitHub link on the person's profile", []);
  if (/^(your )?linkedin( profile)?( url| link)?$/.test(k) && /^https?:\/\//i.test(text(p.linkedin_url))) return L.length ? null : free(text(p.linkedin_url), "the LinkedIn link on the person's profile", []);
  if (/^where do you (currently )?(reside|live)$|^(current )?(city and state|location) of residence$|^what is your current (location|city and state)$/.test(k)) {
    const c = text(p.city);
    const s = stateOf(p ?? {});
    return !L.length && c && s ? { answer: `${c}, ${s}`, why: "the city and state on the person's profile" } : null;
  }
  {
    const listed = statesListed(k);
    if (listed && L.every((o) => /^(yes|no)$/i.test(o))) {
      const s = stateOf(p ?? {});
      if (!s || !US.test(questionKey(p?.country ?? "united states"))) return null;
      const v = listed.includes(s) ? "Yes" : "No";
      return free(v, "the state on the person's profile, against the states the question lists", L);
    }
  }
  if (/^(are you|do you (currently )?(live|reside)) (an? )?(eu|european union) resident$|^are you (currently )?(a )?resident (of|in) the (eu|european union)$|^do you (currently )?(live|reside) in the (eu|european union)$/.test(k) && !/citizen/.test(k)) {
    const c = questionKey(p?.country ?? "");
    if (!c) return null;
    const v = EU.has(c) ? "Yes" : US.test(c) ? "No" : null;
    return v ? free(v, "the country on the person's profile", L) : null;
  }
  if (/^are you (legally )?(eligible|authorized|authorised|permitted) (for employment|to work|to be employed) in (the )?(united states|us|u s)$/.test(k)) {
    const v = text(facts?.work_authorized);
    if (!/^(yes|no)$/i.test(v)) return null;
    return free(/^y/i.test(v) ? "Yes" : "No", "the person's own confirmed work authorization (the same question)", L);
  }
  return null;
}

/** A previous employer's address box on a work-history section (Paylocity "public-candidate-work-history-address-n-..."). */
export const WORK_HISTORY_ADDRESS = /\bwork ?history\b.*\baddress\b|\baddress\b.*\bwork ?history\b|\bpublic candidate work history address\b/;
export const workHistoryAddressAsked = (label) => WORK_HISTORY_ADDRESS.test(String(label ?? "").toLowerCase().replace(/[-_]+/g, " "));

/**
 * Whether every previous employer's address block a form may ask is one the
 * applier types from the person's own stored rows (employerhistory.mjs
 * addressFor: confirmed by the person, or resolved from their own town and
 * the employer's one published address there; never their home address):
 * { why } or null. `addressFor`, `rolesFrom` are employerhistory.mjs's; `stored`
 * the person's employer_addresses rows (null: the table is not there).
 */
export function historyAddressesReady(stored, roleRows, { addressFor, rolesFrom }, home = null) {
  if (!Array.isArray(stored) || !stored.length) return null;
  const roles = rolesFrom(roleRows ?? [], []);
  if (!roles.length) return null;
  const sources = new Set();
  for (const r of roles) {
    const got = addressFor(stored, roles, r.employer, r.city ?? "", { home });
    if (!got?.address) return null;
    sources.add(got.why);
  }
  return { why: `every previous employer's address is on file (${[...sources].sort().join(", ")}): the person's own role information and the address they confirmed, or the employer's one published address in their town` };
}
