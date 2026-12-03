/**
 * workask.mjs: the one item a U.S. work-authorization or sponsorship question is, for the person (Operation
 * Assurance, agent REC3; owner's P0 of 3 Dec 2026, sponsorship).
 *
 * The pass names each question it leaves open by an ask (resolveall.mjs askFor). A question of the two U.S. work
 * facts asked as its fact got "fact:<field>", but asked with both facts at once ("authorized to work in the U.S. and
 * will not require sponsorship"), said twice by the form's machinery, or answered the other way round, it got the
 * ask of its own wording: each such wording was a separate item on the person's list, and once they confirmed the
 * facts it stayed listed until the next pass (readResolve marks only "fact:<field>" items answered since the pass).
 *
 * workFactAsk(question, company, profile) -> "fact:work_authorized" | "fact:needs_sponsorship" | null:
 *   every condition of the question (screening.mjs conditionsOf, else the question whole, read once: labelagain.mjs)
 *   is one of the two U.S. facts (factgate.mjs factOfQuestion), never another country, never whether the person
 *   holds a visa or a permit (legaltopic.mjs permitHeldAsked), never documents of identity or eligibility to show (an
 *   I-9 question is its own), never a written answer. The ask is the first of its facts the record does not hold
 *   (`profile`'s own value); with both held, null (the question left open is its own wording, never a fact already
 *   answered). Pure.
 */
import { questionKey } from "./normalize.mjs";
import { conditionsOf, OTHER_COUNTRY } from "./screening.mjs";
import { factOfQuestion } from "./factgate.mjs";
import { permitHeldAsked } from "./legaltopic.mjs";
import { onceAsked } from "./labelagain.mjs";

const WORK = new Set(["work_authorized", "needs_sponsorship"]);
const DOCUMENTS = /\b(verif\w*|documents?|documentation|proof|prove|i 9|e verify|everify|identity)\b/;
const WRITTEN = /\b(explain|describe|share|tell us|details?|which|what type|what kind|list)\b/;

export function workFactAsk(question, company = "", profile = {}) {
  const once = onceAsked(String(question ?? ""));
  const k = questionKey(once, company);
  if (!k || OTHER_COUNTRY.test(k) || DOCUMENTS.test(k) || WRITTEN.test(k)) return null;
  try { if (permitHeldAsked(once, company)) return null; } catch { return null; }
  const parts = conditionsOf(k) ?? [k];
  const facts = parts.map((x) => factOfQuestion(x));
  if (!facts.length || !facts.every((f) => WORK.has(f))) return null;
  const has = (f) => /^(yes|no)$/i.test(String(profile?.[f] ?? "").trim());
  // Both on the record and still open: the question is not its facts (they are answered), it is its own wording.
  const first = facts.find((f) => !has(f));
  return first ? `fact:${first}` : null;
}
