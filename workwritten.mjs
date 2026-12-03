/**
 * workwritten.mjs: a written U.S. work-status question answered in the words of the person's two confirmed U.S. facts
 * (agent QZERO, 3 Dec 2026; production resolve runs 47087550507 and 47096962363, items 6 and 14).
 *
 *   "Can you share a bit more about your current work authorization status and the type of sponsorship you would
 *    require, now or in the future?"  ->  the two facts, said plainly, ONLY where the person is authorized and needs
 *    no sponsorship (a status that needs sponsorship, or another country, is theirs to describe);
 *   "If you selected 'yes' above, please describe your current immigration status and outline any future sponsorship
 *    or visa requirements. If none, please enter 'N/A'"  ->  "N/A", ONLY where the person needs no sponsorship (the
 *    "yes" above is the sponsorship question's, which they answer No) and the form itself offers "N/A".
 * Never citizenship, a visa type, a document, a date or anything the facts do not say. Pure.
 */
import { questionKey } from "./normalize.mjs";

const OTHER = /\b(canada|canadian|united kingdom|uk|britain|european union|eu|eea|australia|india|mexico|germany|france|ireland|singapore|another country|other countr(y|ies)|outside (of )?(the )?us)\b/;
const yes = (v) => /^yes$/i.test(String(v ?? "").trim());
const no = (v) => /^no$/i.test(String(v ?? "").trim());

/** { answer, why } or null. `facts`: { work_authorized, needs_sponsorship } as the person confirmed them. */
export function workWritten(question, facts = {}, company = "") {
  const k = questionKey(question, company);
  if (!k || OTHER.test(k)) return null;
  if (!yes(facts?.work_authorized) || !no(facts?.needs_sponsorship)) return null;
  // The follow-up for a "yes" above, with the form's own "N/A" for none.
  if (/^if you (selected|answered|chose|checked) yes\b/.test(k) && /\b(sponsor\w*|visa)\b/.test(k) && /\bif (none|not applicable|no)\b[^.]*\b(enter|type|write|put|input)\b[^.]*\bn ?a\b/.test(k))
    return { answer: "N/A", why: "a follow-up for a Yes to the sponsorship question, which the person's confirmed facts answer No; the form's own N/A" };
  // A written account of the work status and the sponsorship required.
  if (/^(can|could|would) you (please )?(share|describe|tell us|explain|provide|outline)|^(please )?(share|describe|tell us|explain|outline)\b/.test(k)
    && /\b(work authori[sz]ation|authori[sz]ation to work|right to work|work status|immigration status)\b/.test(k)
    && /\bsponsor\w*\b/.test(k) && !/\b(visa type|which visa|expir\w*|date|document\w*|citizen\w*|green card|permanent resident)\b/.test(k))
    return { answer: "I am authorized to work in the United States and will not require sponsorship, now or in the future.", why: "the person's two confirmed U.S. facts, said plainly" };
  return null;
}
