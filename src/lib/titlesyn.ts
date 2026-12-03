/**
 * The same job under another name, for the panel's sweep (discover.server.ts
 * `keep`): titlesyn.mjs, the engine's module, in TypeScript. The tables and
 * the rule are the same; src/lib/titlesyn.test.ts asks both the same
 * questions and holds their answers equal. Read titlesyn.mjs for why.
 * Only ever adds a match for the person's own titles; pure.
 */
// outcomes.mjs's title families, the same list: the panel cannot import the engine's files.
const FAMILIES: [string, RegExp][] = [
  ["analyst", /\banalyst|analytics\b/],
  ["engineer or developer", /\bengineer|developer|programmer|architect\b/],
  ["marketing", /\bmarketing|brand|content|seo|social media|communications\b/],
  ["sales or account", /\bsales|account (executive|manager)|business development\b/],
  ["operations", /\boperations|logistics|supply chain|procurement\b/],
  ["project or program", /\bproject|program|scrum|product (manager|owner)\b/],
  ["customer or support", /\bcustomer|support|success|service\b/],
  ["finance or accounting", /\bfinanc|account(ant|ing)|payroll|audit\b/],
  ["people or recruiting", /\bhuman resources|\bhr\b|recruit|talent\b/],
  ["coordinator or assistant", /\bcoordinator|assistant|administrat|associate\b/],
  ["manager or director", /\bmanager|director|lead|head of|supervisor\b/],
  ["specialist", /\bspecialist\b/],
];
function familyOf(title: string): string {
  const t = String(title ?? "").toLowerCase();
  for (const [name, re] of FAMILIES) if (re.test(t)) return name;
  return t ? "other" : "untitled";
}

/** Phrases, each spelling to its first. Matched as whole words, longest first. */
export const PHRASES: string[][] = [
  [
    "customer service",
    "customer care",
    "customer support",
    "client service",
    "client services",
    "guest service",
    "guest services",
    "member service",
    "member services",
    "customer services",
    "cust svc",
    "cust service",
    "customer svc",
  ],
  ["receptionist", "front desk"],
  [
    "warehouse associate",
    "warehouse worker",
    "warehouse operative",
    "material handler",
    "materials handler",
    "picker packer",
    "order picker",
  ],
  ["administrative assistant", "admin assistant", "admin asst", "administrative asst"],
  ["executive assistant", "exec assistant", "exec asst"],
  ["full stack", "fullstack"],
  ["front end", "frontend"],
  ["back end", "backend"],
];

/**
 * Acronyms: expanded only where written in capitals in the posting or the
 * wanted title ("IT", "HR"), never the lower-case word ("it", "ma").
 */
export const ACRONYMS: Record<string, string> = {
  rn: "registered nurse",
  lpn: "licensed practical nurse",
  lvn: "licensed vocational nurse",
  cna: "certified nursing assistant",
  hr: "human resources",
  it: "information technology",
  qa: "quality assurance",
  csr: "customer service representative",
  swe: "software engineer",
  bdr: "business development representative",
  sdr: "sales development representative",
  ux: "user experience",
  ui: "user interface",
};

/** Single words, each to its full spelling. */
export const WORDS: Record<string, string> = {
  rep: "representative",
  reps: "representatives",
  mgr: "manager",
  mgrs: "managers",
  asst: "assistant",
  sr: "senior",
  jr: "junior",
  assoc: "associate",
  coord: "coordinator",
  ops: "operations",
  engr: "engineer",
  supv: "supervisor",
  supvr: "supervisor",
  svc: "service",
  svcs: "services",
  tech: "technician",
  techs: "technicians",
  exec: "executive",
  mgmt: "management",
  dept: "department",
  maint: "maintenance",
  mktg: "marketing",
  acctg: "accounting",
  dir: "director",
  cust: "customer",
  programmer: "developer",
};

/** Each phrase spelling as its words, to its one spelling; longest first. */
const PHRASE_LIST: [string[], string][] = PHRASES.flatMap((row) =>
  row.map((f): [string[], string] => [f.split(" "), row[0] ?? f]),
).sort((a, b) => b[0].length - a[0].length);

/**
 * A title as units of meaning: each a spelling and how many of the title's
 * own counted words (longer than two letters; an acronym counts one) it
 * stands for. "Front Desk Associate" is [receptionist x2, associate x1].
 */
type Unit = { text: string; weight: number };
export function units(title: unknown): Unit[] {
  const raw = String(title ?? "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim();
  if (!raw) return [];
  const toks = raw.split(" ").map((w) => {
    const lw = w.toLowerCase();
    const exp = ACRONYMS[lw];
    const acro = Boolean(exp) && w === w.toUpperCase() && /[A-Z]/.test(w);
    return {
      text: acro && exp ? exp : (WORDS[lw] ?? lw),
      weight: acro ? 1 : lw.length > 2 ? 1 : 0,
    };
  });
  const out: Unit[] = [];
  for (let i = 0; i < toks.length;) {
    const hit = PHRASE_LIST.find(
      ([ws]) => ws.length <= toks.length - i && ws.every((w, k) => toks[i + k]?.text === w),
    );
    if (hit && hit[0].length > 1) {
      const span = toks.slice(i, i + hit[0].length);
      out.push({
        text: hit[1],
        weight: Math.max(
          1,
          span.reduce((n, t) => n + t.weight, 0),
        ),
      });
      i += hit[0].length;
    } else {
      const tok = toks[i]!;
      const to = hit ? hit[1] : tok.text;
      out.push({ text: to, weight: to === tok.text ? tok.weight : Math.max(1, tok.weight) });
      i++;
    }
  }
  return out;
}

/** One spelling of a title: lower case, words only, abbreviations, acronyms and phrases rewritten. */
export const canonical = (title: unknown): string =>
  units(title)
    .map((u) => u.text)
    .join(" ");

// A person's wanted titles are asked about thousands of times a run: each one is read once.
type Want = { us: Unit[]; total: number; family: string };
const WANT = new Map<string, Want>();
function wantOf(want: string): Want {
  let w = WANT.get(want);
  if (!w) {
    const us = units(want).filter((u) => u.weight > 0);
    w = {
      us,
      total: us.reduce((n, u) => n + u.weight, 0),
      family: familyOf(us.map((u) => u.text).join(" ")),
    };
    if (WANT.size < 5000) WANT.set(want, w);
  }
  return w;
}

/** Half (or every one) of the wanted title's units, by weight, in the posting's one spelling. */
function covered(t: string, want: string, every: boolean): boolean {
  const { us, total } = wantOf(want);
  if (!total) return false;
  const got = us.filter((u) => t.includes(u.text)).reduce((n, u) => n + u.weight, 0);
  return every ? got === total : got / total >= 0.5;
}

const compatible = (a: string, b: string) => a === b || a === "other" || b === "other";

/** Counted for the run's log: postings kept only by a synonym; set aside only by an exclusion's other spelling. */
export const SYNONYM_TALLY = { kept: 0, excluded: 0 };

/**
 * Whether one of the person's exclusions names this title under another
 * spelling: "Senior" excludes "Sr.", "Manager" excludes "Mgr". Asked after
 * the plain test of the exclusions (which it never replaces).
 */
// An exclusion found in a title: anywhere in it (the engine's rule, wdfresh.mjs), or, with `whole`, only as
// whole words (the panel's sweep, whose exclusions are whole words).
const names = (t: string, c: string, whole: boolean) =>
  whole ? ` ${t} `.includes(` ${c} `) : t.includes(c);

export function excludedSpelling(
  title: unknown,
  excludes: string[] | null | undefined,
  { whole = false }: { whole?: boolean } = {},
): boolean {
  const xs = (excludes ?? []).filter(Boolean);
  if (!xs.length) return false;
  const t = canonical(title);
  const hit =
    Boolean(t) &&
    xs.some((x) => {
      const c = canonical(x);
      return Boolean(c) && names(t, c, whole);
    });
  if (hit) SYNONYM_TALLY.excluded++;
  return hit;
}

/**
 * Whether the posting's title is one of the person's titles under another
 * spelling (and not one the person excluded, under any spelling). Only
 * asked once the plain rule has said no. `every` = all words (feeds.mjs);
 * `whole` = exclusions as whole words (the panel's sweep).
 */
export function synonymWanted(
  title: unknown,
  titles: string[],
  excludes: string[] = [],
  { every = false, whole = false }: { every?: boolean; whole?: boolean } = {},
): boolean {
  if (!titles?.length) return false;
  const t = canonical(title);
  if (!t) return false;
  if ((excludes ?? []).some((x) => x && canonical(x) && names(t, canonical(x), whole)))
    return false;
  const famT = familyOf(t);
  const hit = titles.some(
    (want) => covered(t, want, every) && compatible(famT, wantOf(want).family),
  );
  if (hit) SYNONYM_TALLY.kept++;
  return hit;
}
