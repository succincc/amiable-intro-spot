/**
 * resumeclaims.mjs: what a person's own resume states, for the questions the applier answers from it.
 *
 * Production, 2 Dec 2026 (round 46983934974): a Greenhouse form was answered
 *   assumed "Both direct and through ..." for "have you sold through a channel partner" (the resume's own words)
 * The rule behind it (apply.mjs evidenceOption) took the line of a list of which HALF the words occurred anywhere in
 * the resume, as parts of words; a sibling took "None of the above" where the resume used none of a list's words, and
 * another the smallest line of a list of sizes. Each is a claim about the person's experience that nobody made.
 *
 * The one rule here: an experience claim is answered only where the person's own resume states it, unambiguously.
 *   stated      the words that carry the claim stand, as whole words, in order and together, in ONE line of the resume
 *               (a line is what the person wrote as one statement); a word found inside another ("direct" in
 *               "director"), or two of its words apart in a line, is not it
 *   namedOption the one line of a form's list the resume states; two lines stated, or none: the person's. Never
 *               "None of the above" from a resume that does not mention a thing (silence is not a statement), never a
 *               yes or no list, never a line of sizes
 *   yearsOption the line of a list of ranges that the person's own total years on file fall on, for a question about
 *               their work in general only; never the smallest line as "the claim that cannot be wrong"
 *   licenceStated  a licence or certification the resume names in a line that says it is one
 *   experienceStated  "experience with X": X as a phrase in one line; "X or Y" either, "X and Y" both
 * Nothing here is "assumed": what it returns is the resume's own statement, and null is the person's to say. Pure.
 */
const words = (t) => String(t ?? "").toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9+#]+/).filter(Boolean);
const STOP = new Set(["with", "from", "that", "this", "have", "been", "work", "worked", "working", "experience", "year", "years", "other", "some", "none", "above", "following", "and", "or", "such", "like", "using", "including", "general", "basic", "related", "the", "a", "an", "of", "in", "on", "to", "for", "at", "by", "as", "my", "i", "only", "both", "either", "any", "all", "yes", "no"]);
/** One word in its plain form: a plural's ending off, so "partners" is "partner". Never an "-ing" ("accounting" is not "accounts", "marketing" is not "markets"). */
const stem = (w) => (w.length > 4 && !/(ss|us|is)$/.test(w) ? w.replace(/(?<=[a-z]{3})s$/, "") : w);

/** The resume's lines, as word lists (each a statement the person wrote). */
export function resumeLines(resume) {
  return String(resume ?? "").split(/\n+|(?<=[.;])\s+(?=[A-Z])/).map(words).filter((l) => l.length >= 2);
}

/** The words of a phrase that carry its claim. */
export const claimWords = (phrase) => words(phrase).filter((w) => w.length > 1 && !STOP.has(w));

/** The claim words of one line, in order, in their plain form. */
const lineClaims = (line) => line.filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
const holds = (have, want) => { for (let i = 0; i + want.length <= have.length; i++) if (want.every((w, j) => have[i + j] === w)) return true; return false; };

/**
 * Whether one line of the resume states `phrase`: its claim words, as whole words in their plain form, in the same
 * order and next to one another in that line (only words that carry no claim between them). Two of its words in one
 * line with other things between ("partner onboarding for the channel team" for "channel partners") state nothing.
 */
export function stated(phrase, resume) {
  const want = claimWords(phrase).map(stem);
  if (!want.length) return false;
  return resumeLines(resume).some((line) => holds(lineClaims(line), want));
}

const IS_NONE = (o) => /^\s*(none|no\b|not applicable|n\/a|i have not|i do not|i don'?t|neither)/i.test(String(o)) || /none of (the|these)|no (prior |previous |formal )?experience/i.test(String(o));

/** The one line of a list the resume states, or null: { option, why } where it does. */
export function namedOption(question, options, resume) {
  const q = String(question ?? "").toLowerCase();
  const list = (options ?? []).map(String);
  if (!/\b(which|what|where|do you (have|hold)|have you|select|in what|all that apply|any of (these|the following))\b/.test(q)) return null;
  if (list.length < 2 || list.length > 40) return null;
  if (list.every((o) => /^\s*(yes|no|y|n|true|false)\b/i.test(o))) return null;
  if (!String(resume ?? "").trim()) return null;
  const hits = list.filter((o) => !IS_NONE(o) && claimWords(o).length > 0 && stated(o, resume));
  // A line that only repeats part of a longer stated line ("Direct" beside "Direct and through partners") is not a second answer.
  const top = hits.filter((o) => !hits.some((x) => x !== o && claimWords(o).every((w) => claimWords(x).includes(w)) && claimWords(x).length > claimWords(o).length));
  return top.length === 1 ? { option: top[0], why: "the resume states it in one line" } : null;
}

/** The line of a list of ranges the person's own total years fall on, for a question about their work in general. */
export function yearsOption(question, options, profile) {
  const q = String(question ?? "").toLowerCase();
  if (!/\bhow (many|much|long)\b|\bnumber of\b|\byears? of\b/.test(q)) return null;
  if (!/\b(total|overall|professional|work(ing)?)\b[^?]{0,20}\bexperience\b|years? of experience do you have\s*\??\s*$/.test(q)) return null;
  const years = Number(profile?.years_experience ?? 0);
  if (!(years > 0)) return null;
  const spans = (options ?? []).map((o) => {
    const t = String(o).toLowerCase().replace(/,/g, "");
    const n = (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (!n.length) return /^(none|no experience)\b/.test(t.trim()) ? [0, 0] : null;
    if (/\b(under|less than|fewer than|below|up to)\b|^\s*</.test(t)) return [0, n[0]];
    if (/\+|\b(or more|more than|over|above|at least)\b|>/.test(t)) return [n[0], Infinity];
    return n.length >= 2 ? [n[0], n[1]] : [n[0], n[0]];
  });
  if (spans.length < 2 || spans.some((x) => !x)) return null;
  const i = spans.findIndex(([lo, hi]) => years >= lo && years <= hi);
  return i < 0 ? null : { option: String(options[i]), why: "the person's own total years on file" };
}

/** A licence or certification the resume names in a line that says it is one ("Licensed X", "X license", "X certified"). */
export function licenceStated(what, resume) {
  const want = claimWords(what).map(stem);
  if (!want.length) return false;
  return resumeLines(resume).some((line) => holds(lineClaims(line), want) && line.some((w) => /^(licen[cs]ed?|licen[cs]es?|certified|certification|certificate|registered|credentialed|credential)$/.test(w)));
}

/** "Experience with X": X stated; "X or Y": either; "X and Y": both. Returns the stated thing(s) or null. */
export function experienceStated(asked, resume) {
  const text = String(asked ?? "").toLowerCase();
  const alternatives = text.split(/\s*(?:,|\/|\bor\b)\s*/).map((t) => t.trim()).filter(Boolean);
  for (const alt of alternatives) {
    const all = alt.split(/\s*(?:\band\b|&)\s*/).map((t) => t.trim()).filter((t) => claimWords(t).length);
    if (all.length && all.every((t) => stated(t, resume))) return alt;
  }
  return null;
}
