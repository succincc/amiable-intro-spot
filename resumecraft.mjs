// In-house job-specific tailoring (v2), from the verified master record only.
//
// What goes out when no model can write (quota, timeout, unusable output):
// before this, the page was the person's own lines re-ordered, with a
// summary sentence and a skills line added (tailor.mjs arrangeForPosting,
// resumerecord.mjs smartTailor). On fixtures that moved coverage by +1 of
// 49 terms: the same words, so the same coverage. What a recruiter reads in
// the first seconds — the headline, the summary, the first bullets — did
// not change much between postings. This writes those for the posting:
//
//   1. requirement lines, not just words: each essential and preferred line
//      of the posting is matched to the record by its terms AND by concept
//      (a small synonym/semantic map per family: "supervise staff" is met by
//      "Supervised two front-desk staff", "de-escalation" by "De-escalated",
//      "process improvement" by "Cut late shipments ... by rebuilding");
//   2. bullets chosen and ordered by the requirement lines they meet,
//      essential before preferred, each role keeping at least one, sized to
//      one page where the record allows;
//   3. a professional summary composed from verified facts only — the title
//      held, the years the person states (or the year the record starts),
//      the strengths the posting asks for that the record evidences, in the
//      record's own words, and the most relevant accomplishment as written;
//   4. a skills section ordered by the posting's essentials, limited to what
//      the record supports;
//   5. a headline from the titles held and the leading supported skills;
//   6. consistent tense and filler trimmed — words are only ever taken out
//      or a verb's tense changed, never a fact added.
//
// Nothing here can add a fact: every label printed must be carried by the
// record (tailor.mjs supportedBy/sourceCarries), every accomplishment is a
// record line, every title and date is the record's exactly, and the
// composed text is checked with the read-back's own claim test before it is
// returned; a sentence that would add a claim is dropped. Pure: no network,
// no model; cached by record version and posting.

import { createHash } from "node:crypto";
import { showsTerm, isNamedTerm } from "./ats.mjs";
import { postingSections, GENERIC } from "./fitrank.mjs";
import { recordAsData, recordText, analyzePosting, evidenceFor } from "./resumerecord.mjs";
import { renderResume, supportedBy, sourceCarries } from "./tailor.mjs";
import { unsupportedClaims } from "./quality.mjs";
import { stem } from "./knowledge.mjs";

const hash = (x) => createHash("sha256").update(String(x)).digest("hex").slice(0, 12);
const squash = (s) => String(s ?? "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");

/**
 * Concepts: what a posting line asks for (`ask`) and what a line of the
 * record shows (`has`), with the labels a summary or skills line may use —
 * a label is printed only when the record itself carries every word of it.
 * Families: management/operations, banking/finance, healthcare
 * administration, technology, sales/customer service, and general ones.
 */
export const CONCEPTS = [
  // management / operations
  { id: "lead", ask: /\b(lead(s|ing)?|supervis\w*|manage (a |the )?(team|staff|crew|associates)|people management|team leadership|direct reports|leadership)\b/, has: /\b(led|lead|supervis\w*|ran daily operations|managed (a |the )?\w* ?(team|staff|crew)|coached|mentored)\b/, labels: ["team leadership", "supervising staff", "leading teams", "supervision"] },
  { id: "schedule", ask: /\b(schedul\w*|shifts?|staffing|calendar|appointments?|patient flow)\b/, has: /\b(schedul\w*|shifts?|call-outs|appointments?|wait list)\b/, labels: ["scheduling", "shift scheduling", "provider scheduling"] },
  { id: "inventory", ask: /\b(inventory|stock(room)?|cycle counts?|warehous\w*|receiving|shipping|distribution|wms)\b/, has: /\b(inventory|cycle counts?|stockroom|putaway|receiving|shipments?|distribution|dock)\b/, labels: ["inventory control", "inventory management", "cycle counts", "distribution operations"] },
  { id: "vendor", ask: /\b(vendors?|suppliers?|procure\w*|purchas\w*|carriers?|negotiat\w*|contracts?)\b/, has: /\b(vendors?|carriers?|suppliers?|negotiat\w*|rate reviews?)\b/, labels: ["vendor management", "vendor relationships", "carrier negotiations"] },
  { id: "budget", ask: /\b(budget\w*|cost (control|reduction)|p&l|expenses?|financial planning|operating costs?)\b/, has: /\b(budget\w*|costs?|overtime)\b/, labels: ["budget management", "operating budget", "budgeting"] },
  { id: "kpi", ask: /\b(kpis?|metrics|reporting|reports?|dashboards?|data[- ]driven|throughput)\b/, has: /\b(kpis?|reports?|throughput|tracked|metrics)\b/, labels: ["KPI reporting", "KPIs", "reporting"] },
  { id: "improve", ask: /\b(process improvement|continuous improvement|lean|six sigma|efficien\w*|optimi[sz]\w*|streamlin\w*)\b/, has: /\b(lean|cut|reduced|rebuil\w*|improv\w*|streamlin\w*|automat\w*|introduced)\b/, labels: ["Lean", "process improvement", "continuous improvement"] },
  { id: "safety", ask: /\b(safety|osha|workplace health)\b/, has: /\b(safety|osha|lost-time)\b/, labels: ["safety", "safety programs"] },
  { id: "office", ask: /\b(office (operations|management|administration)|supplies|front office|administrative)\b/, has: /\b(office|supplies|front[- ]desk|check-in)\b/, labels: ["office operations", "front-desk operations"] },
  // banking / finance
  { id: "accounts", ask: /\b(account opening|open(ing)? (new )?accounts|service accounts|checking|savings|deposits?|consumer accounts|new accounts)\b/, has: /\b(opened|checking|savings|deposits?|accounts?)\b/, labels: ["account opening", "consumer accounts", "account servicing"] },
  { id: "compliance", ask: /\b(kyc|aml|bsa|compliance|regulat\w*|know your customer|anti-money|policies and procedures|audit)\b/, has: /\b(kyc|aml|complian\w*|procedures|hipaa|privacy|safety log)\b/, labels: ["KYC/AML procedures", "KYC", "AML", "compliance"] },
  { id: "cash", ask: /\b(cash|teller|drawer|vault|balanc\w*|transactions?)\b/, has: /\b(cash|drawer|vault|balanced|deposits?|withdrawals|night drop)\b/, labels: ["cash handling", "balancing a cash drawer"] },
  { id: "goals", ask: /\b(referrals?|cross-sell\w*|sales goals?|quotas?|targets?|revenue|upsell\w*|close|closing|pipeline|goals?)\b/, has: /\b(referral\w*|goals?|upsold|upsell\w*|top seller|quota|targets?|saved accounts)\b/, labels: ["referral goals", "upselling", "sales goals"] },
  { id: "analysis", ask: /\b(financial (analysis|modeling)|forecast\w*|pivot tables?|reconcil\w*|analy[sz]\w*|variance)\b/, has: /\b(reconcil\w*|reports?|analy[sz]\w*|no variances|excel)\b/, labels: ["reconciliation", "Excel reporting", "reporting"] },
  { id: "lending", ask: /\b(loans?|lending|mortgages?|credit|underwrit\w*)\b/, has: /\b(loans?|lending|credit)\b/, labels: ["lending referrals", "loan payments"] },
  // healthcare administration
  { id: "insurance", ask: /\b(insurance|eligibility|benefits verification|prior auth\w*|authori[sz]ations?|payers?|verif\w*)\b/, has: /\b(insurance|eligibility|authori[sz]ations?|verified)\b/, labels: ["insurance verification", "prior authorizations", "eligibility checks"] },
  { id: "registration", ask: /\b(registration|register\w*|intake|check-in|demographics?|patient access|front desk)\b/, has: /\b(regist\w*|check-in|demographics|intake|consent forms)\b/, labels: ["patient registration", "check-in", "registration"] },
  { id: "privacy", ask: /\b(hipaa|privacy|confidential\w*|phi)\b/, has: /\b(hipaa|privacy|confidential\w*)\b/, labels: ["HIPAA", "HIPAA privacy"] },
  { id: "ehr", ask: /\b(ehr|emr|epic|cerner|athena\w*|electronic (health|medical) records?|practice management system)\b/, has: /\b(ehr|emr|epic|cerner)\b/, labels: ["EHR", "Epic"] },
  { id: "billing", ask: /\b(billing|coding|icd-?10|cpt|claims?|copays?|payments?|collections?|point[- ]of[- ]service)\b/, has: /\b(billing|icd-?10|cpt|copays?|claims?|deposit|payments?)\b/, labels: ["copay collection", "billing", "ICD-10"] },
  { id: "terminology", ask: /\bmedical terminology\b/, has: /\bmedical terminology\b/, labels: ["medical terminology"] },
  // technology
  { id: "services", ask: /\b(web services|apis?|rest(ful)?|backend|back-end|microservices?|server-side|web applications?)\b/, has: /\b(web services|rest|apis?|customer portal|services)\b/, labels: ["REST web services", "web services"] },
  { id: "data", ask: /\b(sql|postgres\w*|mysql|databases?|data models?|queries|etl)\b/, has: /\b(sql|postgres\w*|database|queries|migrations)\b/, labels: ["SQL", "PostgreSQL", "databases"] },
  { id: "quality", ask: /\b(test(s|ing)?|qa|quality|code reviews?|unit tests?|test automation)\b/, has: /\b(tests?|code review|bugs)\b/, labels: ["automated tests", "code review"] },
  { id: "devops", ask: /\b(ci\/cd|ci|cd|pipelines?|deploy\w*|devops|docker|kubernetes|aws|cloud|containers?|release)\b/, has: /\b(deploy\w*|ci|pipeline|docker|aws|github actions|release process|containeri[sz]ed)\b/, labels: ["CI/CD", "deployment", "Docker", "AWS"] },
  { id: "scripting", ask: /\b(script\w*|automat\w*|powershell|bash)\b/, has: /\b(script\w*|automat\w*)\b/, labels: ["scripting", "automation", "Python scripts"] },
  { id: "support", ask: /\b(help ?desk|service desk|tickets?|troubleshoot\w*|end[- ]users?|technical support|it support|desktop support)\b/, has: /\b(help-desk|help desk|tickets?|users|laptops|accounts)\b/, labels: ["help-desk support", "ticket resolution"] },
  { id: "systems", ask: /\b(linux|windows|servers?|system administration|active directory|account administration)\b/, has: /\b(linux|servers?|account setup|accounts)\b/, labels: ["Linux", "Linux servers", "account setup"] },
  // sales / customer service
  { id: "service", ask: /\b(customer service|customer support|client service|member service|customer experience|guest service|customer-facing)\b/, has: /\b(customers?|clients?|members?|calls?|chat|walk-in)\b/, labels: ["customer service", "client service"] },
  { id: "contact", ask: /\b(call center|contact center|inbound|outbound|phone|chat|high[- ]volume|calls)\b/, has: /\b(calls?|phone|chat)\b/, labels: ["phone and chat support", "phone support", "high call volume"] },
  { id: "resolve", ask: /\b(de-?escalat\w*|resolv\w*|resolution|complaints?|retention|problem[- ]solving|issues?)\b/, has: /\b(de-escalat\w*|resolved|saved|complaints|escalat\w*)\b/, labels: ["de-escalation", "problem resolution", "complaint resolution"] },
  { id: "crm", ask: /\b(crm|salesforce|hubspot|zendesk|ticketing|case management)\b/, has: /\b(salesforce|crm|logged|cases?)\b/, labels: ["Salesforce CRM", "Salesforce", "CRM"] },
  { id: "language", ask: /\b(bilingual|spanish|second language)\b/, has: /\b(bilingual|spanish)\b/, labels: ["bilingual English/Spanish", "Spanish"] },
  { id: "satisfaction", ask: /\b(csat|satisfaction|nps|quality scores?|customer experience)\b/, has: /\b(satisfaction|surveys?)\b/, labels: ["customer satisfaction"] },
  // general
  { id: "training", ask: /\b(train\w*|onboard\w*|mentor\w*|coach\w*)\b/, has: /\b(trained|training|onboard\w*|cross-trained|mentored|coached)\b/, labels: ["training", "staff training", "onboarding"] },
  { id: "accuracy", ask: /\b(accura\w*|attention to detail|detail[- ]oriented|errors?|precision)\b/, has: /\b(accurately|no variances|reconciled|balanced)\b/, labels: ["accuracy", "accurate cash handling"] },
  { id: "excel", ask: /\b(excel|microsoft office|ms office|spreadsheets?)\b/, has: /\bexcel\b/, labels: ["Excel"] },
];

const lc = (s) => String(s ?? "").toLowerCase();
/** The concepts a line asks for (posting) or shows (record/page). */
export const asks = (line) => CONCEPTS.filter((c) => c.ask.test(lc(line))).map((c) => c.id);
export const shows = (line) => CONCEPTS.filter((c) => c.has.test(lc(line))).map((c) => c.id);
const BY_ID = new Map(CONCEPTS.map((c) => [c.id, c]));

/** The posting's duty lines that are neither essential nor preferred (bulleted lines). */
function dutyLines(description, known) {
  const seen = new Set(known.map(squash));
  return String(description ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-•*·]\s+/.test(l))
    .map((l) => l.replace(/^[-•*·]\s+/, ""))
    .filter((l) => !seen.has(squash(l)));
}

/**
 * The posting's requirement lines, each with its weight (essential 3,
 * preferred 1.5, duty 1), the analysis terms it names, and the concepts it
 * asks for. Cached with the analysis.
 */
const REQS = new Map();
export function requirementLines(job) {
  const a = analyzePosting(job);
  if (REQS.has(a.key)) return REQS.get(a.key);
  const sec = postingSections(job?.description ?? "");
  const terms = a.terms.filter((t) => t.weight >= 3 || t.named);
  const make = (line, kind) => {
    const l = lc(line);
    return { line, kind, w: kind === "essential" ? 3 : kind === "preferred" ? 1.5 : 1, terms: terms.filter((t) => l.includes(t.term.toLowerCase())).map((t) => t.term), concepts: asks(line) };
  };
  const out = [...sec.essential.map((l) => make(l, "essential")), ...sec.preferred.map((l) => make(l, "preferred")), ...dutyLines(job?.description, [...sec.essential, ...sec.preferred]).map((l) => make(l, "duty"))]
    .filter((r) => r.terms.length || r.concepts.length);
  if (REQS.size > 500) REQS.delete(REQS.keys().next().value);
  REQS.set(a.key, out);
  return out;
}

/** Whether one line (of the record or a page) meets one requirement line: by a term it names or a concept it asks for. */
export function meets(line, req) {
  const l = String(line ?? "");
  if (req.terms.some((t) => (isNamedTerm(t) ? supportedBy(l, t) : sourceCarries(l, t)) && !GENERIC.has(t.toLowerCase()))) return true;
  const s = shows(l);
  return req.concepts.some((c) => s.includes(c));
}

// ---------- wording: tense and filler (words removed or a verb's tense changed; nothing added)

const PAST = { manage: "managed", lead: "led", run: "ran", oversee: "oversaw", handle: "handled", coordinate: "coordinated", process: "processed", maintain: "maintained", build: "built", support: "supported", train: "trained", prepare: "prepared", resolve: "resolved", assist: "assisted", schedule: "scheduled", develop: "developed", create: "created", monitor: "monitored", ensure: "ensured", perform: "performed", provide: "provided", answer: "answered", greet: "greeted", open: "opened", write: "wrote", deploy: "deployed", verify: "verified", register: "registered", supervise: "supervised", negotiate: "negotiated", track: "tracked", reconcile: "reconciled", balance: "balanced", log: "logged", enter: "entered", collect: "collected", post: "posted", plan: "planned", organize: "organized", review: "reviewed", analyze: "analyzed", design: "designed", implement: "implemented", test: "tested", sell: "sold", meet: "met", direct: "directed", conduct: "conducted", serve: "served", respond: "responded", update: "updated", file: "filed", order: "ordered" };
const GERUND = Object.fromEntries(Object.entries(PAST).map(([v, p]) => [v.replace(/_$/, "").replace(/e$/, "") + "ing", p]).concat([["running", "ran"], ["planning", "planned"], ["logging", "logged"], ["setting", "set"], ["overseeing", "oversaw"]]));
const VERB_ONLY = new Set(["manage", "oversee", "handle", "coordinate", "maintain", "prepare", "resolve", "assist", "develop", "create", "monitor", "ensure", "perform", "provide", "answer", "greet", "write", "deploy", "verify", "register", "supervise", "negotiate", "reconcile", "collect", "organize", "analyze", "implement", "sell", "respond"]);
const FILLER = [/^successfully\s+/i, /^effectively\s+/i, /^duties included\s+/i, /^responsibilities included\s+/i];
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One bullet tidied: filler at its head taken out, "Responsible for
 * managing" → "Managed", a present or -ing verb at its head put in the past
 * (`past`), one full stop at the end. Never adds a word of substance.
 */
export function tidyBullet(text, { past = true } = {}) {
  let t = String(text ?? "").replace(/\s+/g, " ").trim().replace(/^[-•*–·]\s*/, "");
  for (const re of FILLER) t = t.replace(re, "");
  const resp = t.match(/^responsible for\s+(\w+)\b(.*)$/i);
  if (resp && GERUND[resp[1].toLowerCase()]) t = `${GERUND[resp[1].toLowerCase()]}${resp[2]}`;
  if (past) {
    const m = t.match(/^(\w+)\b(\s+(\S+).*)?$/);
    if (m) {
      const w = m[1].toLowerCase();
      // A head word that is only ever a verb is put in the past; one that is
      // also a noun ("Support for ...", "Process improvements ...") is left,
      // but for run/build/train followed by their object.
      const next = m[3] ?? "";
      if (GERUND[w] && m[2]) t = `${cap1(GERUND[w])}${m[2]}`;
      else if (PAST[w] && m[2] && (VERB_ONLY.has(w) || (/^(run|build|train)$/.test(w) && /^[a-z]/.test(next) && !/^(for|of|and|to|is|was|are|at|rate)$/.test(next)))) t = `${cap1(PAST[w])}${m[2]}`;
    }
  }
  t = cap1(t.replace(/[\s.;,]+$/, ""));
  return t ? `${t}.` : t;
}

// ---------- the composed parts

const listed = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const inSentence = (t) => (/[A-Z]/.test(t.slice(1)) || (/^[A-Z]/.test(t) && isNamedTerm(t)) ? t : t.toLowerCase());
/** A label in the casing the record writes it mid-sentence ("Excel", "HIPAA"), else lower case. */
const PROPER = new Map(["Excel", "Epic", "Cerner", "Salesforce", "Zendesk", "HubSpot", "QuickBooks", "Linux", "Windows", "Python", "TypeScript", "JavaScript", "Java", "Git", "Docker", "Kubernetes", "React", "PowerShell", "Tableau", "Power BI", "Lean", "Six Sigma", "Microsoft Office", "Spanish", "English", "PostgreSQL", "Node.js", "GitHub Actions"].map((x) => [x.toLowerCase(), x]));
const recordCase = (t, source) => {
  const proper = PROPER.get(String(t).toLowerCase());
  if (proper) return proper;
  const body = String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // An acronym as the record writes it ("HIPAA", "KYC/AML").
  const hit = (String(source).match(new RegExp(`(?<![A-Za-z0-9])${body}(?![a-z0-9])`, "gi")) ?? []).find((x) => /[A-Z]{2}/.test(x));
  const low = /[A-Z]{2}/.test(String(t)) ? String(t) : String(t).toLowerCase().replace(/[a-z][a-z.]+/g, (w) => PROPER.get(w) ?? w);
  return hit ?? low;
};
const asHeading = (t) => (/[A-Z]/.test(t) ? t : t.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(And|Of|For|In|With|A)\b/g, (w) => w.toLowerCase()));
const roleName = (title) => String(title ?? "").split(/\s[-–—|]\s|\s*\(|\s*,\s/)[0].replace(/\s+/g, " ").trim().slice(0, 60);
const WORD_NUM = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty";

/** The years the person states ("nine years", "6+ years"), as they wrote them; or the year their record starts. */
export function yearsOf(record) {
  const said = [record?.basics?.summary, record?.x_original].map((x) => String(x ?? "")).join("\n");
  const m = said.match(new RegExp(`\\b((?:\\d{1,2}|${WORD_NUM})\\+?)\\s+years?\\b`, "i"));
  if (m) return { phrase: `${m[1].toLowerCase()} years`, stated: true };
  const starts = (record?.work ?? []).map((w) => Number(String(w.startDate ?? "").slice(0, 4))).filter((y) => y > 1950);
  return starts.length ? { since: Math.min(...starts), stated: false } : null;
}

/** A label for a concept the record evidences, in words the record itself carries; null if none. */
function labelFor(id, source) {
  const c = BY_ID.get(id);
  if (!c) return null;
  // Strictly in the record's own words: every word of the label is a word of the record, or the same
  // stem ("supervising" by "supervised"), never a near prefix ("leadership" is not carried by "led" here).
  return c.labels.find((l) => supportedBy(source, l) && strictlyCarried(source, l)) ?? null;
}
const STRICT = new Map();
/** Every word of a label (but "and", "of"...) is a word of the source or shares its exact stem. */
export function strictlyCarried(source, label) {
  let words = STRICT.get(source);
  if (!words) {
    if (STRICT.size > 50) STRICT.clear();
    const ws = new Set(lc(source).split(/[^a-z0-9+#]+/).filter(Boolean));
    words = { ws, stems: new Set([...ws].map(stem)) };
    STRICT.set(source, words);
  }
  return lc(label).split(/[^a-z0-9+#]+/).filter((w) => w && !["and", "of", "a", "the", "in", "for", "with"].includes(w)).every((w) => words.ws.has(w) || words.stems.has(stem(w)));
}

const titleWords = (t) => lc(t).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["and", "the", "for", "senior", "junior", "lead", "associate"].includes(w));
const similarity = (a, b) => { const x = new Set(titleWords(a)); const y = titleWords(b); return y.filter((w) => x.has(w)).length / Math.max(1, Math.min(x.size, y.length)); };

const CACHE = new Map();
const LINE_CACHE = new Map();
const REQ_FILLER = new Set(["experience", "years", "year", "strong", "skills", "knowledge", "working", "ability", "excellent", "with", "including", "preferred", "required", "plus", "proficiency", "track", "record", "similar", "another", "least", "minimum", "equivalent", "related", "relevant", "environment"]);

/**
 * The tailored resume for one posting, composed in-house.
 * Returns { data, text, version, summaryReqs, strengths, ms, cached } or null
 * when the record has no roles to work from.
 */
export function craftResume(record, job, profile = {}, { maxPageLines = 50 } = {}) {
  const t0 = process.hrtime.bigint();
  const base = recordAsData(record);
  if (!base.experience.length || !String(job?.description ?? "").trim()) return null;
  const analysis = analyzePosting(job);
  const key = `${record?.meta?.version}|${analysis.key}|${squash(profile?.full_name)}`;
  if (CACHE.has(key)) return { ...CACHE.get(key), cached: true, ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10 };
  // The person's target role (basics.label) is what they want, not what they have done: it is never
  // evidence ("Shift Supervisor" wanted does not support "supervision").
  const evRecord = { ...record, basics: { ...(record?.basics ?? {}), label: "" } };
  const source = recordText(evRecord);
  const reqs = requirementLines(job);
  const ev = evidenceFor(evRecord, analysis);
  // A skill from the posting is listed only when the record names it (its own words, by stem for plain
  // words), not by a looser proof ("Trained new hires" is not "Hiring").
  const flatSrc = lc(source).replace(/[-_/]+/g, " ");
  const byName = (t) => (isNamedTerm(t) ? new RegExp(`(^|[^a-z0-9])${lc(t).replace(/[-_/]+/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(flatSrc) : sourceCarries(source, t));

  // Each record line's concepts: per record version, reused for every posting.
  const lineConcepts = (text) => {
    const k = `${record?.meta?.version}|${text}`;
    if (!LINE_CACHE.has(k)) {
      if (LINE_CACHE.size > 5000) LINE_CACHE.clear();
      LINE_CACHE.set(k, shows(text));
    }
    return LINE_CACHE.get(k);
  };
  const lineMeets = (text, r) => r.terms.some((t) => !GENERIC.has(t.toLowerCase()) && (isNamedTerm(t) ? supportedBy(text, t) : sourceCarries(text, t))) || r.concepts.some((c) => lineConcepts(text).includes(c));
  const jobTitleWords = titleWords(job?.title);
  const score = (text) => {
    let s = 0;
    for (const r of reqs) if (lineMeets(text, r)) s += r.w;
    if (/\d/.test(text)) s += 0.5;
    if (jobTitleWords.some((w) => lc(text).includes(w))) s += 0.5;
    return s;
  };

  // Roles: every role on the record stays (no gaps are made), most recent first as the record has them.
  const latest = (d) => (/present|current|now/i.test(String(d)) ? 9999 : Math.max(0, ...(String(d).match(/(19|20)\d{2}/g) ?? []).map(Number)));
  const roles = base.experience.map((e, i) => {
    const current = /present|current|now/i.test(String(e.dates ?? ""));
    const scored = (e.bullets ?? []).map((b, k) => ({ b, k, s: score(b) })).sort((x, y) => y.s - x.s || x.k - y.k);
    return { e, i, current, scored, weight: scored.slice(0, 3).reduce((n, o) => n + o.s, 0) + 2 * similarity(job?.title, e.title) };
  }).sort((x, y) => latest(y.e.dates) - latest(x.e.dates) || x.i - y.i);
  const mostRecent = roles[0];
  const keepRoles = roles.slice(0, 4);
  const leftOff = roles.length - keepRoles.length;

  // Bullets: most relevant first; caps by recency and relevance; at least one per role.
  const caps = keepRoles.map((r, n) => (n === 0 ? 5 : n === 1 ? 4 : 3));
  // Greedy over the page, most recent role first: each next bullet is the one that meets the most
  // requirement lines the page does not meet yet (then by its own score), so three bullets on one
  // requirement do not crowd out another the person also meets; a role may take one bullet over its
  // cap when that bullet meets a requirement nothing else on the page does.
  const met = new Set();
  // The words of the essential and preferred lines the record itself carries ("overtime" in "Labor
  // scheduling and overtime control"): a line met by one bullet can still leave a word of it no
  // bullet shows, so each such word not yet on the page counts toward the next choice too.
  const reqSecs = postingSections(job?.description ?? "");
  const reqWords = [...new Set([...reqSecs.essential, ...reqSecs.preferred, ...reqs.filter((r) => r.kind !== "duty").map((r) => r.line)].flatMap((l) => lc(l).split(/[^a-z0-9+#]+/)).filter((w) => w.length >= 4 && !GENERIC.has(w) && !REQ_FILLER.has(w) && sourceCarries(source, w)))];
  const metWords = new Set();
  const chosen = keepRoles.map((r, n) => {
    const left = [...r.scored];
    const picked = [];
    const gainOf = (o) => reqs.reduce((g, q, qi) => g + (!met.has(qi) && lineMeets(o.b, q) ? q.w : 0), 0) + 0.75 * reqWords.filter((w) => !metWords.has(w) && sourceCarries(o.b, w)).length;
    while (left.length) {
      let best = 0, bestGain = -1;
      left.forEach((o, i) => { const g = gainOf(o) + 0.25 * o.s; if (g > bestGain) { best = i; bestGain = g; } });
      const fresh = gainOf(left[best]);
      if (picked.length >= caps[n] && !(fresh > 0 && picked.length < caps[n] + 1)) break;
      if (picked.length >= (n === 0 ? 3 : 1) && left[best].s <= 0 && r.scored.length > 3) break;
      const [o] = left.splice(best, 1);
      picked.push(o);
      reqs.forEach((q, qi) => { if (lineMeets(o.b, q)) met.add(qi); });
      for (const w of reqWords) if (sourceCarries(o.b, w)) metWords.add(w);
    }
    return picked;
  });
  // A requirement word the record carries that no chosen bullet shows yet ("overtime"), where an unchosen
  // bullet of a kept role shows it: that bullet joins its role, ahead of the trimmer.
  for (const w of reqWords) {
    if (metWords.has(w)) continue;
    let at = -1, pick = null;
    keepRoles.forEach((r, n) => { if (pick) return; const o = r.scored.find((x) => !chosen[n].includes(x) && sourceCarries(x.b, w)); if (o) { at = n; pick = o; } });
    if (!pick) continue;
    chosen[at].push({ ...pick, s: pick.s + 1 });
    for (const x of reqWords) if (sourceCarries(pick.b, x)) metWords.add(x);
  }
  // Present tense kept only where the current role's own lines are mostly present tense.
  const presentRole = (r) => r.current && r.scored.filter((o) => PAST[lc(o.b.split(/\s/)[0])]).length > r.scored.length / 2;

  // The summary: identity, years, the strengths asked for, an accomplishment, the target.
  const held = String(mostRecent.e.title ?? "").trim();
  const bestTitled = [...roles].sort((x, y) => similarity(job?.title, y.e.title) - similarity(job?.title, x.e.title) || latest(y.e.dates) - latest(x.e.dates))[0];
  const asked = new Map(); // concept/term label -> weight, in the order the posting weighs them
  const addLabel = (label, w, req) => {
    if (!label) return;
    const k = squash(label);
    const had = asked.get(k);
    if (!had) asked.set(k, { label, w, reqs: new Set([req]) });
    else { had.w += w; had.reqs.add(req); }
  };
  reqs.forEach((r, ri) => {
    // Named terms the record supports, in the posting's words; then concepts, in the record's words.
    for (const t of r.terms) if ((isNamedTerm(t) || t.includes(" ")) && byName(t) && !GENERIC.has(t.toLowerCase())) addLabel(t, r.w + 0.5, ri);
    for (const c of r.concepts) if (base.experience.some((e) => (e.bullets ?? []).some((b) => lineConcepts(b).includes(c))) || shows(source).includes(c)) addLabel(labelFor(c, source), r.w, ri);
  });
  const ranked = [...asked.values()].sort((a, b) => b.w - a.w);
  // One label per requirement line first, so the summary speaks to more lines rather than one line twice.
  const pickLabels = (n, skip = new Set()) => {
    const out = [];
    const used = new Set(skip);
    for (const x of ranked) {
      if (out.length >= n) break;
      if ([...x.reqs].every((r) => used.has(r)) && out.length < ranked.length - 1) continue;
      if (out.some((o) => squash(o).includes(squash(x.label)) || squash(x.label).includes(squash(o)))) continue;
      out.push(x.label);
      for (const r of x.reqs) used.add(r);
    }
    return { out, used };
  };
  const first = pickLabels(3);
  const second = pickLabels(2, first.used);
  const strengths = first.out.map((l) => recordCase(l, source));
  // A second-sentence strength already said in the first ("Excel" after "Excel reporting") is not said twice.
  const more = second.out.filter((l) => !first.out.some((f) => squash(f).includes(squash(l)) || squash(l).includes(squash(f)))).map((l) => recordCase(l, source));
  const yrs = yearsOf(record);
  const domain = strengths.length ? listed(strengths) : "";
  const s1 = !held ? "" : yrs?.stated
    ? `${held} with ${yrs.phrase} of experience${domain ? ` in ${domain}` : ""}.`
    : yrs?.since ? `${held} whose experience since ${yrs.since}${domain ? ` spans ${domain}` : ""}.` : `${held}${domain ? ` experienced in ${domain}` : ""}.`;
  // The most relevant accomplishment, as the person wrote it: a figure where there is one.
  const top = keepRoles.flatMap((r, n) => chosen[n].map((o) => ({ ...o, r }))).sort((a, b) => (b.s + (/\d/.test(b.b) ? 1 : 0)) - (a.s + (/\d/.test(a.b) ? 1 : 0)))[0];
  let s2 = "";
  if (top && top.s > 0) {
    const line = tidyBullet(top.b, { past: true }).replace(/\.$/, "");
    const lower = /^[A-Z][a-z]/.test(line) && !isNamedTerm(line.split(/\s/)[0]) ? line.charAt(0).toLowerCase() + line.slice(1) : line;
    s2 = top.r === mostRecent ? `Recent highlight: ${lower}.` : `As ${String(top.r.e.title ?? "").trim()}, ${lower}.`;
  }
  // The posting's title is the employer's text: named on the page only when it reads as a plain job title.
  const target = ((t) => (/^[A-Za-z][A-Za-z &/.'-]{1,58}$/.test(t) && t.split(/\s+/).length <= 6 ? t : ""))(roleName(job?.title));
  const secs = postingSections(job?.description ?? "");
  const wantsDegree = [...secs.essential, ...secs.preferred].some((l) => /\b(bachelor'?s?|degree|associate'?s|diploma|b\.?s\.?|b\.?a\.?|ged)\b/i.test(l));
  const school = (base.education ?? []).find((e) => e.degree);
  const s4 = wantsDegree && school ? `Holds ${/^(a|an|the)\s/i.test(school.degree) || /^(associate|bachelor|master|high)/i.test(school.degree) ? `a${/^associate/i.test(school.degree) ? "n" : ""} ` : ""}${school.degree}.` : "";
  const sameFamily = similarity(job?.title, held) > 0 || similarity(job?.title, bestTitled?.e?.title) > 0;
  const s3 = more.length && target
    ? `${sameFamily ? "Also brings" : "Brings transferable strengths in"} ${listed(more)} to the ${target} role.`
    : "";
  // Where the posting meets little of the record by name, the person's own opening sentence leads instead.
  const own1 = String(record?.basics?.summary ?? "").split(/(?<=[.!?])\s+/)[0]?.trim() ?? "";
  // The person's own opening also leads where it carries more of the posting's requirement words
  // than the composed one ("six years in consumer banking"), as long as it is a sentence, not a page.
  const carriesReq = (t) => reqWords.filter((w) => sourceCarries(t, w)).length;
  // ...or where it carries words of the posting that nothing else chosen for the page does ("banking",
  // "grocery", "high-volume"): the person's own sentence, so nothing is claimed that they did not write.
  const postingWords = new Set(lc(job?.description).split(/[^a-z0-9+#-]+/).filter((w) => w.length >= 4 && !GENERIC.has(w) && !REQ_FILLER.has(w)));
  const pageSoFar = lc([s1, ...chosen.flat().map((o) => o.b)].join(" "));
  const ownAdds = [...new Set(lc(own1).split(/[^a-z0-9+#-]+/))].filter((w) => postingWords.has(w) && !pageSoFar.includes(w)).length;
  const ownLeads = own1.length > 40 && own1.length <= 320 && (carriesReq(own1) > carriesReq(s1) || ownAdds > 0);
  const lead1 = (strengths.length < 2 && own1.length > 40) || ownLeads ? own1 : s1;
  // A sentence that would put a claim on the page the record does not hold is dropped (the read-back's own test).
  const okSentence = (s) => s && unsupportedClaims(s, [source, job?.title, job?.company].join("\n")).length === 0;
  const summary = [lead1, s2, s4, s3].filter(okSentence).join(" ");

  // Skills: what the posting asks for that the record supports, essential first; then the person's own list.
  const order = { essential: 0, preferred: 1, general: 2 };
  const relevant = ev.supported
    .filter((t) => (t.named || t.term.includes(" ")) && !GENERIC.has(t.term.toLowerCase()) && byName(t.term))
    .sort((a, b) => order[a.section] - order[b.section] || b.weight - a.weight)
    .map((t) => recordCase(t.term, source));
  const own = Object.values(base.skills ?? {}).flatMap((v) => String(v).split(/\s*,\s*/)).map((x) => x.trim()).filter(Boolean);
  const ownScored = own.map((s, n) => ({ s, n, w: reqs.reduce((a, r) => a + (lineMeets(s, r) ? r.w : 0), 0) })).sort((a, b) => b.w - a.w || a.n - b.n);
  const seen = [];
  const dedupe = (x) => {
    const k = squash(x);
    if (!k || seen.some((y) => y === k || (y.length > 3 && k.includes(y)) || (k.length > 3 && y.includes(k)))) return false;
    seen.push(k);
    return true;
  };
  const lead = [...relevant.map(asHeading), ...ownScored.filter((o) => o.w > 0).map((o) => o.s)].filter(dedupe).slice(0, 9);
  const rest = ownScored.filter((o) => o.w === 0).map((o) => o.s).filter(dedupe).slice(0, 6);
  const skills = {};
  if (lead.length) skills["Relevant to this role"] = lead.join(", ");
  if (rest.length) skills["Additional"] = rest.join(", ");

  // Headline: the titles held (the one nearest the posting first) and the leading supported skills.
  const titles = [...new Set([bestTitled?.e?.title, held].filter(Boolean).map((t) => String(t).trim()))].slice(0, 2);
  let top3 = lead.slice(0, 3);
  while (top3.length && `${titles.join(" · ")} | ${top3.join(" · ")}`.length > 110) top3 = top3.slice(0, -1);
  const headline = `${titles.join(" · ")}${top3.length ? ` | ${top3.join(" · ")}` : ""}`;

  // Experience: the chosen bullets, tidied, roles in date order; one page where the record allows.
  let experience = keepRoles.map((r, n) => ({ company: r.e.company, title: r.e.title, dates: r.e.dates, bullets: chosen[n].map((o) => tidyBullet(o.b, { past: !presentRole(r) })), _s: chosen[n].map((o) => o.s) }));
  const lineCount = (exp) => 4 + Math.ceil(summary.length / 95) + 2 + Object.keys(skills).length + 1 + exp.reduce((n, e) => n + 2 + e.bullets.reduce((m, b) => m + Math.ceil(b.length / 100), 0), 0) + 2 + (base.education?.length ?? 0) + (base.certifications?.length ? 2 + base.certifications.length : 0);
  let trimmed = 0;
  while (lineCount(experience) > maxPageLines) {
    // The least relevant bullet of the oldest role that still has more than one.
    let at = -1, worst = Infinity, idx = -1;
    experience.forEach((e, n) => {
      if (e.bullets.length <= (n === 0 ? 2 : 1)) return;
      const k = e._s.length - 1;
      const s = e._s[k] - n * 0.01;
      if (s < worst) { worst = s; at = n; idx = k; }
    });
    if (at < 0) break;
    experience[at].bullets.splice(idx, 1);
    experience[at]._s.splice(idx, 1);
    trimmed++;
  }
  experience = experience.map(({ _s, ...e }) => e);

  const data = { headline, summary, skills, experience, education: base.education, certifications: base.certifications };
  const text = renderResume(data, profile);
  const summaryReqs = reqs.filter((r) => lineMeets(summary, r)).length;
  const result = {
    data, text, version: hash(text), strengths, summaryReqs, reqs: reqs.length, leftOff, trimmed,
    moved: roles.reduce((n, r) => n + r.scored.filter((o, k) => o.k !== k).length, 0),
    family: analysis.family, cached: false,
  };
  if (CACHE.size > 500) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, result);
  return { ...result, ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10 };
}

export function resetCraftCaches() {
  CACHE.clear();
  LINE_CACHE.clear();
  REQS.clear();
}

/**
 * Semantic alignment of one page to one posting (0–100), embedding-free:
 * of the posting's requirement lines the RECORD can meet (by a supported
 * term or an evidenced concept), how well the page shows each, weighted by
 * the line's importance (essential 3, preferred 1.5, duty 1) and by where on
 * the page the best evidence sits (lines in the top third count 1, falling
 * to 0.4 at the foot), because a screener reads top-down and briefly. Also
 * returns the share of the record-supported essential TERMS (ats.mjs, not
 * this file's concepts) shown in the top third — an independent check.
 * This system's own estimate for comparing versions, never an employer's.
 */
export function alignment(pageText, record, job) {
  const reqs = requirementLines(job);
  const source = recordText(record);
  const page = String(pageText ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const n = page.length;
  const pos = (i) => (i < n / 3 ? 1 : 1 - 0.6 * ((i - n / 3) / Math.max(1, n - n / 3)));
  let got = 0, want = 0, essMet = 0, essAll = 0, prefMet = 0, prefAll = 0;
  for (const r of reqs) {
    const meetable = r.terms.some((t) => !GENERIC.has(t.toLowerCase()) && supportedBy(source, t)) || r.concepts.some((c) => shows(source).includes(c));
    if (!meetable) continue;
    want += r.w;
    let best = 0;
    page.forEach((l, i) => { if (best < pos(i) && meets(l, r)) best = pos(i); });
    got += r.w * best;
    if (r.kind === "essential") { essAll++; if (best > 0) essMet++; }
    if (r.kind === "preferred") { prefAll++; if (best > 0) prefMet++; }
  }
  const analysis = analyzePosting(job);
  const ess = evidenceFor(record, analysis).supported.filter((t) => t.section === "essential");
  const topThird = page.slice(0, Math.ceil(n / 3)).join("\n");
  const topShown = ess.filter((t) => showsTerm(topThird, t.term) || supportedBy(topThird, t.term)).length;
  return {
    score: want ? Math.round((100 * got) / want) : null,
    essentialLines: [essMet, essAll], preferredLines: [prefMet, prefAll],
    topThirdEssentialTerms: [topShown, ess.length],
  };
}

/** How specific a summary is to the posting: requirement lines it speaks to (term or concept), and whether it names the target. */
export function summarySpecificity(text, job) {
  const lines = String(text ?? "").split("\n");
  const at = lines.findIndex((l) => l.trim() === "SUMMARY");
  const summary = at >= 0 ? (lines[at + 1] ?? "") : "";
  const reqs = requirementLines(job);
  return { lines: reqs.filter((r) => r.kind !== "duty" && meets(summary, r)).length, of: reqs.filter((r) => r.kind !== "duty").length, words: (summary.match(/\S+/g) ?? []).length, summary };
}
