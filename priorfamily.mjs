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
import { onceAsked } from "./labelagain.mjs";
import { agencyClause } from "./agency.mjs";
/** As answerpath.mjs CAPACITY_QUALIFIER and BROAD (not imported: answerpath.mjs imports this module). */
const BROAD = /\b(employed|or otherwise|provided (?:any )?services|performed (?:any )?services|in any capacity|any capacity)\b/;
const CAPACITY_QUALIFIER = /\b(?:as|in) (?:an? |any )?(?:[a-z]+ (?:or|and|and or) )*(?:seasonal|temporary|temp|part time|parttime|full time|contract|contingent|hourly|salaried|regular|permanent|per diem|casual|union|w 2|1099|intern|interns|co op|coop|student|apprentice|trainee|freelance)\b/;

/** Every word a prior-employment question may use besides the employer. */
const VOCAB = new Set(("have has had are were was is do did will you your ever previously currently presently now before past prior previous former current at any time " +
  "been be employed employ employee employees employment worked work working interned intern interns internship contracted contract contractor contractors " +
  "consulted consultant consultants engaged served performed provided services service done a an as or and either in capacity such including include includes not excluding except but " +
  "other otherwise regular full part time temporary temp seasonal contingent worker workers co op coop staff member members team associate associates for at by with of to the " +
  "any type kind there ie eg e g basis paid unpaid hourly salaried " +
  // cl/ans: "held a position with X, whether as an employee, a contractor or an intern"
  "held position job role whether " +
  // asr/rec (production wordings, 2 Dec 2026): more ways of saying a capacity, and when.
  "resource resources third party direct directly within hire hired freelance freelancer apprentice trainee payroll also etc company " +
  // More capacities (a word the audit's mask struck between "intern" and "or otherwise provided services"): each a way of having worked there.
  // Each a form of a capacity the complete-history statement names (an intern, a contractor, a contingent worker, an employee); a fellow or a secondee is not.
  "extern externs externship subcontractor subcontractors freelancers leased payrolled temps trainees apprentices").split(" "));
/** Further words a sentence after the question may use to say what "employed" includes. */
const SCOPE_WORDS = new Set(["this", "includes", "include", "included", "that", "means", "employment"]);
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
  // asr/rec: "or any of its direct and indirect parent(s), subsidiaries, and affiliates"; "or any subsidiaries"; "or its affiliated practices".
  /\s*(?:or|and|and or|including)\s+(?:any|one|all)?\s*(?:of\s+)?(?:its|their|our)\s+(?:(?:direct|indirect|current|former|affiliated|related|wholly owned)\s+(?:(?:and|or|and or)\s+(?:direct|indirect|current|former)\s+)?)?(?:parents? s|parents?|parent companies|subsidiaries|affiliates|holdings|practices|legal entities|companies|brands|divisions|entities)(?:\s+(?:or|and|and or)?\s*(?:its\s+)?(?:parents?|subsidiaries|affiliates|holdings|practices|divisions|brands|entities|companies))*\b/g,
  /\s*(?:or|and)\s+any\s+(?:subsidiaries|affiliates|affiliated (?:companies|practices|organizations))\b/g,
  /\s*(?:or|and)\s+any\s+(?:entity|company|organization|business)\s+related\s+(?:in any way\s+)?to\s+(?:these companies|this employer|it|them)\b/g,
];
/** "employed by a X brand", "an X legal entity": one of the employer's own, said with the employer's name. */
// (asr/rec2, owner 3 Dec 2026: "an X agency", "an X firm" is the employer's own unit too; a staffing agency is agency.mjs's.)
const OWN_ONE = /\b(?:a|an|any|the)\s+this employer\s+(?:affiliate|subsidiary|company|brand|legal entity|entity|division|practice|agency|firm|business)\b/g;
// --- What may follow the question (Operation Assurance, agent REC; production wordings of 2 Dec 2026) ---------------
// Read sentence by sentence, by what a sentence DOES, never by its exact words. A sentence that asks for anything in
// this field (a date, a reason, a name, a list) leaves the whole question to the person, as before.
/** Asks for something of the person here: never an instruction. */
const DETAILS = /\b(explain|describe|list|when|where|why|reason|dates?|name of|manager|supervisor|employee (?:id|number)|how long|which (?:location|position|role|department)|here|in this (?:field|box|space))\b/;
/** A note for people who work there now: where to apply instead. */
const CURRENT_NOTE = (x) => /\b(current|currently|internal|now work|active)\b/.test(x) && /\b(apply|application|cancel|close|use|visit|go|log ?in|sign ?in|withdraw)\b/.test(x);
/** "If yes, please answer the questions below": the details go in the fields that follow, never in this one. */
const GO_ON = /^(?:if (?:yes|so|no|not|applicable|you (?:answered|answer|selected|select|checked) (?:yes|no))\b.*\b(?:answer|complete|continue|proceed|skip|fill|provide an answer)\b.*\b(?:questions?|sections?|fields?|below|following|next|to follow)\b.*)$/;
/** "By answering yes you will be required to provide details / be routed to the internal site." */
const BY_YES = /^by (?:answering|selecting|choosing) yes\b.*\b(?:routed|directed|redirected|internal|required to provide|asked to provide|asked for)\b/;
/** "For a complete listing of subsidiaries, please click here." */
const LISTING = /^for (?:a|the) (?:complete |full )?(?:list|listing) of\b.*\b(?:click|see|visit|refer|go to)\b/;
/** An instruction for another field: "Leave the partner id field blank if you don't remember." */
const OTHER_FIELD = /^leave (?:the|this) .*\b(?:field|box)\b.*\bblank\b/;
/** Narrows which capacities count: a "No" stands; a "Yes" would be the person's. */
const SCOPE_NOT = /^this (?:does not apply|doesn t apply|excludes|does not include)\b/;
const AFTER_OLD = /^((current|internal) (employees?|associates?|team members?)\b.*\b(apply|use|visit|go|log ?in|sign ?in)\b.*|if you (are a current|currently work|currently are|now work)\b.*\b(apply|use|visit|go|log ?in|sign ?in)\b.*|by (answering|selecting) yes\b.*\b(routed|directed|redirected|internal)\b.*|please apply internally\b.*)$/;
const PLAIN_AFTER = /^(?:(?:select|choose) (?:one|yes or no)|required|select)$/;
const NAME_JOIN = new Set(["and", "of", "the", "inc", "llc", "ltd", "corp", "co", "plc", "lp"]);
/** Words that are never a company's name, however they are written (a capital alone proves nothing). */
const NEVER_NAME = new Set(["us", "usa", "yes", "no", "na", "n", "a", "i", "id", "hr", "ssn", "if", "please", "note", "select", "required", "current", "this", "the", "leave", "for", "by", "inc", "llc", "ltd", "corp", "co", "plc", "lp"]);
/** What is never a question of having worked somewhere, wherever it stands in the label. */
const NEVER = /\b(terminat\w*|fired|discharg\w*|dismiss\w*|resign\w*|convict\w*|disciplin\w*|rehire\w*|laid off|suspend\w*|debar\w*|sanction\w*|non ?compete|conflict)\b/;

/** The question's key, the employer and the ways of saying "here" read as "this employer". */
function keyOf(text, company) {
  return questionKey(text, company)
    .replace(/\b(with|for|by|at|to|of) us\b/g, "$1 this employer")
    .replace(/\b(our|this|the) (bank|organization|organisation|group|firm|company|employer|business)\b/g, "this employer")
    .replace(/\bthis employer s\b/g, "this employer")
    .replace(/\b(worked|work|employed|interned) here\b/g, "$1 at this employer")
    .replace(/\bthe this employer\b/g, "this employer")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whether a name in a question is the posting's employer in another writing; answerpath.mjs hands in its own sameFirm (the families' data). */
let SAME = (a, b) => { const x = questionKey(a).split(" "), y = questionKey(b).split(" "); const [s2, l] = x.length <= y.length ? [x, y] : [y, x]; return s2.join(" ").length >= 3 && s2.every((w, i) => l[i] === w); };
export function useSameFirm(fn) { if (typeof fn === "function") SAME = fn; }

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

/** The words written with a capital inside a sentence, as the key spells them: what may be a company's name. Empty where the label is In Title Case (its capitals say nothing). */
function capitalWords(text) {
  const tokens = String(text ?? "").split(/\s+/).filter(Boolean);
  const caps = tokens.filter((w) => /^[("'“]*[A-Z]/.test(w));
  if (tokens.length >= 4 && caps.length / tokens.length > 0.6) return new Set();
  const out = new Set();
  for (const w of caps) for (const x of questionKey(w).split(" ")) if (x && !VOCAB.has(x) && !NEVER_NAME.has(x) && !/^\d+$/.test(x)) out.add(x);
  return out;
}

/** The runs of name words among `words`; null where a word is neither `allowed` nor a name, or a name is implausible. */
function namesAmong(words, caps, allowed) {
  const names = [];
  let run = [];
  const close = () => { if (run.length) names.push(run.join(" ")); run = []; };
  for (const w of words) {
    if (caps.has(w)) run.push(w);
    // Inside a name: "and", "of", "the", a company's suffix, a short number ("Studio 33").
    else if (run.length && (NAME_JOIN.has(w) || /^\d{1,4}$/.test(w))) run.push(w);
    else if (allowed(w)) close();
    else return null;
  }
  close();
  const clean = names.map((n) => n.replace(/(?: (?:and|of|the|inc|llc|ltd|corp|co|plc|lp))+$/, "").trim()).filter(Boolean);
  return clean;
}

/** The names a text gives, one by one: the runs of capital words between its commas and its other words. */
function fineNames(text, company, caps) {
  const out = [];
  // "Gearhouse Tools/Hardware": two names with one head ("Gearhouse Tools", "Gearhouse Hardware").
  text = String(text ?? "").replace(/((?:[A-Z][\w&'’.-]*\s+)+)([A-Z][\w-]*)\/([A-Z][\w-]*)/g, "$1$2, $1$3");
  for (const chunk of String(text ?? "").split(/[,;/]|\s+(?:or|and)\s+/)) {
    let run = [];
    const close = () => { const n = run.join(" ").replace(/(?: (?:and|of|the|inc|llc|ltd|corp|co|plc|lp))+$/, "").trim(); if (n) out.push(n); run = []; };
    for (const w of keyOf(chunk, company).replace(/\bthis employer\b/g, " | ").split(" ").filter(Boolean)) {
      if (caps.has(w)) run.push(w);
      else if (run.length && (NAME_JOIN.has(w) || /^\d{1,4}$/.test(w))) run.push(w);
      else close();
    }
    close();
  }
  return [...new Set(out)];
}

function readFamily(question, company = "") {
  const no = (gate, words = []) => ({ ok: false, gate, words });
  if (!String(company ?? "").trim()) return no("no employer on the posting");
  // The question once (labelagain.mjs), initials and company suffixes without their stops ("T.J.", "Inc.") so a stop ends a sentence only.
  let raw = onceAsked(String(question ?? "").replace(/\s+/g, " ").trim())
    .replace(/\b((?:[A-Za-z]\.){2,})/g, (m) => m.replace(/\./g, ""))
    .replace(/\b(inc|llc|ltd|corp|co)\./gi, "$1");
  // "Please select yes if you have been employed by X" asks "Have you been employed by X?"
  {
    const asked = raw.replace(/^please (?:select|answer|check|choose|indicate|mark) ["'“]?yes["'”]? if you (have|are|were)\b/i, (_, v) => `${v[0].toUpperCase()}${v.slice(1)} you`);
    raw = asked !== raw && !asked.includes("?") ? asked.replace(/\.\s*$/, "?") : asked.replace(/^([^.?]*)\.\s*$/, "$1?");
  }
  const at = raw.indexOf("?");
  const first = at >= 0 ? raw.slice(0, at + 1) : raw;
  const after = at >= 0 ? raw.slice(at + 1).trim() : "";
  if (NEVER.test(questionKey(raw, company))) return no("what the complete-history statement does not cover", questionKey(raw, company).match(NEVER)?.slice(0, 1) ?? []);
  const caps = capitalWords(raw.replace(/^\s*\S+/, ""));
  const extra = [];
  let narrowed = false;
  // Anything after the question: only instructions and what "employed" includes, sentence by sentence.
  if (after) {
    let listing = false;
    const instruction = (x) => PLAIN_AFTER.test(x) || AFTER_OLD.test(x) || GO_ON.test(x) || BY_YES.test(x) || LISTING.test(x) || OTHER_FIELD.test(x) || CURRENT_NOTE(x);
    const asks = (x) => DETAILS.test(x.replace(/\bclick here\b/g, " ")) && !LISTING.test(x);
    // A whole sentence first (its brackets with it); where it is no instruction, its bracketed parts one by one.
    for (const sentence of after.split(/(?<=[.!?])\s+|\*\*/)) {
      const whole = keyOf(sentence, company).replace(/^note /, "").trim();
      if (!whole) continue;
      // Another question after the question (it ends in its own mark, or opens as one) is never an instruction.
      if (asks(whole) || /\?\s*\)?\s*$/.test(sentence) || /^(do|does|did|are|is|were|was|have|has|had|will|would|can|could|what|when|where|which|who|why|how) (you|your|we|there|many|long|much)\b/.test(whole)) return no("more is asked after the question");
      if (SCOPE_NOT.test(whole)) { narrowed = true; continue; }
      if (instruction(whole)) continue;
      for (const [i, seg] of sentence.split(/[()]/).entries()) {
        const x = keyOf(seg, company).replace(/^note /, "").trim();
        if (!x || instruction(x)) continue;
        if (SCOPE_NOT.test(x)) { narrowed = true; continue; }
        // What "employed" includes: capacities, or the employer's own names, said in brackets or after "this includes".
        const says = /\b(includes?|including|eg|ie)\b/.test(x);
        if (says) listing = true;
        const names = namesAmong(x.replace(/\bthis employer\b/g, " ").split(" ").filter(Boolean), caps, (w) => VOCAB.has(w) || SCOPE_WORDS.has(w));
        if (!names || (names.length && !(says || i % 2 === 1 || listing))) return no("more is asked after the question");
        if (UNCOVERED.test(x)) return no("what the complete-history statement does not cover", x.match(UNCOVERED)?.slice(0, 1) ?? []);
        extra.push(...fineNames(seg, company, caps));
        if (extra.length > 16 || extra.some((n) => n.split(" ").length > 6)) return no("more is asked after the question");
      }
    }
  }
  let k = keyOf(first, company);
  // Cut short ("... or any of"): only the start, never read as whole.
  if (/\b(or|and|of|any|its|their|our|the|by|for|at|with|including|as|a|an|to|either|in|such)$/.test(k) || /…|\[…\]|\.\.\.$/.test(first)) return no("cut short");
  if (!/^(have|has|had|are|were|was|is|do|did) you\b/.test(k)) return no("not asked of the person as a yes or no");
  // asr/rec2 (agency.mjs): the employer's own agency is one of its companies (the group); work there THROUGH a staffing
  // agency is a clause of its own, read and set aside here (the answer then needs a work history with no placement on it).
  let group = false;
  { const next = k.replace(OWN_ONE, "this employer"); if (next !== k) { group = true; k = next; } }
  const clause = agencyClause(k);
  if (clause) k = clause.rest;
  if (UNCOVERED.test(k)) return no("what the complete-history statement does not cover", k.match(UNCOVERED)?.slice(0, 1) ?? []);
  for (const re of GROUP) {
    const next = k.replace(re, " ").replace(/\s+/g, " ").trim();
    if (next !== k) { group = true; k = next; }
  }
  // The employer, once or twice ("previously employed by X ... an X employee"), other names the question gives it
  // (written with a capital, after the employer or a "for / by / at / with / of"), and nothing else but how and when.
  const rest = k.replace(/\bthis employer\b/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const named = namesAmong(rest, caps, (w) => VOCAB.has(w));
  if (!named) return no("a word outside how, when and in which capacity", [...new Set(rest.filter((w) => !VOCAB.has(w) && !caps.has(w)))]);
  // Named only by a name the posting does not carry: read where it is the employer's own under another writing
  // (SAME: the same words, one the other's start, one family); another organisation's name is never read.
  if (!/\bthis employer\b/.test(k) && !(named.length && fineNames(first, company, caps).some((n) => SAME(n, company)))) return no(named.length ? "named by a name the posting does not carry" : "the employer is not named");
  // A name stands where an employer does: after "for / by / at / with / of / to", or in a list after the employer or another name.
  for (const n of named) {
    const w0 = n.split(" ")[0];
    const before = k.split(" ").slice(0, k.split(" ").indexOf(w0));
    const prev = before.at(-1) ?? "";
    const seen = before.includes("employer") || before.some((w) => caps.has(w));
    // "a former X employee", "a previous X associate": the employer between the two.
    const after1 = k.split(" ")[k.split(" ").indexOf(w0) + n.split(" ").length] ?? "";
    if (/^(former|previous|past|prior|current)$/.test(prev) && /^(employee|associate|worker|contractor|intern|consultant|team|staff)$/.test(after1)) continue;
    if (!(/^(for|by|at|with|of|to|within)$/.test(prev) || (seen && /^(or|and|including|eg|ie|the|employer)$/.test(prev)) || (prev === "the" && /^(for|by|at|with|of|to|within)$/.test(before.at(-2) ?? "")))) return no("a word outside how, when and in which capacity", [w0]);
  }
  if (named.length) extra.unshift(...fineNames(first, company, caps));
  if (extra.length > 16 || extra.some((n) => n.split(" ").length > 6)) return no("a word outside how, when and in which capacity");
  // A lone capital word that reads as something done ("or Signed ...", "or Interviewing"): never taken for a company's name.
  { const verb = extra.find((n) => /^[a-z]+(ed|ing)$/.test(n)); if (verb) return no("a word outside how, when and in which capacity", [verb]); }
  if (!WORKING.test(k)) return no("no word of working there");
  // Only now ("are you currently employed by X"): the strict reader's; a work history's end dates say it.
  const ever = /\b(ever|previously|previous|former|before|past|prior|been)\b/.test(k) || /^(have|had|were|was|did) you\b/.test(k);
  if (!ever) return no("asks only about now");
  // Only some capacities ("not as a contractor", "excluding interns"): a Yes is then the person's; a No is not affected.
  // asr/rec3: one capacity named ("as a seasonal employee"): a Yes is the person's too (answerpath.mjs CAPACITY_QUALIFIER).
  const emp = k.indexOf("this employer");
  const capacityOnly = emp >= 0 && (CAPACITY_QUALIFIER.exec(k.slice(emp + "this employer".length).trim())?.index === 0 || (CAPACITY_QUALIFIER.test(k.slice(0, emp)) && !BROAD.test(k.slice(0, emp).replace(CAPACITY_QUALIFIER, " "))));
  const variant = narrowed || /\b(not|excluding|except)\b/.test(k) || capacityOnly ? "capacity" : "any";
  // The employer's own name in another writing ("Acme" for Acme Parts) is the employer, not another name to look for.
  const others = [...new Set(extra)].filter((n) => !SAME(n, company));
  return { ok: true, read: { names: [String(company).trim(), ...others], group: group || others.length > 0, variant, key: k, ...(after ? { followUp: true } : {}), ...(clause ? { agency: true } : {}) } };
}
