/**
 * Generated search titles, ranked (the owner's decision 3 of 1 Dec 2026).
 *
 * titles.server.ts suggestTitles reads capabilities off the whole resume and
 * expands each into a list of roles: a single word anywhere ("support",
 * "account", "schedul", "report") brought in a whole family, so the mock
 * journey's personal banker was given "Help Desk Technician" and its medical
 * office administrator "Warehouse Supervisor", 18 to 33 titles each when
 * they had typed two. Every saved title widens what is read and scored.
 *
 * Here each generated title is ranked against what the person has shown:
 *
 *   their own      a title they hold or held, typed, or named as their
 *                  target role                                    -> kept
 *   relevance      a significant word shared with one of those (Operations
 *                  Supervisor beside Operations Manager)            +3
 *   family         the same family of work as one of those (resumecraft.mjs
 *                  CONCEPTS' families: management/operations, banking/
 *                  finance, healthcare administration, technology, sales/
 *                  customer service, and the general ones)          +2
 *   transferable   a family next to one of theirs (customer service beside
 *                  sales; office administration beside healthcare
 *                  administration)                                  +1
 *   evidence       a significant word of the title in the resume itself +1
 *
 * Kept (saved as search titles): their own; every title of their own family
 * of work; and a title of a family next to theirs that the resume itself
 * names (transferable skills shown, not assumed). Offered (one press adds it): the
 * rest of their family and the next ones, and a title that only shares a
 * word with theirs. Off-family: anything else, never saved. The kept titles always include the
 * person's own and those closest to them, so the postings those match are
 * never lost (the volume floor); what goes is what no part of their record
 * points to.
 *
 * Pure: no imports, nothing read or written. Node reads it as it is
 * (setupcount.mjs measures production with it).
 */

export type Family =
  | "healthcare"
  | "banking"
  | "accounting"
  | "finance"
  | "technology"
  | "data"
  | "logistics"
  | "operations"
  | "office"
  | "service"
  | "sales"
  | "people"
  | "marketing";

/** The families of work a title belongs to, by its words. A title may be in more than one. */
const FAMILY_RULES: Array<[Family, RegExp]> = [
  [
    "healthcare",
    /\b(patient|medical|health|clinic\w*|pharmac\w*|dental|hospital|nurs\w*|care coordinator)\b/i,
  ],
  [
    "banking",
    /\b(bank\w*|teller|loan\w*|mortgage|credit|branch manager|member services|financial services representative|underwrit\w*)\b/i,
  ],
  [
    "accounting",
    /\b(accounting|accountant|bookkeep\w*|payable|receivable|payroll|billing|audit\w*|tax)\b/i,
  ],
  ["finance", /\b(financial analyst|finance|budget|treasury|revenue|cost analyst|fp&a)\b/i],
  [
    "technology",
    /\b(software|developer|engineer|devops|database|programmer|it support|help ?desk|service desk|technical support|application support|systems analyst|qa|solutions|implementation consultant|technical account|full stack|frontend|backend|web)\b/i,
  ],
  [
    "data",
    /\b(data|analytics|insights|reporting analyst|business intelligence|research analyst|performance analyst)\b/i,
  ],
  [
    "logistics",
    /\b(warehouse|inventory|logistic\w*|supply chain|fulfillment|distribution|procurement|transportation|demand planner|shipping|receiving|dispatch\w*)\b/i,
  ],
  [
    "operations",
    /\b(operations|general manager|store manager|assistant manager|shift supervisor|site supervisor|department manager|team lead|program manager|project manager|branch manager)\b/i,
  ],
  [
    "office",
    /\b(office|administrat\w*|executive assistant|receptionist|front desk|data entry|records|clerk|scheduling|program coordinator|project coordinator|operations coordinator)\b/i,
  ],
  [
    "service",
    /\b(customer|client|member services|call center|contact center|success|experience manager|onboarding|patient access)\b/i,
  ],
  [
    "sales",
    /\b(sales|account executive|account manager|account coordinator|business development|territory|key account|retail|cashier|store associate)\b/i,
  ],
  [
    "people",
    /\b(recruit\w*|talent|hr|human resources|people operations|staffing|workforce|training|trainer|learning|instructional|enablement)\b/i,
  ],
  [
    "marketing",
    /\b(marketing|social media|content|brand|seo|copywriter|campaign|communications|community manager)\b/i,
  ],
];

/** Families next to each other: what one has done carries over to the other. */
const NEXT_TO: Record<Family, Family[]> = {
  healthcare: ["office", "service"],
  banking: ["service", "sales", "accounting"],
  accounting: ["finance", "office", "banking"],
  finance: ["accounting", "data"],
  technology: ["data", "service"],
  data: ["technology", "finance", "accounting", "operations"],
  logistics: ["operations"],
  operations: ["logistics", "office", "people", "data"],
  office: ["healthcare", "operations", "service", "people"],
  service: ["sales", "office", "healthcare", "banking"],
  sales: ["service", "marketing", "banking"],
  people: ["office", "operations"],
  marketing: ["sales"],
};

/** Words of a title that say nothing of the kind of work. */
const GENERIC = new Set([
  "manager",
  "management",
  "assistant",
  "associate",
  "specialist",
  "coordinator",
  "representative",
  "rep",
  "senior",
  "junior",
  "lead",
  "analyst",
  "officer",
  "clerk",
  "technician",
  "executive",
  "administrator",
  "supervisor",
  "director",
  "head",
  "staff",
  "team",
  "general",
  "principal",
  "intern",
  "trainee",
  "and",
  "the",
  "of",
  "for",
  "sr",
  "jr",
  "ii",
  "iii",
  "iv",
  "level",
  "entry",
  "remote",
  "hybrid",
  "part",
  "time",
  "full",
  // A resume's own headings and words about the search, not the work.
  "experience",
  "summary",
  "skills",
  "education",
  "years",
]);

/** The resume as evidence of work done: without an availability or objective section, which says what they want. */
function workText(resume: string): string {
  const lines = String(resume ?? "").split(/\r?\n/);
  const out: string[] = [];
  let skip = false;
  for (const l of lines) {
    const h = l.trim();
    if (/^(availability|objective|career objective|desired|preferences)\b[\s:]*$/i.test(h)) {
      skip = true;
      continue;
    }
    if (skip && /^[A-Z][A-Z &/]{2,40}:?$/.test(h)) skip = false;
    if (!skip) out.push(l);
  }
  return out.join("\n");
}

const norm = (t: string) =>
  String(t ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The words of a title that name the work. */
export function significantWords(title: string): string[] {
  return norm(title)
    .split(" ")
    .filter((w) => w.length >= 3 && !GENERIC.has(w));
}

const ENDINGS = new Set(["s", "es", "er", "ers", "ing", "ed", "ion", "ions", "al"]);

/**
 * Whether two words are the same word: one the other's stem (bank / banker),
 * or sharing most of a long stem (administrative / administrator).
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  // One the other with an ending (bank / banker, operation / operations), not
  // a different word on the same stem (account / accountant).
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  if (long.startsWith(short) && ENDINGS.has(long.slice(short.length))) return true;
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n >= 8;
}

/** The families a title belongs to. */
export function familiesOf(title: string): Family[] {
  const t = String(title ?? "");
  return FAMILY_RULES.filter(([, re]) => re.test(t)).map(([f]) => f);
}

/**
 * The job titles a resume shows held, from roles.ts rolesFrom's titles ("Title,
 * Company (Place)" or "Title at Company"): the title part only.
 */
export function heldTitles(roleTitles: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const r of roleTitles ?? []) {
    const t = String(r ?? "")
      .split(/,| at | @ | - | – | \| /)[0]!
      .replace(/\s+/g, " ")
      .trim();
    if (t && t.length <= 80 && !out.some((x) => norm(x) === norm(t))) out.push(t);
  }
  return out;
}

/**
 * The titles a resume shows held, read straight off its lines (a line that
 * starts with a title and goes on with a comma and a year range). For
 * callers without roles.ts (setupcount.mjs); the panel passes rolesFrom's.
 */
export function plainRoles(resume: string): string[] {
  const out: string[] = [];
  for (const line of String(resume ?? "").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z][A-Za-z/&.' -]{2,60}?)\s*(,| at | - | – )\s*.*\b(19|20)\d{2}\b/.exec(
      line,
    );
    const degree =
      /^(b\.?\s?[as]\.?|m\.?\s?[sab]\.?|a\.?\s?a\.?\s?s?\.?|ph\.?\s?d|high school|bachelor|master|associate of|diploma|certificate|ged)\b/i;
    if (m && significantWords(m[1]!).length && !degree.test(m[1]!.trim())) out.push(m[1]!.trim());
  }
  return heldTitles(out);
}

export type RankedTitle = { title: string; score: number; why: string[]; families: Family[] };
export type TitleRanking = {
  kept: string[];
  offered: string[];
  off: string[];
  detail: RankedTitle[];
};

/**
 * Rank generated titles against the person's own. `candidates` are the
 * generated titles (suggestTitles); `held` the titles of jobs they hold or
 * held; `typed` the titles they typed themselves; `targetRole` the profile's
 * target role. The person's own titles are always kept, first.
 */
export function rankTitles({
  resume,
  candidates,
  held = [],
  typed = [],
  targetRole = null,
}: {
  resume: string;
  candidates: string[];
  held?: string[];
  typed?: string[];
  targetRole?: string | null;
}): TitleRanking {
  const own = [...typed, ...held, ...(targetRole ? [targetRole] : [])]
    .map((t) => String(t ?? "").trim())
    .filter(Boolean);
  const ownWords = [...new Set(own.flatMap(significantWords))];
  const ownFamilies = new Set(own.flatMap(familiesOf));
  const nextFamilies = new Set(
    [...ownFamilies].flatMap((f) => NEXT_TO[f] ?? []).filter((f) => !ownFamilies.has(f)),
  );
  const resumeWords = new Set(
    norm(workText(resume))
      .split(" ")
      .filter((w) => w.length >= 3 && !GENERIC.has(w)),
  );

  // Nothing of their own to rank against (no title held, typed or named):
  // every generated title is kept, as before, rather than none.
  if (!own.length) {
    const all = [...new Set((candidates ?? []).map((t) => String(t ?? "").trim()).filter(Boolean))];
    return {
      kept: all,
      offered: [],
      off: [],
      detail: all.map((title) => ({
        title,
        score: 0,
        why: ["nothing of their own to rank against"],
        families: familiesOf(title),
      })),
    };
  }
  const seen = new Set<string>();
  const detail: RankedTitle[] = [];
  const kept: string[] = [];
  const offered: string[] = [];
  const off: string[] = [];
  for (const t of own) {
    if (seen.has(norm(t))) continue;
    seen.add(norm(t));
    kept.push(t);
    detail.push({ title: t, score: 99, why: ["their own"], families: familiesOf(t) });
  }
  for (const raw of candidates ?? []) {
    const t = String(raw ?? "").trim();
    if (!t || seen.has(norm(t))) continue;
    seen.add(norm(t));
    const words = significantWords(t);
    const fams = familiesOf(t);
    const why: string[] = [];
    let score = 0;
    if (words.some((w) => ownWords.some((o) => sameWord(w, o)))) {
      score += 3;
      why.push("shares a word with their own titles");
    }
    const same = fams.some((f) => ownFamilies.has(f));
    const next = !same && fams.some((f) => nextFamilies.has(f));
    if (same) {
      score += 2;
      why.push("same family of work");
    } else if (next) {
      score += 1;
      why.push("a family next to theirs");
    }
    const inResume = (w: string) => [...resumeWords].some((r) => sameWord(w, r));
    const evidence = words.some(inResume);
    // A family next to theirs is kept only where the resume names every word of the title.
    const shown = words.length > 0 && words.every(inResume);
    if (evidence) {
      score += 1;
      why.push("named in the resume");
    }
    detail.push({ title: t, score, why, families: fams });
    // Kept only within their own family or the next one: a shared word alone
    // ("service" in Service Desk Analyst beside Customer Service
    // Representative) is offered, never saved.
    if (same || (next && shown)) kept.push(t);
    else if (score >= 1 && (same || next || why[0] === "shares a word with their own titles"))
      offered.push(t);
    else off.push(t);
  }
  return { kept, offered, off, detail };
}
