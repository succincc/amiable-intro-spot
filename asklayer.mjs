/**
 * asklayer.mjs: whose turn it is for an item the Resolve All pass leaves open (asr/rec, owner 3 Dec 2026).
 *
 * The Review page showed every remaining item as the person's. Most are not. Each item the pass keeps
 * (resolve_passes.remaining) now says which layer it waits on:
 *
 *   yours            only the person can say it: a fact, a statement, a standing answer, a self-identification choice,
 *                    a legally significant question, a question of a kind a person answers (a licence, pay, a start
 *                    date, availability, travel, a written answer about themselves)
 *   researchable     the program can find it out: a previous employer's street address
 *   recognition      the program could not read what is asked: a label that is not a question (a field's own name, a
 *                    heading, a notice), or a wording no reader recognises
 *   form execution   the answer exists and the form did not take it, or the stop kept only the start of the wording,
 *                    or the answer is settled and its release is withheld
 *   external         it waits on something outside both: the free model allowance for a written answer
 *
 * layerOfAsk(item, company) -> one of LAYERS. `item`: { ask, cut, sample (the question), why, withheld, onFile }.
 * Counts and labels only are ever printed from it; the wording stays in the person's own rows. Pure.
 */
import { leftKind, writtenQuestion } from "./answerpath.mjs";
import { workHistoryAddressAsked } from "./fieldanswer.mjs";
import { notApplicationField } from "./formintel.mjs";
import { protectedAsk } from "./legalguard.mjs";

export const LAYERS = ["yours", "researchable", "recognition", "form execution", "external"];
const ONE_TIME = /^(fact|statement|standing|selfid|profile|availability):/;
/** A form's own machinery read as a question: a field id, a search box, an empty or one-word control name. */
const MACHINE = /\b[a-z]+_[a-z_0-9]+\b|\b[a-z]+(?:-[a-z0-9]+){2,}\b|\[[^\]]*\]$/;

export function layerOfAsk(item = {}, company = "") {
  const ask = String(item.ask ?? "");
  const q = String(item.sample ?? item.question ?? item.label ?? "").trim();
  const why = String(item.why ?? "");
  if (item.withheld === "release") return "form execution";
  if (item.cut) return "form execution";
  if (workHistoryAddressAsked(q)) return "researchable";
  if (ONE_TIME.test(ask)) return "yours";
  if (/free model allowance|every free model/i.test(why)) return "external";
  if (item.onFile || /did not take the answer on file|not a line of this list|verification refused/i.test(why)) return "form execution";
  if (!q || q.length < 3 || notApplicationField(q)) return "recognition";
  if (protectedAsk(q, company)) return "yours";
  if (writtenQuestion(q)) return "yours";
  // A field's own machine name, where the label asks nothing (a question with "day-to-day" in it is still a question).
  if (!q.includes("?") && MACHINE.test(q.toLowerCase())) return "recognition";
  let kind = "other";
  try { kind = leftKind(q, company, false) ?? "other"; } catch { kind = "other"; }
  // A kind a person answers (a licence, pay, a start, availability, travel, people they know, an acknowledgement, a yes
  // or no about themselves or this employer): theirs. A label no reader can place at all: the program's to read better.
  return String(kind) === "other" ? "recognition" : "yours";
}
