// Open-ended answers and cover letters, written in-house from the person's
// verified record and the posting's own words. No model is needed: every
// answer here is composed, checked and sized without one, so a form's "why
// do you want to work here", "what makes you a strong candidate" or
// "describe your leadership experience" is answered the same way whether a
// free model has allowance left or not.
//
//   writeAnswer({ question, options, posting, knowledge, limits })
//     -> { text, sources, method, modelCalls, intent } | null
//
// How an answer is made:
//   1. the question is classified (classifyQuestion): one of the intents
//      below, or a question only the person can answer (a weakness, a
//      failure, pay, relocation...), which is never written for them;
//   2. the posting is read once (requirement lines essential, preferred and
//      duties, resumecraft.mjs; the employer's own description of itself,
//      as untrusted data: aboutOf);
//   3. the person's record is read once (resumerecord.mjs buildRecord, or
//      the resume's own dated roles where its layout could not be split):
//      titles, employers, dates and accomplishment lines exactly as written;
//   4. a rhetorical structure per intent: an opening that ties the person's
//      track to the role, one or two evidence sentences that quote verified
//      accomplishments matched to the essential requirements, and a closing
//      on contribution; phrasing is chosen from banks by a seed made of the
//      person's record and the posting, so the same input gives the same
//      answer and two postings or two people do not get the same words;
//   5. every sentence is checked (checkSentence): no figure, credential,
//      employer, title, skill or date the record lacks; no employer named
//      but the posting's own and the person's own; no feeling, personal
//      history or trait the person never stated; no placeholder. A sentence
//      that fails is dropped; an answer without its opening is not given;
//   6. sized to the field: a stated limit in the question or the box's
//      maxlength is never exceeded (whole sentences only);
//   7. the applier's own gate (answerpath.mjs writtenSound) last.
//
// Motivation is never invented. "Why this company" cites what the posting
// itself says about the employer and the role, and the fit between the
// role's requirements and the record; applying is itself the interest
// expressed. Career objectives come only from the person's stated target
// titles. Optional: where a free model has allowance (limits.model), the
// in-house draft may be polished by it (polishAnswer): de-identified, the
// posting fenced as untrusted data, and the result held to the same checks,
// else the draft stands. Pure otherwise: no network, nothing printed.

import { createHash } from "node:crypto";
import { buildRecord, recordText, analyzePosting } from "./resumerecord.mjs";
import { requirementLines, meets, shows, CONCEPTS, tidyBullet, yearsOf } from "./resumecraft.mjs";
import { supportedBy, sourceCarries } from "./tailor.mjs";
import { NAMED_TERMS, isNamedTerm } from "./ats.mjs";
import { GENERIC } from "./fitrank.mjs";
import { unsupportedClaims } from "./quality.mjs";
import { postingClaimTerms } from "./resumeverify.mjs";
import { asInformation, ordersIn, fenced, FENCE_RULE, soundAnswer } from "./untrusted.mjs";
import { resumeRoles, lineLevel } from "./knowledge.mjs";
import { writtenSound } from "./answerpath.mjs";

const hash = (x) => createHash("sha256").update(String(x)).digest("hex").slice(0, 12);
const squash = (s) => String(s ?? "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const lc = (s) => String(s ?? "").toLowerCase();
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const escRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const listed = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const wordsOf = (s) => (String(s ?? "").match(/[A-Za-z0-9'’+#./-]+/g) ?? []);
/** One full stop at a sentence's end, where an employer's name already ends in one ("Co.."). */
const tidyEnd = (s) => clean(s).replace(/([A-Za-z])\.\.(?=\s|$)/g, "$1.").replace(/([A-Za-z])\.,/g, "$1.,").replace(/\s+([,.])/g, "$1");
const aOf = (t) => `${/^[aeiou]/i.test(String(t)) && !/^(uni|use|eu|one)/i.test(String(t)) ? "an" : "a"} ${t}`;

// ---------------------------------------------------------------------------
// 1. The question
// ---------------------------------------------------------------------------

/** What only the person can say: never written for them. */
const PERSON_ONLY = /\b(weakness(es)?|areas? (for|of) (improvement|development|growth)|fail(ed|ure|ures)?|mistakes?|conflicts?|disagree\w*|critici[sz]\w*|fired|terminat\w*|let go|gap in (your )?(employment|resume)|salary|compensation|pay (expectation|requirement|range)|desired pay|relocat\w*|start date|when can you start|available to start|availability|notice period|sponsor\w*|visa|disabilit\w*|veteran|gender|pronouns?|race|ethnic\w*|criminal|convict\w*|hobb(y|ies)|outside (of )?work|fun fact|personal life|favou?rite|references?|referred|who referred|how did you hear|social media|portfolio link|linkedin|website)\b/;

const INTENT_RULES = [
  ["cover_letter", /cover[\s_-]*letter|letter of (interest|introduction|motivation|intent)|motivation(al)? letter|statement of interest/],
  ["objectives", /career (goals?|objectives?|aspirations?|plans?|path)|where do you see yourself|long[- ]term (goals?|plans?)|professional (goals?|objectives?|aspirations?)|(five|5|ten|10) years from now|goals? for (the|your) (future|career)|your objectives?/],
  ["leadership", /\bleader(ship)?\b|\blead(ing)? (a |the )?(team|people|others|staff|group|project)|\bmanag(e|ed|ing) (a team|people|others|staff|direct reports)|\bsupervis(e|ed|ing|ory)\b|direct reports/],
  ["why_company", /why (you('re| are)|are you) applying to (work )?(here|with us|for us|at our)|why you want to (work|join) (here|us|for us|with us)|why (do|would) you (want|like|wish) to (work|join|be part of|be a part of)\b(?! (in )?(this|the) (role|position|job))|why (are you interested in|did you choose|do you want to join) (working|joining)\b|why (do you want to )?work (for|at|with)\b|why (do you|would you|are you interested in|are you applying to|did you apply to)?\s*(want|like|wish|choose|chose)?\s*(to )?(work|join|be part of)?\s*(for|at|with)?\s*(us|our (company|organi[sz]ation|firm|team|bank|hospital|practice|mission|store)|this (company|organi[sz]ation|firm|employer|bank|hospital|practice)|here)\b|what (interests|attracts|draws|excites|appeals to|motivates) you (about|to) (us|our|this (company|organi[sz]ation|firm|employer))|why (do you want to )?join|what do you know about (us|our)|why (us|our company)\b|our mission|our values|mean to you/],
  // 5 Dec 2026: "Why are you leaving your most recent or current position?" was answered as "why this role".
  ["leaving", /why (are you|did you|do you want to|would you|are you looking to) (be )?(leav\w*|left|move on|moving on)|reasons? for (leaving|wanting to leave|your (departure|move))|why (are you )?(looking|seeking|searching) (for )?(a )?(new|another|different) (job|role|position|opportunit\w*|employer)|why (do you want|are you looking) (to|for a) (make a )?(change|move|new (job|role|position|opportunity))/],
  ["why_role", /why (are you|do you want|are you interested in|would you like)\b.*\b(position|role|job|opportunity)|what (interests|interested|excites|excited|attracts|attracted|draws|drew|appeals to|appealed to|motivates|motivated) you (about|to|in) (this|the) (role|position|job|opportunity)|why (this|the) (role|position|job)|why did you apply|why are you applying|interest(ed)? in (this|the) (role|position|job|opportunity)|why (are you )?interested/],
  ["strong_candidate", /(strong|good|great|ideal|best|right|qualified|successful) (candidate|fit|match|choice|hire)|why should we (hire|choose|select)|what makes you|why (are you|would you be|you are) (a |the )?(good|great|strong|right|qualified|best|ideal)|qualif(y|ies) you|stand out|set(s)? you apart|why you\b/],
  ["strengths", /\bstrengths?\b|what are you (good|best) at|key skills|top skills|greatest (asset|skill)|skills (do you|would you) bring/],
  ["contribution", /contribut\w*|add value|bring to (the|our|this)|what (would|will|can|do) you (bring|offer)|impact (would|will|can) you|offer (us|our|the)/],
  ["alignment", /\balign\w*|(background|experience|skills|qualifications) (fit|match|relates?|prepare)|how (does|do|has|have|would|will) your (background|experience|skills|qualifications|education)|prepared you|relevan(t|ce) (of|to) (your|this)|meets? the (requirements|qualifications)/],
  ["achievement", /accomplishments?|achievements?|proud|most significant (result|success)|successes|results? you (achieved|delivered)/],
  ["customer", /\b(customers?|clients?|patients?|members?|guests?|callers?)\b.*\b(service|difficult|upset|angry|experience|support|needs?|handle|complaints?)|\b(service|difficult|upset|angry)\b.*\b(customers?|clients?|patients?|members?|guests?)\b|customer service/],
  ["teamwork", /team ?work|work(ing)? (with|in|on|as part of) (a |the )?team|collaborat\w*|cross[- ]functional|co-?workers|colleagues/],
  ["problem_solving", /problem[- ]solving|solve[ds]? (a )?problems?|challenge|obstacle|difficult situation|improv(e|ed) (a )?process|process improvement/],
  ["experience", /relevant experience|describe your (relevant )?(work |professional )?(experience|background|work history)|experience (with|in) |work experience|tell us about your (experience|background|work history|qualifications)|summar(y|ize|ise) (of )?your (experience|qualifications|background)|professional background|your background/],
  ["about_you", /tell (us|me) (a little |a bit )?about (yourself|you)\b|introduce yourself|describe yourself|who you are|about you\b/],
  ["generic", /\?|\bwhy\b|\bwhat\b|\bhow\b|tell us|describe|explain|share|anything else|additional information|in your own words/],
];

/** One of the intents, with any second one asked in the same question; null for a question only the person answers or one that asks nothing. */
export function classifyQuestion(question) {
  const q = lc(question).replace(/\s+/g, " ").trim();
  if (q.length < 8) return null;
  // A box for one fact (a link, a number, a name) is not a question for prose.
  if (/^(linkedin|github|portfolio|website|url|phone|e-?mail|name|address|city|state|zip|salary|date)\b/.test(q)) return null;
  const hits = INTENT_RULES.filter(([, re]) => re.test(q)).map(([k]) => k);
  // Only the person can tell a story of their own failure, pay or plans to move; a question that asks one of those is theirs.
  if (PERSON_ONLY.test(q) && !hits.some((h) => h === "cover_letter")) return null;
  // "Tell us about a time..." with no topic the record can speak to is the person's own story.
  if (!hits.length) return null;
  const primary = hits[0];
  const also = hits.slice(1).filter((h) => h !== "generic");
  return { intent: primary, also };
}

/** The intent of an open-ended question, or null. */
export const isOpenEnded = (question) => classifyQuestion(question)?.intent ?? null;

/** Limits a question states in its own words: "in 150 words or less", "(max 500 characters)", "2-3 sentences". */
export function statedLimits(question) {
  const q = lc(question);
  const out = {};
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const w = q.match(/(\d{2,4})\s*words?\b/);
  if (w) out.words = Number(w[1]);
  const c = q.match(/(\d{2,5})\s*(?:characters?|chars?)\b/);
  if (c) out.maxChars = Number(c[1]);
  const s = q.match(/\b(\d|one|two|three|four|five|six)(?:\s*(?:-|to|or)\s*(\d|two|three|four|five|six))?\s+sentences?\b/);
  if (s) out.sentences = Number(NUM[s[2]] ?? s[2] ?? NUM[s[1]] ?? s[1]);
  if (/\bbrief(ly)?\b|\bshort\b|\bin a few words\b/.test(q) && !out.sentences) out.sentences = 3;
  return out;
}

// ---------------------------------------------------------------------------
// 2. The posting (untrusted data: read, never obeyed)
// ---------------------------------------------------------------------------

/** An employer's page as plain text: tags become line breaks or spaces, the common entities their characters. */
export const plainText = (html) => String(html ?? "")
  .replace(/<\s*(br|\/p|\/li|\/div|\/h[1-6]|\/tr)\s*\/?>/gi, "\n").replace(/<\s*li[^>]*>/gi, "\n- ").replace(/<[^>]{0,400}>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;|&rsquo;/gi, "'")
  .replace(/[ \t]+/g, " ").replace(/\n[ \t]+/g, "\n");

const roleName = (title) => {
  const t = String(title ?? "").split(/\s[-–—|]\s|\s*\(|\s*,\s/)[0].replace(/\s+/g, " ").trim();
  return /^[A-Za-z][A-Za-z &/.'-]{1,58}$/.test(t) && t.split(/\s+/).length <= 6 ? t : "";
};
const plainCompany = (c) => {
  const t = clean(c);
  return /^[A-Za-z0-9][A-Za-z0-9 &.,'’()-]{1,60}$/.test(t) && !/https?:|www\.|@/.test(t) ? t.replace(/[,]+$/, "") : "";
};

const NOT_ABOUT = /\b(hiring|is looking for|are looking for|seeks|seeking|needs an?|apply|applicants?|candidates?|click|equal opportunity|eeo|e-verify|benefits|salary|pay range|\$|compensation|accommodation|background check|drug|disabilit|veteran|gender|race|religion|privacy notice|cookie|recruit|resume|interview|position|role|job|requirements?|qualifications?|responsibilit|you will|you'll|you are|you're|your)\b|https?:|www\.|@|\d{3}[-.)\s]\d{3}/i;
const ABOUT_VERBS = "serve|serves|provide|provides|build|builds|help|helps|offer|offers|deliver|delivers|support|supports|operate|operates|make|makes|connect|connects|design|designs|develop|develops|manufacture|manufactures|power|powers|care for|cares for|protect|protects|create|creates|run|runs|bring|brings";

/**
 * What the posting says about the employer itself: its mission, what it
 * does, its values. Each as a short phrase and the sentence that carries it
 * in the employer's words, after anything addressed to a program is taken
 * out (untrusted.mjs). [{ kind, phrase }]
 */
export function aboutOf(posting) {
  const company = plainCompany(posting?.company);
  const text = asInformation(plainText(posting?.description ?? ""), 6000);
  const prose = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^[-•*·]\s/.test(l) && l.split(/\s+/).length >= 5);
  const sentences = prose.flatMap((l) => l.split(/(?<=[.!?])\s+/)).map(clean).filter((s) => s.length >= 25 && s.length <= 240);
  const out = [];
  const coName = company ? escRe(company) : "\\b(?!x)x";
  const tidyTail = (s) => clean(s).replace(/[\s,;:]+$/, "").replace(/\.$/, "");
  const third = (s) => s.replace(/\bour\b/gi, "its").replace(/\bwe\b/gi, "it").replace(/\bus\b/gi, "it");
  for (const s of sentences) {
    if (ordersIn(s)) continue;
    const plain = s.replace(new RegExp(coName, "gi"), "the company");
    if (NOT_ABOUT.test(plain.replace(/\bour (customers|clients|patients|members|communities|community|team)\b/gi, ""))) continue;
    let m = s.match(/\bour (?:mission|purpose|goal|aim) is (to [^.;!?]{6,120})/i);
    if (m) { out.push({ kind: "mission", phrase: tidyTail(third(m[1])) }); continue; }
    m = s.match(new RegExp(`\\b(?:we are|we're|${coName} is)\\s+((?:an?|the)\\s+[^.;!?]{6,110})`, "i"));
    if (m && !/\b(hiring|looking|seeking|growing team)\b/i.test(m[1])) { out.push({ kind: "identity", phrase: tidyTail(third(m[1])) }); continue; }
    m = s.match(new RegExp(`\\b(?:we|${coName})\\s+(${ABOUT_VERBS})\\s+([^.;!?]{6,110})`, "i"));
    if (m) {
      const verb = m[1].toLowerCase();
      const v3 = /s$/.test(verb.split(" ")[0]) ? verb : verb.replace(/^(\w+)/, (w) => (/(s|sh|ch|x)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`));
      out.push({ kind: "does", phrase: `${v3} ${tidyTail(third(m[2]))}` });
      continue;
    }
    m = s.match(/\bour (?:core )?values (?:are|include)\s+([^.;!?]{6,100})/i);
    if (m) { out.push({ kind: "values", phrase: tidyTail(third(m[1])) }); continue; }
    m = s.match(new RegExp(`\\b(?:we are|we're|${coName} is)\\s+((?:committed|dedicated|devoted) to [^.;!?]{6,100})`, "i"));
    if (m) out.push({ kind: "commitment", phrase: tidyTail(third(m[1])) });
  }
  // A phrase that still speaks to the reader, or carries a link, is not the employer's description of itself.
  return out.filter((a) => !/\b(you|your|i|me|my)\b|https?:|@/i.test(a.phrase) && a.phrase.split(/\s+/).length <= 22).slice(0, 3);
}

// Verbs a duty line opens with, and their -ing form for "bring that to leading ...".
const DUTY_VERBS = new Set("lead own report manage run supervise coordinate schedule answer open make handle resolve register verify greet build design write maintain administer automate review process post work code scan index protect support onboard follow track save offer help sell call prospect book set direct improve negotiate prepare monitor coach train enforce hold cover keep deploy query troubleshoot escalate complete document service grow meet assist collect check fill oversee ensure plan organize organise provide deliver develop create analyze analyse conduct serve respond update file order enter balance reconcile identify refer perform implement test operate partner communicate drive execute establish greet adjust hit reach achieve increase reduce lower raise recruit hire interview evaluate assess inspect clean stock load unload pick pack ship receive count audit research investigate advise guide educate teach present upsell close qualify route dispatch purchase buy source estimate budget forecast measure answer greet schedule cross-train represent handle input enter scan verify obtain".split(" "));
const ing = (v) => {
  const w = v.toLowerCase();
  const irregular = { run: "running", set: "setting", get: "getting", cut: "cutting", plan: "planning", put: "putting", log: "logging", map: "mapping", lie: "lying", see: "seeing", be: "being" };
  if (irregular[w]) return irregular[w];
  if (/ie$/.test(w)) return `${w.slice(0, -2)}ying`;
  if (/ee$/.test(w)) return `${w}ing`;
  if (/[^aeiou]e$/.test(w)) return `${w.slice(0, -1)}ing`;
  return `${w}ing`;
};
/** A duty line as a phrase that follows "to": "Lead daily operations of a team" -> "leading daily operations of a team". */
export function dutyPhrase(line) {
  const t = clean(line).replace(/^[-•*·]\s*/, "").replace(/[.;:,]+$/, "");
  const [first, ...rest] = t.split(/\s+/);
  if (!first || !DUTY_VERBS.has(first.toLowerCase()) || rest.length < 2 || rest.length > 12 || /\d/.test(t) || /[()]/.test(t)) return null;
  if (/^(center|centre|desk|handling|management|service|experience|skills?|knowledge|log|flow)\b/i.test(rest[0]) || /\b(experience|skills|knowledge|years?|degree|preferred|required)\b/i.test(t)) return null;
  const tail = rest.join(" ").replace(/\b(our|your)\b/gi, "the");
  // "Own scheduling, inventory control and vendor management": one verb over a list reads well; a second verb after "and" does too.
  return `${ing(first)} ${tail.replace(/\band (\w+)\b/g, (m, v) => (DUTY_VERBS.has(v.toLowerCase()) ? `and ${ing(v)}` : m))}`;
}

// ---------------------------------------------------------------------------
// 3. The person
// ---------------------------------------------------------------------------

const IRREGULAR_PAST = new Set("ran led built cut kept met wrote set sold made won grew drove took held brought taught began found gave saw spent put read became oversaw upsold cross-trained fed sent paid lent dealt".split(" "));
const isPastVerb = (w) => { const x = lc(w).replace(/[^a-z-]/g, ""); return IRREGULAR_PAST.has(x) || (/^[a-z-]{3,}ed$/.test(x) && !/^(need|seed|feed|bed|red|shed|speed|breed|united|based|advanced|detailed|experienced|skilled|dedicated|related|licensed|certified)$/.test(x)); };
const FIRM = /\b(inc|llc|ltd|co|corp|corporation|company|group|bank|stores?|services|university|hospital|practice|clinic|trust|partners|outlet|telecom|systems|apps)\b\.?/i;
const TITLE_WORDS = "manager|director|supervisor|lead|specialist|coordinator|analyst|engineer|developer|representative|rep|administrator|officer|associate|assistant|clerk|agent|banker|teller|nurse|technician|consultant|executive|president|vp|head|chief|owner|founder|intern|architect|designer|scientist|accountant|auditor|recruiter|advisor|adviser|planner|buyer|cashier|receptionist|secretary|superintendent|foreman|operator|driver|cook|server|attendant|therapist|instructor|teacher|tutor|programmer|tester|administrator";

/** "Title, Employer (Town, ST), 2019 - present" read apart: { title, employer }. */
function splitRoleLine(line) {
  const t = clean(String(line ?? "").replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d{2}\s*(?:-|–|—|to)\s*(?:(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+)?(?:19|20)\d{2}|present|current|now)\b/gi, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")).replace(/[\s,|–—-]+$/, "");
  const parts = t.split(/\s*,\s+|\s+[-–—|]\s+|\s+at\s+|\s+@\s+/).map(clean).filter(Boolean);
  if (parts.length < 2) return null;
  let [title, employer] = parts;
  if (FIRM.test(title) && !FIRM.test(employer)) [title, employer] = [employer, title];
  return { title, employer };
}

const latestYear = (d) => (/present|current|now/i.test(String(d)) ? 9999 : Math.max(0, ...(String(d).match(/(19|20)\d{2}/g) ?? []).map(Number)));
const sanePosition = (p) => Boolean(p) && !/^(present|current|now|\?|(19|20)\d{2})$/i.test(clean(p)) && clean(p).length <= 80 && /[a-z]/i.test(p);
const saneName = (n) => Boolean(n) && !/\b(19|20)\d{2}\b/.test(n) && clean(n).length <= 80;

const PERSON = new Map();
/**
 * What the record says, read once per record version: roles (most recent
 * first) with their accomplishment lines and ids, skills, schooling,
 * certificates, years, target titles, and the text every answer is checked
 * against. `knowledge` is A1's resolver record ({ profile, roles,
 * resume_text, search, ... }), knowledge.mjs's kb, or { record }.
 */
export function personOf(knowledge = {}) {
  const k = knowledge ?? {};
  const profile = k.profile ?? {};
  const resume = String(k.resume_text ?? k.resume ?? profile.resume_text ?? k.record?.x_original ?? "");
  const roles = Array.isArray(k.roles) ? k.roles
    : Array.isArray(k.employment) ? k.employment.filter((e) => e?.source === "experience").map((e) => ({ company: e.employer, title: e.title, start_date: e.start, end_date: e.end === "Present" ? "" : e.end, details: (e.lines ?? []).join("\n") }))
      : [];
  const confirmed = k.confirmed ?? [];
  const search = k.search ?? null;
  const record = k.record ?? buildRecord({ ...profile, resume_text: resume }, roles, confirmed);
  const version = `${record?.meta?.version ?? hash(resume)}|${hash(JSON.stringify([search?.titles ?? null, profile.target_role ?? null]))}`;
  if (PERSON.has(version)) return PERSON.get(version);

  const out = [];
  for (const w of record?.work ?? []) {
    if (!sanePosition(w.position) || !saneName(w.name)) continue;
    out.push({ title: clean(w.position), employer: clean(w.name), dates: clean(w.x_dates), current: /present|current|now/i.test(String(w.x_dates ?? "")), source: w.x_source, lines: (w.highlights ?? []).map((text) => ({ id: hash(`${squash(w.name)}|${text}`), text: clean(text) })) });
  }
  // A layout the record's reader could not split ("Title, Employer (Town), 2019 - present"): the resume's own dated roles.
  if (!out.some((r) => r.source !== "settings") && resume.trim()) {
    let read = [];
    try { read = resumeRoles(resume); } catch { read = []; }
    for (const r of read) {
      const p = splitRoleLine(r.line) ?? (r.title && r.company ? { title: r.title, employer: r.company } : null);
      if (!p || !sanePosition(p.title) || !saneName(p.employer)) continue;
      if (out.some((o) => squash(o.employer) === squash(p.employer) && squash(o.title) === squash(p.title))) continue;
      const lines = String(r.details ?? "").split(/\n|(?<=[.!?])\s+/).map((l) => clean(l.replace(/^[-•*–·]\s*/, ""))).filter((l) => l.length >= 15 && l.length <= 260 && !/@|https?:/.test(l));
      out.push({ title: p.title, employer: p.employer, dates: clean(`${r.start_date ?? ""} - ${r.end_date ?? ""}`), current: /present|current|now/i.test(String(r.end_date ?? "")), source: "resume", lines: lines.map((text) => ({ id: hash(`${squash(p.employer)}|${text}`), text })) });
    }
  }
  // cl/ans: a role on file with no lines of its own (experience rows saved without details) takes the person's own
  // resume lines written under that same employer and title: their words, never more (held-out: the record held them).
  if (out.some((r) => !r.lines.length) && resume.trim()) {
    let read = [];
    try { read = resumeRoles(resume); } catch { read = []; }
    for (const o of out) {
      if (o.lines.length) continue;
      const same = read.filter((r) => {
        const p = splitRoleLine(r.line) ?? (r.title && r.company ? { title: r.title, employer: r.company } : null);
        return p && squash(p.employer) === squash(o.employer) && squash(p.title) === squash(o.title);
      });
      if (same.length !== 1) continue;
      const lines = String(same[0].details ?? "").split(/\n|(?<=[.!?])\s+/).map((l) => clean(l.replace(/^[-•*–·]\s*/, ""))).filter((l) => l.length >= 15 && l.length <= 260 && !/@|https?:/.test(l));
      o.lines = lines.map((text) => ({ id: hash(`${squash(o.employer)}|${text}`), text }));
    }
  }
  const ordered = out.map((r, i) => ({ ...r, i })).sort((a, b) => latestYear(b.dates) - latestYear(a.dates) || a.i - b.i);
  const skills = [...new Set((record?.skills ?? []).flatMap((s) => s.keywords ?? []).map(clean).filter((s) => s && s.length <= 40))];
  const education = (record?.education ?? []).map((e) => ({ degree: clean(e.studyType), school: clean(e.institution) })).filter((e) => e.degree || e.school);
  const certs = (record?.certificates ?? []).map((c) => clean(c.name)).filter(Boolean);
  const targets = [...new Set([...(search?.titles ?? []), profile.target_role, record?.basics?.label].map(clean).filter((t) => t && t.length <= 60))].slice(0, 3);
  const extra = [...roles.flatMap((r) => [r.company, r.title, r.start_date, r.end_date, r.details]), ...targets, ...(confirmed ?? []).map((c) => c?.term ?? c)].filter(Boolean).join("\n");
  const source = [recordText(record), resume, extra].join("\n");
  let yrs = null;
  try { yrs = yearsOf(record); } catch { yrs = null; }
  const person = { version, record, roles: ordered, skills, education, certs, targets, source, years: yrs?.stated ? yrs.phrase : null, name: clean(profile.full_name ?? record?.basics?.name), profile };
  if (PERSON.size > 200) PERSON.delete(PERSON.keys().next().value);
  PERSON.set(version, person);
  return person;
}

/**
 * A label in the casing its words carry mid-sentence in the record or the
 * posting: an acronym as written ("SQL", "HIPAA"), a name always written
 * with a capital ("Excel", "Spanish"), every other word in lower case.
 */
function caseOf(label, ...texts) {
  if (!label) return label;
  const body = texts.map((t) => String(t ?? "")).join("\n");
  return String(label).split(/(\s+|\/)/).map((w) => {
    if (!/[A-Za-z]/.test(w)) return w;
    const re = new RegExp(`(?<![A-Za-z0-9])${escRe(w)}(?![A-Za-z0-9])`, "gi");
    const seen = [];
    for (const m of body.matchAll(re)) {
      const before = body.slice(Math.max(0, m.index - 3), m.index);
      const starts = m.index === 0 || /(^|[\n.!?:•*-]\s*)$/.test(before) || /\n\s*$/.test(before);
      seen.push({ x: m[0], starts });
    }
    const acro = seen.find((o) => o.x.length >= 2 && o.x === o.x.toUpperCase() && /[A-Z]/.test(o.x));
    if (acro) return acro.x;
    const mid = seen.filter((o) => !o.starts);
    if (mid.length && mid.every((o) => /^[A-Z]/.test(o.x))) return mid[0].x;
    return w.toLowerCase();
  }).join("");
}

/** The role whose employer a text names last, if any. */
function roleNamed(t, person) {
  let at = -1;
  let who;
  for (const r of person.roles) { const k = String(t).lastIndexOf(r.employer); if (k > at) { at = k; who = r; } }
  return who;
}

/** After sizing: a sentence that continues a role ("There, I also ...") whose lead-in was cut says its employer again. */
function reanchor(kept, person) {
  let prev;
  return kept.map((x) => {
    const y = x.continues && prev !== x.role && x.explicit ? { ...x, text: x.explicit } : x;
    prev = y.kind === "evidence" ? y.role : (roleNamed(y.text, person) ?? (y.kind === "open" ? undefined : prev));
    return y;
  });
}

/** A concept's label in words the record itself carries; null if none. */
const labelFor = (id, source) => CONCEPTS.find((c) => c.id === id)?.labels.find((l) => supportedBy(source, l)) ?? null;

/** An accomplishment line as a first-person clause: "Ran a team" -> "I ran a team"; null where it does not open with a verb. */
function clauseOf(text, { also = false } = {}) {
  const t = tidyBullet(text, { past: true }).replace(/\.$/, "");
  const first = t.split(/\s+/)[0] ?? "";
  if (/^(i|my)$/i.test(first)) return t;
  if (!isPastVerb(first)) return null;
  return `I ${also ? "also " : ""}${first.toLowerCase()}${t.slice(first.length)}`;
}

// ---------------------------------------------------------------------------
// 4. Checking a sentence against the record and the posting
// ---------------------------------------------------------------------------

const FIRST_PERSON = /\b(I|I'm|I've|I'd|I'll)\b|\b(my|me|mine|myself)\b/i;
const FEELINGS = /\b(passion(ate|ately)?|love[ds]?|loving|adore[ds]?|dream(s|ed)?|thrill(ed|ing)|excit(ed|ing)|inspir(ed|ing|es)|admire[ds]?|fascinat\w*|deeply|heart|heartfelt|enthusias\w*|eager(ly)?|honou?red|delighted|can't wait|cannot wait)\b/i;
const HISTORY = /\b(always (wanted|been|admired|loved)|since (i was|childhood|i first)|growing up|grew up|as a (child|kid|teen)|my (family|mother|mom|father|dad|parents?|son|daughter|kids|children|friends?|husband|wife|partner|grand\w+)|personal(ly)? (experience|connection|story)|long[- ]?time (customer|client|member|fan|user|patient)|(i|i've|i have) (always )?(shopped|banked|been a (customer|member|patient|client))|loyal (customer|member)|first[- ]hand as a|seen (it )?up close)\b/i;
const SELF_CLAIMS = /\b(spent the most time on|most of my (time|career)|hands-on|practical rather than theoretical|built doing the work directly|learn (a )?(new \w+ |things )?quickly|quick learner|seen (it )?up close|i have always|second nature)\b/i;
const TRAITS = /\b(i am|i'm|i consider myself|i would describe myself as)\s+(an?\s+)?(very\s+|highly\s+|extremely\s+|naturally\s+)?(quick|fast|hard[- ]working|hardworking|detail[- ]oriented|organi[sz]ed|motivated|self[- ]motivated|reliable|dependable|dedicated|driven|proactive|natural|born|people person|team player|results[- ]driven|creative|innovative|flexible|adaptable|resilient)\b|\bi learn (new \w+ |things )?quickly\b|\bquick learner\b|\bteam player\b/i;
const PLACEHOLDER = /\[[^\]]{0,40}\]|\{[^}]{0,40}\}|<[^>]{0,40}>|_{3,}|\b(your name|company name|insert|lorem ipsum|xyz (company|corp)|tbd|n\/a)\b|\bthe (person|candidate|applicant)('s)?\b|\b(as an ai|language model)\b/i;
const COMMON_CAPS = new Set(["i", "i'm", "i've", "i'd", "english", "spanish", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "dear", "sincerely", "hiring", "manager", "thank", "us", "u.s", "america", "american", "microsoft"]);
const NUMWORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
const yearsSaid = (text) => new Set([...String(text ?? "").toLowerCase().matchAll(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty)\+?\s+(?:full\s+)?years?\b/g)].map((m) => String(NUMWORD[m[1]] ?? Number(m[1]))));

const CTX = new Map();
/** What every sentence is held against, for one person and one posting. */
export function checkContext(person, posting) {
  const k = `${person.version}|${hash(`${posting?.title}|${posting?.company}|${posting?.description}`)}`;
  if (CTX.has(k)) return CTX.get(k);
  const company = plainCompany(posting?.company);
  const title = clean(posting?.title);
  const description = asInformation(String(posting?.description ?? ""), 8000);
  const job = { title, company, description };
  let claimTerms = [];
  try { claimTerms = postingClaimTerms(job).filter((t) => !supportedBy(person.source, t)); } catch { claimTerms = []; }
  const ctx = {
    person, company, title, job,
    personText: person.source,
    personFlat: squash(person.source),
    personCaps: new Set(wordsOf(person.source).filter((w) => /^[A-Z]/.test(w)).map((w) => w.replace(/[.,'’]+$/, ""))),
    personLower: new Set(wordsOf(lc(person.source)).map((w) => w.replace(/[.,'’]+$/, ""))),
    postingText: [title, company, description].join("\n"),
    postingCaps: new Set(wordsOf([title, company, description].join(" ")).filter((w) => /^[A-Z]/.test(w)).map((w) => w.replace(/[.,'’]+$/, ""))),
    postingLower: new Set(wordsOf(lc([title, company, description].join(" "))).map((w) => w.replace(/[.,'’]+$/, ""))),
    titleCaps: new Set(wordsOf(`${title} ${company}`).map((w) => w.replace(/[.,'’]+$/, ""))),
    positions: person.roles.map((r) => squash(r.title)),
    years: new Set([...person.source.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => m[0])),
    postingYears: new Set([...description.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => m[0])),
    yearsSaid: yearsSaid(person.source),
    claimTerms,
    named: NAMED_TERMS.filter((t) => t.length >= 3).map((t) => ({ t, re: new RegExp(`(^|[^a-z0-9])${escRe(t.toLowerCase())}([^a-z0-9]|$)`) })),
  };
  if (CTX.size > 300) CTX.delete(CTX.keys().next().value);
  CTX.set(k, ctx);
  return ctx;
}

/**
 * Why one sentence cannot be stood behind, or null when it can. A sentence
 * that speaks for the person (first person) may carry only what the record
 * holds; one about the employer or the role may also carry the posting's
 * own words. Nobody's employer but the posting's and the person's own.
 */
export function checkSentence(sentence, ctx) {
  const parts = clean(sentence).split(/(?<=[.!?])\s+(?=[A-Z])/);
  if (parts.length > 1) { for (const x of parts) { const why = checkSentence(x, ctx); if (why) return why; } return null; }
  const s = clean(sentence);
  if (!s) return "empty";
  if (PLACEHOLDER.test(s)) return "placeholder";
  const mine = FIRST_PERSON.test(s);
  const known = mine ? ctx.personText : `${ctx.personText}\n${ctx.postingText}`;
  // Figures and credentials (quality.mjs, the read-back's own test).
  const fig = unsupportedClaims(s, `${known}\n${ctx.title}\n${ctx.company}`);
  if (fig.length) return `figure or credential: ${fig[0]}`;
  // Years: a calendar year, or a span of years, the record does not state.
  for (const m of s.matchAll(/\b(19|20)\d{2}\b/g)) if (!ctx.years.has(m[0]) && !(!mine && ctx.postingYears.has(m[0]))) return "year";
  if (mine) for (const n of yearsSaid(s)) if (!ctx.yearsSaid.has(n)) return "years of experience";
  // Feelings, personal history, traits the person never stated.
  const fl = s.match(FEELINGS);
  if (fl && !ctx.personLower.has(fl[0].toLowerCase())) return "feeling";
  if (HISTORY.test(s)) return "personal history";
  const sc = s.match(SELF_CLAIMS);
  if (sc && !sourceCarries(ctx.personText, sc[0])) return "self-assessment";
  const tr = s.match(TRAITS);
  if (tr && !sourceCarries(ctx.personText, tr[4] ?? tr[0])) return "trait";
  // Degrees and certificates said of the person.
  if (mine) {
    const level = lineLevel(s);
    if (level && !ctx.person.education.some((e) => lineLevel(`${e.degree} ${e.school}`) === level) && lineLevel(ctx.personText) !== level) return "degree";
    if (/\b(certified|certification|certificate|licensed|license|licence)\b/i.test(s) && !/\b(certif|licen[cs])/i.test(ctx.personText)) return "credential";
  }
  // Named skills and the posting's screening terms, said of the person.
  const low = lc(s);
  if (mine) {
    // The posting's own title and employer name are not skills claimed ("Example SaaS", "Python Developer").
    const scrub = [ctx.title, ctx.company].filter(Boolean).reduce((x, t) => x.split(lc(t)).join(" "), low);
    for (const { t, re } of ctx.named) if (re.test(scrub) && !supportedBy(ctx.personText, t)) return `skill: ${t}`;
    for (const t of ctx.claimTerms) if (sourceCarries(scrub, t)) return `term: ${t}`;
  }
  // Titles said of the person: one they held, or the posting's own for the role they would do.
  if (mine) {
    const re = new RegExp(`\\b(?:as|been|was|am|worked as|served as|role as|time as|job as|position as)\\s+(?:an?\\s+|the\\s+|its\\s+)?((?:[A-Za-z/&-]+\\s+){0,4}?(?:${TITLE_WORDS})s?)\\b`, "gi");
    for (const m of s.matchAll(re)) {
      // "applying for the Operations Manager": the title is what follows the last small word.
      const ws = m[1].split(/\s+/);
      const at = ws.reduce((k, w, i) => (/^(for|to|the|a|an|of|in|on|at|with|and|or|my|our|your|this|that|its|applying|working|looking|interested|focused|based|currently|also|now|still|being|becoming)$/i.test(w) ? i + 1 : k), 0);
      // "am applying for the Operations Manager position": the title is not said of the person.
      if (at > 0) continue;
      const t = squash(ws.join(" "));
      if (!t) continue;
      const held = ctx.positions.some((p) => p.includes(t) || (t.length > 6 && t.includes(p)));
      const theirs = squash(ctx.title).includes(t) && /\b(would|this|the role|the position|its)\b/i.test(s);
      if (!held && !theirs && !ctx.personFlat.includes(t)) return "title";
    }
  }
  // Names: every capitalised word is the record's, the posting's own (only where the sentence is not about the person), or common.
  const tokens = wordsOf(s);
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i].replace(/[.,'’:;!?]+$/, "").replace(/['’]s$/, "");
    if (!/^[A-Z]/.test(raw) || raw.length < 2) continue;
    const w = raw.toLowerCase();
    if (COMMON_CAPS.has(w) || ctx.personCaps.has(raw) || ctx.titleCaps.has(raw)) continue;
    if (!mine && ctx.postingCaps.has(raw)) continue;
    // The first word of a sentence is capitalised by grammar: it is a name only where nothing writes it in lower case.
    if (i === 0 && (ctx.personLower.has(w) || ctx.postingLower.has(w) || /^(the|this|that|these|those|my|in|as|at|for|with|during|before|after|while|when|it|its|one|then|also|both|each|most|there|here|what|why|how|because|since|over|across|through|from|on|by|together|overall|earlier|previously|recently|today|dear|thank|sincerely|according|applied|that's|it's|a|an|i|we|our|your|you|they|them|their|he|she|there|then|so|but|and|or|yet|if|once|now|all|every|some|much|many|more|few|other|another|such|no|not|just|only|even|still|again|first|second|next|last|finally|where|which|who|whose|both|either|neither|much|being|having|working|in|into|across|between|among|later|also)$/.test(w))) continue;
    return "name";
  }
  return null;
}

/**
 * Accomplishments told under the wrong employer: read in order, each
 * sentence that names one of the person's employers sets where the
 * following sentences are; a sentence that carries a line of the record
 * ("There, I also ...") must sit under that line's own employer. Returns
 * the count of lines told elsewhere (0 is right).
 */
export function misattributed(text, person) {
  const content = (t) => (lc(t).match(/[a-z0-9]{4,}/g) ?? []);
  const employers = person.roles.map((r) => r.employer).filter(Boolean).sort((a, b) => b.length - a.length);
  let here = null;
  let bad = 0;
  for (const sentence of String(text ?? "").split(/(?<=[.!?])\s+/)) {
    const named = employers.find((e) => sentence.includes(e.replace(/\.$/, "")));
    if (named) here = named;
    const have = new Set(content(sentence));
    for (const r of person.roles) {
      for (const l of r.lines) {
        const w = content(l.text);
        if (w.length >= 4 && w.filter((x) => have.has(x)).length / w.length >= 0.8 && here && squash(here) !== squash(r.employer) && !person.roles.some((o) => o !== r && squash(o.employer) === squash(here) && o.lines.some((x) => squash(x.text) === squash(l.text)))) bad++;
      }
    }
  }
  return bad;
}

/** Whether a text written elsewhere (a model's, the older template's) passes every sentence check for this person and posting. */
export function standsUp(text, { posting = {}, knowledge = {} } = {}) {
  try {
    const person = personOf(knowledge);
    const job = { title: clean(posting?.title), company: clean(posting?.company), description: asInformation(plainText(posting?.description ?? posting?.full_description ?? ""), 8000) };
    return Boolean(String(text ?? "").trim()) && verifyProse(text, { person, posting: job }).ok;
  } catch { return false; }
}

/** An answer, sentence by sentence: { ok, problems: [why...], kept } with the sentences that pass. */
export function verifyProse(text, { person, posting, ctx = null } = {}) {
  const c = ctx ?? checkContext(person, posting);
  const t = String(text ?? "");
  const problems = [];
  if (PLACEHOLDER.test(t)) problems.push("placeholder");
  const sentences = t.split(/\n+/).flatMap((p) => p.split(/(?<=[.!?])\s+(?=[A-Z"“(])/)).map(clean).filter(Boolean);
  const kept = [];
  for (const s of sentences) {
    // A letter's salutation and sign-off are not claims.
    if (/^(dear hiring (manager|team),?|sincerely,?|thank you for your (time|consideration)\.?)$/i.test(s) || (c.person.name && squash(s) === squash(c.person.name))) { kept.push(s); continue; }
    const why = checkSentence(s, c);
    if (why) problems.push(why);
    else kept.push(s);
  }
  return { ok: problems.length === 0, problems, kept };
}

// ---------------------------------------------------------------------------
// 5. Composing
// ---------------------------------------------------------------------------

const pickerOf = (seed) => (slot, bank) => bank[parseInt(hash(`${seed}|${slot}`).slice(0, 8), 16) % bank.length];
const similarity = (a, b) => {
  const tw = (t) => lc(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["and", "the", "for", "senior", "junior", "lead", "associate", "assistant"].includes(w));
  const x = new Set(tw(a));
  const y = tw(b);
  return y.filter((w) => x.has(w)).length / Math.max(1, Math.min(x.size, y.length));
};

/** The posting's requirement lines, the record's lines that meet them, the labels for the opening. */
function matchUp(person, posting) {
  const reqs = requirementLines(posting);
  const lines = person.roles.flatMap((r, ri) => r.lines.map((l) => ({ ...l, role: r, ri })));
  const scored = lines.map((l) => {
    const met = reqs.map((q, qi) => (meets(l.text, q) ? qi : -1)).filter((x) => x >= 0);
    const w = met.reduce((a, qi) => a + reqs[qi].w, 0);
    return { ...l, met, score: w + (/\d/.test(l.text) ? 0.5 : 0) + (l.ri === 0 ? 0.3 : 0) - 0.05 * l.ri };
  });
  // Labels: per requirement, essential first, the posting's own named term where the record carries it by name, else the concept in the record's words.
  const flatSrc = lc(person.source).replace(/[-_/]+/g, " ");
  const byName = (t) => (isNamedTerm(t) ? new RegExp(`(^|[^a-z0-9])${escRe(lc(t).replace(/[-_/]+/g, " "))}([^a-z0-9]|$)`).test(flatSrc) : sourceCarries(person.source, t));
  const evidenced = new Set(lines.flatMap((l) => shows(l.text)));
  // Being cross-trained is training received, not training given.
  if (!lines.some((l) => /\b(trained (new|staff|them|employees|hires|the|a |two|three|\d)|training (new|staff|for)|onboard\w*|mentored|coached|taught)\b/i.test(l.text))) evidenced.delete("training");
  const labels = [];
  const add = (label, q, qi) => {
    if (!label) return;
    const k = squash(label);
    const had = labels.find((x) => squash(x.label).includes(k) || k.includes(squash(x.label)));
    if (had) { had.w += q.w; had.reqs.add(qi); return; }
    labels.push({ label, w: q.w + (q.kind === "essential" ? 0.01 : 0), reqs: new Set([qi]), kind: q.kind });
  };
  reqs.forEach((q, qi) => {
    for (const t of q.terms) if ((isNamedTerm(t) || t.includes(" ")) && !GENERIC.has(lc(t)) && byName(t)) add(caseOf(t, person.source, posting?.description), { ...q, w: q.w + 0.5 }, qi);
    // A concept is named in words the record carries AND the posting itself uses: "the role asks for X" stays true of the posting.
    for (const c of q.concepts) {
      if (!evidenced.has(c)) continue;
      const label = CONCEPTS.find((x) => x.id === c)?.labels.filter((l) => supportedBy(person.source, l)).sort((a, b) => sourceCarries(q.line, b) - sourceCarries(q.line, a)).find((l) => sourceCarries(`${posting?.title ?? ""}\n${posting?.description ?? ""}`, l));
      if (label) add(caseOf(label, person.source, posting?.description), q, qi);
    }
  });
  labels.sort((a, b) => b.w - a.w);
  // One label per requirement line first.
  const chosen = [];
  const used = new Set();
  const take = (x) => { chosen.push(x); x.reqs.forEach((r) => used.add(r)); };
  // An essential line not yet spoken to first, then any line, then the rest by weight.
  for (const x of labels) if (chosen.length < 3 && [...x.reqs].some((r) => !used.has(r) && reqs[r].kind === "essential")) take(x);
  for (const x of labels) if (chosen.length < 3 && !chosen.includes(x) && [...x.reqs].some((r) => !used.has(r))) take(x);
  for (const x of labels) if (chosen.length < 3 && !chosen.includes(x)) take(x);
  return { reqs, scored, labels: chosen.map((x) => x.label), allLabels: labels.map((x) => x.label) };
}

/** Up to n lines, each meeting requirement lines the others do not, essential first; `want` narrows to lines of one kind. */
function evidence(m, n, want = null, skip = new Set(), bias = null) {
  // A small seeded nudge per intent, so two questions on one form do not quote the same two lines when others meet the posting as well.
  const jitter = (l) => (m.seed ? (parseInt(hash(`${m.seed}|${l.id}`).slice(0, 4), 16) / 0xffff) * 1.2 : 0);
  const pool = m.scored.filter((l) => !skip.has(l.id) && (!want || want(l)) && clauseOf(l.text) !== null).map((l) => ({ ...l, score: l.score + (bias ? bias(l) : 0) + jitter(l) }));
  const met = new Set();
  const out = [];
  while (out.length < n && pool.length) {
    let best = -1;
    let bestGain = -Infinity;
    pool.forEach((l, i) => {
      const gain = l.met.reduce((g, qi) => g + (met.has(qi) ? 0 : m.reqs[qi].w), 0) + 0.25 * l.score;
      if (gain > bestGain) { best = i; bestGain = gain; }
    });
    const [l] = pool.splice(best, 1);
    if (!want && l.met.length === 0 && out.length) break;
    out.push(l);
    l.met.forEach((qi) => met.add(qi));
  }
  return out;
}

const LEADS = (l) => !/^cross-trained\b/i.test(l.text.trim()) && (shows(l.text).includes("lead") || /\b(led|supervis\w*|managed (a |the )?\w* ?(team|staff|crew)|coached|mentored|(?<!cross-)trained|directed|oversaw|ran daily operations|hired)\b/i.test(l.text));
const SERVES = (l) => /\b(customers?|clients?|patients?|members?|guests?|callers?|walk-in|front[- ]desk|check-in|satisfaction|by phone|phone and chat|help[- ]desk)\b/i.test(l.text);
const TEAMS = (l) => /\b(team|staff|crew|with the|together|coordinat\w*|partner\w*|cross-trained|trained|director|providers)\b/i.test(l.text);
const SOLVES = (l) => shows(l.text).some((c) => c === "improve" || c === "resolve") || /\b(cut|reduced|rebuil\w*|fixed|automated|improved|saved|resolved|streamlined)\b/i.test(l.text);
const RESULT_WORDS = /\b(top|cut|reduced|increased|grew|saved|met|exceeded|won|improved|no variances|no lost-time|satisfaction score|% )/i;
const RESULTS = (l) => /\d/.test(l.text) || RESULT_WORDS.test(l.text);

/** The sentences an intent is made of: [{ kind, text, prio, sources }] in reading order. */
function compose(intent, also, person, posting, pick, seed = "") {
  const m = { ...matchUp(person, posting), seed };
  const C = plainCompany(posting?.company);
  const T = roleName(posting?.title) || "this";
  const theRole = T === "this" ? "this role" : `this ${T} role`;
  const held = person.roles[0];
  if (!held) return null;
  // The role nearest the posting's title, for "the work I have done as ...".
  const near = [...person.roles].sort((a, b) => similarity(posting?.title, b.title) - similarity(posting?.title, a.title))[0];
  const nearest = similarity(posting?.title, near?.title) > 0 ? near : held;
  const AN = aOf(nearest.title);
  const A = aOf(held.title);
  const E = held.employer;
  const Y = person.years;
  const L = m.labels.slice(0, 3);
  const Ls = listed(L);
  const labelSrc = L.map((l) => `skill:${l}`);
  const out = [];
  // A sentence that names one of the person's employers last is "about" that role: the next evidence from it may say "There".
  const push = (kind, text, prio, sources = [], short = null) => { if (text) out.push({ kind, text: tidyEnd(text), prio, sources, role: roleNamed(text, person), ...(short ? { short: tidyEnd(short) } : {}) }); };
  const L2s = listed(L.slice(0, 2));
  const roleSrc = (r) => `title:${person.roles.indexOf(r)}`;
  // A template once per answer: the seeded choice, or the next one not yet used.
  const usedForms = new Set();
  const fresh = (slot, bank) => {
    const start = bank.indexOf(pick(slot, bank));
    for (let k = 0; k < bank.length; k++) {
      const t = bank[(start + k) % bank.length];
      const form = t.split(/\s+/).slice(0, 2).join(" ").replace(/^As an$/, "As a");
      // Nor the same "As a Manager at Acme," the opening already said.
      const lead = t.split(",")[0];
      if (!usedForms.has(form) && !(lead.length > 12 && out.some((x) => x.text.includes(lead)))) { usedForms.add(form); return t; }
    }
    return bank[start];
  };

  // Evidence sentences, role-aware.
  const evSentence = (l, n, slot) => {
    const r = l.role;
    // "There" and "in the same role" only right after a sentence about this same role: never across another employer.
    const last = [...out].reverse().find((x) => x.text || x.role);
    const prevSame = Boolean(last && last.role === r);
    const clause = clauseOf(l.text, { also: prevSame && n > 0 });
    const plain = clauseOf(l.text);
    if (!clause) return null;
    let text;
    if (prevSame && n === 0) text = fresh(`ev-first-${slot}`, [`There, ${clause}.`, `${cap1(clause)}.`, `At ${r.employer}, ${clause}.`]);
    else if (prevSame) text = fresh(`ev-same-${slot}`, [`In the same role, ${clause}.`, `There, ${clause}.`, `${cap1(plain)} as well.`, `${cap1(clause)}.`]);
    else if (r.current) text = fresh(`ev-cur-${slot}`, [`As ${aOf(r.title)} at ${r.employer}, ${clause}.`, `In my current role at ${r.employer}, ${clause}.`, `At ${r.employer}, ${clause}.`, `In my current role as ${r.title} at ${r.employer}, ${clause}.`]);
    else text = fresh(`ev-past-${slot}`, [`As ${aOf(r.title)} at ${r.employer}, ${clause}.`, `In my earlier role at ${r.employer}, ${clause}.`, `At ${r.employer}, ${clause}.`, ...(n > 0 ? [`Before that, at ${r.employer}, ${clause}.`] : [])]);
    return { kind: "evidence", text: tidyEnd(text), prio: n === 0 ? 1 : 3 + n, sources: [l.id, roleSrc(r)], role: r, continues: prevSame, explicit: tidyEnd(`At ${r.employer}, ${plain}.`) };
  };
  // Lines of one role together, in the order the roles come (most recent first), so each sentence reads after its own employer.
  const addEvidence = (lines, slot) => [...lines].sort((a, b) => a.ri - b.ri).forEach((l, n) => { const e = evSentence(l, n, `${slot}${n}`); if (e) out.push(e); });

  // The closing: a duty of the posting the record meets, as "to leading ...", else the role itself.
  const duty = (() => {
    // Only a duty line ("Lead daily operations"): a requirement line ("Call center experience") is not something to do.
    for (const q of m.reqs.filter((q) => q.kind === "duty")) {
      if (!m.scored.some((l) => l.met.includes(m.reqs.indexOf(q)))) continue;
      const d = dutyPhrase(q.line);
      if (d) return { d, qi: m.reqs.indexOf(q) };
    }
    return null;
  })();
  const closing = (slot, lead = L[0]) => {
    const bank = [];
    if (duty) bank.push(`I would bring that experience to ${duty.d}${C ? ` at ${C}` : ""}.`, `In this role, I would put that experience to work on ${duty.d}.`, `That is the experience I would bring to ${duty.d}${C ? ` for ${C}` : ""}.`);
    else bank.push(`That is the experience I would bring to ${theRole}${C ? ` at ${C}` : ""}.`, ...(lead ? [`I would bring the same focus on ${lead} to ${C || theRole}.`] : []));
    return { kind: "close", text: tidyEnd(pick(`close-${slot}`, bank)), prio: 2, sources: duty ? [`posting:req:${duty.qi}`] : [] };
  };

  const tenure = Y ? `${Y} of experience` : "";
  const track = (slot) => {
    if (!L.length) {
      return pick(`track0-${slot}`, [
        `I bring ${tenure ? `${tenure}, ` : "my experience "}most recently as ${A} at ${E}, to ${theRole}.`,
        `My experience is ${held.current ? "" : "most recently "}as ${A} at ${E}${tenure ? `, with ${tenure} in all` : ""}, and that is what I bring to ${theRole}.`,
      ]);
    }
    const now = held.current;
    return pick(`track-${slot}`, [
      tenure ? `I have ${tenure}, most recently as ${A} at ${E}. My work has centered on ${Ls}, the areas ${theRole} is built around.` : `${now ? `As ${A} at ${E}, my work centers` : `In my most recent role as ${held.title} at ${E}, my work centered`} on ${Ls}. Those are the areas ${theRole} is built around.`,
      `${cap1(theRole)} calls for ${Ls}. That is the work I have done${tenure ? ` over ${Y}` : ""}, most recently as ${A} at ${E}.`,
      `My background lines up with ${theRole}. ${tenure ? `I have ${tenure}, most recently as ${A} at ${E}, ` : `As ${A} at ${E}, I have `}${tenure ? "with a focus on" : "focused on"} ${Ls}.`,
    ]);
  };

  if (intent === "leaving") {
    // Looking ahead, never back: no reason for leaving is given that the person did not give (no layoff, no
    // complaint about an employer); only that this role is the next step from the work on the record.
    const at = C ? ` at ${C}` : "";
    push("open", pick("leaving", [
      `I am looking for my next step, and ${theRole}${at} is a strong one. It builds on the work I have done as ${A} at ${E}.`,
      `I want to keep growing from the work I have done as ${A} at ${E}, and ${theRole}${at} is the right next step for that.`,
      `I am ready to take what I have built as ${A} at ${E} into ${theRole}${at}.`,
    ]), 0, [roleSrc(held)], `I am looking for my next step, and this role builds on my work as ${A} at ${E}.`);
    addEvidence(evidence(m, 1, null, new Set(), (l) => (l.ri === 0 ? 1 : 0)), "leave");
    out.push(closing("leave"));
  } else if (intent === "why_company" || intent === "why_role") {
    const about = intent === "why_company" ? aboutOf(posting) : [];
    const fit = similarity(posting?.title, held.title) > 0 || person.roles.some((r) => similarity(posting?.title, r.title) > 0);
    const opening = L.length
      ? intent === "why_company" && C
        ? pick("why-co", [
          `I am applying to ${C} because ${theRole} centers on ${Ls}. That is the work I have done as ${AN}.`,
          `My reason for applying to ${C} is the fit. The role asks for ${Ls}, and that has been my work as ${AN} at ${nearest.employer}.`,
          `${cap1(theRole)} at ${C} is built around ${Ls}. That is the same work I have done as ${AN}, and it is why I am applying.`,
        ])
        : pick("why-role", [
          `My interest in ${theRole} comes from its focus on ${Ls}. That is the work I have done as ${AN} at ${nearest.employer}.`,
          `I am applying for ${theRole} because it centers on ${Ls}. That is what I have done as ${AN}.`,
          `${cap1(theRole)} draws on ${Ls}. That is the experience I have built as ${AN} at ${nearest.employer}.`,
        ])
      : fit
        ? `I am applying ${C && intent === "why_company" ? `to ${C} ` : ""}for ${theRole} because it continues the work I have done as ${A} at ${E}.`
        : `I am applying ${C && intent === "why_company" ? `to ${C} ` : ""}for ${theRole}, and I would bring my experience as ${A} at ${E} to it.`;
    push("open", opening, 0, [roleSrc(held), ...labelSrc], L.length ? `${intent === "why_company" && C ? `I am applying to ${C} because this role` : "This role"} centers on ${L2s}, the work I have done as ${AN}.` : `I would bring my experience as ${A} at ${E} to this role.`);
    const a = about[0];
    if (a && C) {
      const s = a.kind === "mission" ? pick("about-m", [`${C}'s stated mission is ${a.phrase}.`, `The posting describes ${C}'s mission as being ${a.phrase}.`])
        : a.kind === "identity" ? pick("about-i", [`The posting describes ${C} as ${a.phrase}.`, `${C} describes itself as ${a.phrase}.`])
          : a.kind === "does" ? pick("about-d", [`According to the posting, ${C} ${a.phrase}.`, `As the posting puts it, ${C} ${a.phrase}.`])
            : a.kind === "values" ? `The posting names ${C}'s values as ${a.phrase}.`
              : `The posting says ${C} is ${a.phrase}.`;
      push("about", s, 1.5, ["posting:about"]);
      if (L[0]) push("about", pick("about-bridge", [`That is work my experience in ${L[0]} can support directly.`, `My experience in ${L[0]} is the part of that I can contribute to.`, `${cap1(theRole)} is where my experience in ${L[0]} fits into that.`]), 2.5, []);
    }
    addEvidence(evidence(m, also.length ? 2 : about.length ? 1 : 2, null, new Set(), (l) => (l.ri === 0 ? 1 : 0)), "why");
    out.push(closing("why"));
  } else if (intent === "leadership") {
    const lead = evidence(m, 3, LEADS);
    if (!lead.length) return null;
    const c0 = clauseOf(lead[0].text);
    const r0 = lead[0].role;
    push("open", pick("lead-open", [
      `My leadership experience comes from my work as ${aOf(r0.title)} at ${r0.employer}, where ${c0}.`,
      `${r0.current ? "In my current role" : "In my role"} as ${r0.title} at ${r0.employer}, ${c0}.`,
      `As ${aOf(r0.title)} at ${r0.employer}, ${c0}, which is where most of my leadership experience comes from.`,
    ]), 0, [lead[0].id, roleSrc(r0)], `As ${aOf(r0.title)} at ${r0.employer}, ${c0}.`);
    out.push({ kind: "evidence", role: r0, text: "", prio: 99, sources: [] });
    addEvidence(lead.slice(1, 3), "lead");
    const asksLead = m.reqs.some((q) => q.concepts.includes("lead") || q.concepts.includes("training"));
    push("close", asksLead && duty ? pick("lead-close", [`I would bring that leadership to ${duty.d}${C ? ` at ${C}` : ""}.`, `In ${theRole}, I would apply the same approach to ${duty.d}.`]) : pick("lead-close2", [`That is the leadership experience I would bring to ${theRole}.`, `I would bring that same experience to ${theRole}${C ? ` at ${C}` : ""}.`]), 2, []);
  } else if (intent === "strengths") {
    if (!L.length) return null;
    push("open", pick("str-open", [`My main professional strengths are ${Ls}.`, `The strengths I would bring to ${theRole} are ${Ls}.`, `I would name ${Ls} as my strongest areas. They are the ones ${theRole} asks for.`]), 0, labelSrc, `My main strengths are ${L2s}.`);
    addEvidence(evidence(m, 2, null, new Set(), (l) => (L.some((x) => sourceCarries(l.text, x)) ? 1.5 : 0)), "str");
    out.push(closing("str"));
  } else if (intent === "objectives") {
    if (!person.targets.length) return null;
    const tg = person.targets;
    const on = person.targets.some((t) => similarity(posting?.title, t) > 0);
    const already = person.targets.some((t) => person.roles.some((r) => similarity(r.title, t) > 0));
    push("open", pick("obj-open", [
      `My goal is to ${already ? "keep building" : "build"} my career in ${listed(tg)} work${on ? `, and ${theRole}${C ? ` at ${C}` : ""} is a direct step on that path` : ""}.`,
      `I am focused on roles such as ${listed(tg)}${on ? `, which is why ${theRole}${C ? ` at ${C}` : ""} fits what I am looking for` : ""}.`,
    ]), 0, person.targets.map((t) => `target:${t}`), `I am focused on roles such as ${listed(tg)}.`);
    const ev = evidence(m, 1, null, new Set(), (l) => (l.ri === 0 ? 1.5 : 0));
    if (ev[0]) {
      const cl = clauseOf(ev[0].text);
      push("evidence", pick("obj-ev", [`The base I would build on is my work as ${aOf(ev[0].role.title)} at ${ev[0].role.employer}, where ${cl}.`, `I would build on my experience as ${ev[0].role.title} at ${ev[0].role.employer}, where ${cl}.`]), 1, [ev[0].id, roleSrc(ev[0].role)]);
    }
    if (L.length && on) push("close", pick("obj-close", [`${cap1(theRole)} draws on ${Ls}, the strengths I would keep building on.`, `${cap1(theRole)} centers on ${Ls}, which is where I would keep growing.`]), 2, labelSrc);
  } else if (intent === "experience") {
    push("open", pick("exp-open", [
      `My most relevant experience is my work as ${A} at ${E}${held.dates ? ` (${held.dates})` : ""}.`,
      `${tenure ? `I have ${tenure}. ` : ""}The most relevant part is my work as ${A} at ${E}${held.dates ? ` (${held.dates})` : ""}.`,
    ]), 0, [roleSrc(held)], `My most relevant experience is as ${A} at ${E}.`);
    addEvidence(evidence(m, 3, null, new Set(), (l) => (l.ri === 0 ? 0.8 : 0.4)), "exp");
    if (L.length) push("close", pick("exp-close", [`Together, that covers ${Ls}, which ${theRole} asks for.`, `That experience covers the ${Ls} this role calls for.`]), 2, labelSrc);
  } else if (intent === "achievement") {
    const stated = evidence(m, 2, (l) => RESULT_WORDS.test(l.text));
    const best = stated.length ? [...stated, ...evidence(m, 2 - stated.length, RESULTS, new Set(stated.map((l) => l.id)))].slice(0, 2) : evidence(m, 2, RESULTS);
    if (!best.length) return null;
    const c0 = clauseOf(best[0].text);
    push("open", pick("ach-open", [`One result I would point to is from my time as ${aOf(best[0].role.title)} at ${best[0].role.employer}: ${c0}.`, `As ${aOf(best[0].role.title)} at ${best[0].role.employer}, ${c0}.`]), 0, [best[0].id, roleSrc(best[0].role)], `At ${best[0].role.employer}, ${c0}.`);
    out.push({ kind: "evidence", role: best[0].role, text: "", prio: 99, sources: [] });
    addEvidence(best.slice(1), "ach");
    out.push(closing("ach"));
  } else if (intent === "customer" || intent === "teamwork" || intent === "problem_solving") {
    const kind = { customer: SERVES, teamwork: TEAMS, problem_solving: SOLVES }[intent];
    const ev = evidence(m, 2, kind);
    if (!ev.length) return null;
    const c0 = clauseOf(ev[0].text);
    const word = { customer: "customer-facing work", teamwork: "work with a team", problem_solving: "problem solving" }[intent];
    push("open", pick(`${intent}-open`, [`A good example of my ${word} comes from my time as ${aOf(ev[0].role.title)} at ${ev[0].role.employer}: ${c0}.`, `As ${aOf(ev[0].role.title)} at ${ev[0].role.employer}, ${c0}.`]), 0, [ev[0].id, roleSrc(ev[0].role)], `At ${ev[0].role.employer}, ${c0}.`);
    out.push({ kind: "evidence", role: ev[0].role, text: "", prio: 99, sources: [] });
    addEvidence(ev.slice(1), intent);
    out.push(closing(intent));
  } else if (intent === "about_you") {
    push("open", held.current
      ? `I am ${A} at ${E}${tenure ? `, with ${tenure}` : ""}.`
      : `I most recently worked as ${A} at ${E}${tenure ? `, and I have ${tenure}` : ""}.`, 0, [roleSrc(held)], held.current ? `I am ${A} at ${E}.` : `I most recently worked as ${A} at ${E}.`);
    if (L.length) push("labels", pick("about-l", [`My work has centered on ${Ls}.`, `Most of my work has been in ${Ls}.`]), 1.2, labelSrc);
    addEvidence(evidence(m, 1), "about");
    push("close", pick("about-close", [`I am applying for ${theRole} because it draws on that same experience.`, `${cap1(theRole)} draws on that experience, which is why I am applying.`]), 2, []);
  } else if (intent === "contribution") {
    push("open", L.length ? pick("con-open", [`I would contribute experience in ${Ls}, drawing on my work as ${A} at ${E}.`, `What I would bring to ${C || theRole} is experience in ${Ls}, from my work as ${A} at ${E}.`]) : track("con"), 0, [roleSrc(held), ...labelSrc], L.length ? `I would contribute experience in ${L2s} from my work as ${A}.` : `I would contribute my experience as ${A} at ${E}.`);
    addEvidence(evidence(m, 2, null, new Set(), (l) => (RESULTS(l) ? 1 : 0) + (l.ri > 0 ? 0.6 : 0)), "con");
    out.push(closing("con"));
  } else if (intent === "alignment") {
    push("open", L.length ? pick("al-open", [`My background as ${A} at ${E} lines up with ${theRole}. It covers ${Ls}.`, `My background aligns with ${theRole} in ${L.length === 1 ? "one main area" : `${["", "", "two", "three"][L.length]} areas`}: ${Ls}.`, `${cap1(theRole)} asks for ${Ls}, and my background as ${A} at ${E} covers ${L.length > 1 ? "each of them" : "it"}.`]) : track("al"), 0, [roleSrc(held), ...labelSrc], L.length ? `My background as ${A} covers ${L2s}.` : `My background is ${A} at ${E}.`);
    addEvidence(evidence(m, 2), "al");
    out.push(closing("al"));
  } else {
    // strong_candidate, generic.
    push("open", track(intent), 0, [roleSrc(held), ...labelSrc], L.length ? `My experience as ${A} at ${E} covers ${L2s}.` : `I bring my experience as ${A} at ${E}.`);
    addEvidence(evidence(m, 2, null, new Set(), (l) => (RESULTS(l) ? 1.2 : 0)), "strong");
    const ed = person.education[0];
    const wantsDegree = m.reqs.some((q) => q.kind !== "duty" && /\b(bachelor'?s?|degree|associate'?s|diploma)\b/i.test(q.line));
    if (wantsDegree && ed?.degree) push("extra", `I also hold ${/^(a|an|the)\s/i.test(ed.degree) ? "" : /^(associate|a\.a)/i.test(ed.degree) ? "an " : /^(bachelor|master|high|b\.|m\.)/i.test(ed.degree) ? "a " : ""}${ed.degree}${ed.school ? ` from ${ed.school}` : ""}.`, 3.5, ["edu:0"]);
    out.push(closing("strong"));
  }
  return out.filter((x) => x.text);
}

const DEFAULT_WORDS = { leaving: 80, why_company: 120, why_role: 100, strong_candidate: 110, strengths: 110, leadership: 110, alignment: 110, contribution: 110, experience: 130, objectives: 90, about_you: 110, achievement: 100, customer: 100, teamwork: 100, problem_solving: 100, generic: 100 };

/** The sentences that fit: the opening always, then by importance; whole sentences only; reading order kept. */
function fit(sents, { maxChars = null, words = null, sentences = null, minChars = null } = {}, intent, finish = (xs) => xs) {
  const wc = (s) => (s.match(/\S+/g) ?? []).length;
  const join = (xs) => xs.map((x) => x.text).join(" ");
  const maxW = Math.min(words ?? Infinity, DEFAULT_WORDS[intent] ?? 110);
  let keep = [...sents];
  const tooLong = (x) => (maxChars && x.text.length > maxChars) || wc(x.text) > maxW || (sentences && x.text.split(/(?<=[.!?])\s+/).length > sentences);
  keep = keep.map((x) => (x.kind === "open" && x.short && (tooLong(x) || (maxChars && maxChars < 320) || (sentences && sentences <= 2) || (words && words < 60)) ? { ...x, text: x.short } : x));
  const over = () => { keep = finish(keep); return (maxChars && join(keep).length > maxChars) || wc(join(keep)) > maxW || (sentences && keep.length > sentences); };
  while (keep.length > 1 && over()) {
    let worst = -1;
    keep.forEach((x, i) => { if (x.kind !== "open" && (worst < 0 || x.prio > keep[worst].prio)) worst = i; });
    if (worst < 0) break;
    keep.splice(worst, 1);
  }
  if (over()) return null;
  if (minChars && join(keep).length < minChars) return null;
  return keep;
}

const CACHE = new Map();

/**
 * One open-ended answer, in-house. Returns { text, sources, method,
 * modelCalls, intent } or null when nothing truthful can be written (a
 * question only the person answers, a choice list, a record with no roles,
 * or checks that leave too little). With limits.model true it returns a
 * Promise of the same (polishAnswer): always safe to await.
 */
export function writeAnswer({ question, options = [], posting = {}, knowledge = {}, limits = {} } = {}) {
  if (limits?.model) return writeAnswerAsync({ question, options, posting, knowledge, limits }).catch(() => null);
  // Never a throw into a form's loop: a record or posting this cannot read gives no answer.
  try { return writeInHouse({ question, options, posting, knowledge, limits }); } catch { return null; }
}

function writeInHouse({ question, options = [], posting = {}, knowledge = {}, limits = {} } = {}) {
  if ((options ?? []).filter((o) => String(o?.text ?? o ?? "").trim()).length) return null;
  const cls = classifyQuestion(asInformation(question, 600));
  if (!cls || cls.intent === "cover_letter") return null;
  const person = personOf(knowledge);
  if (!person.roles.length || !person.roles.some((r) => r.lines.length)) return null;
  const job = { title: clean(posting?.title), company: clean(posting?.company), description: asInformation(plainText(posting?.description ?? posting?.full_description ?? ""), 8000) };
  const stated = statedLimits(question);
  const lim = {
    maxChars: Math.min(...[limits?.maxChars, limits?.maxLength, stated.maxChars].map(Number).filter((n) => n > 0)) || null,
    words: Math.min(...[limits?.words, stated.words].map(Number).filter((n) => n > 0)) || null,
    sentences: stated.sentences ?? null,
    minChars: Number(limits?.minChars) || null,
  };
  if (!Number.isFinite(lim.maxChars)) lim.maxChars = null;
  if (!Number.isFinite(lim.words)) lim.words = null;
  const key = `${person.version}|${analyzePosting(job).key}|${lc(question)}|${JSON.stringify(lim)}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const seed = `${person.version}|${analyzePosting(job).key}|${cls.intent}`;
  const pick = pickerOf(seed);
  const sents = compose(cls.intent, cls.also, person, job, pick, seed);
  let result = null;
  if (sents?.length) {
    const ctx = checkContext(person, job);
    const passed = sents.filter((x) => !checkSentence(x.text, ctx));
    if (passed.some((x) => x.kind === "open")) {
      const kept = fit(passed, lim, cls.intent, (xs) => reanchor(xs, person));
      // A short field takes the opening alone; any other answer has its evidence or closing too.
      if (kept && kept.length >= (lim.sentences === 1 || (lim.maxChars && lim.maxChars < 320) || (lim.words && lim.words < 60) ? 1 : 2)) {
        const text = kept.map((x) => x.text).join(" ");
        if (!PLACEHOLDER.test(text) && misattributed(text, person) === 0 && writtenSound(text, { resume: person.source, job, maxLength: lim.maxChars })) {
          result = { text, sources: [...new Set(kept.flatMap((x) => x.sources))], method: "in-house", modelCalls: 0, intent: cls.intent };
        }
      }
    }
  }
  if (CACHE.size > 2000) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, result);
  return result;
}

export function resetProseCaches() {
  CACHE.clear();
  PERSON.clear();
  CTX.clear();
  POLISHED.clear();
}

// ---------------------------------------------------------------------------
// 6. Optional: a free model polishes the in-house draft
// ---------------------------------------------------------------------------

const POLISHED = new Map();
const POLISH_PROMPT = `Edit the DRAFT answer to a job application question so it reads naturally, in the first person.

RULES
- Keep every fact exactly as the DRAFT states it. Add no employer, job title, date, number, degree, certification, tool, skill, achievement, feeling or personal story.
- Do not name any company except those already in the DRAFT.
- Do not use placeholders. Keep the placeholders already in the DRAFT, such as [[EMPLOYER1]], exactly as written.
- At most {MAX} characters. Plain prose, no lists, no headings, no markdown.
- {FENCE}

Return ONLY the edited answer.

QUESTION:
{QUESTION}

POSTING (excerpt):
{POSTING}

DRAFT:
{DRAFT}`;

/**
 * The draft polished by a free model, or the draft. `ask(prompt)` is the
 * model call (default: answers.mjs, through its boundary: de-identified,
 * sensitive questions refused, the free providers in turn). The person's
 * employers and schools are replaced with placeholders before anything
 * leaves; the reply must restore them, pass every sentence check, stay in
 * the length, and keep the draft's evidence, else the draft is used.
 */
export async function polishAnswer(draft, { question, posting, knowledge, limits = {}, ask = null } = {}) {
  if (!draft?.text) return draft;
  const person = personOf(knowledge);
  const job = { title: clean(posting?.title), company: clean(posting?.company), description: asInformation(plainText(posting?.description ?? posting?.full_description ?? ""), 8000) };
  const key = `${person.version}|${analyzePosting(job).key}|${hash(question)}|${hash(draft.text)}`;
  if (POLISHED.has(key)) return POLISHED.get(key);
  let call = ask;
  if (!call) {
    try {
      const m = await import("./answers.mjs");
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || m.modelSpent()) return draft;
      call = (prompt) => m.geminiForTitles(prompt, apiKey, 500, "answer");
    } catch { return draft; }
  }
  // The person's own organisations as placeholders: what leaves is the shape of their history, not its names.
  const names = [...new Set([...person.roles.map((r) => r.employer), ...person.education.map((e) => e.school)].filter((n) => n && n.length >= 3))].sort((a, b) => b.length - a.length);
  const map = new Map();
  let sent = draft.text;
  names.forEach((n, i) => { const t = `[[EMPLOYER${i + 1}]]`; if (sent.includes(n)) { sent = sent.split(n).join(t); map.set(t, n); } });
  const max = Number(limits?.maxChars ?? limits?.maxLength) || Math.max(400, Math.round(draft.text.length * 1.15));
  const prompt = POLISH_PROMPT.replace("{MAX}", String(max)).replace("{FENCE}", FENCE_RULE)
    .replace("{QUESTION}", () => fenced("QUESTION", question, 600))
    .replace("{POSTING}", () => fenced("POSTING", job.description, 1500))
    .replace("{DRAFT}", () => sent);
  let reply = null;
  let calls = 0;
  try { calls = 1; reply = await call(prompt); } catch { reply = null; }
  let text = clean(String(reply ?? "").replace(/^(here'?s?|here is|sure[,!]?|certainly[,!]?)[^\n]*\n+/i, "").replace(/\*\*/g, "").replace(/^["'`]+|["'`]+$/g, ""));
  for (const [t, n] of map) text = text.split(t).join(n).split(t.slice(1, -1)).join(n);
  const ctx = checkContext(person, job);
  const v = verifyProse(text, { ctx });
  // The draft's evidence must survive: each of its quoted employers is still named.
  const keepsEvidence = person.roles.filter((r) => draft.text.includes(r.employer)).every((r) => text.includes(r.employer));
  const ok = text.length >= 40 && text.length <= max && v.ok && keepsEvidence && misattributed(text, person) === 0 && !/\[\[|\]\]/.test(text) && soundAnswer(text, person.source) && writtenSound(text, { resume: person.source, job, maxLength: max });
  const out = ok ? { ...draft, text, method: "model", modelCalls: calls } : { ...draft, modelCalls: calls };
  if (POLISHED.size > 1000) POLISHED.delete(POLISHED.keys().next().value);
  POLISHED.set(key, out);
  return out;
}

/** In-house, then polished where a free model has allowance; the in-house draft on anything else. */
export async function writeAnswerAsync(args = {}) {
  let draft = null;
  try { draft = writeInHouse(args); } catch { draft = null; }
  if (!draft) return null;
  try { return await polishAnswer(draft, { ...args, ask: args.ask ?? null }); } catch { return draft; }
}

// ---------------------------------------------------------------------------
// 7. Cover letters
// ---------------------------------------------------------------------------

/**
 * A cover letter from the record and the posting, every sentence checked as
 * an answer's is. Returns { text, sources } or null where the record cannot
 * carry one (the caller's older letter then stands in).
 */
export function composeLetter({ job, profile = {}, knowledge = null }) {
  const person = personOf(knowledge ?? { profile });
  if (!person.roles.length || !person.roles.some((r) => r.lines.length)) return null;
  const posting = { title: clean(job?.title), company: clean(job?.company), description: asInformation(plainText(job?.description ?? job?.full_description ?? ""), 8000) };
  const pick = pickerOf(`${person.version}|${analyzePosting(posting).key}|letter`);
  const ctx = checkContext(person, posting);
  const ok = (x) => x && !checkSentence(x.text, ctx);
  const seed = `${person.version}|${analyzePosting(posting).key}|letter`;
  const why = (compose("why_company", [], person, posting, pick, seed) ?? []).filter(ok);
  const strong = (compose("strong_candidate", [], person, posting, pick, seed) ?? []).filter(ok);
  if (!why.some((x) => x.kind === "open")) return null;
  const p1 = why.filter((x) => x.kind === "open" || x.kind === "about");
  const used = new Set(why.flatMap((x) => x.sources));
  const m = matchUp(person, posting);
  const ev = evidence(m, 4).filter((l) => !used.has(l.id));
  const evs = [...why.filter((x) => x.kind === "evidence")];
  ev.forEach((l) => {
    if (evs.length >= 4) return;
    const r = l.role;
    const prev = evs.length && evs[evs.length - 1].role === r;
    const clause = clauseOf(l.text, { also: prev });
    if (!clause) return;
    const plain = clauseOf(l.text);
    const same = [`${cap1(clause)}.`, `There, ${plain}.`, `${cap1(plain)} as well.`, `In the same role, ${clause}.`];
    const start3 = (t) => t.split(/\s+/).slice(0, 3).join(" ");
    const usedStarts = new Set(evs.map((x) => start3(x.text)));
    let sameNext = same[evs.length % same.length];
    for (let k = 0; k < same.length; k++) { const t = same[(k + evs.length) % same.length]; if (!usedStarts.has(start3(t))) { sameNext = t; break; } }
    const text = tidyEnd(prev ? sameNext : r.current ? `As ${aOf(r.title)} at ${r.employer}, ${clause}.` : `${evs.length ? "Before that, as" : "As"} ${aOf(r.title)} at ${r.employer}, ${clause}.`);
    const e = { kind: "evidence", text, role: r, sources: [l.id], continues: Boolean(prev), explicit: tidyEnd(`At ${r.employer}, ${plain}.`) };
    if (ok(e)) evs.push(e);
  });
  // Each "There, I ..." re-read against the sentence actually before it in the letter.
  const anchored = reanchor([...p1, ...evs], person);
  p1.splice(0, p1.length, ...anchored.slice(0, p1.length));
  const p2 = anchored.slice(p1.length);
  const close = strong.find((x) => x.kind === "close") ?? why.find((x) => x.kind === "close");
  const start = clean(profile?.earliest_start);
  const reach = [profile?.phone, profile?.email].map(clean).filter(Boolean).join(" or ");
  const p3 = [close?.text, start ? `I am available to start ${/^immediately$/i.test(start) ? "immediately" : start.toLowerCase()}.` : "", `${reach ? `I can be reached at ${reach}, and I` : "I"} would welcome the chance to talk.`].filter(Boolean).join(" ");
  const name = person.name || clean(profile?.full_name);
  const text = ["Dear Hiring Manager,", "", p1.map((x) => x.text).join(" "), "", p2.map((x) => x.text).join(" "), "", p3, "", "Thank you for your time.", "", "Sincerely,", name].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (PLACEHOLDER.test(text.replace(/^Dear Hiring Manager,/, "")) || misattributed(text, person)) return null;
  return { text, sources: [...new Set([...p1, ...p2].flatMap((x) => x.sources ?? []))] };
}

/** For tests and the benchmark: the sentences an answer is made of, before checking and sizing. */
export function __compose(question, person, posting) {
  const cls = classifyQuestion(question);
  if (!cls) return null;
  const seed = `${person.version}|${analyzePosting(posting).key}|${cls.intent}`;
  return compose(cls.intent, cls.also, person, posting, pickerOf(seed), seed);
}
