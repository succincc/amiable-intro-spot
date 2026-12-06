/**
 * What the record settles about a screening question, and what it never does.
 *
 * Three ways a true fact on file became a wrong answer on a form:
 *
 *  - Another country. The profile's work authorisation, sponsorship and
 *    citizenship are about the United States (the panel asks "Are you
 *    authorized to work in the United States?"). "Are you legally authorized
 *    to work in Canada?", "Do you have the right to work in the UK?" and
 *    "Will you require sponsorship for a UK visa?" were answered from them.
 *    Nothing on file says anything about another country, so those are left
 *    to the person (their own saved answer is still used).
 *
 *  - Two questions in one. "Are you 18 or older and able to lift 50 lbs?"
 *    was answered Yes from being 18. Each condition is weighed on its own:
 *    Yes only where every one is a Yes from the record; No only where one is
 *    a No from the record and none of them asks the other way round ("...
 *    and will you require sponsorship?"); otherwise nothing, and the person
 *    answers the question as written.
 *
 *  - A fact nobody gave. Lifting, standing, nights, weekends, a shift, a
 *    start date, travel, transportation, a licence, a certification, a
 *    clearance: nothing on file says any of these, and "applying is already
 *    a claim to it" is not the person saying it.
 *
 * Everything here reads a question as questionKey writes it (normalize.mjs),
 * so the panel (src/lib/questionnaire.ts) and the database (migration
 * 20261129080000) can read it the same way from the same key: a question
 * the engine will not answer from the profile is never shown there as
 * settled by the profile, nor saved into a profile field. The three are
 * held to one list of examples (loadtest/question-keys.json).
 *
 * Pure functions, no model, nothing printed.
 */
import { questionKey } from "./normalize.mjs";
import { ageThreshold, ageAnswer, ageFrom } from "./eligibility.mjs";

/**
 * A country, region or place other than the United States, as a questionKey
 * writes it ("U.K." is "u k", "the United States" is "us"). Also "another
 * country" and "outside the US". Copied in questionnaire.ts (OTHER_COUNTRY)
 * and the database (question_other_country).
 */
export const OTHER_COUNTRY =
  /\b(canada|canadian|united kingdom|u ?k|great britain|britain|british|england|scotland|wales|northern ireland|ireland|irish|europe|european|eu|eea|schengen|australia|australian|new zealand|india|indian|mexico|mexican|germany|german|france|french|spain|italy|netherlands|belgium|switzerland|sweden|norway|denmark|finland|poland|portugal|israel|singapore|japan|china|hong kong|philippines|brazil|argentina|colombia|chile|south africa|united arab emirates|uae|ontario|quebec|alberta|manitoba|saskatchewan|nova scotia|new brunswick|toronto|vancouver|montreal|london|dublin|sydney|melbourne|another country|other countr(y|ies)|countr(y|ies) other than|outside (of )?(the )?us)\b/;

/**
 * A question about years of all work, which the years on file answer: "How
 * many years of experience do you have?", "Total years of professional
 * experience". Not "...of retail experience", not "...in sales". On a key;
 * as questionnaire.ts GENERAL_YEARS and the database's question_profile_field.
 */
export const GENERAL_YEARS =
  /^(how many |total |overall )*years( of)?( total| professional| work| relevant| overall)* experience( do you have)?( in total| total| overall)?$/;

/** Work authorisation, in the words the applier knows (apply.mjs answerQuestion). On a key. */
export const WORK_AUTH =
  /authorized to work|work authorization|legal authorization|authorization to work|eligible to work|right to work|permitted to work|entitled to work|permission to work/;
/** Sponsorship or a visa. On a key. */
// coordinator, 3 Dec (production, 56 stops): requiring the company to support an immigration petition, case or application is sponsorship, said without the word.
export const SPONSOR = /\bsponsor|\bvisa\b|\bh ?1b\b|\bwork permit\b|\b(?:require|need)s?\b[^?]{0,100}\bimmigration (?:petition|case|application)\b/;
/** "Without sponsorship", "do not require sponsorship": the question asks the other way round. On a key. */
const NOT_NEEDING =
  /\bwithout (needing |requiring |the need for |any )?(visa |employer |employment )?(sponsorship|a visa|sponsor)|\b(do not|dont|don t|will not|wont|won t|never|not) (now or in the future )?(need|require)\b/;

/**
 * A condition a screening question can set on the person: an age, work
 * authorisation, sponsorship, citizenship, a background check or drug
 * test, a licence, a certification, a clearance, a degree, the body (lift,
 * stand), the hours (nights, weekends, shifts), getting there (travel,
 * transportation). Years of experience are not in it: those questions have
 * rules of their own. On a key; copied in questionnaire.ts (CONDITION) and
 * the database (question_compound).
 */
export const CONDITION = new RegExp(
  [
    "\\b(1[4-9]|2[0-5]) ?\\+",
    "\\b(at least|over|under|older than|younger than|age of|aged|minimum age( of)?) (1[4-9]|2[0-5])\\b",
    "\\b(1[4-9]|2[0-5])( years?)?( old| of age)? (or|and) (older|over|above|up)\\b",
    "\\b(1[4-9]|2[0-5]) years? (old|of age)\\b",
    "legal working age|age of majority",
    WORK_AUTH.source,
    "\\bsponsor|\\bvisa\\b|\\bh ?1b\\b|\\bwork permit\\b|\\bcitizen|\\b[fj] ?1\\b",
    "background (check|screen|investigation)|drug (test|screen)|screening test|reference check",
    "\\blicen[sc]e|\\blicensed\\b|\\bcertifi(ed|cation|cate)|\\bclearance\\b",
    "\\b(degree|diploma|ged|bachelors?|associates?|masters?|high school)\\b",
    "\\b(lift|lifting|carry|carrying|stand|standing|sit|sitting|walk|walking|climb|climbing|bend|bending|kneel|push|pull|physical|physically)\\b",
    "\\b(weekends?|nights?|evenings?|holidays?|overtime|shifts?|saturdays?|sundays?|schedule|full time|part time)\\b",
    "\\b(travel|relocate|relocation|relocating|commute|transportation|vehicle)\\b",
  ].join("|"),
);

// Words that join two conditions without being one: "18 and older", "live
// and work", "now or in the future", "identity and eligibility", "a
// background check and drug screen" (one fact on file covers both),
// "willing and able", "and/or", "and without restriction". In order;
// copied in questionnaire.ts and the database.
const ONE_CONDITION = [
  [/\b(1[4-9]|2[0-5])( years?)?( old| of age)? and (older|over|above|up)\b/g, "$1$2$3 or $4"],
  [/\b(live and work|work and live)\b/g, "work"],
  [/\bnow (and|or) (will you )?(at any time )?in the future\b/g, "now or in the future"],
  // 5 Dec 2026 (a beta tester's round, 3 stops): "Do you require, or at any time in the future will you require,
  // sponsorship ...?" is now-or-later sponsorship, one condition, not two questions.
  [/\b(?:do|will) you (?:currently )?(require|need) or (?:will you )?(?:at any time )?in the future (?:will you )?(?:require|need)\b/g, "will you now or in the future $1"],
  [/\bidentity and (employment )?eligibility\b/g, "identity"],
  [/\bbackground (check|screen|screening|investigation)s? and (a |any )?(pre employment )?drug (test|screen|screening|testing)s?\b/g, "background check"],
  [/\bdrug (test|screen|screening|testing)s? and (a |any )?background (check|screen|screening|investigation)s?\b/g, "background check"],
  [/\b(willing and able|able and willing)\b/g, "able"],
  // asr/rec8: one act said by a list of verbs ("file, transfer, and sponsor an employment-based visa petition"): one condition.
  [/\b(?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain)(?: (?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain))* (?:and|or) (?:file|transfer|sponsor|process|submit|support|renew|extend|obtain|maintain)\b(?= (?:an? |the |your |my )?(?:employment based |employment |immigration |work |h ?1 ?b |visa )*(?:visa|petition|immigration case|case|sponsorship|work authorization|status|green card)\b)/g, "sponsor"],
  [/\band or\b/g, "or"],
  [/\b(and )?without (any )?restrictions?\b/g, " "],
];
// A part that is not one of the conditions above still sets one where it
// asks the person to be, have or do something ("and a member of the
// union", "and do you speak Spanish"); a list of names after a question
// ("...a citizen of Cuba, Iran and Syria") does not. Copied in
// questionnaire.ts (ASKS) and the database.
const ASKS =
  /\b(able|ability|willing|willingness|available|have|has|hold|possess|own|can|could|will|would|pass|submit|provide|obtain|meet|agree|consent|comfortable|interested|work|perform|speak|member|graduate|valid|current|active|reliable|access|eligible|authorized|require|need|undergo|complete|completed)\b/;

/**
 * The conditions of a question that sets more than one, as parts of its
 * key; null for a question of one ("Are you 18 years of age or older?",
 * "Are you willing to undergo a background check and drug screen?"). A
 * question is two where at least one part is a condition above and
 * another part is a condition too, or asks something of its own (ASKS).
 */
export function conditionsOf(key) {
  let t = String(key ?? "");
  if (!CONDITION.test(t)) return null;
  for (const [re, to] of ONE_CONDITION) t = t.replace(re, to);
  t = t
    .replace(/\b(and|as well as|plus|along with|in addition to)\b/g, "|")
    .replace(/(\byou\b[^|]*?) (are|do|does|have|has|can|could|will|would|did|is|were) you\b/g, "$1|$2 you");
  const parts = t.split("|").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const says = parts.filter((s) => CONDITION.test(s) || ASKS.test(s));
  if (says.length < 2 || !says.some((s) => CONDITION.test(s))) return null;
  return says;
}

/** Whether a question (as written, or as a key) sets two conditions or more. */
export function isCompound(question) {
  return conditionsOf(questionKey(question)) !== null;
}

const yes = (v) => /^(y|true)/i.test(String(v ?? "").trim());
const no = (v) => /^(n|false)/i.test(String(v ?? "").trim());
const yn = (v) => (yes(v) ? "Yes" : no(v) ? "No" : null);
const usCitizen = (p) => /^united states/i.test(String(p?.citizenship ?? "").trim());

/**
 * Where a posting is, from its location as a board writes it, when that
 * names a country or place other than the United States: the first such
 * word ("toronto" for "Toronto, ON, Canada"). Null for a posting in the
 * United States or one that says nothing.
 */
export function postingCountry(location) {
  // asr/rec7: a U.S. state or town that carries another country's name ("New Mexico", "Paris, TX") is the U.S.
  const k = questionKey(location).replace(/\bnew mexico\b/g, "nm");
  if (!k || /\b(us|remote us)\b/.test(k)) return null;
  const m = k.match(OTHER_COUNTRY);
  return m ? m[1] : null;
}

/**
 * Whether the profile's United States facts (work authorisation,
 * sponsorship, citizenship) can answer this question: never where it names
 * another country, or "outside the US"; where it names no country at all,
 * only on a posting that is not known to be elsewhere (`p.posting_country`,
 * set by the applier from the posting's location).
 */
export function aboutUS(question, p) {
  const k = questionKey(question);
  if (OTHER_COUNTRY.test(k)) return false;
  const raw = String(question ?? "");
  const namesUS = /\b(in|the|within|of|to|for) us\b|\bus (citizen|national|person|employer)/.test(k) || /\bunited states\b|\bu\.\s?s\.|\busa\b|\bamerica/i.test(raw) || /\bUS\b/.test(raw);
  if (namesUS) return true;
  return !p?.posting_country;
}

/**
 * The answer to a sponsorship question from the record: the person's own
 * answer, and nothing in its place (never inferred from a citizenship);
 * turned round where the question asks "without sponsorship". Null where the record does not say, or the
 * question is about another country.
 */
export function sponsorshipAnswer(question, p) {
  if (!aboutUS(question, p)) return null;
  const said = p?.needs_sponsorship;
  // The person's own answer only: never inferred from a citizenship, a
  // place, a resume or anything else (the owner's decision 4b of 1 Dec 2026).
  const needs = said !== null && said !== undefined && String(said).trim() !== "" ? said : null;
  if (needs === null) return null;
  // apx/ans (QA-D1): the question asked, not the employer's instruction beside it ("Answer No if you do not
  // need sponsorship"): read as the question turned round, that instruction reversed a person's Yes.
  const asked = askedPart(question);
  if (asked === null) return null;
  if (NOT_NEEDING.test(questionKey(asked))) {
    const v = yn(needs);
    return v === "Yes" ? "No" : v === "No" ? "Yes" : null;
  }
  return needs;
}

/** An instruction about how to answer ("Answer No if ...", "(If you will not need sponsorship, choose No.)"), not the question. */
const INSTRUCTION = /\b(answer|select|choose|pick|respond|reply|check|tick|mark|click|indicate|enter|put)\b[^.?!]{0,80}\b(yes|no|n\/a)\b|^\W*(if|please note|note)\b/i;

/**
 * The part of a question that asks it, without the employer's instructions on
 * how to answer (apx/ans, QA-D1). Each sentence and bracketed aside is read on
 * its own; those that tell the applicant which button to press are left out.
 * Null where nothing but instructions is left, or an instruction is about
 * needing sponsorship in a way the remaining question does not settle: the
 * person's then, never guessed. Pure.
 */
export function askedPart(question) {
  const raw = String(question ?? "").replace(/\s+/g, " ").trim();
  const parts = raw.split(/(?<=[.?!])\s+|\s*[()[\]]\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length <= 1) return raw;
  const kept = parts.filter((x) => !INSTRUCTION.test(x));
  if (!kept.length) return null;
  const asked = kept.join(" ");
  // An instruction about sponsorship carries meaning ("Answer Yes only if you will not require sponsorship"):
  // only beside a question that itself plainly asks whether sponsorship is required is it a restatement.
  const dropped = parts.filter((x) => INSTRUCTION.test(x)).map((x) => questionKey(x)).join(" ");
  if (NOT_NEEDING.test(dropped) || SPONSOR.test(dropped)) {
    const k = questionKey(asked);
    return /\b(require|requires|need|needs|needing|requiring)\b.{0,60}\b(sponsor|sponsorship|visa)\b/.test(k) && !NOT_NEEDING.test(k) ? asked : null;
  }
  return asked;
}

/**
 * One condition of a compound question, from the record: { answer, against }
 * where answer is "Yes", "No" or null, and against marks a condition whose
 * qualifying answer is No ("will you require sponsorship", "are you under
 * 18"), which a single Yes or No to the whole cannot carry.
 */
export function conditionAnswer(part, p, whole) {
  const age = ageThreshold(part);
  if (age) return age.under ? { answer: null, against: true } : { answer: ageAnswer(part, p), against: false };
  if (/legal working age|age of majority/.test(part)) {
    const a = ageFrom(p?.date_of_birth);
    return { answer: a !== null ? (a >= 18 ? "Yes" : "No") : yn(p?.over_18), against: false };
  }
  if (WORK_AUTH.test(part)) return { answer: aboutUS(whole, p) ? yn(p?.work_authorized) : null, against: false };
  if (SPONSOR.test(part)) {
    if (!NOT_NEEDING.test(part)) return { answer: null, against: true };
    return { answer: aboutUS(whole, p) ? yn(sponsorshipAnswer(part, p)) : null, against: false };
  }
  if (/\bus citizen|\bcitizen of us\b|\bamerican citizen/.test(part)) {
    const c = String(p?.citizenship ?? "").trim();
    return { answer: c && aboutUS(whole, p) ? (usCitizen(p) ? "Yes" : "No") : null, against: false };
  }
  if (/background (check|screen|investigation)|drug (test|screen)|screening test/.test(part)) return { answer: yn(p?.can_background_check), against: false };
  return { answer: null, against: false };
}

/**
 * The answer to a question that sets more than one condition, weighed one
 * condition at a time: { compound: false } for a question of one; else
 * { compound: true, answer } with answer "Yes" only where the record says
 * yes to every condition, "No" where it says no to one (and no condition
 * asks the other way round), and null otherwise: the question then goes
 * to the person as written.
 */
export function compoundAnswer(question, p) {
  const parts = conditionsOf(questionKey(question));
  if (!parts) return { compound: false, answer: null };
  const said = parts.map((part) => conditionAnswer(part, p, question));
  if (said.some((s) => s.against)) return { compound: true, answer: null };
  if (said.every((s) => s.answer === "Yes")) return { compound: true, answer: "Yes" };
  if (said.some((s) => s.answer === "No")) return { compound: true, answer: "No" };
  return { compound: true, answer: null };
}

/**
 * A question about the person that nothing on file answers, and which no
 * rule answers by assuming: the body (lift, stand, sit, climb), the hours
 * (nights, weekends, holidays, overtime, shifts, a schedule, full or part
 * time), when they can start, travel, relocation, getting there
 * (transportation, a vehicle, driving), a licence, a certification, a
 * clearance, a degree, a background check or drug test, an age. On the
 * question as written. A rule that has a fact for one of these (a date of
 * birth, a "can you pass a background check" on file, the start date on
 * file, the resume naming a licence) answers it before this is asked.
 */
export const PERSONAL_FACT =
  /\b(convicted|conviction|felon(y|ies)|misdemean\w*|criminal (record|history|offen[cs]es?|charges?)|pleaded guilty|plead guilty)\b|\blicen[sc]e|\blicensed\b|\bcertifi(ed|cation|cate)s?\b|\bclearance\b|\bat least \d+|\byears of age\b|\beligib|\b(lift|lifting|carry|carrying|stand|standing|sit|sitting|walk|walking|climb|climbing|ladders?|bend|bending|kneel|kneeling|push|pull|physical|physically|essential functions|perform the (essential |job |duties)|job duties)\b|\b(nights?|weekends?|holidays?|overtime|evenings?|shifts?|saturdays?|sundays?|rotating|on.call|full.time|part.time|hours (per|a|each) (week|day)|flexible schedule|schedule|variety of (days|shifts|hours))\b|\b(travel|relocat\w*|transportation|vehicle|drive|driving)\b|\b(background|drug)\b|\b(degree|diploma)\b|\b(start|begin)\b|\b(cold|hot|outdoor|noisy|fast.paced|team) (environment|conditions|weather)\b/i;

/**
 * Whether a question is one only the person can answer, whatever is on file
 * about other things: another country's work rights, two questions in one,
 * or a fact of the kinds PERSONAL_FACT names. An answer this program once
 * assumed for such a question (answers.generated, saved confirmed by the
 * answers pass before 29 Nov) is not theirs, and is not used.
 */
export function personOnly(question) {
  const q = String(question ?? "");
  if (!q.trim()) return false;
  return PERSONAL_FACT.test(q) || OTHER_COUNTRY.test(questionKey(q)) || isCompound(q);
}

/**
 * Whether a saved answer is one this program assumed and the person never
 * said: marked generated, and not said by the person (answers.provenance,
 * migration 20261129110000). An answer the person confirmed is theirs even
 * where an older page left it marked generated; it is never put back to
 * waiting nor left unused.
 */
export function machineAssumed(a) {
  return a?.generated === true && a?.provenance !== "person";
}
