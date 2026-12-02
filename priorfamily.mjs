/**
 * Prior employment at this employer, in the wordings the strict reader
 * (answerpath.mjs priorEmployment) leaves to the person although they ask
 * nothing else (Operation Zero Blockers, agent 1; production 1 Dec 2026:
 * 208 postings waited on "have you worked here", in some sixty wordings).
 *
 * Read only where every word of the question is one of how, when and in
 * which capacity someone worked (VOCAB), the employer is this posting's
 * (the question's key names "this employer", i.e. the posting's company, or
 * "us" / "our company" / "this organization"), and anything after the
 * question is only an instruction (apply internally, if yes ...). What the
 * person's complete-history statement does not cover is never read:
 * companies the employer acquired, its predecessors or legacy
 * organizations, a relative, a government, a client, an application.
 *
 * Returns { names, group, variant, key, followUp } as priorEmployment does,
 * or null. The answer itself is still deducePrior's: "No" only under the
 * confirmed statement (in the group wording where the question asks of the
 * employer's companies) and where no name of the employer's, nor any
 * plausible short form of it (employerfamily.mjs mayName), is on the resume.
 * Pure.
 */
import { questionKey } from "./normalize.mjs";

/** Every word a prior-employment question may use besides the employer. */
const VOCAB = new Set(("have has had are were was is do did will you your ever previously currently presently now before past prior previous former current at any time " +
  "been be employed employ employee employees employment worked work working interned intern interns internship contracted contract contractor contractors " +
  "consulted consultant consultants engaged served performed provided services service done a an as or and either in capacity such including include includes not excluding except but " +
  "other otherwise regular full part time temporary temp seasonal contingent worker workers co op coop staff member members team associate associates for at by with of to the " +
  "any type kind there ie eg e g basis paid unpaid hourly salaried " +
  // cl/ans: "held a position with X, whether as an employee, a contractor or an intern"
  "held position job role whether").split(" "));
/** A verb or noun of working somewhere: one must be there. */
const WORKING = /\b(held an? (?:position|job|role)|employed|employee|employees|employment|worked|work|working|interned|intern|internship|contracted|contractor|consulted|consultant|engaged|served|performed services|provided services|worker|team member|associate)\b/;
/** What the complete-history statement does not speak to. */
const UNCOVERED = /\b(acquir\w*|predecessors?|successors?|legacy|merged|merger|formerly|previously known|spun off|spin off|relatives?|family members?|spouse|household|government|federal|state|military|client|customer|vendor|supplier|competitor|applied|application|interview\w*|referred|candidate|volunteer\w*|student|school|university|college|board|director|officer|shareholder|union|agency|staffing)\b/;
/** The employer's own group, said in the many ways forms say it. */
const GROUP = [
  /\s*(?:,\s*)?(?:or|and|and or|including)?\s*(?:any|one|1|all)?\s*(?:of\s+)?(?:its|their|our|the|this employer s|this employer)\s+(?:(?:current|former|affiliated|related|subsidiary|parent|member|operating)\s+)?(?:companies|company|subsidiaries|subsidiary|affiliates|affiliated (?:companies|organizations?|entities)|affiliate|divisions?|brands?|business units|entities|group companies|banks|family of (?:companies|brands|businesses)|organizations)(?:\s+(?:or|and|and or)\s+(?:its\s+)?(?:affiliates|subsidiaries|divisions|brands|entities|companies))?\b/g,
  /\s*(?:or|and)\s+(?:an|any|a)\s+(?:affiliated|related|subsidiary)\s+(?:organizations?|companies|company|entity|entities)\b/g,
  /\s*(?:or|and)\s+(?:a|an|any)\s+this employer\s+(?:affiliate|subsidiary|company|brand)\b/g,
  /\b(?:any of )?(?:the )?this employer (?:family|group) of (?:companies|brands|businesses)\b/g,
  /\s*(?:or|and)\s+(?:any\s+)?(?:subsidiaries|affiliates)\s+of\s+this employer\b/g,
];
/** What may follow the question: a note for current employees, never a request for details ("if so, when?": the person's, as the strict reader holds). */
const AFTER_OK = /^((current|internal) (employees?|associates?|team members?)\b.*\b(apply|use|visit|go|log ?in|sign ?in)\b.*|if you (are a current|currently work|currently are|now work)\b.*\b(apply|use|visit|go|log ?in|sign ?in)\b.*|by (answering|selecting) yes\b.*\b(routed|directed|redirected|internal)\b.*|please apply internally\b.*|(select|choose) (one|yes or no)|required)$/;

/** The question's key, the employer and the ways of saying "here" read as "this employer". */
function keyOf(text, company) {
  return questionKey(text, company)
    .replace(/\b(with|for|by|at|to|of) us\b/g, "$1 this employer")
    .replace(/\b(our|this|the) (bank|organization|organisation|group|firm|company|employer|business)\b/g, "this employer")
    .replace(/\bthis employer s\b/g, "this employer")
    .replace(/\bthe this employer\b/g, "this employer")
    .replace(/\s+/g, " ")
    .trim();
}

export function priorFamily(question, company = "") {
  const r = readFamily(question, company);
  return r.ok ? r.read : null;
}

/**
 * Why a wording is not read as plain prior employment at this employer, for the audit that extends this reader
 * (backlogclass.mjs prints the unread wordings masked): the first gate it fails and, for the vocabulary gate, the
 * words outside it. Null where it IS read. Never printed in a public log with the words (they are the form's own);
 * the gate's name alone may be. Pure.
 */
export function priorFamilyWhy(question, company = "") {
  const r = readFamily(question, company);
  return r.ok ? null : { gate: r.gate, words: r.words ?? [] };
}

function readFamily(question, company = "") {
  const no = (gate, words = []) => ({ ok: false, gate, words });
  if (!String(company ?? "").trim()) return no("no employer on the posting");
  let raw = String(question ?? "").replace(/\s+/g, " ").trim();
  // "Please select yes if you have been employed by X" asks "Have you been employed by X?"
  raw = raw.replace(/^please (?:select|answer|check|choose|indicate|mark) ["'“]?yes["'”]? if you (have|are|were)\b/i, (_, v) => `${v[0].toUpperCase()}${v.slice(1)} you`).replace(/\.\s*$/, "?");
  const at = raw.indexOf("?");
  const first = at >= 0 ? raw.slice(0, at + 1) : raw;
  const after = at >= 0 ? raw.slice(at + 1).trim() : "";
  // Anything after the question: only instructions, sentence by sentence.
  if (after) {
    const parts = after.split(/(?<=[.!?])\s+/).map((x) => questionKey(x, company)).filter(Boolean);
    if (!parts.every((x) => AFTER_OK.test(x))) return no("more is asked after the question");
  }
  let k = keyOf(first, company);
  // Cut short ("... or any of"): only the start, never read as whole.
  if (/\b(or|and|of|any|its|their|our|the|by|for|at|with|including|as|a|an|to|either|in|such)$/.test(k) || /…|\[…\]|\.\.\.$/.test(first)) return no("cut short");
  if (!/^(have|has|had|are|were|was|is|do|did) you\b/.test(k)) return no("not asked of the person as a yes or no");
  if (UNCOVERED.test(k)) return no("what the complete-history statement does not cover", k.match(UNCOVERED)?.slice(0, 1) ?? []);
  let group = false;
  for (const re of GROUP) {
    const next = k.replace(re, " ").replace(/\s+/g, " ").trim();
    if (next !== k) { group = true; k = next; }
  }
  // The employer, once or twice ("previously employed by X ... an X employee"), and nothing else but how and when.
  if (!/\bthis employer\b/.test(k)) return no("the employer is not named");
  const rest = k.replace(/\bthis employer\b/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!rest.every((w) => VOCAB.has(w))) return no("a word outside how, when and in which capacity", [...new Set(rest.filter((w) => !VOCAB.has(w)))]);
  if (!WORKING.test(k)) return no("no word of working there");
  // Only now ("are you currently employed by X"): the strict reader's; a work history's end dates say it.
  const ever = /\b(ever|previously|previous|former|before|past|prior|been)\b/.test(k) || /^(have|had|were|was|did) you\b/.test(k);
  if (!ever) return no("asks only about now");
  // Only some capacities ("not as a contractor", "excluding interns"): a Yes is then the person's; a No is not affected.
  const variant = /\b(not|excluding|except)\b/.test(k) ? "capacity" : "any";
  return { ok: true, read: { names: [String(company).trim()], group, variant, key: k, ...(after ? { followUp: true } : {}) } };
}
