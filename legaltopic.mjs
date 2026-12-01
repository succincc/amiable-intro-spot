/**
 * Whether a question is about a legally significant matter, whatever its
 * wording, and which (Operation Zero Blockers, agent 1; held-out defect of
 * 1 Dec 2026 found by agent ENG: "Can you lawfully accept employment in the
 * United States without restriction?" was read as an acknowledgement, the
 * word "accept", and answered Yes with no work-authorization fact on record).
 *
 * The options.mjs topics read the usual wordings; this reads the meaning
 * words so that no wording of these ever reaches an acknowledgement, a
 * preference or prose: work authorization (lawful, legal, eligible,
 * entitled, permitted, right to work, without restriction), sponsorship and
 * immigration, citizenship and export-control status, criminal history,
 * clearance, termination, restrictive agreements, conflicts of interest,
 * voluntary self-identification and age. Null for anything else. Pure.
 */
import { questionKey } from "./normalize.mjs";

const TOPICS = [
  ["sponsorship", /\bsponsor\w*|\bvisa\b|\bimmigration\b|\bh ?1 ?b\b|\bpetition\w*\b|\bgreen card\b|\b(tn|o ?1|e ?3|opt|cpt|stem opt)\b (status|visa|work)/],
  ["citizenship", /\bcitizen\w*|\bnationality\b|\bnationals?\b|\bpermanent residen\w*|\bu ?s persons?\b|\bitar\b|\bexport (control\w*|administration)|\bdeemed export|\bembargo\w*|\bsanctioned countr/],
  ["workauth", (k) => /\b(lawful\w*|legal\w*)\b.{0,40}\b(work|employ\w*|hired?)\b/.test(k)
    || (/\b(authori[sz]\w*|eligib\w*|entitled|permitted)\b.{0,40}\b(work|employ\w*)\b/.test(k) && /\b(us|u s|usa|united states|america|country|any employer)\b/.test(k))
    || /\bright to work\b|\bemployment eligibility\b|\bwork (authori[sz]ation|permit)\b|\bi ?9\b|\be ?verify\b/.test(k)
    || (/\bwithout (any )?restrictions?\b/.test(k) && /\b(work|employ\w*)\b/.test(k))],
  ["criminal", /\bconvict\w*|\bfelon\w*|\bmisdemean\w*|\bcriminal\b|\bguilty\b|\bno contest\b|\bnolo\b|\boffen[cs]es?\b|\barrest\w*|\bpending charges?\b|\bprobation\b|\bparole\b|\bsex offender\b/],
  ["clearance", /\bclearances?\b|\btop secret\b|\bpolygraph\b|\bpublic trust\b/],
  ["termination", /\bterminat\w*|\bdischarg\w*|\bfired\b|\bdismiss\w*|\b(asked|forced) to resign\b|\bresign(ed)? in lieu\b|\binvoluntar\w* separat/],
  ["restrictive", /\bnon ?compet\w*|\bnon ?solicit\w*|\brestrictive covenants?\b|\bnon ?disclosure agreements?\b.*\b(bound|subject|signed|party)\b|\b(bound|subject) (by|to) (any )?(agreements?|obligations?)\b/],
  ["conflict", /\bconflicts? of interest\b|\boutside (business|employment|interests?)\b|\bfinancial interest\b|\bgovernment official\b|\bpolitically exposed\b/],
  ["selfid", /\bveteran\b|\bdisabilit\w*|\bgender\b|\bsex\b|\brace\b|\bethnicit\w*|\bhispanic\b|\blatin[oax]\b|\bsexual orientation\b|\btransgender\b|\bpronouns?\b/],
  ["age", /\byears? (of age|old)\b|\bage of\b|\bdate of birth\b|\bbirth ?date\b|\b(18|21)\b.{0,15}\bolder\b/],
];

export function legalTopic(question, company = "") {
  const k = questionKey(question, company);
  if (!k) return null;
  for (const [t, re] of TOPICS) if (typeof re === "function" ? re(k) : re.test(k)) return t;
  return null;
}

/** Whether a work-authorization question is about the United States (the facts on file are U.S. facts). */
export function aboutUS(question, company = "") {
  const k = ` ${questionKey(question, company)} `;
  return /\b(us|u s|usa|u s a|united states|america)\b/.test(k) && !/\b(canada|uk|united kingdom|eu|european|germany|india|mexico|australia|ireland|france|any other country)\b/.test(k);
}

/**
 * A work-authorization question answered from the person's own confirmed
 * facts only, with its polarity: "without restriction" / "for any employer"
 * / "without sponsorship" Yes only where they said they are authorized AND
 * need no sponsorship, No where they said they are not authorized; plain
 * authorization from the authorization fact. U.S. questions only. `facts`:
 * resolveall.mjs sensitiveFacts (null where not said). { answer, why } or null.
 */
export function workAuthFromFacts(question, facts = {}, company = "") {
  if (legalTopic(question, company) !== "workauth" || !aboutUS(question, company)) return null;
  const k = questionKey(question, company);
  if (!/^(are|can|do|will|would|is|have) you\b/.test(k) || /\b(if (yes|so|not)|explain|describe|which|what|list|provide|when|expire\w*|expiration|type of|kind of|status)\b/.test(k)) return null;
  if (/\bnot\b/.test(k)) return null;
  const auth = String(facts?.work_authorized ?? "").trim();
  const spon = String(facts?.needs_sponsorship ?? "").trim();
  if (!/^(yes|no)$/i.test(auth)) return null;
  if (/^no$/i.test(auth)) return { answer: "No", why: "the person said they are not authorized to work in the United States" };
  const unrestricted = /\bwithout (any )?(restrictions?|sponsor\w*|limitations?)\b|\bfor any employer\b|\bunrestricted\b|\bwithout (the )?need\b/.test(k);
  if (unrestricted) {
    if (!/^(yes|no)$/i.test(spon)) return null;
    return /^no$/i.test(spon) ? { answer: "Yes", why: "the person said they are authorized to work in the United States and need no sponsorship" } : { answer: "No", why: "the person said they will need sponsorship" };
  }
  return { answer: "Yes", why: "the person's own confirmed work authorization" };
}

/** What a policy says of consequences or of the employer's own duties: never a statement about the person. */
const NOT_ABOUT_THEM = /\b(may|will|could|shall|can) (result|lead) in\b[^.;]*|\bgrounds for\b[^.;]*|\bwithout regard to\b[^.;]*|\bregardless of\b[^.;]*|\bequal (employment )?opportunity\b[^.;]*|\bdoes not discriminate\b[^.;]*|\bprohibits? discrimination\b[^.;]*/g;

/**
 * The legally significant fact a label asks of the person, or has them
 * assert ("Can you lawfully accept employment...", "I certify that I have
 * never been convicted..."), or null. A policy's consequences ("may result
 * in termination") and an equal-opportunity list ("without regard to race,
 * veteran status ...") are not about the person and do not count. Used so
 * that no acknowledgement, here or in the applier (formintel.mjs
 * termsAuthorized), ever says such a fact for them. Pure.
 */
export function factAsked(label, company = "") {
  const raw = String(label ?? "").replace(NOT_ABOUT_THEM, " ");
  const t = legalTopic(raw, company);
  if (!t) return null;
  const k = questionKey(raw, company);
  const asks = /^(are|can|could|do|does|have|has|had|will|would|is|did|were|was|may) you\b|\byou (are|have|were|will|can)\b/.test(k);
  const asserts = /\b(i|that i|i am|i have)\b.{0,12}\b(am|have|was|were|hold|do|did|will|can|never|not|require|need|possess|currently)\b/.test(k) || /\bi (am|have|was|hold|do|will|can|require|need|possess)\b/.test(k);
  return asks || asserts ? t : null;
}
