// Employment type: what a posting offers (full-time, part-time, contract,
// temporary, seasonal, internship, contract-to-hire, per diem), in one set
// of words whatever the portal calls it, and whether a person wants it.
//
// The posting's own structured field is preferred (Lever's commitment,
// Ashby's employmentType, SmartRecruiters' typeOfEmployment, a page's
// JobPosting employmentType, Workday's timeType). Without one, only what
// says it plainly: the title ("Part-Time Cashier"), or a line of the
// description that names it ("Employment type: Full time"). A description
// that merely mentions "part-time" somewhere decides nothing.
//
// A person who has chosen no types is never filtered: their postings only
// have their type recorded. The same rules are in src/lib/employment.ts for
// the panel's readers; src/lib/employment.test.ts holds them to each other.
//
// The panel's copy of employment.mjs (its readers record a posting's type
// as they save it). Held to the engine's by src/lib/employment.test.ts.

export const TYPES: string[] = ["full_time", "part_time", "contract", "temporary", "seasonal", "internship", "contract_to_hire", "per_diem"];

// Order matters: contract-to-hire before contract, per diem before others.
const RULES: Array<[string, RegExp]> = [
  ["contract_to_hire", /contract[\s_-]*to[\s_-]*(hire|perm(anent)?)|temp[\s_-]*to[\s_-]*(hire|perm(anent)?)|\bc2h\b|right[\s_-]*to[\s_-]*hire/i],
  ["per_diem", /per[\s_-]*diem|\bprn\b|as[\s_-]+needed|on[\s_-]+call\b|\bcasual\b/i],
  ["internship", /\bintern(ship)?s?\b|\bco[\s-]?op\b/i],
  ["seasonal", /\bseasonal\b|\bholiday (help|season)/i],
  ["temporary", /\btemp(orary)?\b|fixed[\s_-]*term/i],
  ["contract", /\bcontract(or|ors)?\b|\bfreelance|\b1099\b/i],
  ["part_time", /part[\s_-]*time|\bparttime\b/i],
  ["full_time", /full[\s_-]*time|\bfulltime\b|\bpermanent\b|\bregular\b/i],
];

/** Every type a piece of wording names, in a fixed order; empty where it names none. */
export function normalizeEmployment(raw: unknown): string[] {
  const text = Array.isArray(raw) ? raw.join(", ") : String(raw ?? "");
  if (!text.trim()) return [];
  let rest = text;
  const found = new Set<string>();
  for (const [type, re] of RULES) {
    if (re.test(rest)) {
      found.add(type);
      // "Contract to hire" is not also "contract"; "temp to perm" not also "temporary".
      if (type === "contract_to_hire") rest = rest.replace(new RegExp(re.source, "gi"), " ");
    }
  }
  // A permanent role offered "full time / part time" names both; "regular" alone is full-time.
  return TYPES.filter((t) => found.has(t));
}

const LINE = /(?:^|\n|\.\s|\|\s*)\s*(?:employment|job|position|work|worker)\s*(?:type|status|schedule|category)\s*[:\-–]\s*([^\n.;|]{2,60})/i;

/** The types of a posting: its structured field, else its title, else a line that names it; [] where none says. */
export function employmentOf(p: { employment_raw?: unknown; title?: string | null; description?: string | null } | null | undefined): string[] {
  const structured = normalizeEmployment(p?.employment_raw);
  if (structured.length) return structured;
  // A title names the work as often as its terms: a "Contracts
  // Administrator" or an "On-Call Technician" is not, by that, a contract or
  // a per-diem post; "Internal Auditor" is not an internship.
  const title = String(p?.title ?? "")
    .replace(/\binternal\b|\binternational\b/gi, " ")
    .replace(/\bcontracts?\s+(specialist|manager|administrator|admin|analyst|negotiator|attorney|coordinator|compliance|management|officer|lead|director|associate)\b/gi, " ")
    .replace(/\bon[\s_-]+call\b|\bregular\b/gi, " ");
  const fromTitle = normalizeEmployment(title);
  if (fromTitle.length) return fromTitle;
  const m = String(p?.description ?? "").match(LINE);
  return m ? normalizeEmployment(m[1]) : [];
}

/**
 * Whether a person wants a posting of these types. Null preferences (or an
 * empty list) mean none chosen: always kept. Unknown types follow the
 * person's own choice (kept unless they said otherwise).
 */
export function employmentVerdict(types: string[] | null | undefined, chosen: string[] | null | undefined, keepUnknown = true): { keep: boolean; why: string | null } {
  const want = (chosen ?? []).filter((t) => TYPES.includes(t));
  if (!want.length) return { keep: true, why: null };
  if (!types || !types.length) return keepUnknown ? { keep: true, why: null } : { keep: false, why: "employment type not stated (not kept, by the person's choice)" };
  if (types.some((t) => want.includes(t))) return { keep: true, why: null };
  return { keep: false, why: `employment type: ${types.join(", ").replace(/_/g, "-")} (not among the chosen)` };
}
