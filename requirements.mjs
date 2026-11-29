/**
 * A posting's own minimum qualifications, read into requirements that can be
 * checked against a person's record, and the question a form puts about
 * them: "Do you meet the basic qualifications for this role?".
 *
 * That question was answered "Yes" for everybody (docs/DEFAULTS.md). It is
 * now answered from the posting's own words and the person's record, and
 * from nothing else:
 *
 *   Yes   only where the posting states its minimum requirements under a
 *         heading of its own, every line of them is read into a requirement
 *         of a kind this file knows, and the record meets every one;
 *   No    only where one requirement is verifiably unmet on the record;
 *   else  the person: asked once for the one missing fact (years of a kind
 *         of work, a licence held now, a degree: reused for every later
 *         posting), or, where the posting's requirements cannot all be
 *         read, asked about this posting itself. Never a default.
 *
 * The kinds read: a number of years of experience (in all, or of one kind
 * of work), a level of education (and its field), a licence or a
 * certification, an age, the right to work (and sponsorship, citizenship),
 * a background check. Every other line ("excellent communication skills",
 * "able to lift 50 pounds", "3 years of related experience") is not one of
 * them: it is kept as unread, and a posting with one is the person's to
 * answer for. A line the posting itself marks as preferred is no minimum.
 *
 * Pure: no model, no network, nothing printed. The record's side of each
 * requirement is knowledge.mjs's (weighQualifications there); this file
 * only reads the posting and adds the answers up.
 */
import { questionKey } from "./normalize.mjs";
import { ageThreshold } from "./eligibility.mjs";
import { WORK_AUTH, SPONSOR } from "./screening.mjs";

const tidy = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------------------
// The question
// ---------------------------------------------------------------------------
const QUAL = "(?:qualifications?|requirements?|criteria)";
const LEVEL = "(?:basic|minimum|minimal|required|essential|mandatory|stated|listed)";
const ASKS_QUAL = new RegExp(
  [
    `\\b(?:meet|meets|met|satisfy|satisfies|fulfil+|fulfil+s|possess|have)\\b[^.?]{0,40}\\b${LEVEL} (?:job |position |role |education(?:al)? and experience |experience and education(?:al)? )?${QUAL}\\b`,
    `\\b(?:meet|meets|met|satisfy|satisfies|fulfil+)\\b (?:all (?:of )?|each of |every one of )?(?:the |these |our )?${QUAL} (?:for|of|listed|outlined|stated|described|specified|set out|as|in)\\b`,
    `\\b${LEVEL} ${QUAL}\\b[^.?]{0,30}\\b(?:met|satisfied)\\b`,
  ].join("|"),
  "i",
);
// Not a yes or a no: an essay about them ("Describe how you meet the minimum qualifications").
const ESSAY = /^\s*(please\s+)?(describe|explain|tell us|list|outline|summari[sz]e|how|what|which|why|in what way)\b/i;
// Another question that happens to use the words: the body, a schedule, travel.
const NOT_QUAL = /\b(physical|lifting|essential functions|schedule|shift|travel|dress code|attendance|vaccin\w*|technical requirements of (the|our) (site|system|portal)|system requirements)\b/i;

/**
 * Whether a form's question asks if the person meets the posting's stated
 * minimum qualifications, as a yes or a no.
 */
export function asksQualifications(question) {
  const q = tidy(question);
  if (!q || q.length > 400) return false;
  if (ESSAY.test(q) || NOT_QUAL.test(q)) return false;
  return ASKS_QUAL.test(q.replace(/[’']/g, ""));
}

// ---------------------------------------------------------------------------
// The posting's own section
// ---------------------------------------------------------------------------
const BULLET = /^\s*(?:[•●▪◦·*–—-]|\d{1,2}[.)])\s+/;
const HEAD_MIN = /^(?:(?:minimum|basic|required|essential|mandatory|must[- ]have) (?:job |position )?(?:qualifications?|requirements?|skills?(?: and experience)?|experience(?: and education)?|education(?: and experience)?)|(?:qualifications?|requirements?)(?: \((?:required|minimum|basic)\))?|(?:job |position )(?:qualifications?|requirements?)|education(?:al)? (?:and|&|\/) ?experience(?: requirements?)?|experience (?:and|&|\/) ?education(?: requirements?)?|what you(?:'|’)?ll need|what you need|must[- ]haves?|you must have|required)$/i;
// A heading that says in so many words that what follows is the least asked for.
const HEAD_STRONG = /\b(minimum|basic|required|essential|mandatory|must[- ]haves?|must have)\b/i;
const HEAD_PREF = /^(?:preferred|desired|bonus|additional|nice[- ]to[- ]haves?|plus(?:es)?|ideal(?:ly)?|even better|extra credit|good to have|great to have|also nice|added bonus|what (?:would|will) (?:be nice|set you apart|make you stand out)|you might also|we(?:'|’)?d love|it(?:'|’)?s a plus|not required but)\b|\b(?:preferred|desired|a plus|nice to have|stand out|set you apart)\b[^a-z]*$/i;
const HEAD_OTHER = /^(?:(?:key |core |primary |main |essential )?(?:responsibilities|duties|accountabilities|functions)|what you(?:'|’)?ll do|what you will do|the role|your (?:role|impact|day)|in this role|about (?:us|you|the (?:role|job|position|team|company))|benefits|perks|compensation|pay|salary|what we offer|why (?:join|work)|our (?:mission|values|story)|equal (?:employment )?opportunity|eeo|how to apply|additional information|physical (?:demands|requirements)|working conditions|work environment|schedule|hours|location|summary|overview|job description|description|knowledge,? skills,? (?:and|&) abilities|skills|competencies|other)\b/i;
// A line a posting marks as wanted, not required: no minimum.
const PREFERRED_LINE = /\b(preferred|a plus|is a plus|nice to have|desired|desirable|bonus|ideally|helpful but not required|not required|optional)\b/i;

const headOf = (line) => tidy(String(line ?? "").replace(/<[^>]+>/g, " ").replace(/^[\s#*•·\-–—_]+|[\s*:：_]+$/g, ""));
const isHeading = (raw) => {
  const line = headOf(raw);
  return line.length > 0 && line.length <= 70 && !/[.!?]$/.test(line) && !BULLET.test(String(raw)) && line.split(" ").length <= 9;
};

/**
 * The lines a posting writes under its minimum (basic, required)
 * qualifications heading: { found, lines, uncertain, strong }. A heading on a line
 * of its own, or leading its line ("Minimum Qualifications: ..."). The
 * section ends at the next heading this file knows (preferred, duties,
 * benefits...) or a line that closes with a colon. Where it cannot tell
 * whether the section went on (a line of another shape after a list of
 * bullets, a heading it does not know), it stops reading and says so
 * (`uncertain`): what was read may still show a requirement unmet, and
 * can never show every one met. `strong` says the heading itself calls
 * them the least asked for ("Minimum", "Basic", "Required"...): under a
 * plain "Qualifications" or "Requirements" a line may be a wish, so such a
 * section can show every one met and never one verifiably unmet. A posting
 * with no such heading is not read: nothing tells a requirement from a
 * duty there.
 */
export function minimumSection(description) {
  const text = String(description ?? "").replace(/\r/g, "").replace(/<(br|\/p|\/li|\/div|\/h\d|\/ul|\/ol)\s*\/?>/gi, "\n").replace(/<li[^>]*>/gi, "\n• ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  const out = [];
  let on = false, found = false, uncertain = false, bulleted = false, strong = false;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    const bullet = BULLET.test(raw);
    const head = headOf(raw);
    // "Minimum Qualifications: High school diploma; 2 years of ..." on one line.
    const lead = !bullet ? raw.match(/^\s*[#*_\s]*([A-Za-z][A-Za-z ,'’&/()-]{1,60}?)\s*[*_]*\s*[:：]\s*[*_]*\s*(\S.+)$/) : null;
    if (lead && HEAD_MIN.test(tidy(lead[1])) && !HEAD_PREF.test(tidy(lead[1]))) {
      // The requirements are on the heading's own line: a plain line after it is another block.
      on = true; found = true; bulleted = true;
      strong = strong || HEAD_STRONG.test(lead[1]);
      out.push(lead[2]);
      continue;
    }
    if (!bullet && isHeading(raw) && HEAD_MIN.test(head) && !HEAD_PREF.test(head)) { on = true; found = true; bulleted = false; strong = strong || HEAD_STRONG.test(head); continue; }
    if (!on) continue;
    if (bullet) { bulleted = true; out.push(raw); continue; }
    // A line of another shape inside the section: the next block, or more of this one.
    const known = (isHeading(raw) && (HEAD_PREF.test(head) || HEAD_OTHER.test(head))) || (lead && (HEAD_PREF.test(tidy(lead[1])) || HEAD_OTHER.test(tidy(lead[1]))));
    const labelled = /[:：]\s*$/.test(raw.trim()) && head.length <= 70;
    if (known || labelled) { on = false; continue; }
    const shouting = isHeading(raw) && head.split(" ").length >= 2 && (head === head.toUpperCase() || head.split(" ").every((w) => /^[A-Z0-9(&/]/.test(w) || /^(a|an|and|at|for|in|of|or|the|to|with)$/.test(w)));
    if (bulleted || (shouting && !readRequirement(head)?.requirements)) { on = false; uncertain = true; continue; }
    out.push(raw);
  }
  // Each line, and each sentence or clause of a line that holds several.
  const lines = [];
  for (const raw of out) {
    const line = tidy(raw.replace(BULLET, ""));
    if (!line) continue;
    for (const part of line.split(/;\s+|(?<=[a-z0-9)])\.\s+(?=[A-Z])/)) {
      const t = tidy(part.replace(/[.;]+$/, ""));
      if (t.length >= 3) lines.push(t);
    }
  }
  return { found, lines: lines.slice(0, 40), uncertain: found && (uncertain || lines.length > 40), strong: found && strong };
}

// ---------------------------------------------------------------------------
// One line, as a requirement
// ---------------------------------------------------------------------------
const LEAD_IN = /^(?:(?:candidates?|applicants?|you|we require|requires?|required|requirement|must|should|needs? to|need to|have|has|having|possess(?:es|ion of)?|hold|holds|be|a|an|the|with|current(?:ly)?|valid|active|proof of|possession of|minimum(?: of)?|min|at least|completion of|completed|graduation from|graduate of|earned)\s+)+/;
const NUM = "(\\d{1,2})";
const DEGREE_WORDS = "(?:bachelors?|bachelor s|undergraduate degree|4 year (?:college )?degree|masters?|master s|graduate degree|mba|associates?|associate s|2 year (?:college )?degree|doctorate|doctoral(?: degree)?|phd|ph d|high school diploma|high school|hs diploma|ged|secondary school(?: diploma)?)";
const levelOf = (t) =>
  /\b(doctorate|doctoral|phd|ph d)\b/.test(t) ? "doctorate"
  : /\b(masters?|master s|graduate degree|mba)\b/.test(t) && !/\bmaster (electrician|plumber|technician|carpenter|mechanic|barber|stylist)\b/.test(t) ? "master"
  : /\b(bachelors?|bachelor s|undergraduate degree|4 year (college )?degree)\b/.test(t) ? "bachelor"
  : /\b(associates?|associate s|2 year (college )?degree)\b/.test(t) && /\b(degree|associates|associate s|2 year)\b/.test(t) ? "associate"
  : /\b(high school|hs diploma|ged|secondary school)\b/.test(t) ? "highschool"
  : null;
// Words that make a number of years, or a field, a judgment about this job.
const JUDGMENT = /\b(relevant|related|similar|comparable|equivalent|applicable|this|that|such|same|these|those|our|the above|following|described|listed|mentioned|required|preferred|desired|specific|progressive|increasing|responsible|demonstrated|proven|appropriate|closely|directly)\b/;

const strip = (k) => k.replace(LEAD_IN, "").replace(/\s+/g, " ").trim();

/** One clause as a requirement, or null where it is none of the kinds read. On a questionKey of the clause. */
function clause(k0, raw) {
  const k = strip(k0);
  if (!k) return null;
  let m;
  // An age: "must be at least 18 years of age", "21 or older", "18+".
  const age = ageThreshold(k0);
  if (age && !age.under && /^(?:\D{0,24})?(1[4-9]|2[0-5])\b/.test(k) && k.replace(/\b(are|you|at|least|over|older|than|the|age|of|years|year|old|or|and|above|up|aged|minimum|is|your|must|be|legally|1[4-9]|2[0-5])\b|\+/g, "").trim() === "") {
    return { kind: "age", n: age.n };
  }
  // Years of experience: "2+ years of warehouse experience", "3 years experience in retail", "1-2 years of experience".
  const Y = new RegExp(`^(?:(?:more than|over) )?${NUM}(?: (?:to )?\\d{1,2})?( ?\\+| or more| plus)? (years?|months?)(?: of)? (.*?) ?experience(?: (?:in|with|using|as an?|as|working (?:in|with|as)|doing|of) (.+))?$`);
  if ((m = k.match(Y))) {
    const months = /^month/.test(m[3]);
    const n = months ? Number(m[1]) / 12 : Number(m[1]);
    const more = /^(more than|over) /.test(k);
    return { kind: "years", n, op: more ? "morethan" : "atleast", before: m[4] ?? "", after: m[5] ?? "", unit: months ? "months" : "years", shown: Number(m[1]) };
  }
  // "... experience" with the years after it: "experience in retail of at least 2 years" is not read.
  // Schooling: "high school diploma or GED", "bachelor's degree in accounting", "associate's degree or higher".
  const lvl = levelOf(k);
  if (lvl && new RegExp(`^${DEGREE_WORDS}\\b`).test(k)) {
    let rest = k.replace(new RegExp(`^${DEGREE_WORDS}(?: degree| diploma)?`), "").trim();
    // "or GED", "or equivalent", "/ GED", "or higher" belong to the level.
    let orHigher = false, orExperience = false, alt = false;
    for (let i = 0; i < 4; i++) {
      const before = rest;
      rest = rest.replace(/^(?:or |\/ ?)?(?:ged|g e d|hs diploma|high school diploma|high school equivalency|hse|equivalency|equivalent|its equivalent|the equivalent)(?: certificate| diploma| degree)?\b/, () => { alt = true; return ""; }).trim();
      rest = rest.replace(/^or (?:higher|above|greater|more|advanced degree)\b/, () => { orHigher = true; return ""; }).trim();
      rest = rest.replace(/^(?:from an? )?(?:accredited|recognized|regionally accredited)? ?(?:college|university|institution|school|program)\b/, "").trim();
      rest = rest.replace(/^(?:is |are )?required\b/, "").trim();
      rest = rest.replace(/^degree\b/, "").trim();
      if (rest === before) break;
    }
    // "... and 2 years of experience" is a second requirement, not this one's.
    if (/^(and|with|plus|as well as)\b/.test(rest)) return null;
    if (/\b(experience|years?|combination|in lieu)\b/.test(rest)) orExperience = true;
    let field = null;
    const f = rest.match(/^in (?:the field of )?([a-z][a-z &/,+-]{2,70})$/);
    if (f && !orExperience) {
      const named = f[1].replace(/\b(?:or|and) (?:a |an )?(?:related|similar|relevant|equivalent|comparable|closely related|other)\b.*$/, "").replace(/,? ?$/, "").trim();
      const loose = named !== f[1].trim() || JUDGMENT.test(named) || /\b(field|area|discipline|or|and)\b/.test(named) || named.includes(",");
      if (!named) return { kind: "degree", level: lvl, orHigher: true, orExperience, field: null, judgment: true };
      return { kind: "degree", level: lvl, orHigher: true, orExperience, field: named, judgment: loose };
    }
    if (rest && !orExperience) return null;
    // A level alone is a minimum: a higher one meets it (never the other way round).
    return { kind: "degree", level: lvl, orHigher: true, orExperience, field: null, judgment: false, alt: alt || orHigher };
  }
  // The right to work, sponsorship, citizenship, a background check.
  if (WORK_AUTH.test(k) && !/\b(and|or)\b/.test(k.replace(/\b(legally|lawfully)\b/g, "")) && !SPONSOR.test(k)) return { kind: "condition", topic: "work_authorized", text: k0 };
  if (WORK_AUTH.test(k) && SPONSOR.test(k) && /\bwithout\b/.test(k)) return { kind: "condition", topic: "work_no_sponsorship", text: k0 };
  if (/^(?:us|american) citizen(?:ship)?(?: is)?(?: required)?$/.test(k)) return { kind: "condition", topic: "citizenship", text: "us citizen" };
  if (/^(?:able to |ability to |willing to |willingness to )?(?:pass|passing|complete|completing|submit to|undergo|clear|successfully pass|successfully complete)(?: an?| the)?(?: pre employment| criminal)? background (?:check|screen|screening|investigation)s?(?: and (?:an? )?(?:pre employment )?drug (?:test|screen|screening)s?)?(?: is)?(?: required)?$/.test(k)) return { kind: "condition", topic: "can_background_check", text: "background check" };
  // A licence or a certification held now.
  if (/\b(licen[cs]e[ds]?|certifi(?:ed|cation|cate)s?|credential(?:ed|s)?)\b/.test(k) && !/\b(and|or|ability|able|willing|obtain|within|eligible|eligibility|upon|prior to|before|after)\b/.test(k.replace(/\b(and|or) (current|valid|active|unexpired|in good standing)\b/g, ""))) {
    const name = k
      .replace(/\b(is|are)? ?(required|needed|mandatory|a must)\b/g, " ")
      .replace(/\b(a|an|the|your|current|currently|valid|active|unexpired|up to date|in good standing|good standing|state|us|issued|license|licensed|licenses|certification|certifications|certified|certificate|certificates|credential|credentialed|credentials|in|of|with|to|that|is|be|which|must|have|hold|possess)\b/g, " ")
      .replace(/\s+/g, " ").trim();
    if (!name || name.split(" ").length > 5 || JUDGMENT.test(name) || /\d/.test(name)) return null;
    const noun = /\bcertifi/.test(k) ? "certification" : "license";
    return { kind: "licence", name, noun, raw: tidy(raw) };
  }
  return null;
}

/**
 * One line of a posting's minimum qualifications as the requirements it
 * states: { line, requirements: [...] } where every clause of it was read;
 * { line, preferred: true } for a line the posting marks as wanted only;
 * { line, unread: true } otherwise. A requirement is
 *   { kind: "years", n, op, before, after }      a number of years of experience
 *   { kind: "degree", level, orHigher, orExperience, field, judgment }
 *   { kind: "licence", name, noun }
 *   { kind: "age", n }
 *   { kind: "condition", topic }                 work rights, sponsorship, citizenship, a background check
 *   { kind: "any", of: [...] }                   one of two ("a bachelor's degree or 4 years of experience")
 */
export function readRequirement(line) {
  const raw = tidy(line);
  if (!raw) return null;
  if (PREFERRED_LINE.test(raw)) return { line: raw, preferred: true };
  const k = questionKey(raw).replace(/\b(\d+) \1\b/g, "$1").replace(/\byrs?\b/g, "years").replace(/\bexp\b/g, "experience").replace(/\b(\d+) plus\b/g, "$1+").replace(/\s+/g, " ").trim();
  if (!k) return null;
  // The whole line as one requirement.
  const one = clause(k, raw);
  if (one) return { line: raw, requirements: [one] };
  // "A or B": one of two, where each is read.
  const alts = k.split(/ or (?=(?:a |an |at least |minimum |\d|bachelors?|masters?|associates?|high school|ged))/).map((s) => s.trim()).filter(Boolean);
  if (alts.length === 2) {
    const both = alts.map((a) => clause(a, raw));
    if (both.every(Boolean) && !both.some((r) => r.kind === "degree" && r.orExperience)) return { line: raw, requirements: [{ kind: "any", of: both }] };
  }
  // "A and B", "A with B", "A, B": every clause read, or the line is not.
  const parts = k.split(/ and (?=(?:a |an |at least |minimum |min |more than |must |\d|valid |current |active |bachelors?|masters?|associates?|high school|ged|us citizen|legally|authorized|eligible|able to pass|pass ))| with (?=(?:a |an |at least |minimum |\d|valid |current |active ))| plus (?=(?:a |an |at least |minimum |\d))/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2 && parts.length <= 4) {
    const all = parts.map((p) => clause(p, raw));
    if (all.every(Boolean)) return { line: raw, requirements: all };
  }
  return { line: raw, unread: true };
}

const SUBSTITUTE = /\b(equivalent|equivalency|in lieu|substitut\w*|combination of|may be considered|will be considered|waive[ds]?|or experience)\b/i;

/**
 * A posting's minimum qualifications, read: { found, lines, requirements,
 * unread, preferred, uncertain, substitution }. `found` is whether the posting has such a section
 * at all; `requirements` each carry the line they came from; `unread` are
 * the lines that state something this file does not check.
 */
export function readRequirements(description) {
  const sec = minimumSection(description);
  const requirements = [], unread = [], preferred = [];
  for (const line of sec.lines) {
    const r = readRequirement(line);
    if (!r) continue;
    if (r.preferred) preferred.push(r.line);
    else if (r.unread) unread.push(r.line);
    else for (const q of r.requirements) requirements.push({ ...q, line: r.line });
  }
  // A line that lets something stand in for a requirement ("equivalent
  // experience may be considered"): no requirement is then verifiably unmet.
  const substitution = unread.some((l) => SUBSTITUTE.test(l));
  return { found: sec.found, lines: sec.lines, requirements, unread, preferred, uncertain: sec.uncertain, substitution, strong: sec.strong };
}

// ---------------------------------------------------------------------------
// The question about one posting, where its requirements cannot all be read
// ---------------------------------------------------------------------------
// Words that would make the question read as another one by the panel and
// the database (a profile fact, a file, a private detail): a title holding
// one is left out, and the posting is named by its employer and reference.
const TITLE_UNSAFE = /resume|\bcv\b|cover letter|upload|attach|password|passcode|\bpin\b|social security|\bssn\b|birth|citizen|sponsor|\bvisa\b|h-?1b|work permit|authori[sz]|eligible to work|right to work|salary|compensation|\bpay\b|degree|education level|highest level|background check|drug (screen|test)|relocat|veteran|\b(1[4-9]|2[0-5])\b|\bthis employer\b|[;[\]"]/i;
const clip = (s, n) => tidy(s).slice(0, n).trim();

/**
 * The question put to the person about one posting, where its minimum
 * qualifications cannot all be read and checked: it names the employer
 * (so the answer is that employer's alone) and the role or its reference.
 */
export function postingQuestion(posting = {}) {
  const company = clip(String(posting.company ?? "").replace(/[;[\]"?]/g, " "), 60) || "this employer";
  const title = clip(String(posting.title ?? "").replace(/[?]/g, " "), 70);
  const ref = String(posting.id ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 6);
  const role = title && !TITLE_UNSAFE.test(title) ? `the ${title} role` : "this role";
  return `Do you meet the minimum qualifications for ${role} at ${company}${ref ? ` (posting ${ref})` : ""}?`;
}

// ---------------------------------------------------------------------------
// Adding the answers up
// ---------------------------------------------------------------------------
/**
 * What the record says to "do you meet the minimum qualifications?" for
 * one posting, from each requirement weighed on its own:
 *   read      readRequirements(description)
 *   weigh     (requirement) -> { answer: "Yes" | "No" | null, class, evidence, ask }
 *             (knowledge.mjs weighRequirement); `ask` is the one question
 *             whose answer would settle it, or null;
 *   own       the person's own answer about this very posting
 *             (postingQuestion), "Yes", "No" or null.
 * Returns { answer, class, evidence, rule, asks, unmet, perPosting }:
 *   the person's own answer about this posting stands first;
 *   No where one requirement is verifiably unmet (unmet names it), under
 *      a heading that calls them minimum, basic or required;
 *   Yes where the section was found, every line read and every one met;
 *   otherwise null, with `asks` the missing facts to ask for, or
 *   perPosting where only the posting's own question can settle it.
 */
export function addUp(read, weigh, own = null) {
  const base = { answer: null, class: "unknown", evidence: [], asks: [], unmet: null, perPosting: false };
  if (own === "Yes" || own === "No") {
    return { ...base, answer: own, class: "employer-specific", evidence: ["your own answer about this posting"], rule: "the person's own answer about this posting", unmet: own === "No" ? { line: null, by: "person" } : null };
  }
  if (!read?.found) return { ...base, rule: "the posting states no minimum qualifications under a heading of their own", perPosting: true };
  const weighed = read.requirements.map((r) => ({ r, w: weigh(r) }));
  // Unmet only under a heading that calls them the least asked for, and with nothing let stand in for one.
  const no = read.substitution || read.strong === false ? null : weighed.find((x) => x.w?.answer === "No");
  if (no) {
    return { ...base, answer: "No", class: no.w.class === "verified" ? "verified" : "derived", evidence: [`The posting requires: ${no.r.line}`, ...(no.w.evidence ?? [])], rule: "one stated minimum requirement is not met on the record", unmet: { line: no.r.line, by: "record" } };
  }
  if (read.unread.length || read.uncertain) return { ...base, rule: read.unread.length ? "the posting states a requirement that cannot be checked against the record" : "where the posting's minimum qualifications end cannot be told", perPosting: true };
  if (!weighed.length) return { ...base, rule: "the posting's minimum qualifications state nothing that can be checked", perPosting: true };
  if (weighed.every((x) => x.w?.answer === "Yes")) {
    const cls = weighed.some((x) => x.w.class === "derived") ? "derived" : "verified";
    return { ...base, answer: "Yes", class: cls, evidence: weighed.flatMap((x) => [`The posting requires: ${x.r.line}`, ...(x.w.evidence ?? []).slice(0, 2)]).slice(0, 12), rule: "every stated minimum requirement is met on the record" };
  }
  const open = weighed.filter((x) => x.w?.answer !== "Yes");
  const asks = [];
  for (const x of open) {
    if (!x.w?.ask) return { ...base, rule: "a stated requirement the record does not settle, and no one fact would", perPosting: true };
    if (!asks.some((a) => a.question === x.w.ask.question)) asks.push(x.w.ask);
  }
  return { ...base, asks, rule: "a stated minimum requirement the record does not settle: the person is asked for that fact" };
}
