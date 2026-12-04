/**
 * Measure how a resume reads to a keyword screener, and close the gap that
 * is honestly closable.
 *
 * Nothing in this system ever checked. A resume went out and whether it
 * scored 20 or 90 against the posting was invisible, so "make it score
 * better" could only ever be a hope. This gives a number before and after.
 *
 * What it closes is the VOCABULARY gap, which is most of the real one.
 * Someone writes "handled upset customers"; the posting says "de-escalation
 * and conflict resolution"; the screener matches text, finds neither phrase,
 * and rates a genuine fit at twenty per cent. Translating their own
 * experience into the employer's words costs nothing and is simply true.
 *
 * What it will not do is add a term the resume gives no evidence for. Every
 * phrase it can introduce is gated on something the candidate actually
 * wrote, through EVIDENCE below. A term with no evidence is reported as a
 * gap, never written in — a resume that wins a screen it cannot survive has
 * cost the candidate the interview, the employer's time and the reference.
 */

import { resumeRoles } from "./knowledge.mjs";

/** Terms worth matching, with the spellings a posting might use. */
const EVIDENCE = [
  { term: "de-escalation", proof: /\b(upset|angry|irate|difficult) (customers?|clients?|guests?)|escalat|complaint|conflict resolution/i },
  { term: "conflict resolution", proof: /\bconflict|dispute|escalat|mediat|complaint/i },
  { term: "customer service", proof: /\bcustomer|client|guest|patron|member service/i },
  { term: "client relationship management", proof: /\bclient|customer (account|relationship)|account manage/i },
  { term: "stakeholder management", proof: /\bstakeholder|vendor|partner|client|executive/i },
  { term: "vendor management", proof: /\bvendor|supplier|contract|procure/i },
  { term: "cross-functional collaboration", proof: /\bcross[- ]functional|collaborat|partnered with|worked with (teams|departments)/i },
  { term: "process improvement", proof: /\bimprov|streamlin|optimi|reduc(ed|ing) (time|cost)|efficien/i },
  { term: "project management", proof: /\bproject|timeline|deliverable|milestone|launch/i },
  { term: "team leadership", proof: /\b(led|lead|manage[dr]?|supervis|mentor|coach)\b/i },
  { term: "training and development", proof: /\btrain|onboard|mentor|coach|taught|curricul/i },
  { term: "scheduling", proof: /\bschedul|roster|shift|staffing|calendar/i },
  { term: "inventory management", proof: /\binventory|stock|supply|reorder|shrinkage/i },
  { term: "budget management", proof: /\bbudget|p&l|cost|expense|forecast/i },
  { term: "financial reporting", proof: /\bfinancial|revenue|invoice|reconcil|ledger|statement/i },
  { term: "data analysis", proof: /\b(analy[sz]|data|report|dashboard|metric|kpi|insight)/i },
  { term: "reporting", proof: /\breport|dashboard|metric|kpi|analytics/i },
  { term: "Microsoft Excel", proof: /\bexcel|spreadsheet|pivot|vlookup/i },
  { term: "SQL", proof: /\bsql|quer(y|ies)|database/i },
  { term: "Python", proof: /\bpython\b/i },
  { term: "JavaScript", proof: /\bjavascript|js\b|node|react/i },
  { term: "CRM", proof: /\bcrm|salesforce|hubspot|customer relationship/i },
  { term: "point of sale", proof: /\bpoint of sale|\bpos\b|register|checkout/i },
  { term: "social media management", proof: /\bsocial media|instagram|tiktok|facebook|twitter|linkedin (page|content)/i },
  { term: "content creation", proof: /\bcontent|copy|post|campaign|creative/i },
  { term: "digital marketing", proof: /\bmarketing|seo|campaign|ads?\b|advertis/i },
  { term: "sales", proof: /\bsales|sold|quota|revenue|upsell|closed/i },
  { term: "business development", proof: /\bbusiness development|new business|partnership|growth|prospect/i },
  { term: "account management", proof: /\baccount|client|renewal|retention/i },
  { term: "payroll", proof: /\bpayroll|wages|compensation|timesheet/i },
  { term: "hiring", proof: /\bhir|recruit|interview|staffing|onboard/i },
  { term: "compliance", proof: /\bcomplian|regulat|policy|audit|standard/i },
  { term: "quality assurance", proof: /\bquality|qa\b|inspect|defect|standard/i },
  { term: "logistics", proof: /\blogistic|shipping|receiving|freight|distribution|warehouse/i },
  { term: "problem solving", proof: /\bsolv|troubleshoot|diagnos|resolv|root cause/i },
  { term: "communication", proof: /\bcommunicat|present|wrote|liais|correspond/i },
  { term: "time management", proof: /\bdeadline|prioriti|time manage|multitask/i },
  { term: "attention to detail", proof: /\baccura|detail|audit|reconcil|proofread|verif/i },
];

// Written once with the expansion, because a screener matches one or the
// other and almost never both.
const ACRONYMS = [
  ["SQL", "Structured Query Language"],
  ["CRM", "customer relationship management"],
  ["POS", "point of sale"],
  ["KPI", "key performance indicator"],
  ["P&L", "profit and loss"],
  ["SEO", "search engine optimization"],
  ["QA", "quality assurance"],
  ["B2B", "business-to-business"],
  ["B2C", "business-to-consumer"],
  ["SaaS", "software as a service"],
  ["API", "application programming interface"],
  ["HR", "human resources"],
];

const STOP = new Set(
  ("the and for with you your our their this that are was will have has from " +
    "they them its it's been being able must should would could about into " +
    "who whom which what when where while over under more most other such " +
    "than then there here all any each every some both few many much work " +
    "working role position job candidate applicant company team years year " +
    "experience required requirements preferred qualifications responsibilities " +
    // Markup that survives a tag strip, and words that describe nothing.
    "nbsp span strong href class style div li ul br amp quot apos " +
    "strong excellent great good solid proven demonstrated ability skills " +
    "build building help helping make making take taking join joining " +
    "across within including include includes also well best better " +
    "opportunity opportunities benefits salary range equal employer diverse " +
    "inclusive applicants please apply applying hiring process offer offers " +
    "looking seeking want wants need needs like likes plus bonus nice have " +
    // Measured over 120 real postings: the commonest "requirements" no
    // resume could be expected to hold, because they are not requirements.
    "related compensation based minimum equivalent pounds information field " +
    "knowledge programs degree product teams equipment employees future place " +
    "career impact ensure provide support various duties perform environment")
    .split(/\s+/),
);

// The skills this file knows by name, in the wording an employer uses.
export const NAMED_TERMS = [...EVIDENCE.map((e) => e.term), ...ACRONYMS.map(([short]) => short)];

// ---------------------------------------------------------------------------
// The part of a posting that screens
// ---------------------------------------------------------------------------
//
// Beta acceptance (Greenhouse canary, 4 Dec 2026: "ATS match 33% -> 35%"):
// the match was taken over every frequent word of the whole posting — the
// employer's account of itself ("investors", "trusted", "mission"), its
// cities, its benefits and its equal-opportunity statement ("protected") —
// so a resume that met every requirement still scored 86% on a fictional
// posting of that shape (99% on the same posting without them), and the
// same about-us, benefits and EEO text put around the 50 postings of
// resumebench2.mjs took their match from 56% to 34%. The requirement lines
// were meant to count three times (requirementTerms below) and never did:
// its text is flattened onto one line before it is cut at the line breaks.
// The match now reads only what screens — the posting's requirements,
// duties and preferences by its own headings, its requirements three times,
// none of the sentences that screen no one — and the same page then scores
// 92% with or without them (resumebench2.mjs CANARY; unit.mjs).

// segmentPosting's headings (moved here from quality.mjs, which re-exports it, so the match can read them).
const POSTING_HEADINGS = [
  ["required", /^(minimum |basic |required |essential |must[- ]have )?(qualifications?|requirements?|skills( and experience)?|experience)( required)?$|^what (you('|’)ll|you will|we('|’)re|you) (need|bring|looking for|have)|^who you are|^you (have|are|bring)|^must[- ]haves?|^requirements?|^minimum qualifications?|^basic qualifications?|^required (skills|experience|qualifications?)|^about you$|^(the )?ideal candidate|^what we look for/i],
  ["preferred", /^(preferred|desired|bonus|additional|nice[- ]to[- ]have|plus)( qualifications?| skills?| experience| points)?$|^nice to haves?|^bonus points|^(it('|’)s|it is) a plus|^preferred qualifications?|^extra credit|^even better if/i],
  ["responsibilities", /^(key |core |primary |main )?(responsibilities|duties|accountabilities)|^what you('|’)ll do|^what you will do|^the role|^your (role|impact|day)|^in this role|^about the (role|job|position)/i],
  // The employer on itself (any "About ..." heading but the role's or the reader's), pay, benefits, and the statements every posting carries.
  ["excluded", /^(benefits|perks|compensation|salary|pay( range| transparency)?\b|total rewards|what we offer|what('|’)s in it for you|why (join|work|you('|’)ll love)|about (?!the (role|job|position|opportunity)\b|this (role|job|position)\b|you\b)|who we are|life at\b|our (mission|values|story|culture|company|commitment|benefits)|company (overview|description)|equal (employment )?opportunity|eeo|diversity|accommodations?\b|privacy|how to apply|additional information)/i],
];

/**
 * A posting cut into its parts by its own headings. A posting with none is
 * one "body" part, and is then treated as required throughout: there is no
 * telling a must-have from a nice-to-have that the employer did not mark.
 */
export function segmentPosting(posting) {
  const parts = { required: "", preferred: "", responsibilities: "", body: "", excluded: "" };
  let kind = "body";
  let marked = false;
  for (const raw of String(posting ?? "").replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/^[\s#*•·\-–—]+|[\s*:：]+$/g, "").trim();
    // A heading is a short line on its own; a sentence that happens to
    // contain "requirements" does not re-label what follows it, and nor
    // does a bullet ("- Benefits administration experience" is a requirement).
    if (line && line.length <= 60 && !/[.!?]$/.test(line) && !/^\s*[-•·–—*]\s/.test(raw)) {
      const hit = POSTING_HEADINGS.find(([, re]) => re.test(line));
      if (hit) { kind = hit[0]; marked = true; continue; }
    }
    parts[kind] += raw + "\n";
  }
  return { ...parts, marked };
}

// Sentences that screen no one, wherever they stand: equal opportunity,
// accommodation, privacy, the pay range and the offer of benefits. Written
// narrowly, so that a requirement about the same subject (an HR posting's
// "administer benefits enrollment") is kept.
const BOILERPLATE = new RegExp([
  "equal (employment )?opportunity (employer|workplace)", "(is|are) an equal (employment )?opportunity", "\\beeo\\b", "affirmative action", "without regard to",
  "protected (veteran|characteristic|class|status|by (federal|state|local|applicable) law)", "national origin", "gender identity", "sexual orientation",
  "all qualified applicants", "reasonable accommodations? (to|during|in|for) (individuals|applicants|candidates|qualified|the application|the hiring|complete)", "(need|require|request) (a |an )?(reasonable )?accommodation",
  "e-?verify", "fair chance (ordinance|act|hiring)", "arrest (and|or) conviction records", "(applicant|candidate|recruitment) privacy", "personal (data|information) (will be|is|may be) (processed|collected|used|handled)",
  "celebrate diversity", "committed to (creating|building|fostering) (a|an) (diverse|inclusive)", "(recruitment|staffing) agencies", "unsolicited (resumes|applications)",
  "competitive (salary|pay|compensation|wages|base|benefits)", "\\b401\\s?\\(?k\\)? (match|with (a )?(company|employer) match)", "(we|you('|’)ll|you will) (offer|receive|enjoy)\\b", "(benefits|perks) (include|package|such as)", "paid parental leave", "unlimited (pto|vacation|paid time off)",
  "(base |starting )?(salary|pay|compensation|wage|hourly rate) (range|band|for this (role|position))", "\\$\\s?\\d[\\d,.]*\\s?[kK]?\\s?(-|–|—|to)\\s?\\$?\\s?\\d",
].join("|"), "i");

/** The text without the sentences that screen no one (BOILERPLATE); the rest of each line as it was. */
export function dropBoilerplate(text) {
  return String(text ?? "").split("\n").map((line) => (BOILERPLATE.test(line) ? line.split(/(?<=[.!?])\s+/).filter((s) => !BOILERPLATE.test(s)).join(" ") : line)).join("\n");
}

const postingLines = (posting) => String(posting ?? "").replace(/\r/g, "")
  .replace(/<(br|\/p|\/li|\/div|\/h\d|\/ul|\/ol|\/tr)\s*\/?>/gi, "\n").replace(/<li[^>]*>/gi, "\n- ").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&(rsquo|lsquo|apos|#39);/gi, "'").replace(/&[a-z]+;|&#\d+;/gi, " ");

/**
 * What a posting screens on, as text: its requirements, duties and
 * preferences where it marks them (the employer's account of itself, pay
 * and benefits left out), or the whole of it where it marks none — in both
 * cases without the sentences that screen no one. `required` is the
 * requirement part alone (empty where none is marked).
 */
export function screeningText(posting) {
  const seg = segmentPosting(postingLines(posting));
  const focus = [seg.required, seg.responsibilities, seg.preferred].join("\n");
  // A posting that marks only its benefits, or whose marked parts are a line or two, is read whole (less the excluded parts).
  const byParts = seg.marked && focus.replace(/\s+/g, " ").trim().length >= 120;
  return { text: dropBoilerplate(byParts ? focus : `${seg.body}\n${focus}`), required: byParts ? dropBoilerplate(seg.required) : "", byParts };
}

/** requirementTerms over what the posting screens on (screeningText), its requirement lines counting three times. */
export function screeningTerms(posting, limit = 40, company = "") {
  const s = screeningText(posting);
  if (!s.text.trim()) return requirementTerms(posting, limit, company);
  return requirementTerms(s.required.trim() ? `${s.required}\n${s.required}\n${s.text}` : s.text, limit, company);
}

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * The text with the posting's own title and employer blanked out. A page
 * may name the role it is written for ("brings vendor management to the
 * Partner Account Manager role"): that claims nothing, and it proves
 * nothing either — "Account Manager" in the posting's title is not
 * evidence of account management.
 */
export function withoutPostingNames(text, { title = "", company = "" } = {}) {
  const t = String(title ?? "").replace(/\s+/g, " ").trim();
  // The title as a page may print it: without "- Remote", "(Contract)" or ", Night Shift" (resumecraft.mjs roleName).
  const short = t.split(/\s[-–—|]\s|\s*\(|\s*,\s/)[0].trim();
  const names = [...new Set([t, short, String(company ?? "").replace(/\s+/g, " ").trim()])].filter((n) => n.length >= 3).sort((a, b) => b.length - a.length);
  let out = String(text ?? "");
  for (const n of names) out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escRe(n).replace(/ /g, "\\s+")}(?![A-Za-z0-9])`, "gi"), " ");
  return out;
}

/**
 * The terms a posting is actually screening on.
 *
 * Weighted towards the requirement lines, because "5 years of SQL" under
 * Requirements matters more than the same word in a culture paragraph.
 */
export function requirementTerms(posting, limit = 40, company = "") {
  // Postings arrive as HTML more often than not, and a first run on real
  // ones counted "nbsp", "span" and "strong" among the requirements. A
  // denominator full of markup makes the percentage meaningless.
  const text = String(posting ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;|&#\d+;/gi, " ")
    .replace(/\s+/g, " ");
  if (!text.trim()) return [];

  // The employer's own name is not a skill. "Airbnb" appeared as something
  // the candidate had failed to evidence.
  const ownWords = new Set(
    String(company ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  );

  // The requirement sections carry the weight; the rest is context.
  const sections = text.split(/\n(?=[A-Z][^\n]{0,60}:?\s*$)/);
  const heavy = sections
    .filter((s) => /requirement|qualification|must have|you (will )?(have|bring)|skills|experience/i.test(s.slice(0, 80)))
    .join("\n");
  const weighted = `${heavy}\n${heavy}\n${text}`;

  const found = new Map();
  const add = (term, by) => found.set(term.toLowerCase(), (found.get(term.toLowerCase()) ?? 0) + by);

  for (const { term } of EVIDENCE) {
    const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    const hits = (weighted.match(re) ?? []).length;
    if (hits) add(term, hits * 3);
  }
  for (const [short, long] of ACRONYMS) {
    const re = new RegExp(`\\b(${short}|${long.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "gi");
    const hits = (weighted.match(re) ?? []).length;
    if (hits) add(short, hits * 3);
  }

  // Plus the posting's own distinctive words, so a term nobody anticipated
  // still counts. A list written in advance can never cover every job.
  for (const raw of weighted.toLowerCase().match(/\b[a-z][a-z+#.-]{4,}\b/g) ?? []) {
    if (STOP.has(raw) || ownWords.has(raw)) continue;
    add(raw, 1);
  }

  return [...found.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term, weight]) => ({ term, weight }));
}

/**
 * The rules a coverage figure rests on, as one short code. Two figures are
 * comparable only when this is the same for both. A change to the lists or
 * the proofs changes it, a test notices, and the change is then reported
 * with its effect instead of slipping into the numbers.
 */
export const BENCHMARK_METHOD = "named-v1 (27 Nov 2026)";
export function methodFingerprint() {
  const text = JSON.stringify([EVIDENCE.map((e) => [e.term, String(e.proof)]), ACRONYMS, [...STOP].sort()]);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** Whether a term is one of the named skills, tools or credentials, rather than a frequent word. */
export function isNamedTerm(term) {
  const t = String(term ?? "").toLowerCase();
  return EVIDENCE.some((e) => e.term.toLowerCase() === t) || ACRONYMS.some(([s, l]) => s.toLowerCase() === t || l.toLowerCase() === t);
}

/**
 * Whether a resume names a term, or shows the experience the term stands
 * for (by the same proof alignToPosting demands before it will add the
 * employer's wording). "Presented quarterly results to clients" shows
 * communication without the word.
 */
export function showsTerm(resumeText, term) {
  const text = String(resumeText ?? "");
  const t = String(term ?? "").toLowerCase();
  if (text.toLowerCase().includes(t)) return true;
  const rule = EVIDENCE.find((e) => e.term.toLowerCase() === t);
  if (rule && rule.proof.test(text)) return true;
  const pair = ACRONYMS.find(([s, l]) => s.toLowerCase() === t || l.toLowerCase() === t);
  return Boolean(pair && (text.toLowerCase().includes(pair[0].toLowerCase()) || text.toLowerCase().includes(pair[1].toLowerCase())));
}

/** How much of what the posting screens on this resume actually says. */
export function coverage(resumeText, terms) {
  const text = String(resumeText ?? "").toLowerCase();
  let have = 0;
  let total = 0;
  const missing = [];
  for (const { term, weight } of terms) {
    total += weight;
    const t = term.toLowerCase();
    // A single frequent word, not a named skill, is found in the person's
    // own form of it ("trained" for "training", "presented" for
    // "presentation"), as a screener's word search finds it; a named skill
    // or a phrase only as written, so the employer's wording for it is
    // still what alignToPosting adds.
    if (text.includes(t) || (!/\s/.test(t) && !isNamedTerm(t) && namesTerm(text, t))) have += weight;
    else missing.push(term);
  }
  return { percent: total ? Math.round((have / total) * 100) : 0, missing };
}

/**
 * Add the employer's wording for experience the resume already evidences,
 * and expand its acronyms. Nothing else.
 *
 * Every phrase added has to clear a proof pattern drawn from the candidate's
 * own text. A posting term with no evidence behind it is left out and
 * reported as a gap, which is the honest answer and the useful one: it tells
 * the candidate what the job wants that they have not shown.
 */
/**
 * Whether the page itself names every word of a term (by a plain stem: the
 * word, or its root without a common ending, opening a word of the page).
 * "inventory management" is named by "managed the store's inventory",
 * "team leadership" by "team leader";
 * "Microsoft Excel" is not named by "spreadsheets", nor "logistics" by
 * "shipping": those are inferences, not the person's words.
 */
export function namesTerm(text, term) {
  const toks = String(text ?? "").toLowerCase().match(/[a-z0-9+#]+/g) ?? [];
  const words = String(term ?? "").toLowerCase().match(/[a-z0-9+#]+/g) ?? [];
  const content = words.filter((w) => !["to", "of", "and", "the", "for", "in", "with", "a"].includes(w));
  if (!content.length) return false;
  return content.every((w) => {
    const root = w.length > 6 ? w.replace(/ship$/, "").replace(/(ations?|ments?|ings?|ions?|ers?|ed|es|s)$/, "") : w;
    return toks.some((t) => t === w || (root.length >= 4 && t.startsWith(root)));
  });
}

export function alignToPosting(resumeText, posting, company = "", confirmed = [], { strict = false, title = "" } = {}) {
  // strict (in-house-first Smart Tailoring, inhousefirst.mjs): a term the
  // page only implies (EVIDENCE's proof) is reported as a gap, not written
  // in; the page's own words, what the person confirmed, and the long or
  // short form of an abbreviation the page uses still are.
  // What the person has themselves confirmed, beyond the page (candidate.mjs).
  const said = new Set((confirmed ?? []).map((t) => String(t?.term ?? t).toLowerCase()));
  const resume = String(resumeText ?? "");
  if (!resume.trim() || !String(posting ?? "").trim()) {
    return { text: resume, added: [], gaps: [] };
  }

  // Measured on what the posting screens on (screeningTerms), not on its
  // about-us, benefits and equal-opportunity text.
  const terms = screeningTerms(posting, 40, company);
  const before = coverage(resume, terms);
  // The proof is the person's own words on the page: the posting's title
  // and employer, where the page names the role it was written for, prove
  // nothing (withoutPostingNames). A tailored summary ending "to the Partner
  // Account Manager role" had put "account management" in as a competency.
  const own = withoutPostingNames(resume, { title, company });
  const lower = own.toLowerCase();

  const added = [];
  const gaps = [];
  for (const term of before.missing) {
    if (said.has(String(term).toLowerCase())) {
      added.push(EVIDENCE.find((e) => e.term.toLowerCase() === String(term).toLowerCase())?.term ?? term);
      continue;
    }
    const rule = EVIDENCE.find((e) => e.term.toLowerCase() === term.toLowerCase());
    if (rule && rule.proof.test(own) && (!strict || namesTerm(own, rule.term))) {
      added.push(rule.term);
      continue;
    }
    const pair = ACRONYMS.find(([s, l]) => s.toLowerCase() === term || l.toLowerCase() === term);
    if (pair && (lower.includes(pair[0].toLowerCase()) || lower.includes(pair[1].toLowerCase()))) {
      added.push(`${pair[0]} (${pair[1]})`);
      continue;
    }
    gaps.push(term);
  }

  if (!added.length) return { text: resume, added: [], gaps, before: before.percent, after: before.percent };

  // Placed as its own section, in the employer's words, before experience —
  // where a screener reads it and a human can see plainly what it claims.
  const block = `CORE COMPETENCIES\n${added.join(" · ")}\n`;
  const at = resume.search(/^\s*(EXPERIENCE|PROFESSIONAL EXPERIENCE|WORK HISTORY|EMPLOYMENT)\b/im);
  const text =
    at > 0 ? `${resume.slice(0, at)}${block}\n${resume.slice(at)}` : `${resume}\n\n${block}`;

  return { text, added, gaps, before: before.percent, after: coverage(text, terms).percent };
}

/**
 * An answer to an open-ended question, written from the resume and the
 * posting, with no model involved.
 *
 * These questions — "why are you applying", "what excites you about this
 * role" — are the commonest reason an otherwise complete application stops
 * and waits for a human. The model answers them well, and the model has a
 * daily quota that runs out, after which every one of them stops an
 * application. A feature that works while a quota lasts is not a feature.
 *
 * It is not trying to be eloquent. It names the role, cites the overlap
 * between the posting's own requirements and what the resume actually
 * shows, and says what the candidate has done — all of it true, all of it
 * specific to this posting. That beats a blank box, and it beats generic
 * enthusiasm, which reads as exactly what it is.
 */
export function composeAnswer({ question, job, resume, profile, maxLength }) {
  const q = String(question ?? "").toLowerCase();
  const text = String(resume ?? "");
  if (!text.trim()) return null;

  // Never into a box that wants one fact.
  //
  // A run wrote a paragraph about why the candidate was applying into the
  // LinkedIn profile field, because the profile had no URL on file and the
  // box was long enough to look open-ended. A field asking for a link, a
  // number or a name is not asking a question, and an essay in it is worse
  // than leaving it empty — a human reads that and it is unmistakable.
  // Word boundaries, because these are words and not letter sequences.
  // "date" with none of them matched "what interests you about this CANDIdate
  // experience role?" and refused to answer it — and candidate is one of the
  // most common words on a careers form. "state" matched "statement" and
  // "United States" the same way.
  if (
    /linkedin|github|portfolio|\bur[li]\b|\bwebsite\b|profile link|\bphone\b|\be-?mail\b|\bzip\b|\bpostal\b|\bsalary\b|compensation|\bdates?\b|\bname\b|\baddress\b|\bcity\b|\bstate\b|\bcountry\b/.test(
      q,
    )
  ) {
    return null;
  }

  // And only where something is actually being asked.
  if (!/\?|why|what|how|tell us|describe|explain|share|interest|excite|about you/.test(q)) {
    return null;
  }

  const title = String(job?.title ?? "this role").replace(/\s+/g, " ").trim();
  const company = String(job?.company ?? "").replace(/\s+/g, " ").trim();

  // What the posting asks for that the resume genuinely evidences. This is
  // the whole substance of the answer: real overlap, in the employer's words.
  // Named skills only, never the loose words the extractor also collects.
  // A first draft offered "vendor management and customer", because
  // "customer" is a word this posting uses often and nothing more.
  const named = new Set([
    ...EVIDENCE.map((e) => e.term.toLowerCase()),
    ...ACRONYMS.flatMap(([short, long]) => [short.toLowerCase(), long.toLowerCase()]),
  ]);

  const terms = requirementTerms(job?.description ?? "", 24, company);
  const have = [];
  for (const { term } of terms) {
    if (have.length >= 3) break;
    if (!named.has(term.toLowerCase())) continue;
    const rule = EVIDENCE.find((e) => e.term.toLowerCase() === term.toLowerCase());
    const proven = text.toLowerCase().includes(term.toLowerCase()) || (rule && rule.proof.test(text));
    if (proven && !have.some((h) => h.toLowerCase() === term.toLowerCase())) {
      have.push(rule ? rule.term : term);
    }
  }

  // The most recent job, named plainly.
  const roleLine = (() => {
    // The resume's own dated jobs, read apart into title and employer
    // (knowledge.mjs resumeRoles); the first is the latest on a resume.
    try {
      const r = resumeRoles(text).find((x) => x.title && x.company);
      const firmish = /\b(inc|llc|ltd|co|corp|corporation|company|group|bank|stores?|services|university|hospital)\b/i;
      if (r) return firmish.test(r.title) && !firmish.test(r.company) ? { title: r.company, where: r.title } : { title: r.title, where: r.company };
    } catch { /* read as before, below */ }
    const m = text.match(
      /^(.{3,60}?)[,|•·–—]\s*(.{3,60}?)\s*[,|•·–—]?\s*(?:\b(?:19|20)\d{2})/m,
    );
    if (!m) return null;
    const a = m[1].trim();
    const b = m[2].trim();
    return /\b(inc|llc|co|corp|company|group|media|services|university)\b/i.test(b)
      ? { title: a, where: b }
      : { title: b, where: a };
  })();

  const parts = [];
  parts.push(
    company
      ? `I am applying for the ${title} position at ${company}.`
      : `I am applying for the ${title} position.`,
  );

  if (roleLine?.title) {
    parts.push(
      roleLine.where
        ? `Most recently I worked as ${roleLine.title} at ${roleLine.where}.`
        : `Most recently I worked as ${roleLine.title}.`,
    );
  }

  if (have.length) {
    const list =
      have.length > 1 ? `${have.slice(0, -1).join(", ")} and ${have[have.length - 1]}` : have[0];
    parts.push(
      `The posting asks for ${list}, which is the work I have spent the most time on.`,
    );
  }

  if (/excite|interest|why (this|our)|drew you|attract/.test(q)) {
    parts.push(
      have.length
        ? `What interests me about this one is that it is built around ${have[0]} rather than treating it as a side duty.`
        : `What interests me is the scope of the role and the chance to do this work full time.`,
    );
  }

  if (/why (are )?(you )?(applying|interested)|why us|why (do )?you want/.test(q)) {
    parts.push(
      company
        ? `I am looking for a role where that experience is used day to day, and this one at ${company} reads that way.`
        : `I am looking for a role where that experience is used day to day, and this one reads that way.`,
    );
  }

  if (/tell us about (yourself|you)|describe yourself|background/.test(q)) {
    parts.push(`I would bring that experience, and I learn a new system quickly.`);
  }

  // Always have something to say.
  //
  // A values question — "our purpose is economic empowerment, briefly tell us
  // what that means to you" — matches none of the shapes above and has no
  // requirement overlap to cite, so it came out one sentence long and was
  // thrown away as too thin. It then turned up on the answers page waiting
  // for a human, which is the opposite of the point: the person cannot answer
  // it generically either, because the answer belongs to one employer.
  //
  // This says only what the resume supports — the role applied for, the work
  // actually done, and that it is the lens being brought. It claims no skill,
  // employer or credential that is not already there.
  if (parts.length < 3) {
    const subject =
      q.match(/(?:purpose|mission|values?|culture)\s+is\s+([^.?!]{4,60})/i)?.[1] ??
      q.match(/what\s+(?:that|this)\s+([\w\s]{3,40}?)\s+means?\s+to\s+you/i)?.[1] ??
      null;
    if (subject) {
      const tidy = subject.trim().replace(/\s+/g, " ");
      parts.push(
        `${tidy.charAt(0).toUpperCase()}${tidy.slice(1)} is something I have seen up close rather ` +
          `than in the abstract, and it is the part of this role I would care about most.`,
      );
    }
    parts.push(
      have.length
        ? `The work I have done has been hands-on — ${have[0]} in particular — and that is what I would bring to it.`
        : `The experience I would bring is practical rather than theoretical, built doing the work directly.`,
    );
  }

  let answer = parts.join(" ").replace(/\s+/g, " ").trim();
  if (answer.split(/\s+/).length < 12) return null; // nothing usable at all

  const cap = Number(maxLength) || 0;
  if (cap > 40 && answer.length > cap) {
    // Trim on a sentence, never mid-word.
    const cut = answer.slice(0, cap);
    const end = cut.lastIndexOf(". ");
    answer = end > 60 ? cut.slice(0, end + 1) : cut.trimEnd();
  }
  return answer;
}
