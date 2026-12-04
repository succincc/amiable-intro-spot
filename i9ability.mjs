/**
 * i9ability.mjs: "Upon hire, can you provide verification of your identity and right to work in the United States?"
 * (agent QZERO, 3 Dec 2026; production resolve run 47087550507: I-9 ability wordings open on 11+ postings).
 *
 * Every person hired in the United States completes Form I-9: they show documents of identity and of work
 * authorization. A person who has confirmed BOTH U.S. facts (authorized to work; sponsorship answered) can therefore
 * provide that verification: the answer is the confirmed authorization, not a new fact. Answered "Yes" only where:
 *   - the question asks whether they CAN or WILL provide / submit / present verification or documentation (never
 *     which documents, what status, a type, a date, an explanation, or a list);
 *   - it is about the United States (named, or "the country where this job is located" for a U.S. posting);
 *   - work_authorized is a confirmed "Yes" and needs_sponsorship is a confirmed Yes or No.
 * Anything else stays the person's, exactly as before. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { aboutUS } from "./legaltopic.mjs";

const ABILITY = /^(upon (hire|hiring|employment|offer)\s+)?(if (hired|offered)\s+)?(can|could|will|would|are) you( be able to| be willing to)?( within \S+ (days?|hours?) of (employment|hire|hiring|your start( date)?))? (provide|submit|present|furnish|show|produce)\b/;
const PROOF = /\b(verification|documentation|documents?|proof)\b/;
const WORK = /\b(right to work|authori[sz]ation to work|authori[sz]ed to work|eligibility (to|for) (work|employment|be legally employed)|eligib\w* to work|legally employed|employment eligibility|work authori[sz]ation)\b/;
const NOT = /\b(which|what|type of|kind of|list|describe|explain|status|expir\w*|when|if (yes|no|not|so)|not|unable)\b/;
const US_POSTING = /,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b|\bunited states\b|\busa\b/i;

/** "Yes" with its reason, or null (the person's). */
export function i9Ability(question, facts = {}, company = "", posting = null) {
  const k = questionKey(question, company).replace(/\bboth\b/g, " ").replace(/\s+/g, " ").trim();
  if (!ABILITY.test(k) || !PROOF.test(k) || !WORK.test(k) || NOT.test(k)) return null;
  const here = aboutUS(question, company) || (/\bcountry where (this|the) (job|role|position) is (located|based)\b/.test(k) && US_POSTING.test(String(posting?.location ?? "")));
  if (!here) return null;
  if (!/^yes$/i.test(String(facts?.work_authorized ?? "").trim()) || !/^(yes|no)$/i.test(String(facts?.needs_sponsorship ?? "").trim())) return null;
  return { answer: "Yes", why: "the person confirmed they are authorized to work in the United States (sponsorship answered): Form I-9 verification is what every authorized hire provides" };
}

/**
 * On by default since the owner's decision of 4 Dec 2026 ("go full swing"), which lifts the 3 Dec rule that kept I-9
 * ability questions the person's. The answer stays a derivation, never a guess: "Yes" only for a U.S. posting, with the
 * person's own confirmed work authorization and an answered sponsorship question. QZ_I9_ABILITY=0 turns it off.
 */
export const i9AbilityOn = (env = process.env) => String(env?.QZ_I9_ABILITY ?? "").trim() !== "0";
