/**
 * Standing preferences: one-time answers the person authorizes for the
 * common screening questions every employer asks in its own words, reused
 * only where a question genuinely asks the same thing.
 *
 * Each standing answer is the person's own, kept with when they authorized
 * it (provenance "preference"), in `profile.standing_answers` (migration
 * 20261203130000): { key: { value, at } }. A key with no entry is no
 * answer: nothing here is ever assumed, and nothing is changed for the
 * person, except the answers the owner set a default for
 * (standingdefaults.mjs STANDING_DEFAULTS; read only through
 * standingWithDefaults, never written). Work availability (days, shifts, hours, weekends, overtime,
 * travel) is the person's confirmed availability profile
 * (availprofile.mjs, `profile.work_availability`); relocation, earliest
 * start, work authorization, sponsorship and age are the profile's own
 * facts, held until confirmed (factgate.mjs). Those are read where they
 * are; this file adds the rest.
 *
 * A similar question does not necessarily require the same answer:
 *  - consent to a drug screen or a background check is not a claim to pass
 *    one, nor an account of one's history ("have you ever failed ...");
 *  - "reliable transportation" is not "your own vehicle", and a driver's
 *    licence is not a commercial one or a clean record;
 *  - the essential functions are read only "with or without reasonable
 *    accommodation";
 *  - a follow-up ("if yes, explain") and two questions in one are never
 *    answered from one preference;
 *  - negative phrasing ("would you object to ...", "are you unwilling
 *    to ...") turns the answer round; a wording this file does not read
 *    plainly is left for the person.
 *
 * Never a declaration about the person: criminal history, smoking,
 * citizenship, veteran status, disability or any self-identification. Pure:
 * nothing printed, read or written.
 */
import { questionKey } from "./normalize.mjs";
import { fitAnswer } from "./options.mjs";
import { isCompound } from "./screening.mjs";
import { ageThreshold, termsKind, discoveryOf } from "./formintel.mjs";
import { STANDING_DEFAULTS, standingDefault } from "./standingdefaults.mjs";

/** What a follow-up or a history question starts with: never a standing answer. */
const FOLLOW_UP = /^(if (yes|so|no|applicable|not|you answered|other)\b|please (explain|describe|list|provide)|explain|describe|list\b|provide\b|which\b|what\b(?! is the (heaviest|most))|when\b|where\b|why\b)/;
const HISTORY = /\b(have|has|had) you (ever|previously|at any time|in the past)\b|\bever (been|failed|refused|tested|had)\b|\bin the (past|last) \d+|\bconvict\w*|\bcriminal (record|history|conviction)\b|\bpending (charges?|case)\b|\bfelon\w*|\bmisdemeanou?r\b/;
/** The offer or hire a consent is conditional on: read as the question itself. */
const UPON = /^(if (you are |you re |we )?(offered|hired|selected|extended an offer|made an offer|given an offer|chosen|successful)( (the|this|a|an) (position|job|role|opportunity|offer)( of employment)?| employment| for (the|this) (position|job|role))?|upon (an |receiving an )?(offer|hire|hiring|acceptance)( of employment)?|as a condition of (employment|hire|your employment)|prior to (employment|hire|starting))\s+/;
/** An "and" that joins one phrase, not two questions. */
const ONE_PHRASE = /\b(to and from|lift and carry|lift and\/or carry|lifting and carrying|read,? write,? and speak|speak,? read,? and write|read and write|drug and alcohol|background and reference|true,? complete,? and (accurate|correct)|true and (complete|correct|accurate))\b/gi;
const WILLING = /\b(willing|consent|agree|submit|undergo|take|complete|participate|authori[sz]e|comply|able to (take|complete|submit|undergo)|ok with|okay with|open to)\b/;
const AGAINST = /\b(unwilling|not willing|object to|objection to|refuse|decline|opposed to|not (consent|agree|submit|undergo|take))\b/;

/**
 * The standing answers: each its one-time question (the wording the person
 * authorizes once), its kind, and whether a form question asks it.
 * `asks(k)` reads a questionKey; `negated(k)` whether it asks the other way
 * round. Order matters only for reading; a question that two keys read is
 * answered only where both say the same.
 */
export const STANDING = {
  drug_screen: {
    label: "If an employer offers you a job, will you take its pre-employment drug screen?",
    kind: "yesno",
    asks: (k) => /\b(drug|substance|alcohol)( and alcohol| or alcohol)? (screen|screening|test|testing|tests|screens)\b/.test(k) && (WILLING.test(k) || AGAINST.test(k)) && !/\b(pass|passed|passing|fail|failed|positive|negative result|marijuana|cannabis|thc|prescription|medical card|random)\b/.test(k),
  },
  background_check: {
    label: "If an employer offers you a job, do you consent to its pre-employment background check?",
    kind: "yesno",
    asks: (k) => /\b(background|criminal background|background and reference|employment background|consumer report|investigative consumer report)( check| checks| screen| screening| investigation| verification)\b|\bbackground check\b/.test(k) && (WILLING.test(k) || AGAINST.test(k)) && !/\b(pass|passed|passing|fail|failed|anything in your background|clear|clean|credit check|credit history|motor vehicle|driving record|mvr|fingerprint\w*|security clearance|clearance)\b/.test(k),
  },
  reliable_transportation: {
    label: "Do you have reliable transportation to and from work?",
    kind: "yesno",
    asks: (k) =>
      (/\b(reliable|dependable|consistent) (means of |form of |source of |mode of )?(transportation|transport)\b|\btransportation to and from (work|the job|the jobsite|your shifts?)\b/.test(k) && /^(do|will|can|are) you\b/.test(k) && !/\b(own vehicle|personal vehicle|your own car|insured|insurance|company vehicle|drivers? licen[cs]e|public transportation only)\b/.test(k)) ||
      // "Do you have reliable access to a vehicle and a valid driver license?" (5 Dec 2026, asked of a beta tester with
      // both answers on file): reliable access to a vehicle is reliable transportation; the licence is its own key.
      (/\breliable access to (a |an )?(vehicle|car|automobile)\b/.test(k) && /^(do|will|can|are) you\b/.test(k) && !/\b(insured|insurance|company vehicle|commercial)\b/.test(k)),
  },
  drivers_license: {
    label: "Do you hold a valid driver's license?",
    kind: "yesno",
    asks: (k) => /\b(valid|current|active|unexpired)? ?(us |state |state issued )?drivers? licen[cs]e\b/.test(k) && /^(do|are|have) you (currently )?(have|hold|possess|carry|in possession of)\b|^do you have\b/.test(k) && !/\b(commercial|cdl|class [a-e]\b|endorsement|chauffeur|clean|record|mvr|points|violations?|suspended|revoked|insurance|insured|years|state of|number|expir\w*|out of state|in the state)\b/.test(k),
  },
  essential_functions: {
    label: "Can you perform the essential functions of the jobs you apply for, with or without reasonable accommodation?",
    kind: "yesno",
    // 5 Dec 2026 (a beta tester's round, 8 stops): "Can you perform the essential functions of the position for which
    // you are applying?" says nothing of accommodation, and an employer may only ask it as "with or without"; a
    // question that says "without accommodation" (or any other condition on it) stays the member's.
    asks: (k) =>
      // 6 Dec 2026 (a beta tester's Questions page, 8 postings): "With or without accommodation, can you perform the
      // duties outlined in the job posting?" is the same question.
      (/\bessential (job )?(functions?|duties)\b/.test(k) || /\b(perform|carry out|fulfill) (all )?(the )?(job )?(duties and responsibilit\w*|duties|responsibilit\w*) (as )?(described|outlined|listed|detailed)\b/.test(k) || (/\bwith or without (a |any )?(reasonable )?accommodations?\b/.test(k) && /\b(perform|carry out|fulfill|do)\b[a-z ]{0,30}\b(duties|functions|responsibilities|requirements|tasks)\b/.test(k))) &&
      (/\bwith or without (a )?(reasonable )?accommodations?\b/.test(k) || !/\baccommodat|\bwithout\b|\bexcept\b|\bunless\b|\bexplain\b|\bdescribe\b|\blist\b/.test(k)) &&
      /^(are you able|can you|could you|will you be able|would you be able|are you capable)\b/.test(k.replace(/^with or without (a |any )?(reasonable )?accommodations? /, "")),
  },
  lift_pounds: {
    label: "The heaviest weight, in pounds, you can lift and carry at work",
    kind: "number",
    asks: (k) => /^(are you able|can you|could you|will you be able|would you be able|are you capable|are you physically able)\b/.test(k) && /\b(lift|lifting|carry|carrying)\b/.test(k) && /\b\d{1,3} ?(lbs?|pounds)\b/.test(k) && !/\b(push|pull|overhead|repeatedly|frequently|continuously|hours|all day|stand|climb|kneel|bend|crawl)\b/.test(k),
  },
  english: {
    label: "Can you read, write and speak English fluently?",
    kind: "yesno",
    asks: (k) => /\benglish\b/.test(k) && /\b(fluent\w*|proficien\w*|read write and speak|read speak and write|speak read and write|read and write|speak and write|communicate (effectively )?in|speak)\b/.test(k) && /^(are|do|can|is) you\b|^(is english|are you fluent)\b/.test(k) && !/\b(spanish|french|chinese|mandarin|cantonese|vietnamese|korean|german|portuguese|tagalog|arabic|russian|japanese|hindi|bilingual|second language|another language|other language|native)\b/.test(k),
  },
  text_messages: {
    label: "May employers text you about your applications (recruiting messages only, never marketing)?",
    kind: "yesno",
    asks: (k) => /\b(text messages?|sms|texts|text message updates|text alerts?|receive texts?|via text)\b/.test(k) && /\b(consent|agree|opt in|opt into|receive|may we|can we|would you like|okay|ok|authori[sz]e)\b/.test(k) && !/\b(marketing|promotional|advertis\w*|offers and promotions|newsletter)\b/.test(k),
  },
  contact_employer: {
    label: "May an employer contact your current employer before an offer?",
    kind: "yesno",
    asks: (k) => /^(may|can) (we|this employer|the employer|they) contact your (current|present) (employer|supervisor|manager)\b/.test(k) && !/\b(previous|former|references?)\b/.test(k),
  },
  accuracy_attestation: {
    label: "On each application, may ApplyNow certify for you that the information you gave is true and complete?",
    kind: "ack",
    asks: (k) => /\b(certify|attest|affirm|declare|acknowledge|confirm)\b/.test(k) && /\b(true|accurate|complete|correct|truthful)\b/.test(k) && /\b(information|application|answers|statements|responses|everything)\b/.test(k) && !/\b(arbitration|waive|waiver|release|at will|non ?compete|background|drug|consent to|authori[sz]e|policy|privacy|terms|signature|electronic|e signature|esign|data|share|third part\w*|retain|contact)\b/.test(k),
  },
  // fc-int2 (formintel.mjs): an age above 18 is asked once; consents beyond applying (interviews recorded, an AI tool) only on the person's authorization.
  age_21: {
    label: "Are you 21 or older?",
    kind: "yesno",
    asks: (k) => ageThreshold(k) === 21,
  },
  interview_recording: {
    label: "May ApplyNow agree for you that an employer may record or transcribe your interviews (as part of its own hiring process)?",
    kind: "ack",
    asks: (k) => /\b(agree|accept|consent|acknowledge|understand|authori[sz]e|allow|ok)\b/.test(k) && termsKind(k) === "interview_recording",
  },
  ai_screening: {
    label: "May ApplyNow agree for you that an employer may use an AI or automated tool to review your application?",
    kind: "ack",
    asks: (k) => /\b(agree|accept|consent|acknowledge|understand|authori[sz]e|allow|ok)\b/.test(k) && termsKind(k) === "ai_screening",
  },
  // Operation Renaissance: asked once, so the consent is never ticked silently and never a new question on each posting.
  future_roles: {
    label: "May ApplyNow agree for you that an employer may keep your application details to consider you for its other or future roles?",
    kind: "ack",
    asks: (k) => /\b(agree|accept|consent|acknowledge|understand|authori[sz]e|allow|ok)\b/.test(k) && termsKind(k) === "future_roles",
  },
  how_heard: {
    label: "How do you want \"How did you hear about this job?\" answered (for example: Company website, Job board)?",
    kind: "text",
    asks: (k) => /^(how did you (hear|learn|find out) about|how did you find|where did you (hear|learn|find out) about|where did you (see|find) (this|our))\b|^(source|referral source|job source|how heard)$/.test(k) && !/\b(name|who referred|referr\w* (by|name)|employee name)\b/.test(k),
  },
  // asr/rec (affiliations.mjs; owner, 3 Dec 2026): what the person knows of relatives and household members at employers,
  // said once. Never answered as a standing question itself (asks: never): relatives questions are matched against it.
  relative_employers: {
    label: "Where does a relative or a member of your household work, as far as you know? List the employers, or say \"none\" (none that you know of) or \"unsure\".",
    kind: "text",
    max: 400,
    asks: () => false,
  },
  // Question Zero 2.0 (contacts.mjs): the past, and friends and contacts, said once in the same form; never answered
  // as standing questions themselves: scoped relations questions are matched against them.
  relative_former_employers: {
    label: "Where did a relative or a member of your household WORK IN THE PAST, as far as you know? List the employers, or say \"none\" (none that you know of) or \"unsure\".",
    kind: "text",
    max: 400,
    asks: () => false,
  },
  // Question Zero 2.0 (history.mjs): the complete employment history confirmed once, with its exceptions.
  unlisted_employers: {
    label: "Your resume plus the employers you list here are every employer you have ever worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern), including the larger company any of them belonged to. List each employer that is NOT on your resume, or say \"none\" (your resume lists them all), or \"unsure\".",
    kind: "text",
    max: 400,
    asks: () => false,
  },
  contact_employers: {
    label: "Where do your friends or personal or professional contacts work now, as far as you know? List the employers, or say \"none\" (none that you know of) or \"unsure\".",
    kind: "text",
    max: 400,
    asks: () => false,
  },
  // Owner, 6 Dec 2026 ("0 questions that pause an application"): a form's education block that requires a start or
  // end month and year the resume does not state (edublock.mjs). Asked once at setup; read only by those date boxes.
  // Owner, 6 Dec 2026 ("0 questions that pause an application"): a member who declines gender is stopped wherever a
  // form requires one with no way to decline (selfid.mjs). Their own pick for those forms only, asked once at setup.
  gender_if_required: {
    label: 'If a form requires a gender and gives no way to decline, which should we pick: Male, Female or Non-binary? (Optional. Used only on those forms; wherever a form lets you decline, you still decline.)',
    kind: "text",
    max: 40,
    asks: () => false,
  },
  school_dates: {
    label: 'When did you start and finish school (your highest degree or diploma)? Month and year, for example "Sep 2006 to May 2010". Used only where a form requires those dates.',
    kind: "text",
    max: 80,
    asks: () => false,
  },
};

export const STANDING_KEYS = Object.keys(STANDING);

const blank = (v) => v === null || v === undefined || String(v).trim() === "";
const yesNo = (v) => (/^(y|yes|true)$/i.test(String(v ?? "").trim()) ? "Yes" : /^(n|no|false)$/i.test(String(v ?? "").trim()) ? "No" : null);

/**
 * The person's standing answers as authorized: { key: { value, at } }, only
 * keys this file knows, each with a value and a time. Anything else is no
 * answer.
 */
export function standingOf(profile = {}) {
  const raw = profile?.standing_answers;
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const k of STANDING_KEYS) {
    const e = raw[k];
    if (!e || typeof e !== "object" || blank(e.value) || blank(e.at) || !Number.isFinite(Date.parse(e.at))) continue;
    const kind = STANDING[k].kind;
    const v = kind === "yesno" || kind === "ack" ? yesNo(e.value) : kind === "number" ? (Number.isFinite(Number(e.value)) && Number(e.value) >= 0 ? String(Number(e.value)) : null) : String(e.value).trim().slice(0, STANDING[k].max ?? 80);
    if (v === null) continue;
    out[k] = { value: v, at: String(e.at) };
  }
  return out;
}

// The owner's defaults (owner's decisions of 5 Dec 2026): standingdefaults.mjs, which formintel.mjs reads too.
export { STANDING_DEFAULT_AT, STANDING_DEFAULTS, standingDefault, DOB_DERIVED_KEYS } from "./standingdefaults.mjs";

/** Whether a key's answer is the owner's default (the person gave none of their own). Pure. */
export function standingAssumed(profile = {}, key = "") {
  return !standingOf(profile)[key] && Boolean(standingDefault(key, profile));
}

/**
 * How the person wants "How did you hear about this job?" said (standing answer how_heard, "Company website" by the
 * owner's default), as a discovery formintel.mjs reads ({ kind: "company" | "board", name, from: "standing" }), for a
 * posting whose own record does not say how it was found; null where their words are neither (standingAnswer reads
 * those as written). Pure.
 */
export function howHeardDiscovery(profile = {}) {
  const e = standingWithDefaults(profile).how_heard;
  if (!e) return null;
  const k = questionKey(e.value);
  if (/^(the )?(company|employer|corporate|careers?|our)('?s)? ?(career|careers|jobs?)? ?(web ?site|site|page|portal)$|^(web ?site|company|employer|careers?)$/.test(k)) return { kind: "company", name: "Company website", from: "standing" };
  const board = discoveryOf({ source: k.replace(/\s+/g, "") });
  if (board?.kind === "board") return { ...board, from: "standing" };
  if (/^(an? |other |online )?(job (board|site|search( engine| site)?)s?|online job (board|site)s?)$/.test(k)) return { kind: "board", name: null, from: "standing" };
  return null;
}

/** standingOf, with the owner's defaults where the person gave no answer of their own. Pure. */
export function standingWithDefaults(profile = {}) {
  const own = standingOf(profile);
  for (const key of Object.keys(STANDING_DEFAULTS)) {
    if (own[key]) continue;
    const d = standingDefault(key, profile);
    if (d) own[key] = d;
  }
  return own;
}

/** The question as read for a standing answer: the offer it is conditional on taken off. */
export function standingKey(question, company = "") {
  return questionKey(question, company).replace(UPON, "").trim();
}

/** The standing keys a question asks, in this file's order ([] for none, or a follow-up, history or two questions in one). */
export function standingAsked(question, company = "") {
  const k = standingKey(question, company);
  if (!k || FOLLOW_UP.test(k) || HISTORY.test(k)) return [];
  const keys = STANDING_KEYS.filter((id) => {
    try { return STANDING[id].asks(k); } catch { return false; }
  });
  if (!keys.length) return [];
  // Two conditions in one ("18 or older and able to lift 50 pounds"): only
  // where every condition is one of these keys; screening.mjs reads it. An
  // "and" inside one phrase ("to and from work", "lift and carry") is not two.
  if (isCompound(String(question ?? "").replace(ONE_PHRASE, " ")) && keys.length < 2) return [];
  return keys;
}

/** Whether the question asks it the other way round ("would you object to a drug screen?"). */
export function standingNegated(question, company = "") {
  return AGAINST.test(standingKey(question, company));
}

/**
 * The answer a question takes from the person's standing answers, or null.
 * { answer, pick, keys, class: "preference", at, rule } where `pick` is the
 * form's own line (null for a free box). `options`: the form's lines.
 */
export function standingAnswer(question, options = [], profile = {}, company = "") {
  const keys = standingAsked(question, company);
  if (!keys.length) return null;
  // The owner's defaults (standingdefaults.mjs) where the person gave no answer of their own.
  const own = standingWithDefaults(profile);
  if (!keys.every((k) => own[k])) return null;
  const lines = (options ?? []).map((o) => String(o?.text ?? o ?? "").trim()).filter(Boolean);
  const neg = standingNegated(question, company);
  const k = standingKey(question, company);
  const answers = keys.map((id) => {
    const kind = STANDING[id].kind;
    const v = own[id].value;
    if (kind === "yesno" || kind === "ack") {
      if (kind === "ack" && v !== "Yes") return null; // an attestation is given or the person is asked
      return neg ? (v === "Yes" ? "No" : v === "No" ? "Yes" : null) : v;
    }
    if (kind === "number") {
      const m = k.match(/\b(\d{1,3}) ?(lbs?|pounds)\b/);
      if (!m) return null;
      const want = Number(m[1]);
      const can = Number(v);
      if (!Number.isFinite(want) || !Number.isFinite(can)) return null;
      return neg ? null : can >= want ? "Yes" : "No";
    }
    return neg ? null : v;
  });
  if (answers.some((a) => a === null)) return null;
  // Two keys in one question: one answer only where both say the same.
  if (new Set(answers).size !== 1) return null;
  const answer = answers[0];
  const at = keys.map((id) => own[id].at).sort()[0];
  const rule = keys.some((id) => own[id].assumed)
    ? `ApplyNow's standing default (${keys.join(", ")}), agreed for every member at sign-up until they change it in Profile`
    : `the person's standing answer (${keys.join(", ")}), authorized ${at.slice(0, 10)}`;
  if (!lines.length) return { answer, pick: null, keys, class: "preference", at, rule, negated: neg };
  let pick = null;
  if (STANDING[keys[0]].kind === "ack") pick = lines.find((o) => /^(yes|i (agree|certify|acknowledge|confirm|attest|consent|accept|authori[sz]e)|agree|i do|true|accept|consent)\b/i.test(o) && !/\bnot\b|\bdisagree\b|\bdon ?t\b/i.test(o)) ?? null;
  else if (STANDING[keys[0]].kind === "text") pick = fitAnswer(answer, lines, question) ?? howHeardLine(answer, lines);
  else pick = fitAnswer(answer, lines, question);
  // "Yes, I consent" / "No, I do not consent": the one line that starts with the answer.
  if (!pick && (answer === "Yes" || answer === "No")) {
    const starts = lines.filter((o) => (answer === "Yes" ? /^yes\b/i.test(o) && !/\bnot\b|\bdon ?t\b/i.test(o) : /^no\b/i.test(o)));
    if (starts.length === 1) pick = starts[0];
  }
  if (!pick || !lines.includes(pick)) return null;
  return { answer, pick, keys, class: "preference", at, rule, negated: neg };
}

/** "Company website" against a list that writes it its own way ("Careers page", "Our website"). */
function howHeardLine(value, lines) {
  const v = questionKey(value);
  const groups = [
    [/\b(company|employer|career|careers) (web ?site|site|page)\b|\bweb ?site\b/, /\b(web ?site|careers? (site|page)|company site|our site|corporate site)\b/],
    [/\b(job board|online job|job site|internet|online)\b/, /\b(job board|online job|job site|internet|online|job search)\b/],
    [/\bsearch engine|google\b/, /\b(search engine|google)\b/],
  ];
  for (const [mine, theirs] of groups) {
    if (!mine.test(v)) continue;
    const hits = lines.filter((o) => theirs.test(questionKey(o)));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

/**
 * The one-time items the standing answers would settle on the questions
 * given ({ question, company }): key -> number of questions. For the
 * review and the backlog audit; never an answer.
 */
export function standingDemand(questions = []) {
  const out = {};
  for (const q of questions) for (const k of standingAsked(q?.question ?? q, q?.company ?? "")) out[k] = (out[k] ?? 0) + 1;
  return out;
}

/**
 * The standing answers as saved by the person's own one-time confirmation:
 * the profile's object with these keys set (the rest kept), each with the
 * time it was authorized. Values that are not answers are refused (null).
 */
export function withStanding(current = {}, given = {}, now = new Date()) {
  const out = { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}) };
  const at = now.toISOString();
  for (const [k, v] of Object.entries(given ?? {})) {
    if (!STANDING[k]) return null;
    if (v === null) { delete out[k]; continue; }
    const kind = STANDING[k].kind;
    const value = kind === "yesno" || kind === "ack" ? yesNo(v) : kind === "number" ? (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 500 ? String(Math.round(Number(v))) : null) : String(v ?? "").trim().slice(0, 80) || null;
    if (value === null) return null;
    out[k] = { value, at };
  }
  return out;
}

/**
 * Owner (5 Dec 2026, a major bug): employer accounts are made for every member, existing ones included, and a portal
 * that already holds an account under the member's email may have its password reset through the member's own
 * mailbox (at most once a week per portal), unless the member turned either off in Settings. Both columns
 * (create_accounts, account_recovery) were false by default, so false alone no longer means off: the Settings switch
 * records an explicit opt-out (standing_answers.accounts_opt_out / recovery_opt_out, "Yes") when turned off, and
 * writes the column true and removes the opt-out when turned on. Pure.
 */
export const ACCOUNTS_OPT_OUT = "accounts_opt_out";
export const RECOVERY_OPT_OUT = "recovery_opt_out";
export function optedOut(profile = {}, key = "") {
  const o = profile?.standing_answers?.[key];
  const v = o && typeof o === "object" ? o.value : o;
  return v !== undefined && v !== null && String(v).trim().toLowerCase() === "yes";
}
export function accountsOn(profile = {}) {
  return profile?.create_accounts === true || !optedOut(profile, ACCOUNTS_OPT_OUT);
}
export function recoveryOn(profile = {}) {
  return profile?.account_recovery === true || !optedOut(profile, RECOVERY_OPT_OUT);
}
