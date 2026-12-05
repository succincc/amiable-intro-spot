// ============================================================================
// answerpath.ts: the panel's copy of the engine's answer path (answerpath.mjs)
// where the review needs it, so that one answer of the person's is asked
// once for every wording and every employer it settles.
//
//  - Prior employment, in every wording Workday and the rest use ("employed
//    by X or any of its companies", "with us as a Former Employee,
//    Contingent Worker...", "otherwise provided services to X"): one item,
//    the statement resume_complete, wherever the narrower reading
//    (questionnaire.ts statementFor) does not already make it one. Settled
//    "No" only where the person said their resume lists every employer and
//    it names none of this employer's names; a question about the
//    employer's other companies only where they said so in the wording that
//    asks of the larger company (GROUP_WORDING_AT).
//  - A relative at this employer: one item, the statement "relatives".
//  - A citizenship of the countries a form lists: one item, the statement
//    "other_citizenship", where the citizenship on file is not among them.
//
// Pure. Held to the engine by src/lib/answerpath.test.ts on
// loadtest/answer-path.json. The database's own copy of the statements
// (question_statement) still reads the narrower wordings; the applier's
// round puts back the postings these settle (answerback.mjs).
// ============================================================================
import { conditionsOf, questionKey } from "./questionnaire.ts";
import { priorPhraseQuestion } from "./formintel.ts";

export const GROUP_WORDING_AT = "2026-11-30T14:00:00Z";

export const MORE_STATEMENT_LABELS: Record<string, string> = {
  relatives:
    "Does a relative or a member of your household work for any employer you apply to through ApplyNow? (Answer Yes if you are not sure: each employer's question then comes to you.)",
  other_citizenship:
    "Do you hold the citizenship of any country other than the one in your profile?",
  licences_complete:
    "Does your resume list every professional licence, registration and certification you hold (for example a state insurance licence or a FINRA registration)?",
};

/** As answerpath.mjs EMPLOYER_FAMILIES, word for word (answerpath.test.ts). */
export const EMPLOYER_FAMILIES: string[][] = [
  ["pricewaterhousecoopers", "pwc"],
  ["ernst and young", "ey"],
  ["kpmg"],
  ["deloitte"],
  ["m and t bank", "m and t", "manufacturers and traders trust", "wilmington trust"],
  ["elevance health", "anthem", "carelon", "wellpoint"],
  ["meta platforms", "meta", "facebook", "instagram", "whatsapp"],
  ["alphabet", "google", "youtube", "waymo"],
  ["jpmorgan chase", "jpmorgan", "jp morgan", "chase bank", "jp morgan chase"],
  ["bank of america", "merrill lynch", "merrill"],
  ["unitedhealth group", "unitedhealthcare", "united healthcare", "optum"],
  ["cvs health", "cvs pharmacy", "cvs", "aetna", "caremark"],
  ["cigna", "the cigna group", "evernorth", "express scripts"],
  ["amazon", "amazon web services", "aws", "whole foods market", "whole foods", "zappos"],
  ["walmart", "sams club", "sam s club"],
  ["kroger", "ralphs", "fred meyer", "harris teeter", "king soopers", "smiths food and drug"],
  ["albertsons", "safeway", "vons", "jewel osco", "acme markets", "shaws"],
  ["ahold delhaize", "stop and shop", "food lion", "giant food", "hannaford"],
  ["marriott", "marriott international", "starwood", "sheraton", "westin", "ritz carlton"],
  ["yum brands", "taco bell", "kfc", "pizza hut"],
  ["pepsico", "frito lay", "quaker oats", "gatorade"],
  ["microsoft", "linkedin", "github"],
  ["oracle", "cerner"],
  ["salesforce", "slack technologies", "tableau"],
  ["ibm", "red hat"],
  ["citigroup", "citi", "citibank"],
  ["morgan stanley", "e trade", "etrade"],
  ["raytheon", "rtx", "pratt and whitney", "collins aerospace"],
  ["booz allen hamilton", "booz allen"],
  ["lockheed martin"],
  ["wells fargo"],
  ["capital one"],
  ["humana"],
  ["hca healthcare", "hca"],
  ["state farm"],
  ["allstate"],
];

const FIRM_NOISE = new Set([
  "the", "and", "of", "inc", "incorporated", "llc", "llp", "lp", "ltd", "limited", "plc", "corp",
  "corporation", "company", "co", "group", "holdings", "this", "employer",
]);
const GENERIC_TAIL = new Set([
  "bank", "health", "healthcare", "financial", "services", "us", "usa", "america", "international",
  "global", "corporate", "worldwide", "enterprises", "systems", "technologies", "solutions",
]);

export function firmWords(name: unknown): string[] {
  return questionKey(name)
    .split(" ")
    .filter((w) => w && !FIRM_NOISE.has(w));
}
const joined = (w: string[]) => w.join(" ");
function hasWords(text: string[], words: string[]): boolean {
  if (!words.length) return false;
  for (let i = 0; i + words.length <= text.length; i++)
    if (words.every((w, j) => text[i + j] === w)) return true;
  return false;
}

export function namesOf(names: string[]): string[][] {
  const out: string[][] = [];
  const add = (w: string[]) => {
    if (w.length && !out.some((o) => joined(o) === joined(w))) out.push(w);
  };
  for (const n of names) {
    const w = firmWords(n);
    add(w);
    for (const fam of EMPLOYER_FAMILIES) {
      const fw = fam.map(firmWords);
      if (
        fw.some(
          (f) =>
            joined(f) === joined(w) ||
            (f.length >= 2 && hasWords(w, f)) ||
            (w.length >= 2 && joined(f).length >= 4 && hasWords(f, w)),
        )
      )
        fw.forEach(add);
    }
  }
  return out;
}

export function sameFirm(a: string, b: string): boolean {
  const wa = firmWords(a);
  const wb = firmWords(b);
  if (!wa.length || !wb.length) return false;
  if (joined(wa) === joined(wb)) return true;
  const [s, l] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (s.every((w, i) => l[i] === w) && joined(s).length >= 2) return true;
  const fa = namesOf([a]).map(joined);
  return namesOf([b]).some((n) => fa.includes(joined(n)));
}

export function employerNames(company: string): string[][] {
  const own = firmWords(company);
  const out = namesOf([company]);
  const t = own.slice();
  while (t.length > 1 && GENERIC_TAIL.has(t[t.length - 1] ?? "")) t.pop();
  if (t.length && joined(t) !== joined(own) && t.join("").length >= 2) out.push(t);
  return out;
}

export function namesEmployer(k: string, company: string): boolean {
  if (/\bthis employer\b/.test(k)) return true;
  if (!firmWords(company).length) return false;
  const words = firmWords(k);
  return employerNames(company).some((n) => hasWords(words, n));
}

function employmentKey(question: string, company: string): string {
  return questionKey(question, company)
    .replace(/\b(with|for|by|at|to|of) us\b/g, "$1 this employer")
    .replace(/\b(our|the) (bank|organization|organisation|group|firm|company)\b/g, "this employer")
    .replace(/\bthis employer s\b/g, "this employer")
    // "Are you currently (now) or have you ever (previously) been employed by X": now or
    // before, the same as "ever" (which takes in now): read as that (answerpath.mjs).
    .replace(/\bthe this employer\b/g, "this employer")
    .replace(/^(?:are|were) you (?:currently|presently|now) or have you (?:ever |previously |at any time )*(?:been )?(?=(?:employed|worked|an? (?:employee|contractor))\b)/, "have you ever been ")
    // "Do you now (work) or have you ever worked at or for X": the same.
    .replace(/^do you (?:currently |presently |now )(?:work )?or have you (?:ever |previously |at any time )*(?=(?:been employed|worked)\b)/, "have you ever ")
    .replace(/^have you ever been worked\b/, "have you ever worked")
    // "any of the X Family of Companies" (Workday): X and its companies, as
    // "X or any of its companies" reads (mx/answers, 30 Nov 2026).
    .replace(/\b(?:any (?:of )?)?(?:the )?this employer family of (?:companies|brands|businesses)\b/g, "this employer or any of its family of companies");
}

const FOLLOW_UP =
  /\b(explain|describe|details?|reason|why|when|where|which|what|list|provide|if so|if yes|please (state|indicate|specify)|dates?|name of|employee (id|number)|manager|supervisor|department|location|position|title)\b/;
const NOT_EMPLOYMENT =
  /\b(applied|interview\w*|referred|relatives?|family|household|related to|spouse|partner|competitor|client|customer|vendor|supplier|agency|government|federal|state of|public|military|union|board|director|officer|shareholder|stock|investor|volunteer\w*|student|school|university|college)\b/;
const CAPACITY_WORDS = new Set([
  "a", "an", "or", "and", "as", "former", "current", "regular", "full", "part", "time", "seasonal",
  "temporary", "temp", "contingent", "contract", "employee", "employees", "worker", "workers",
  "contractor", "contractors", "consultant", "consultants", "intern", "interns", "extern", "externs", "apprentice", "trainee", "co", "op", "coop",
  "staff", "member", "team", "associate", "in", "any", "capacity", "other", "otherwise", "before",
  "previously", "past", "the", "ever", "now", "currently", "of", "either", "including",
]);
const LEAD_OK = new Set([
  ...CAPACITY_WORDS, "but", "not", "excluding", "except", "been", "employed", "worked", "work", "working", "interned", "done", "provided",
  "performed", "services", "service", "contract", "engaged", "by", "for", "at", "with", "to",
  "anytime", "time", "also", "still", "presently", "recently", "within", "last", "years", "year",
  "months", "12", "24", "5", "3", "2", "1",
]);
const NOT_A_NAME = new Set([
  "in", "last", "past", "months", "month", "years", "year", "since", "during", "within", "before",
  "after", "as", "when", "while", "capacity", "previously", "ever", "currently", "now", "time", "any",
  "your", "you", "if", "who", "which", "where",
]);
const GROUP_TAIL =
  /\s+(?:or|and|and or|including)?\s*(?:any|one|1)?\s*(?:of\s+)?(?:its|their|our|the|either compan(?:y s|ys)|each compan(?:y s|ys)|both companies|these companies)\s+(?:(?:current|former|affiliated|related|subsidiary|parent|sister|member|operating)\s+)?(?:companies|company|subsidiaries|subsidiary|affiliates|affiliated companies|affiliate|divisions|brands|business units|entities|group companies|banks|family of companies)(?:\s+(?:or|and)\s+(?:affiliates|subsidiaries|divisions|brands|entities|companies))?(?:\s+or\s+(?:any\s+)?(?:predecessor|successor)\s+\w+)?\b/;

export type Prior = { names: string[]; group: boolean; variant: "any" | "current" | "capacity" };

/** As answerpath.mjs coreQuestion: the question a label asks before an instruction for the fields that follow, or before itself again. */
const INSTRUCTION =
  /^(if (yes|no|so|applicable|you (answered|selected|select|checked) yes)|please (complete|provide|list|enter|include|proceed|continue|skip|answer|indicate|fill|add|note|select)|(select|choose) (one|yes or no)|required)\b/;
// Only an instruction about the fields that follow (the details go there), never one asking for them in this field.
const OTHER_FIELDS = /\b(below|next (question|section|page|step)|following (section|sections|questions|fields)|proceed|continue|skip)\b/;
const THIS_FIELD = /\b(list|dates?|when|where|explain|describe|details? here|in this (field|box|space)|here)\b/;
export function coreQuestion(question: string, company = ""): { text: string; followUp: boolean } {
  const raw = String(question ?? "");
  const at = raw.indexOf("?");
  if (at < 0) return twice(raw, company);
  const first = raw.slice(0, at + 1);
  const fk = questionKey(first, company);
  let rest = questionKey(raw.slice(at + 1), company);
  if (!rest) return { text: raw, followUp: false };
  while (fk && rest.startsWith(fk)) rest = rest.slice(fk.length).trim();
  if (!rest) return { text: first, followUp: false };
  // The same again after a word or two (a name, "required"), perhaps cut short.
  {
    const rw = rest.split(" ");
    for (let j = 0; j <= 3 && j < rw.length; j++) {
      const again = rw.slice(j).join(" ");
      if (rw.length - j >= 6 && `${fk} `.startsWith(`${again} `) && !BETWEEN_NOT.test(rw.slice(0, j).join(" "))) return { text: first, followUp: false };
    }
  }
  return INSTRUCTION.test(rest) && OTHER_FIELDS.test(rest) && !THIS_FIELD.test(rest) ? { text: first, followUp: true } : twice(raw, company);
}

// A label read twice with a word or two between the copies (a name, "required"):
// the question as far as both copies say it, where what lies between holds
// no time, condition or figure. Otherwise the label as it is.
const BETWEEN_NOT = /\b(in|last|past|months?|years?|since|during|within|before|after|as|when|while|if|unless|except|excluding|not|only|or|and|any|other)\b|\d/;
function twice(raw: string, company: string): { text: string; followUp: boolean } {
  const w = questionKey(raw, company).split(" ");
  for (let i = 6; i + 6 <= w.length; i++) {
    if (w.slice(i, i + 6).join(" ") !== w.slice(0, 6).join(" ")) continue;
    let n = 0;
    while (n < i && i + n < w.length && w[n] === w[i + n]) n++;
    const between = w.slice(n, i);
    if (n >= 6 && between.length <= 3 && !BETWEEN_NOT.test(between.join(" "))) return { text: w.slice(0, n).join(" "), followUp: false };
  }
  return { text: raw, followUp: false };
}

/** As answerpath.mjs CAPACITY_QUALIFIER. */
const CAPACITY_QUALIFIER =
  /\b(?:as|in) (?:an? |any )?(?:[a-z]+ (?:or|and|and or) )*(?:seasonal|temporary|temp|part time|parttime|full time|contract|contingent|hourly|salaried|regular|permanent|per diem|casual|union|w 2|1099|intern|interns|co op|coop|student|apprentice|trainee|freelance)\b/;

/** As answerpath.mjs BROAD and capacityOnly. */
const BROAD =
  /\b(employed|or otherwise|provided (?:any )?services|performed (?:any )?services|in any capacity|any capacity)\b/;
function capacityOnly(head = "", tail = ""): boolean {
  return (
    CAPACITY_QUALIFIER.exec(String(tail).trim())?.index === 0 ||
    (CAPACITY_QUALIFIER.test(head) && !BROAD.test(head.replace(CAPACITY_QUALIFIER, " ")))
  );
}

/** As answerpath.mjs priorEmployment. */
export function priorEmployment(question: string, company = ""): Prior | null {
  // "Previous employment with X or its affiliates", written as a phrase (formintel.ts priorPhraseQuestion).
  const phrased = priorPhraseQuestion(question);
  if (phrased) return priorEmployment(phrased, company);
  const k = employmentKey(coreQuestion(question, company).text, company);
  // As the engine (answerpath.mjs): "Are you a former X employee", and "Are you a current X employee" (the employer
  // before the word "employee"), read as the questions they are.
  const former = k.match(/^are you (?:a |an )?(?:former|previous|past) employee (?:of|at|with) (.+)$/);
  if (former) return priorEmployment(`Have you previously been employed by ${former[1]}?`, company);
  const currentOf = k.match(/^are you (?:a |an )?(?:current|present) (.+?) (?:employee|associate|team member|staff member)$/);
  if (currentOf && !/\b(employee|of|at|with|for|or|and|previous|former|past)\b/.test(currentOf[1] ?? ""))
    return priorEmployment(`Are you currently employed by ${currentOf[1]}?`, company);
  if (!k || !/^(have|had|were|are|did|do|has|is) you\b/.test(k)) return null;
  if (FOLLOW_UP.test(k) || NOT_EMPLOYMENT.test(k.replace(/\bpart time\b/g, "parttime").replace(/\bfamily of (?:companies|brands|businesses)\b/g, "companies"))) return null;
  if (
    !/\b(employed|worked|work|working|interned|employee|contract work|contractor|consultant|contingent worker|temporary worker|provided (any )?services|performed (any )?services|done (any )?work|been engaged)\b/.test(
      k,
    )
  )
    return null;
  let body = k;
  let group = false;
  const g = body.match(GROUP_TAIL);
  if (g && g.index !== undefined) {
    group = true;
    body = `${body.slice(0, g.index)}${body.slice(g.index + g[0].length)}`.replace(/\s+/g, " ").trim();
  }
  const m = body.match(/^(.*)\b(?:for|at|by|with|to|of)\s+(.+?)$/);
  if (!m) return null;
  let entity = m[2] ?? "";
  let tail = "";
  const asAt = entity.search(/\s(as|in any capacity|in the past|before|previously|ever|now|currently)\b/);
  if (asAt >= 0) {
    tail = entity.slice(asAt).trim();
    entity = entity.slice(0, asAt).trim();
  }
  if (tail && !tail.split(" ").every((w) => CAPACITY_WORDS.has(w))) return null;
  const head = m[1] ?? "";
  const leadWords = head
    .replace(/^(have|had|were|are|did|do|has|is) you\b/, "")
    .replace(/,/g, " ")
    .split(" ")
    .filter(Boolean);
  if (!leadWords.every((w) => LEAD_OK.has(w))) return null;
  const residue = entity.replace(/\bthis employer\b/g, " ").replace(/\s+/g, " ").trim();
  const isThis = /\bthis employer\b/.test(entity);
  if (!isThis && !residue) return null;
  const parts = residue
    ? residue
        .split(/\s+(?:and or|or)\s+/)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
  if (
    parts.length > 4 ||
    parts.some((x) => x.split(" ").length > 5 || x.split(" ").some((w) => NOT_A_NAME.has(w)))
  )
    return null;
  if (!isThis && !(company && parts.length === 1 && sameFirm(parts[0] ?? "", company))) return null;
  const names = [company, ...parts].filter((n) => firmWords(n).length);
  if (!names.length) return null;
  const all = `${head} ${tail}`.replace(/\s+/g, " ").trim();
  const current =
    /\b(currently|current|now|presently|still)\b/.test(all) && !/\b(ever|previously|former|before|past)\b/.test(all);
  const plain = all
    .replace(
      /\b(worked|work|working) as an? (contractor|consultant|intern|temp|temporary worker|contingent worker|seasonal worker)\b/g,
      " ",
    )
    .replace(/\bas an? (contractor|consultant|intern|temp|temporary worker|contingent worker)\b/g, " ");
  const generic =
    /\b(employed|employee|worked|work|working|done (any )?work|provided (any )?services|performed (any )?services|been engaged)\b/.test(
      plain,
    );
  const excludes = /\b(not including|excluding|except)\b/.test(all);
  return {
    names,
    group,
    // asr/rec3: one capacity named ("as a seasonal employee"): as answerpath.mjs CAPACITY_QUALIFIER.
    variant: current
      ? "current"
      : generic && !excludes && !capacityOnly(head, tail)
        ? "any"
        : "capacity",
  };
}

/** As answerpath.mjs RELATIVE_NOT_NOW. */
const RELATIVE_NOT_NOW =
  /\b(friends?|acquaintances?|know anyone|ever|previously|formerly|former|in the past|past|used to|been employed|were employed|was employed|has worked|have worked|had worked|retired)\b/;

/** As answerpath.mjs asksRelatives. */
export function asksRelatives(question: string, company = ""): boolean {
  // asr/rec3: "works here" is this employer; "is anyone in your family ..." as "is any member ...".
  const k = employmentKey(question, company).replace(
    /\b(works?|working|employed|employees?) here\b/g,
    "$1 at this employer",
  );
  if (!/^(do|does|are|is|have|has) (you|any|anyone|anybody|someone)\b/.test(k)) return false;
  if (
    /\b(explain|describe|details?|name|names|relationship|list|provide|if so|if yes|please (state|indicate|specify)|conflict|financial|interest|referred|government|official|competitor|client|customer|vendor|supplier)\b/.test(
      k,
    )
  )
    return false;
  // asr/rec3: the past, or friends: another question than the person's standing answer (who works there now).
  if (RELATIVE_NOT_NOW.test(k)) return false;
  if (
    !/\b(relatives?|family members?|immediate family|household|related to (anyone|an employee|any employee|someone|a current|any current)|spouse|domestic partner|significant other)\b/.test(
      k,
    )
  )
    return false;
  if (!/\b(works?|working|employed|employee|employees)\b/.test(k)) return false;
  return namesEmployer(k, company);
}

export const COUNTRY: Record<string, string> = {
  us: "us", america: "us", "united states": "us",
  cuba: "cuba", iran: "iran", "north korea": "north korea", dprk: "north korea", syria: "syria",
  russia: "russia", "russian federation": "russia", belarus: "belarus", venezuela: "venezuela",
  china: "china", "peoples republic of china": "china", prc: "china", sudan: "sudan",
  myanmar: "myanmar", burma: "myanmar", ukraine: "ukraine", crimea: "ukraine",
  "crimea region of ukraine": "ukraine", donetsk: "ukraine", luhansk: "ukraine",
  "the crimea region of ukraine": "ukraine", canada: "canada", mexico: "mexico", india: "india",
  "united kingdom": "united kingdom", uk: "united kingdom", germany: "germany", france: "france",
  israel: "israel", afghanistan: "afghanistan", iraq: "iraq", libya: "libya", somalia: "somalia",
  yemen: "yemen", lebanon: "lebanon", eritrea: "eritrea", nicaragua: "nicaragua", macau: "macau",
  "hong kong": "hong kong", american: "us", "us national": "us", canadian: "canada",
  mexican: "mexico", british: "united kingdom",
  // The European Union and the EEA, for "are you a citizen of the European Union" (formintel.mjs, fc-int2).
  austria: "austria", belgium: "belgium", bulgaria: "bulgaria", croatia: "croatia", cyprus: "cyprus",
  czechia: "czechia", denmark: "denmark", estonia: "estonia", finland: "finland", greece: "greece",
  hungary: "hungary", ireland: "ireland", italy: "italy", latvia: "latvia", lithuania: "lithuania",
  luxembourg: "luxembourg", malta: "malta", netherlands: "netherlands", poland: "poland",
  portugal: "portugal", romania: "romania", slovakia: "slovakia", slovenia: "slovenia", spain: "spain",
  sweden: "sweden", "czech republic": "czechia", "the netherlands": "netherlands", holland: "netherlands",
  "republic of ireland": "ireland", iceland: "iceland", liechtenstein: "liechtenstein", norway: "norway",
};
const COUNTRY_FILL = new Set([
  "or", "and", "the", "region", "regions", "of", "countries", "country", "following", "any",
  "either", "nor", "so", "called",
]);

/** As answerpath.mjs citizenshipAsked. */
export function citizenshipAsked(question: string): string[] | null {
  const k = questionKey(question);
  const m = k.match(
    /^(?:are you|is your|do you (?:hold|have)) (?:a |an )?(?:citizen|citizens|national|nationals|citizenship|nationality|passport)(?: or (?:a )?(?:citizen|national|permanent resident))?(?: (?:of|in|from))(?: any of(?: the following(?: countries)?)?)? (.+)$/,
  );
  if (!m) return null;
  if (/\b(explain|which|what|list|provide|if so|if yes|permanent resident|resident|green card|dual)\b/.test(k))
    return null;
  const words = (m[1] ?? "").split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    if (COUNTRY_FILL.has(words[i] ?? "")) {
      i++;
      continue;
    }
    let hit: [string, number] | null = null;
    for (let n = Math.min(5, words.length - i); n >= 1 && !hit; n--) {
      const c = COUNTRY[words.slice(i, i + n).join(" ")];
      if (c) hit = [c, n];
    }
    if (!hit) return null;
    if (!out.includes(hit[0])) out.push(hit[0]);
    i += hit[1];
  }
  return out.length ? out : null;
}

export function citizenshipOnFile(citizenship: unknown): string | null {
  const k = questionKey(citizenship)
    .replace(/\b(citizen|citizenship|national|only|of|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return COUNTRY[k] ?? null;
}

const LICENCE_WORDS =
  /\b(licen[cs]es?|licensed|registrations?|registered|certifications?|certified|certificates?|credentials?)\b/;
const LICENCE_PLAIN = new Set([
  "do", "you", "are", "have", "has", "hold", "possess", "carry", "maintain", "any", "a", "an",
  "active", "current", "currently", "valid", "the", "and", "or", "i", "e", "g", "ie", "eg", "such",
  "as", "license", "licenses", "licence", "licences", "licensed", "registration", "registrations",
  "registered", "certification", "certifications", "certified", "certificate", "certificates",
  "credential", "credentials", "state", "states", "in", "of", "with", "for", "professional",
  "other", "following", "us", "your", "been", "issued", "good", "standing", "unexpired", "up", "to",
  "date", "type", "types", "kind", "kinds",
]);

/** As answerpath.mjs licenceAsked. */
export function licenceAsked(question: string): { terms: string[] } | null {
  const k = questionKey(question);
  if (!/^(do|are|have) you\b/.test(k) || !LICENCE_WORDS.test(k)) return null;
  if (
    /\b(driv\w*|cdl|vehicle|motor|explain|which|what|list|provide|if so|if yes|number|expir\w*|willing|able to obtain|obtain|eligible|pursu\w*|process|within|prior to|before|upon|after|start|hire|plan|intend|years?|experience)\b/.test(
      k,
    )
  )
    return null;
  if (conditionsOf(k)) return null;
  return { terms: k.split(" ").filter((w) => w.length >= 2 && !LICENCE_PLAIN.has(w)) };
}

/**
 * The statement a stopped question is one wording of, beyond the narrower
 * reading of questionnaire.ts statementFor: "resume_complete" for every
 * prior-employment wording, "relatives", "other_citizenship" (where the
 * citizenship on file is not among the countries listed); null otherwise.
 */
export function moreStatementFor(
  question: string,
  company: string,
  profile: Record<string, unknown> | null,
): string | null {
  if (priorEmployment(question, company)) return "resume_complete";
  if (asksRelatives(question, company)) return "relatives";
  if (licenceAsked(question)) return "licences_complete";
  const listed = citizenshipAsked(question);
  if (listed) {
    const own = citizenshipOnFile(profile?.["citizenship"]);
    return own && !listed.includes(own) ? "other_citizenship" : null;
  }
  return null;
}

/**
 * Whether the person's answer to that statement settles the question: as
 * answerpath.mjs deducePrior's "No" and moreStatementAnswer.
 */
export function moreSettles(
  id: string,
  question: string,
  company: string,
  said: string | null | undefined,
  resume: unknown,
  at: string | null | undefined,
): boolean {
  if (!said) return false;
  if (id === "resume_complete") {
    const q = priorEmployment(question, company);
    if (!q || said !== "Yes") return false;
    const names = namesOf(q.names);
    const words = questionKey(resume).split(" ");
    if (names.some((n) => joined(n).length < 3 || hasWords(words, n))) return false;
    // apx/ans (QA-D2): as employerfamily.mjs mayName: another spelling, initials or a short form is the person's to say.
    if (mayNameAny(resume, names, [...q.names, company])) return false;
    if (q.group && !(at && Date.parse(at) >= Date.parse(GROUP_WORDING_AT))) return false;
    return true;
  }
  if (id === "licences_complete") {
    const asked = licenceAsked(question);
    if (!asked || said !== "Yes") return false;
    const words = new Set(questionKey(resume).split(" "));
    if (asked.terms.some((t) => words.has(t))) return false;
    return !(!asked.terms.length && [...words].some((w) => LICENCE_WORDS.test(w)));
  }
  return said === "No";
}

const NAME_GENERIC = new Set(["inc", "llc", "ltd", "corp", "corporation", "company", "co", "group", "holdings", "the", "and", "of", "for", "services", "service", "solutions", "systems", "technologies", "technology", "international", "global", "national", "american", "america", "united", "bank", "health", "healthcare", "financial", "partners", "associates", "enterprises", "industries", "stores", "store", "platforms", "worldwide", "usa", "us", "north", "new", "first"]);
const SMALL = ["of", "and", "the", "for"];

/**
 * apx/ans (QA-D2), as employerfamily.mjs mayName: whether a resume may name an employer by any of `names`
 * (word lists, its group's included): the same letters without spaces or hyphens, its initials either way
 * round, its first distinctive word, or a capitalised short form starting with its letter (doubt counts). Pure.
 */
export function mayNameAny(resume: unknown, names: string[][], plain: string[] = []): boolean {
  const raw = String(resume ?? "");
  // The names as written too (small words kept: "bank of america" for BofA).
  names = [...names, ...plain.map((n) => questionKey(n).replace(/\b(inc|llc|ltd|corp|corporation|company|co|the)\b/g, " ").split(" ").filter(Boolean))];
  const r = ` ${questionKey(raw)} `;
  const rj = r.replace(/ /g, "");
  const tokens = r.trim().split(" ");
  for (const w of names) {
    if (!w.length) continue;
    if (r.includes(` ${w.join(" ")} `)) return true;
    const fj = w.join("");
    if (fj.length >= 4 && rj.includes(fj)) return true;
    const own = w.filter((x) => !NAME_GENERIC.has(x));
    if (own[0] && own[0].length >= 4 && r.includes(` ${own[0]} `)) return true;
    if (w.length >= 2) {
      const forms = [w.map((x) => x[0]).join(""), w.filter((x) => !SMALL.includes(x)).map((x) => x[0]).join(""), w.map((x) => (SMALL.includes(x) ? x : x[0])).join("")];
      if (forms.some((f) => f.length >= 2 && tokens.includes(f))) return true;
    }
    const a = w.length === 1 ? (w[0] ?? "") : "";
    if (a.length >= 2 && a.length <= 5) {
      for (let i = 0; i + a.length <= tokens.length; i++) if (tokens.slice(i, i + a.length).map((x) => x[0]).join("") === a) return true;
    }
    const first = (own[0] ?? w[0] ?? "")[0]?.toUpperCase();
    if (first && /[A-Z]/.test(first) && new RegExp(`\\b${first}[A-Z&]{1,4}\\b`).test(raw.replace(/\b(I|II|III|IV|USA|US|NJ|NY|CA|TX|PA|FL)\b/g, " "))) return true;
  }
  return false;
}

/** As answerpath.mjs machineStop: Workday's box id for "have you worked here before" is that question, in its widest wording. */
export const PREVIOUS_WORKER = "Have you ever been employed by this employer or any of its companies?";
export function machineStop(item: string): string {
  const t = String(item ?? "").trim();
  return /^candidate\s*is\s*previous\s*worker\b/i.test(t) ? PREVIOUS_WORKER : t;
}

const PRIOR_STEM =
  /^(have you (ever |previously |at any time )*(been )?(employed|worked|done work|done any work|provided services)|(are|were) you (currently|presently|now) or have you (ever |previously )*(been )?(employed|worked)|were you (ever |previously )*(been )?employed|are you an? (current or )?former (employee|worker)|are you (currently )?(an? )?(current |former )?employee|have you previously worked)\b/;
const RELATIVE_STEM =
  /^(do|does|are|is|have|has) (you|any)\b.*\b(relatives?|family members?|immediate family|household|related to|spouse|domestic partner|significant other)\b/;

/**
 * As answerpath.mjs stemPlan, for a stop the note kept only the start of:
 * the statement it is one wording of ("resume_complete", "relatives"), and
 * whether the person's answer settles it, or null.
 */
export function stemStatement(
  stem: string,
  company: string,
  profile: Record<string, unknown> | null,
  statements: Record<string, string>,
  times: Record<string, string>,
): { id: string; settled: boolean } | null {
  const k = employmentKey(stem, company).replace(/ ?\S*$/, "");
  if (k.length < 20 || FOLLOW_UP.test(k)) return null;
  if (PRIOR_STEM.test(k) && !NOT_EMPLOYMENT.test(k.replace(/\bpart time\b/g, "parttime").replace(/\bfamily of (?:companies|brands|businesses)\b/g, "companies"))) {
    const at = times["resume_complete"];
    const words = questionKey(profile?.["resume_text"]).split(" ");
    const names = employerNames(company);
    const settled =
      statements["resume_complete"] === "Yes" &&
      !!at &&
      Date.parse(at) >= Date.parse(GROUP_WORDING_AT) &&
      names.length > 0 &&
      !names.some((n) => joined(n).length < 3 || hasWords(words, n)) &&
      !mayNameAny(profile?.["resume_text"], namesOf([company]), [company]); // apx/ans (QA-D2)
    return { id: "resume_complete", settled };
  }
  if (
    RELATIVE_STEM.test(k) &&
    !/\b(conflict|financial|interest|government|official|competitor|client|customer|vendor|supplier|name|relationship)\b/.test(k) &&
    (namesEmployer(k, company) || /\b(employed|works?|working|employees?)\b/.test(k))
  )
    return { id: "relatives", settled: statements["relatives"] === "No" };
  return null;
}
