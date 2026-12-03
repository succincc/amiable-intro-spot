/**
 * The same job under another name: abbreviations, acronyms and plain
 * synonyms of the words in a person's OWN wanted titles.
 *
 * wdfresh.mjs `wantedTitle` keeps a posting when half the words (longer
 * than two letters) of one of the person's titles appear in its title. That
 * rule never sees:
 *   - an abbreviation: "Cust Svc Rep" for "Customer Service Representative";
 *   - an acronym, whose letters are too few to count at all: a person whose
 *     title is "RN" or "HR Generalist" matched nothing, or only "generalist";
 *   - a plain synonym of a phrase: "Guest Services Agent", "Front Desk",
 *     "Material Handler" for "Customer Service", "Receptionist", "Warehouse
 *     Associate".
 *
 * This only ever ADDS a match, and only for the person's own titles:
 *   - both the posting's title and each wanted title are rewritten to one
 *     spelling (the tables below), and the same half-the-words rule is asked
 *     again of the rewritten pair;
 *   - the kind of work (outcomes.mjs `familyOf`, the engine's title families)
 *     of the two must not differ: a posting the families put elsewhere is
 *     not taken on a synonym;
 *   - the person's exclusions are asked again with short forms written out
 *     on both sides, as whole words ("Sr." is out for a person who excluded
 *     "Senior"); an exclusion is never widened to another job's name;
 *   - nothing here judges anything else: the scorer, place, pay, type, age,
 *     duplicates and every exclusion still decide the posting afterwards.
 *
 * No title is invented: a posting whose title shares nothing with one the
 * person wrote is never kept here. Pure. src/lib/titlesyn.ts is the same
 * tables for the panel's sweep (titlesyn.test.ts holds them equal).
 */
import { familyOf } from "./outcomes.mjs";

/** Phrases, each spelling to its first. Matched as whole words, longest first. */
export const PHRASES = [
  ["customer service", "customer care", "customer support", "client service", "client services", "guest service", "guest services", "member service", "member services", "customer services", "cust svc", "cust service", "customer svc"],
  ["receptionist", "front desk"],
  ["warehouse associate", "warehouse worker", "warehouse operative", "material handler", "materials handler", "picker packer", "order picker"],
  ["administrative assistant", "admin assistant", "admin asst", "administrative asst"],
  ["executive assistant", "exec assistant", "exec asst"],
  ["full stack", "fullstack"],
  ["front end", "frontend"],
  ["back end", "backend"],
  ["developer", "programmer"],
];

/**
 * Acronyms: expanded only where written in capitals in the posting or the
 * wanted title ("IT", "HR"), never the lower-case word ("it", "ma").
 */
export const ACRONYMS = {
  rn: "registered nurse", lpn: "licensed practical nurse", lvn: "licensed vocational nurse",
  cna: "certified nursing assistant", hr: "human resources", it: "information technology",
  qa: "quality assurance", csr: "customer service representative", swe: "software engineer",
  bdr: "business development representative", sdr: "sales development representative",
  ux: "user experience", ui: "user interface",
};

/** Single words, each to its full spelling. */
export const WORDS = {
  rep: "representative", reps: "representatives", mgr: "manager", mgrs: "managers", asst: "assistant",
  sr: "senior", jr: "junior", assoc: "associate", coord: "coordinator", ops: "operations",
  engr: "engineer", supv: "supervisor", supvr: "supervisor", svc: "service", svcs: "services",
  tech: "technician", techs: "technicians", exec: "executive", mgmt: "management", dept: "department",
  maint: "maintenance", mktg: "marketing", acctg: "accounting", dir: "director", cust: "customer",
};

/** Each phrase spelling as its words, to its one spelling; longest first. */
const PHRASE_LIST = PHRASES.flatMap(([to, ...from]) => [to, ...from].map((f) => [f.split(" "), to]))
  .sort((a, b) => b[0].length - a[0].length);

/**
 * A title as units of meaning: each a spelling and how many of the title's
 * own counted words (longer than two letters; an acronym counts one) it
 * stands for. "Front Desk Associate" is [receptionist x2, associate x1].
 */
export function units(title) {
  const raw = String(title ?? "").replace(/[^A-Za-z0-9]+/g, " ").trim();
  if (!raw) return [];
  const toks = raw.split(" ").map((w) => {
    const lw = w.toLowerCase();
    const acro = ACRONYMS[lw] && w === w.toUpperCase() && /[A-Z]/.test(w);
    return { text: acro ? ACRONYMS[lw] : (WORDS[lw] ?? lw), weight: acro ? 1 : lw.length > 2 ? 1 : 0 };
  });
  const out = [];
  for (let i = 0; i < toks.length; ) {
    const hit = PHRASE_LIST.find(([ws]) => ws.length <= toks.length - i && ws.every((w, k) => toks[i + k].text === w));
    if (hit && hit[0].length > 1) {
      const span = toks.slice(i, i + hit[0].length);
      out.push({ text: hit[1], weight: Math.max(1, span.reduce((n, t) => n + t.weight, 0)) });
      i += hit[0].length;
    } else {
      const to = hit ? hit[1] : toks[i].text;
      out.push({ text: to, weight: to === toks[i].text ? toks[i].weight : Math.max(1, toks[i].weight) });
      i++;
    }
  }
  return out;
}

/** One spelling of a title: lower case, words only, abbreviations, acronyms and phrases rewritten. */
export const canonical = (title) => units(title).map((u) => u.text).join(" ");

// A person's wanted titles are asked about thousands of times a run: each one is read once.
const WANT = new Map();
function wantOf(want) {
  let w = WANT.get(want);
  if (!w) {
    const us = units(want).filter((u) => u.weight > 0);
    w = { us, total: us.reduce((n, u) => n + u.weight, 0), family: familyOf(us.map((u) => u.text).join(" ")) };
    if (WANT.size < 5000) WANT.set(want, w);
  }
  return w;
}

/** Half (or every one) of the wanted title's units, by weight, in the posting's one spelling. */
function covered(t, want, every) {
  const { us, total } = wantOf(want);
  if (!total) return false;
  const got = us.filter((u) => t.includes(u.text)).reduce((n, u) => n + u.weight, 0);
  return every ? got === total : got / total >= 0.5;
}

const compatible = (a, b) => a === b || a === "other" || b === "other";

/**
 * Counted for the run's log, each title once: titles kept only by a synonym,
 * and titles set aside only by an exclusion's short form.
 */
const KEPT = new Set();
const OUT = new Set();
export const SYNONYM_TALLY = {
  get kept() { return KEPT.size; },
  get excluded() { return OUT.size; },
};
const note = (set, t) => { if (set.size < 100_000) set.add(t); };

/**
 * A title with its short forms written out (WORDS, capitalised ACRONYMS),
 * and nothing else: an exclusion is never widened to another job's name.
 */
export function spelledOut(title) {
  const raw = String(title ?? "").replace(/[^A-Za-z0-9]+/g, " ").trim();
  if (!raw) return "";
  return raw.split(" ").map((w) => {
    const lw = w.toLowerCase();
    const exp = ACRONYMS[lw];
    if (exp && w === w.toUpperCase() && /[A-Z]/.test(w)) return exp;
    return WORDS[lw] ?? lw;
  }).join(" ");
}

/**
 * Whether one of the person's exclusions is in the title once short forms
 * are written out on both sides ("Senior" excludes "Sr.", "Manager"
 * excludes "Mgr"), as whole words. An exclusion with no word of three
 * letters or more ("C#", "R&D") is left to the plain test alone. Asked after
 * the plain test of the exclusions, which it never replaces.
 */
function excludedBy(title, excludes) {
  const xs = (excludes ?? []).filter(Boolean);
  if (!xs.length) return false;
  const t = ` ${spelledOut(title)} `;
  return t.trim() !== "" && xs.some((x) => {
    const c = spelledOut(x);
    return c.split(" ").some((w) => w.length > 2) && t.includes(` ${c} `);
  });
}

export function excludedSpelling(title, excludes) {
  const hit = excludedBy(title, excludes);
  if (hit) note(OUT, String(title).toLowerCase());
  return hit;
}

/**
 * Whether the posting's title is one of the person's titles under another
 * spelling (and none of the person's exclusions, short forms written out).
 * Only asked once the plain rule has said no. `every` = all words (feeds.mjs).
 */
export function synonymWanted(title, titles, excludes = [], { every = false } = {}) {
  if (!titles?.length) return false;
  const t = canonical(title);
  if (!t) return false;
  if (excludedBy(title, excludes)) return false;
  const famT = familyOf(t);
  const hit = titles.some((want) => covered(t, want, every) && compatible(famT, wantOf(want).family));
  if (hit) note(KEPT, String(title).toLowerCase());
  return hit;
}
