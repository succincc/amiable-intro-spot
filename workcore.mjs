/**
 * workcore.mjs: a U.S. work-authorization or sponsorship question as it asks, without what only illustrates it
 * (Operation Assurance, agent REC; production passes 47050250840 and 47054551193: the most-stopped pair waited on
 * the person with both facts confirmed).
 *
 * The question's own reading is right; what stood in its way was what forms add round it, read as more questions:
 *   - a list of examples ("(e.g., H-1B, TN, E-3, O-1, and permanent residency)", "such as an H-1B", "this includes,
 *     but is not limited to, H-1B ... and permanent residency") read as a second condition ("and ...");
 *   - a purpose ("in order to work in the United States and maintain your employment") read as one too;
 *   - an instruction about answering ("answer Yes if you are on OPT and will need sponsorship later") read as a
 *     second question (screening.mjs askedPart decides which instructions may be set aside, and returns null where
 *     one carries meaning the question does not settle: then the label is the person's as before).
 * workCore(question) returns the question without those, or null where nothing would change or an instruction
 * carries meaning. Never anything else of the label is dropped. Pure.
 */
import { askedPart } from "./screening.mjs";

const EXAMPLES_IN_BRACKETS = /\(\s*(?:e\.?\s?g\.?|i\.?\s?e\.?|such as|for example|for instance|including|includes|like|ex\.?|example:?)[^)]*\)/gi;
const EXAMPLES_INLINE = /,?\s*\(?\b(?:such as|for example|for instance|e\.g\.|i\.e\.|including but not limited to)\s[^.?!()]*\)?/gi;
const PURPOSE = /\s+in order to\b[^?]*(?=\?)/i;
const ILLUSTRATES = /^(?:this|these|that|it) (?:includes?|covers?|means?|refers? to)\b|^(?:this|it) is (?:sometimes |often |also |commonly )?(?:called|referred to as|known as)\b|^examples? (?:include|are)\b|^(?:please )?note\b|^(?:visa )?sponsorship (?:includes?|means|refers to)\b/i;

// asr/qz (production resolve run 47096962363): the same one ask said in two parts ("do you need, or will you need in
// the future", "immigration related support or sponsorship", "to begin or continue employment"), read as two conditions.
const SAME_ASK = [
  [/\bdo you (?:currently )?(need|require),? or will you (?:need|require)(?: it)? in the future,?/i, "will you now or in the future $1"],
  [/\bimmigration[- ]related support or sponsorship\b/i, "sponsorship"],
  [/\s+to (?:begin|start) or continue (?:your )?employment(?: with [^?]*)?(?=\?)/i, ""],
];

export function workCore(question) {
  const raw = String(question ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return null;
  let t = raw.replace(EXAMPLES_IN_BRACKETS, " ").replace(EXAMPLES_INLINE, " ").replace(PURPOSE, "");
  for (const [re, to] of SAME_ASK) t = t.replace(re, to);
  const asked = askedPart(t);
  if (asked === null) return null;
  t = asked;
  // Sentences after the question that only illustrate it.
  const at = t.indexOf("?");
  if (at >= 0) {
    const rest = t.slice(at + 1).split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
    if (rest.every((x) => ILLUSTRATES.test(x))) t = t.slice(0, at + 1);
  }
  t = t.replace(/\s+([?.,])/g, "$1").replace(/\s+/g, " ").trim();
  return t && t !== raw ? t : null;
}
