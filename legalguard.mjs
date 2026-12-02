/**
 * legalguard.mjs: the legally significant questions no default, fallback or
 * first line of a list ever answers (closure REL, 2 Dec 2026).
 *
 * Found by agent ANS's parity probe (cl/ans c6582f2, loadtest/heldout/
 * parity.mjs): the applier's chain answerQuestion ?? fieldValue ?? lastResort
 * answered "Yes" (assumed) to "Have you ever worked for <employer>?" where
 * the strict reader gave it to the person. apply.mjs defaultYesNo took the
 * employer's FIRST WORD and looked for it anywhere in the resume, so an
 * employer and a person both named "Fixture ..." made a Yes, with no job
 * there on the work history.
 *
 * Prior employment, citizenship, work authorization, sponsorship, clearance,
 * disability, veteran status, criminal history, termination, conflicts of
 * interest and restrictive agreements are the person's: answered only from
 * their own record by the rules built for each (answerQuestion, deducePrior,
 * workAuthFromFacts, the self-identification choices), never by a default, a
 * resume word search or the first line a list offers. protectedAsk names the
 * kind of such a question, or null. Pure.
 */
import { legalTopic, factAsked } from "./legaltopic.mjs";
import { priorEmployment } from "./answerpath.mjs";

/** The legal topics a default never answers (legaltopic.mjs); age is answered from the record's own rules. */
export const PROTECTED = new Set(["sponsorship", "citizenship", "workauth", "criminal", "clearance", "termination", "restrictive", "conflict", "selfid"]);

/** Prior employment at this employer however it is worded: worked / employed / contracted / an employee of. */
const PRIOR_WORDS = /\b(have|had|are|were|was|did) you\b[^?]{0,60}\b(worked|been employed|employed|been an? (employee|contractor|intern)|contracted|interned)\b[^?]{0,30}\b(for|at|by)\b|\b(are|were) you (a |an )?(current |former |previous |prior |past |returning )+[^?]{0,40}\b(employee|associate|team member|worker|contractor|intern)\b|\b(are|were) you (currently |presently |now )?(a|an) [^?]{0,40}\b(employee|associate|team member|contractor|contingent worker|intern)\b|\bworked (here|for us)\b|\bre-?hire\b/i;

/** "prior" for prior employment at this employer, a PROTECTED topic, or null. Pure. */
export function protectedAsk(label, company = "") {
  const l = String(label ?? "");
  if (!l.trim()) return null;
  let prior = null;
  try { prior = priorEmployment(l, company); } catch { prior = null; }
  if (prior || PRIOR_WORDS.test(l)) return "prior";
  const t = legalTopic(l, company) ?? factAsked(l, company);
  return t && PROTECTED.has(t) ? t : null;
}

/** Whether a fallback (a default, a resume word search, the first line a list offers) may answer `label`. Pure. */
export function fallbackMay(label, company = "") {
  return protectedAsk(label, company) === null;
}
