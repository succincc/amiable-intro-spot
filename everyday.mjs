// Everyday questions (owner, 6 Dec 2026: "there should be ALMOST NO questions sent to user unless it's something
// that they need to answer"). The leftovers of two beta testers' Resolve All (571 and 274 items) were mostly questions
// a member never needs to be asked: work status asked in other words, an acknowledgement of the I-9, pay rate type,
// other roles, GPA where the résumé has none, an age range from the date of birth on file. (With or without
// accommodation, full or part time, commuting distance, hybrid and licences are the engine's own: the standing answer,
// the availability profile, the member's radius and settings, the licences statement.) Each rule reads the member's own facts, the résumé and the posting;
// where they do not settle it (no citizenship on file, a country other than the United States), it says nothing and
// the question stays the member's. Pure: no database, no model.

import { fitAnswer } from "./options.mjs";
import { isCompound } from "./screening.mjs";
import { payDesired, postingPay } from "./pay.mjs";
import { coveredByConsentAll } from "./consentall.mjs";

const norm = (s) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
const plain = (l) => String(l ?? "").replace(/[​-‍⁠﻿]/g, "").trim();
const truthy = (v) => v === true || /^(y|yes|true)$/i.test(String(v ?? "").trim());
const falsy = (v) => v === false || /^(n|no|false)$/i.test(String(v ?? "").trim());

const YES_LINE = (lines) => lines.find((l) => /^yes\b/i.test(plain(l)))
  ?? lines.find((l) => /\b(i understand|understand|agree|acknowledge|confirm|i can|i am able|i will|i do|able to)\b/i.test(plain(l)) && !/\b(not|don'?t|do not|cannot|can'?t|unable|disagree)\b/i.test(plain(l))) ?? null;
const NO_LINE = (lines) => lines.find((l) => /^no\b/i.test(plain(l)))
  ?? lines.find((l) => /^(none|i (do not|don'?t|have not|haven'?t|am not|will not|won'?t)|not applicable|n\/?a)\b/i.test(plain(l))) ?? null;
const NA_LINE = (lines) => lines.find((l) => /^(n\/?a|not applicable|none|prefer not|i prefer not|decline|i decline|not provided|no gpa|did not)\b/i.test(plain(l))) ?? null;
const pickYN = (lines, yes) => (lines.length ? (yes ? YES_LINE(lines) : NO_LINE(lines)) : yes ? "Yes" : "No");

/** A country other than the United States named in the question (then the member's U.S. facts say nothing). */
const OTHER_COUNTRY = /\b(canada|canadian|united kingdom|uk|britain|england|ireland|european union|eu|eea|australia|new zealand|india|mexico|germany|france|spain|italy|netherlands|poland|singapore|china|japan|brazil|philippines|israel|switzerland|sweden|outside (of )?(the )?(us|u s|united states))\b/;
const US = /\b(united states|usa|u s a|u s|us|america|american)\b/;

/** The posting plainly in the United States: a U.S. place named, and no other country. */
function plainlyUS(posting) {
  const loc = norm(`${posting?.location ?? ""} ${posting?.country ?? ""}`);
  if (!loc || OTHER_COUNTRY.test(loc)) return false;
  if (US.test(loc)) return true;
  return Object.entries(STATES).some(([code, name]) => new RegExp(`\\b(${code}|${name})\\b`).test(loc));
}

/** Where the question is asked of: the United States by name, or "here" (the region, the country where the job is) of a posting plainly there. */
function usAsked(q, posting) {
  if (OTHER_COUNTRY.test(q)) return false;
  if (OTHER_COUNTRY.test(norm(`${posting?.location ?? ""} ${posting?.country ?? ""}`))) return false;
  if (US.test(q.replace(/\bus\b(?= (to|about|with|for|that|if|at|know|via|by)\b)/g, " "))) return true;
  // "in the country and the position to which you are applying" (an Oracle form stopped on it, 6 Dec 2026): the
  // posting's own country. Every posting a member is sent to is in the United States (owner: "US only"; one placed
  // abroad is never saved, savegate.mjs, and one whose form names another country is set aside, jobabroad.mjs), so
  // where its place names no other country, that country is the United States.
  if (POSTING_COUNTRY.test(q)) return true;
  return plainlyUS(posting);
}

/** The question asks of the posting's own country, not one it names. */
const POSTING_COUNTRY = /\b(the|this) country( and (the|this) (position|job|role))? (to which|for which|in which|where|that) you (are|re) applying\b|\b(the|this) country (where|in which) (the|this) (position|job|role) is (located|based)\b/;

/** Authorized in the U.S. and never needing sponsorship, both said by the member (onboarding). */
function freeToWork(profile) {
  return truthy(profile?.work_authorized ?? profile?.legally_authorized) && falsy(profile?.needs_sponsorship ?? profile?.require_sponsorship);
}

const CITIZEN = /\b(u s citizen|us citizen|united states citizen|citizen of the united states|american citizen|united states)\b/;
const LPR = /\b(green card|permanent resident|lawful permanent|lpr)\b/;
function citizenship(profile) {
  const c = norm(profile?.citizenship ?? "");
  if (!c || /\bnot\b/.test(c)) return null;
  if (LPR.test(c)) return "lpr";
  if (CITIZEN.test(c)) return "citizen";
  return "other";
}

/** The line of a work-status list that says what the member said: authorized for any employer, no sponsorship. */
function freeLine(lines, profile) {
  const ls = lines.map(plain);
  const cz = citizenship(profile);
  const bad = /\b(temporar\w*|only for|current employer|transfer|require[sd]? (visa )?sponsorship|need (visa )?sponsorship|sponsorship (is )?required|visa holder|h ?1 ?b|opt|cpt|f ?1|tn|e ?3|not authori[sz]ed|ead|work permit holder)\b/i;
  const good = /\b(permanently (authori[sz]ed|eligible)|permanent (work )?authori[sz]ation|for any employer|without (the need for )?(any )?(sponsorship|restriction)|do not (need|require)|don'?t (need|require)|no sponsorship|not require|authori[sz]ed to work|eligible to work|unrestricted)\b/i;
  // A citizen or a resident line is the citizenship on file only, never "permanent" read as authorized.
  let i = ls.findIndex((l) => good.test(l) && !bad.test(l) && !/\b(citizen|resident|green card)\b/i.test(l));
  if (i < 0 && cz === "citizen") i = ls.findIndex((l) => /\b(u\.?s\.? citizen|us citizen|united states citizen|citizen)\b/i.test(l) && !/\bnon\b|\bnot\b/i.test(l));
  if (i < 0 && cz === "lpr") i = ls.findIndex((l) => /\b(green card|permanent resident|lawful permanent)\b/i.test(l));
  return i >= 0 ? lines[i] : null;
}

const SPONSOR = /\b(sponsor\w*|petition|employment based (immigration )?status|immigration (related )?(support|status|sponsorship)|visa (support|status|transfer))\b/;
const AUTH = /\b(legally|lawfully|authori[sz]ed|authori[sz]ation|eligib\w*|entitled|permitted|right to work|(legally|lawfully) able to work|able to (legally|lawfully) work|legally allowed to work|work status|work eligibility|employment eligibility)\b/;
const I9 = /\b(i ?9|proof of (your )?(identity|legal|eligibility|right|employment)|documents? (that )?(establish|verify|show)|evidence of (your )?(eligibility|right|authori[sz]ation)|verify (your )?(identity and )?(employment )?eligibility|immigration reform and control act|show proof)\b/;

/** Work status, from the member's two U.S. facts (the owner's rule: work authorization from onboarding). */
function workStatus(q, lines, profile, posting, q0) {
  if (!usAsked(q, posting)) return null;
  // A yes or a no in the form's own words, read as the engine reads a list (options.mjs fitAnswer): never a line about
  // another fact ("No, I do not currently hold an H-1B").
  const yn = (yes) => (lines.length ? fitAnswer(yes ? "Yes" : "No", lines, q0) ?? null : yes ? "Yes" : "No");
  if (!freeToWork(profile)) return null;
  const why = "the member's own answers in onboarding: authorized to work in the United States, no sponsorship now or later";
  // Citizenship asked itself: only from the citizenship on file.
  if (/\b(citizen|citizenship|permanent resident|green card|lawful permanent|protected individual|refugee|asylee)\b/.test(q) && !SPONSOR.test(q)) {
    const cz = citizenship(profile);
    if (!cz) return null;
    if (/\b(cuba|iran|north korea|syria|crimea|sanctioned|embargoed)\b/.test(q)) {
      if (cz === "other") return null;
      const a = yn(false);
      return a ? { answer: a, rule: "work-status", why: "the member's citizenship on file (the United States) and residence in the United States" } : null;
    }
    if (/\b(european union|eu|eea)\b/.test(q)) return null;
    if (/\b(u s citizen|us citizen|united states citizen|citizen of the united states)\b/.test(q) && /\b(permanent resident|green card|protected individual|refugee|asylee)\b/.test(q) && cz !== "other") {
      const a = yn(true);
      return a ? { answer: a, rule: "work-status", why: "the member's citizenship on file" } : null;
    }
    return null;
  }
  // Sponsorship in any wording, now, later or both ("will you, or do you currently, require ...", "if you will require
  // sponsorship, do you currently hold OPT?"): the member needs none.
  if (SPONSOR.test(q) && /\b(require|need|needs|requiring|file|hold|will you|do you)\b/.test(q) && !/\bwithout\b/.test(q)) {
    if (lines.length && lines.length > 2) {
      const l = freeLine(lines, profile) ?? NO_LINE(lines);
      return l ? { answer: l, rule: "work-status", why } : null;
    }
    const a = yn(false);
    return a ? { answer: a, rule: "work-status", why } : null;
  }
  // The I-9: proof of identity and the right to work, an acknowledgement or "can you provide it".
  if (I9.test(q)) {
    const a = lines.length ? YES_LINE(lines) : "Yes";
    return a ? { answer: a, rule: "work-status", why: `${why}; the I-9 documents follow from it` } : null;
  }
  if (!AUTH.test(q) || !/\bwork|employ\w*\b/.test(q)) return null;
  // "In what countries are you legally authorized to work?"
  if (/\b(what|which) countr(y|ies)\b/.test(q)) {
    if (!lines.length) return { answer: "United States", rule: "work-status", why };
    const l = lines.find((x) => /\b(united states|usa|u\.s\.)\b/i.test(plain(x)));
    return l ? { answer: l, rule: "work-status", why } : null;
  }
  // "What is your work eligibility status?", "work authorization" (a list).
  if (/^(what|which|please (select|indicate|choose)|select|indicate)\b/.test(q) || !/^(are|can|do|will|would|is|have|could)\b/.test(q)) {
    if (lines.length) {
      const l = freeLine(lines, profile);
      return l ? { answer: l, rule: "work-status", why } : null;
    }
    return { answer: "Authorized to work in the United States for any employer; no sponsorship needed", rule: "work-status", why };
  }
  // A yes-or-no on the right to work here ("in the region you are applying for", "in the country where this role is
  // based", "this refers to your current legal right ... if temporary, answer no"): the member is permanently free to.
  if (/\b(not|unable|cannot)\b/.test(q.replace(/\bif (you|your)[^?]*$/, ""))) return null;
  const a = yn(true);
  return a ? { answer: a, rule: "work-status", why } : null;
}


const STATES = { al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california", co: "colorado", ct: "connecticut", de: "delaware", fl: "florida", ga: "georgia", hi: "hawaii", id: "idaho", il: "illinois", in: "indiana", ia: "iowa", ks: "kansas", ky: "kentucky", la: "louisiana", me: "maine", md: "maryland", ma: "massachusetts", mi: "michigan", mn: "minnesota", ms: "mississippi", mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada", nh: "new hampshire", nj: "new jersey", nm: "new mexico", ny: "new york", nc: "north carolina", nd: "north dakota", oh: "ohio", ok: "oklahoma", or: "oregon", pa: "pennsylvania", ri: "rhode island", sc: "south carolina", sd: "south dakota", tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont", va: "virginia", wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming", dc: "district of columbia" };

/** Pay rate type: hourly where the posting pays by the hour, salary otherwise. */
function payType(posting) {
  const t = norm(`${posting?.salary_text ?? ""} ${posting?.employment_type ?? ""} ${posting?.title ?? ""}`);
  if (/\b(hour|hourly|hr|per hour|an hour)\b/.test(t)) return "hourly";
  const max = Number(posting?.salary_max ?? posting?.salary_min);
  if (Number.isFinite(max) && max > 0 && max < 300) return "hourly";
  return "salary";
}

function ageOf(dob, now = new Date()) {
  const d = new Date(String(dob ?? ""));
  if (Number.isNaN(d.getTime())) return null;
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) a--;
  return a >= 14 && a < 100 ? a : null;
}

/** The line of an age-range list ("18-24", "25 to 34", "65+", "Under 18") the age falls in. */
function ageLine(lines, age) {
  for (const l of lines) {
    const t = plain(l).toLowerCase();
    let m = t.match(/(\d{2})\s*(?:-|–|to)\s*(\d{2})/);
    if (m && age >= Number(m[1]) && age <= Number(m[2])) return l;
    m = t.match(/(\d{2})\s*(?:\+|and (?:over|older|above)|or (?:over|older|above))/);
    if (m && age >= Number(m[1])) return l;
    m = t.match(/(?:under|below|less than|younger than)\s*(\d{2})/);
    if (m && age < Number(m[1])) return l;
  }
  return null;
}

const SCORE = /\b(gpa|grade point average|sat|act|gre|gmat|lsat|mcat)\b/;

/**
 * The answer to an everyday question, or null where it is the member's. q0: the question; lines: the form's options
 * ([] for a box); profile, roles, posting as the owner's rules take them. { answer, rule, why }.
 */
export function everydayAnswer(q0, { profile = {}, roles = [], lines = [], posting = null, now = new Date(), applier = false } = {}) {
  const q = norm(String(q0 ?? "").replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ").replace(/\btype here\.*/gi, " ").replace(/\bquestion_\d+\b/gi, " "));
  if (!q) return null;
  lines = (lines ?? []).filter((l) => plain(l) && !/^(select|choose|please select|--)/i.test(plain(l)));
  // The applier asks its last resort without the form's lines (apply.mjs lastResort): there only what is typed into a
  // box (a figure, a link, a name, an address part) is given. A yes or a no, a work status or a line of a list is the
  // applier's own list rules', which see the lines (6 Dec 2026: a bare "No" for Workday's sponsorship list, given
  // here, left the list unchosen and the form refused).
  const textOnly = applier && !lines.length;

  // Work status (sponsorship, the right to work, the I-9) from the member's own two facts.
  if (!textOnly && (SPONSOR.test(q) || AUTH.test(q) || I9.test(q) || /\b(citizen|citizenship|green card|permanent resident)\b/.test(q))) {
    // Several conditions in one ("under 18 and authorized to work", "authorized and available weekends"): never
    // settled by the work status alone. Sponsorship now and later, said together, is one condition.
    let compound = false;
    try { compound = isCompound(String(q0 ?? "")); } catch { compound = true; }
    if (compound && SPONSOR.test(q) && !AUTH.test(q.replace(/\b(employment|immigration) (based )?status\b|\bvisa status\b/g, " "))) compound = false;
    if (compound || /\b(and|or|with|while)\b[^?]{0,60}\b(\d{2} (years|or older)|years of age|age|under \d{2}|weekends?|nights?|holidays?|shifts?|lift\w*|travel\w*|relocat\w*|drug|background|available|availability)\b/.test(q)) return null;
    const w = workStatus(q, lines, profile, posting, q0);
    if (w) return w;
    if (SPONSOR.test(q) || /\b(citizen|citizenship)\b/.test(q)) return null;
  }

  // "Desired pay rate type", "pay type": as the posting pays.
  if (!textOnly && /\b(pay|compensation|wage) (rate )?type\b|\bhourly or salar\w*\b|\bsalar\w* or hourly\b/.test(q)) {
    const t = payType(posting);
    if (!lines.length) return { answer: t === "hourly" ? "Hourly" : "Salary", rule: "everyday", why: "as the posting pays" };
    const l = lines.find((x) => (t === "hourly" ? /\bhour/i : /\b(salar|annual|yearly|exempt)/i).test(plain(x)));
    return l ? { answer: l, rule: "everyday", why: "as the posting pays" } : null;
  }

  // Pay asked as a figure: the applier's own rule (pay.mjs payDesired; the owner's rule: the middle of the posting's
  // range), so the pass and the round say the same; "the least you would accept" is the member's floor, else the
  // posting's own lower end. A range asked for is the posting's range.
  {
    let d = null;
    try { d = !lines.length && !/\bcurrency\b/.test(q) ? payDesired(String(q0), { profile, posting }) : null; } catch { d = null; }
    if (d?.answer) return { answer: d.answer, rule: "pay", why: d.rule };
    if ((d || (!lines.length && /^(what|please (state|enter|provide))\b/.test(q))) && /\b(minimum|least|lowest)\b[^?]{0,30}\b(salary|pay|compensation|wage)\b/.test(q) && !/\b(hour|hourly|month|monthly)\b/.test(q)) {
      const pp = posting ? postingPay(posting) : null;
      const lo = pp?.min ?? null;
      if (lo && (d?.unit ?? "year") === "year" && lo >= 1000) return { answer: String(Math.round(lo)), rule: "pay", why: "the posting's own lower end, where the member gave no floor" };
    }
    if (!lines.length && /^(requested|desired|expected|target) (compensation|salary|pay)( range)?$/.test(q)) {
      const pp = posting ? postingPay(posting) : null;
      if (pp?.text) return { answer: pp.text, rule: "pay", why: "the posting's own pay range (the owner's rule: within it)" };
    }
  }
  // The currency of pay for a U.S. posting.
  if (/\b(salary|pay|compensation)\s+currency\b|^currency\b/.test(q) && plainlyUS(posting)) {
    if (!lines.length) return { answer: "USD", rule: "everyday", why: "a posting in the United States" };
    const l = lines.find((x) => /\b(usd|us dollars?|u\.?s\.? dollars?)\b|^\$$/i.test(plain(x)));
    return l ? { answer: l, rule: "everyday", why: "a posting in the United States" } : null;
  }
  // An address part asked by a machine-named box ("postcode application_x[application][postcode] postcode 1."): the profile's.
  if (!lines.length && q.split(" ").length <= 14) {
    if (/^(post ?code|postal code|zip( ?code)?)\b/.test(q) && String(profile?.postal_code ?? "").trim()) return { answer: String(profile.postal_code).trim(), rule: "everyday", why: "the member's own address on the profile" };
    if (/^(town|city)\b/.test(q) && !/\b(prefer|preferred|willing|relocat)/.test(q) && String(profile?.city ?? "").trim()) return { answer: String(profile.city).trim(), rule: "everyday", why: "the member's own address on the profile" };
  }
  // A notice asked by its name alone ("privacy statement", "GDPR compliance", "protection notice", "AI policy for
  // application"): an acknowledgement within applying. An agreement that binds (arbitration, a non-disclosure) only
  // with the member's consent to all.
  if (lines.length && q.split(" ").length <= 14 && /\b(privacy (statement|notice|policy)|gdpr( compliance)?|data protection|protection notice|ai policy|applicant notice|candidate notice)\b/.test(q)) {
    const l = YES_LINE(lines);
    return l ? { answer: l, rule: "everyday", why: "a notice of the employer's own, acknowledged within applying" } : null;
  }
  if (lines.length && q.split(" ").length <= 14 && /\b(arbitrat\w*|non ?disclosure agreement|nda|confidentiality agreement)\b/.test(q)) {
    let all = false;
    try { all = coveredByConsentAll(profile, String(q0)); } catch { all = false; }
    if (!all) return null;
    const l = YES_LINE(lines);
    return l ? { answer: l, rule: "everyday", why: "the member's consent to all, given in onboarding or Settings" } : null;
  }
  // "Your primary residence must be in one of the following states: NJ, NY, PA. Do you meet this requirement?": Yes
  // where the member's own state is among those named; otherwise theirs.
  if (!textOnly && /\b(residence|reside|live|located)\b/.test(q) && /\b(following|these|listed|one of)\b/.test(q) && /\b(meet|do you|are you|can you|requirement)\b/.test(q)) {
    const st = String(profile?.home_state ?? profile?.state ?? profile?.province_state ?? "").trim().toLowerCase();
    const full = STATES[st] ?? null;
    const raw = String(q0 ?? "");
    if (st && full && (new RegExp(`\\b${st.toUpperCase()}\\b`).test(raw) || new RegExp(`\\b${full}\\b`, "i").test(raw))) {
      const a = lines.length ? YES_LINE(lines) : "Yes";
      return a ? { answer: a, rule: "everyday", why: "the member's own state is among those named" } : null;
    }
    return null;
  }
  // "I currently reside in the United States."
  if (!textOnly && /^(i|do you) (currently )?(reside|live) in the (united states|us|u s|usa)\b/.test(q) && US.test(norm(profile?.country ?? ""))) {
    const a = lines.length ? YES_LINE(lines) : "Yes";
    return a ? { answer: a, rule: "everyday", why: "the member's own address on the profile" } : null;
  }
  // "Please select all licenses and certifications you currently hold" / "professional organizations": none of the
  // list is on the résumé, and the member said it lists every licence (the owner's rule: not on the résumé, so No).
  if (lines.length && /\b(select|check|choose|indicate)\b[^?]{0,20}\ball\b/.test(q) && /\b(licen[cs]es?|certifications?|certificates?|professional (organi[sz]ations?|associations?)|memberships?)\b/.test(q)) {
    const resume = norm(profile?.resume_text ?? "");
    if (!resume) return null;
    const lic = /\blicen[cs]|certif/.test(q);
    if (lic && !/^(y|yes)$/i.test(String(profile?.statements?.licences_complete ?? "").trim())) return null;
    const named = lines.filter((x) => !/^(none|n\/?a|not applicable|other|i do not|i don'?t)\b/i.test(plain(x)));
    const onRecord = named.some((x) => { const w = norm(x).split(" ").filter((t) => t.length > 2); return w.length && w.every((t) => new RegExp(`\\b${t}\\b`).test(resume)); });
    if (onRecord) return null;
    const none = lines.find((x) => /^(none|n\/?a|not applicable|i do not|i don'?t)\b/i.test(plain(x)));
    return none ? { answer: none, rule: "everyday", why: "the owner's rule (6 Dec 2026): not on the résumé, so none" } : null;
  }
  // "So we can pronounce it, what is the phonetic spelling of your name?": the member's own name as written.
  if (!lines.length && /\b(phonetic\w*|pronounc\w*)\b/.test(q) && /\bname\b/.test(q)) {
    const n = String(profile?.preferred_name ?? "").trim() || String(profile?.full_name ?? "").trim();
    return n ? { answer: n, rule: "everyday", why: "the member's own name as written" } : null;
  }

  // "Does your salary fall within our estimated range?" The owner's rule: the middle of the posting's range.
  if (!textOnly && /\b(salary|pay|compensation)\b[^?]{0,40}\b(fall|within|in line with|align|match)\b[^?]{0,30}\brange\b/.test(q) && /^(does|is|are|do|will|would|can)\b/.test(q)) {
    const a = pickYN(lines, true);
    return a ? { answer: a, rule: "everyday", why: "the owner's rule (6 Dec 2026): salary is the middle of the posting's range, so within it" } : null;
  }

  // "Do you accept the listed salary range for this position?" (a tester's form, 6 Dec 2026): the owner's rule puts
  // the member's pay at the middle of the posting's range, so Yes, where the posting states one and the member's own
  // floor is not above it.
  if (!textOnly && /\b(accept|okay with|ok with|comfortable with|agree (to|with)|fine with)\b[^?]{0,40}\b(salary|pay|compensation|wage)\b[^?]{0,20}\brange\b/.test(q) && /^(do|does|are|is|will|would|can)\b/.test(q)) {
    const pp = posting ? postingPay(posting) : null;
    const floor = Number(profile?.salary_min ?? 0);
    const top = Number(pp?.max ?? pp?.min ?? 0);
    if (top > 0 && !(floor > 0 && (pp?.unit ?? "year") === "year" && floor > top)) {
      const a = pickYN(lines, true);
      return a ? { answer: a, rule: "everyday", why: "the owner's rule (6 Dec 2026): pay at the middle of the posting's range, so its range is accepted" } : null;
    }
  }

  // "What active industry related certifications do you have?" asked as text: none, where the résumé lists none and
  // the member said it lists every licence and certification they hold (the owner's rule: not on the résumé, so No).
  if (!lines.length && /^(what|which|list|please list)\b/.test(q) && /\b(certifications?|certificates?|licen[cs]es?)\b/.test(q) && /\b(have|hold|held|possess|current|active|obtained)\b/.test(q)
      && /^(y|yes)$/i.test(String(profile?.statements?.licences_complete ?? "").trim())
      && !/\b(certified|certification|certificate|licen[cs]ed|licen[cs]e|cpr|osha|servsafe|cdl)\b/i.test(String(profile?.resume_text ?? ""))) {
    return { answer: "None", rule: "everyday", why: "the owner's rule (6 Dec 2026): the résumé lists none, and the member said it lists every licence and certification" };
  }

  // A follow-up box the form itself says to fill with "N/A" when the answer is no ("If yes, please briefly describe.
  // If no, please respond with 'n/a'."), standing alone: the engine's own rules answer the questions such boxes follow
  // No (not on the résumé, family, prior employment), so the form's own "N/A".
  if (!lines.length && /^if (yes|so)\b/.test(q) && /\bif (no|not)\b[^?]{0,40}\b(n ?\/? ?a|not applicable)\b/.test(String(q0 ?? "").toLowerCase())) {
    return { answer: "N/A", rule: "everyday", why: "the form's own answer for no" };
  }

  // Full or part time is the member's availability (availprofile.mjs, asked once), never read off the posting.

  // "If not selected, would you like to be considered for other roles?": Yes, unless the member said no.
  if (!textOnly && /\b(other|future|additional|similar)\s+(roles|positions|opportunities|openings|jobs)\b/.test(q) && /\b(consider\w*|interested|open|like)\b/.test(q) && /^(if|would|are|do|can|may)\b/.test(q)) {
    const own = String(profile?.standing_answers?.future_roles ?? "").trim();
    if (/^(no|n|false)$/i.test(own)) return null;
    const a = pickYN(lines, true);
    return a ? { answer: a, rule: "everyday", why: "the member's standing answer for other roles (Yes unless they said no)" } : null;
  }

  // Website, blog or portfolio: what the profile has; LinkedIn where it has nothing else.
  if (!lines.length && /^(personal )?(website|web site|blog|portfolio|online portfolio)\b|\b(website|blog|portfolio) (url|link)\b/.test(q) && !/\blinkedin\b/.test(q)) {
    const url = [profile?.portfolio_url, profile?.website, profile?.linkedin_url].map((v) => String(v ?? "").trim()).find(Boolean);
    return url ? { answer: url, rule: "everyday", why: "the member's own link on the profile" } : null;
  }

  // Preferred name: the member's own, or their first name.
  if (!lines.length && /^preferred ?name\b|\bpreferred (first )?name\b/.test(q) && !/\bpronoun/.test(q)) {
    const pn = String(profile?.preferred_name ?? "").trim() || String(profile?.first_name ?? "").trim() || String(profile?.full_name ?? "").trim().split(/\s+/)[0];
    return pn ? { answer: pn, rule: "everyday", why: "the member's own name on the profile" } : null;
  }

  // GPA, SAT, ACT: the résumé's, or none (the owner's rule: not on the résumé). A list's "N/A" or "prefer not".
  if (SCORE.test(q) && q.split(" ").length <= 12 && !/\b(minimum|at least|required|requirement|above|over)\b/.test(q)) {
    const resume = String(profile?.resume_text ?? "");
    const kind = q.match(SCORE)[1];
    const m = kind === "gpa" ? resume.match(/\bGPA\b[:\s]*([0-4]\.\d{1,2})/i) ?? resume.match(/\b([0-4]\.\d{1,2})\s*(?:\/\s*4(?:\.0)?)?\s*GPA\b/i) : null;
    if (m && !lines.length) return { answer: m[1], rule: "everyday", why: "the GPA on the résumé" };
    if (m && lines.length) return null;
    if (lines.length) { const l = NA_LINE(lines); return l ? { answer: l, rule: "everyday", why: "the owner's rule (6 Dec 2026): not on the résumé, so none given" } : null; }
    // A grade average typed into a box is the education record's or the member's (formintel.mjs, int2 case 12); a test
    // score the résumé does not give is "N/A".
    if (kind === "gpa") return null;
    return { answer: "N/A", rule: "everyday", why: "the owner's rule (6 Dec 2026): not on the résumé, so none given" };
  }

  // Age range, from the date of birth on file.
  if (/\bage (range|group|bracket)\b|\bwhat is your age\b/.test(q) && lines.length) {
    const age = ageOf(profile?.date_of_birth, now);
    const l = age != null ? ageLine(lines, age) : null;
    return l ? { answer: l, rule: "everyday", why: "the member's date of birth on file" } : null;
  }

  // Relocation for this or future roles, as a list of willing / not willing: the member's own fact.
  if (/\brelocat\w*\b/.test(q) && lines.length && !/\b(assistance|package|bonus|cost|expenses?)\b/.test(q)) {
    const v = profile?.willing_to_relocate;
    if (truthy(v)) { const l = lines.find((x) => /\b(willing|yes|open|i am|i would)\b/i.test(plain(x)) && !/\b(not|unwilling|no)\b/i.test(plain(x))); if (l) return { answer: l, rule: "everyday", why: "the member's own answer on relocation" }; }
    if (falsy(v)) { const l = lines.find((x) => /\b(not willing|unwilling|no\b|i am not|i would not|not open)\b/i.test(plain(x))); if (l) return { answer: l, rule: "everyday", why: "the member's own answer on relocation" }; }
    return null;
  }

  // A restrictive agreement stated as "I have a non-compete ...": the member's statement on file.
  if (!textOnly && /\b(non ?compete|non ?solicit\w*|restrictive covenant|restrictive agreement)\b/.test(q) && falsy(profile?.statements?.restrictive_agreement) && !/\b(agree to|willing to sign|will you sign)\b/.test(q)) {
    const a = lines.length ? (NO_LINE(lines) ?? lines.find((x) => /\b(do not|don'?t|no)\b/i.test(plain(x))) ?? null) : "No";
    return a ? { answer: a, rule: "everyday", why: "the member's own statement: no restrictive agreement" } : null;
  }

  // The follow-up of a family, government or prior-employment question the owner's rules answer No ("if you answered
  // yes, please list the government entity", "please confirm whether the government official mentioned above ..."):
  // nothing to give.
  if (!textOnly && (/^if (you answered |you selected |your answer (is|was) )?(yes|so)\b/.test(q) || /\b(mentioned|identified|named|listed) above\b/.test(q))
      && /\b(government|official|relative|family|related|relationship|employed|employee|worked|conflict|interest)\b/.test(q)) {
    if (lines.length) { const l = NO_LINE(lines) ?? NA_LINE(lines); return l ? { answer: l, rule: "everyday", why: "the question it follows is answered No by the owner's rules, so nothing to give" } : null; }
    return { answer: "N/A", rule: "everyday", why: "the question it follows is answered No by the owner's rules, so nothing to give" };
  }
  return null;
}
