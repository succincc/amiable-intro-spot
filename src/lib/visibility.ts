// ============================================================================
// visibility.ts — inbound recruiter visibility (Workstream 10), the pure part:
// what a person's opt-in recruiter profile and optional public portfolio page
// may show, and the rules for introductions and talent communities.
//
// OFF by default, per person (recruiter_visibility.enabled), and the public
// page also needs the panel's own switch (PUBLIC_PORTFOLIO_PAGES=1). Revocable
// at any time: revoking empties what was published and the page is gone.
//
//   - Only facts the person entered themselves on their profile, and only the
//     fields they chose one by one. Nothing inferred, nothing from the resume's
//     free text, nothing from a model.
//   - NEVER shown, whatever is chosen: work authorization, sponsorship,
//     citizenship, date of birth, veteran, disability, gender, race or
//     ethnicity, salary, street address, and anything about applications.
//   - Contact details (email, phone) only with contact_opt_in AND the field
//     chosen.
//   - An introduction to a recruiter is sent only for one exact message the
//     person authorised (its sha-256) to one recipient domain, once. (No
//     sender is built: introductions are a recorded authorisation only.)
//   - A talent community is joined only through the employer's own official
//     form, by the person; a job board's is never one (boardhosts.ts).
//   - Recruiter discovery reads public sources only (an employer's own
//     careers pages); nothing here scrapes a search engine or a job board.
// ============================================================================

import { isBoardHost } from "./boardhosts.ts";

/** A value on a page. */
export type PageValue = string | number | boolean | string[];

/** Every field a page may show, with where it comes from. */
export const FIELDS = {
  display_name: "the preferred name, or the first word of the full name",
  headline: "the target role",
  roles: "the job titles searched for",
  location: "city and state",
  region: "state only",
  years_experience: "years of experience",
  education_level: "education level",
  relocation: "open to relocating",
  earliest_start: "earliest start date",
  linkedin_url: "LinkedIn profile link (a link only; nothing is read from LinkedIn)",
  github_url: "GitHub link",
  portfolio_url: "portfolio link",
  email: "email address (only with contact opt-in)",
  phone: "phone number (only with contact opt-in)",
} as const;

export type FieldKey = keyof typeof FIELDS;
export const FIELD_KEYS = Object.keys(FIELDS) as FieldKey[];
const CONTACT = new Set<FieldKey>(["email", "phone"]);
const LINKS = new Set<FieldKey>(["linkedin_url", "github_url", "portfolio_url"]);

/** Never on a page, whatever is chosen. */
export const NEVER = [
  "work_authorized",
  "needs_sponsorship",
  "citizenship",
  "date_of_birth",
  "veteran_status",
  "disability_status",
  "gender",
  "race_ethnicity",
  "hispanic_latino",
  "salary_expectation",
  "salary_min",
  "address",
  "postal_code",
  "resume_text",
] as const;

export type ProfileFacts = Partial<
  Record<
    | "full_name"
    | "preferred_name"
    | "email"
    | "phone"
    | "city"
    | "state"
    | "target_role"
    | "years_experience"
    | "education_level"
    | "willing_to_relocate"
    | "earliest_start"
    | "linkedin_url"
    | "github_url"
    | "portfolio_url"
    | (typeof NEVER)[number],
    unknown
  >
>;

/** Only the known field keys set to true. */
export function chosenFields(raw: unknown): Partial<Record<FieldKey, true>> {
  const out: Partial<Record<FieldKey, true>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const k of FIELD_KEYS) if ((raw as Record<string, unknown>)[k] === true) out[k] = true;
  return out;
}

const text = (v: unknown, max = 120): string | null => {
  const s = String(v ?? "")
    .replace(/[<>\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s.slice(0, max) : null;
};
const link = (v: unknown, hosts: RegExp | null): string | null => {
  const s = String(v ?? "").trim();
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (hosts && !hosts.test(u.hostname.toLowerCase())) return null;
    return u.toString().slice(0, 300);
  } catch {
    return null;
  }
};

/**
 * What the page shows: the chosen fields only, from the person's own profile
 * facts, never a NEVER field, contact only with the opt-in. Empty values are
 * left out.
 */
export function buildPublished(
  facts: ProfileFacts,
  titles: unknown,
  fields: unknown,
  contactOptIn: boolean,
): Record<string, PageValue> {
  const chosen = chosenFields(fields);
  const out: Record<string, PageValue> = {};
  const put = (k: FieldKey, v: string | string[] | number | boolean | null) => {
    if (!chosen[k]) return;
    if (CONTACT.has(k) && !contactOptIn) return;
    if (v === null || v === "" || (Array.isArray(v) && !v.length)) return;
    out[k] = v;
  };
  const first =
    text(facts.preferred_name, 40) ?? text(String(facts.full_name ?? "").split(/\s+/)[0], 40);
  put("display_name", first);
  put("headline", text(facts.target_role, 100));
  put(
    "roles",
    Array.isArray(titles)
      ? [...new Set(titles.map((t) => text(t, 80)).filter((t): t is string => Boolean(t)))].slice(
          0,
          8,
        )
      : null,
  );
  const city = text(facts.city, 60);
  const state = text(facts.state, 30);
  put("location", city && state ? `${city}, ${state}` : null);
  put("region", state);
  const years = Number(facts.years_experience);
  put(
    "years_experience",
    Number.isFinite(years) && years >= 0 && years <= 60 ? Math.round(years) : null,
  );
  put("education_level", text(facts.education_level, 60));
  put(
    "relocation",
    typeof facts.willing_to_relocate === "boolean" ? facts.willing_to_relocate : null,
  );
  put("earliest_start", text(facts.earliest_start, 30));
  put("linkedin_url", link(facts.linkedin_url, /(^|\.)linkedin\.com$/));
  put("github_url", link(facts.github_url, /(^|\.)github\.com$/));
  put("portfolio_url", link(facts.portfolio_url, null));
  const email = text(facts.email, 120);
  put("email", email && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) ? email : null);
  put("phone", text(facts.phone, 30));
  for (const k of NEVER) delete out[k];
  return out;
}

/**
 * Recruiter-search wording, from the person's own words only: the target
 * role and searched titles, de-duplicated, as recruiters type them. Nothing is
 * invented; a suggestion is for the person to accept.
 */
export function searchKeywords(published: Record<string, unknown>): string[] {
  const words = [
    published["headline"],
    ...(Array.isArray(published["roles"]) ? published["roles"] : []),
  ]
    .map((x) => String(x ?? "").trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const k = w.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out.slice(0, 10);
}

/** A page address that says nothing about the person: 24 lowercase letters and digits from random bytes. */
export function slugFrom(bytes: Uint8Array): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (const b of bytes) s += abc[b % abc.length];
  return s.slice(0, 24);
}

/** What the public page may answer: the published, chosen fields of an enabled, unrevoked page; null otherwise. */
export function publicView(
  row: {
    enabled?: boolean | null;
    public_page?: boolean | null;
    revoked_at?: string | null;
    published?: unknown;
    fields?: unknown;
    contact_opt_in?: boolean | null;
  } | null,
  pagesOn: boolean,
): Record<string, PageValue> | null {
  if (!pagesOn || !row || row.enabled !== true || row.public_page !== true || row.revoked_at)
    return null;
  const pub = row.published;
  if (!pub || typeof pub !== "object" || Array.isArray(pub)) return null;
  const chosen = chosenFields(row.fields);
  const out: Record<string, PageValue> = {};
  for (const [k, v] of Object.entries(pub as Record<string, PageValue>)) {
    if (!(k in FIELDS) || !chosen[k as FieldKey]) continue;
    if (CONTACT.has(k as FieldKey) && row.contact_opt_in !== true) continue;
    // The stored page is the person's own row and can be written around
    // publishVisibility: each value is held again to what it may be (fc/sec).
    // A link only https (never javascript: or data: on a public page), text
    // without markup, nothing nested.
    const safe = LINKS.has(k as FieldKey)
      ? link(v, null)
      : typeof v === "number" || typeof v === "boolean"
        ? v
        : Array.isArray(v)
          ? v.filter((x) => typeof x === "string").map((x) => text(x)).filter((x): x is string => Boolean(x)).slice(0, 40)
          : text(v, 300);
    if (safe === null || (Array.isArray(safe) && !safe.length)) continue;
    out[k] = safe;
  }
  return Object.keys(out).length ? out : null;
}

/** An introduction may go out only for the exact message authorised, to its domain, once, unrevoked. */
export function introAllowed(
  auths: Array<{
    draft_hash: string;
    recipient_domain: string;
    used_at?: string | null;
    revoked_at?: string | null;
  }>,
  draftHash: string,
  recipientDomain: string,
): boolean {
  const d = String(recipientDomain ?? "").toLowerCase();
  return auths.some(
    (a) =>
      a.draft_hash === draftHash &&
      a.recipient_domain.toLowerCase() === d &&
      !a.used_at &&
      !a.revoked_at,
  );
}

/** The hosts of hiring systems whose employer-run talent-community forms are official. */
const ATS_TALENT =
  /(^|\.)(myworkdayjobs\.com|icims\.com|successfactors\.(com|eu)|jobs\.sap\.com|greenhouse\.io|lever\.co|smartrecruiters\.com|ultipro\.com|paylocity\.com|avature\.net|phenompeople\.com|taleo\.net)$/;

/**
 * A talent-community form the person may join (they submit it; nothing is
 * registered for them): https, on the employer's own domain or its hiring
 * system's, never a job board.
 */
export function talentCommunityOk(
  url: string,
  employerDomain?: string | null,
): { ok: boolean; why: string } {
  let u: URL;
  try {
    u = new URL(String(url ?? ""));
  } catch {
    return { ok: false, why: "not a web address" };
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:") return { ok: false, why: "not a secure address" };
  if (isBoardHost(host)) return { ok: false, why: "a job board's: never joined for the person" };
  const own = String(employerDomain ?? "")
    .toLowerCase()
    .replace(/^www\./, "");
  if (own && (host === own || host.endsWith(`.${own}`)))
    return { ok: true, why: "the employer's own site" };
  if (ATS_TALENT.test(host)) return { ok: true, why: "the employer's hiring system" };
  return { ok: false, why: "not the employer's own site or hiring system" };
}
