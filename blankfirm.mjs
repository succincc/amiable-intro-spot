/**
 * blankfirm.mjs: a prior-employment label whose employer's name the form failed to print (agent QZERO, 3 Dec 2026).
 *
 * Production wordings (loadtest/heldout/production/wordings-2026-12-02.txt, 7 wordings on 25 postings): "do you now or
 * have you previously worked for inc. or any of its subsidiaries?", "have you ever been employed by or one of our
 * subsidiaries", "have you previously worked for either as an employee or as contractor?", "have you previously been
 * employed by". The form's own template left the employer's name out; the employer asking is the posting's. The name
 * is put back only where the slot is plainly empty (a preposition followed by "inc.", "or its/one of/any of", "either
 * as", or nothing at all), only in a prior-employment question, and only with the posting's employer known. What the
 * question then asks is read by the engine's own prior-employment rules, every guard kept. Pure.
 */
const PRIOR = /\b(employed|worked|work|employee|contractor|interned)\b/i;
const SLOTS = [
  // "worked for inc. or any of its subsidiaries" (the name before "inc." missing)
  [/\b(for|by|at|with)\s+(?:inc|llc|ltd|corp)\.?(?=\s*(?:,|\bor\b|\band\b|\?|$))/i, (m, prep, firm) => `${prep} ${firm}`],
  // "employed by or one of our subsidiaries", "worked for or its affiliated practices"
  [/\b(for|by|at|with)\s+(?=(?:or|and)\s+(?:its|one of|any of|our)\b)/i, (m, prep, firm) => `${prep} ${firm} `],
  // "worked for either as an employee or as contractor"
  [/\b(for|by|at|with)\s+(?=either as\b)/i, (m, prep, firm) => `${prep} ${firm} `],
  // "have you previously been employed by" and nothing after it
  [/\b(employed by|worked for|worked at|work for|work at)\s*\??\s*$/i, (m, prep, firm) => `${prep} ${firm}?`],
];

/** `question` with the posting's employer put into an empty employer slot; the question unchanged otherwise. */
export function fillBlankFirm(question, company = "") {
  const q = String(question ?? "");
  const firm = String(company ?? "").trim();
  if (!firm || firm.length < 2 || !PRIOR.test(q) || !/^\s*(have|has|had|are|were|was|do|did|is)\s+you\b/i.test(q)) return q;
  for (const [re, put] of SLOTS) {
    if (re.test(q)) return q.replace(re, (m, prep) => put(m, prep, firm)).replace(/\s+/g, " ").trim();
  }
  return q;
}

/** Off by default: the owner decides whether an empty employer slot reads as the posting's employer (QZ_BLANK_FIRM=1). */
export const blankFirmOn = (env = process.env) => String(env?.QZ_BLANK_FIRM ?? "").trim() === "1";
