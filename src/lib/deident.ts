// ============================================================================
// deident.ts — the panel's copy of deident.mjs, for the model calls made on
// the server (gemini.server.ts callGemini). Same rules, same placeholders;
// deident.test.ts checks the two give the same text on the same input.
// See deident.mjs for why: what leaves for a free model is not who the
// person is, and is put back locally.
// ============================================================================

const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const DOB_LINE = /\b(date of birth|birth ?date|d\.?o\.?b\.?)\b[^\n]{0,40}?\d{1,4}[/.\- ]\d{1,2}[/.\- ]\d{1,4}/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// A phone number: 10 or more digits with the usual separators. Not a year
// range ("2019-2023") and not a salary: those have fewer digits.
const PHONE = /(?<![\w.])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?![\w])/g;
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b(?:linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com)\/[^\s<>"')\]]+/gi;

/**
 * The kinds of question a model is never asked, whatever the provider:
 * they are the person's own to answer and are never guessed.
 */
const SENSITIVE_Q = [
  /\b(gender|sex|pronoun|race|ethnic|hispanic|latino|sexual orientation|transgender)\b/i,
  /\b(disabilit(y|ies)|health condition|medical condition|pregnan)/i,
  /\b(veteran|military service|protected veteran)\b/i,
  // "criminal record", never "cardiac arrest" or "medical device".
  /\b(criminal (record|history|conviction|background|offen[cs]e)|convicted|conviction|felony|felonies|misdemeanou?rs?|been arrested|sex offender)/i,
  /\b(visa (status|type|number)|immigration status|green card|alien (registration|number)|passport number|i-94|country of citizenship)\b/i,
  /\b(social security|ssn|date of birth|birth ?date|d\.?o\.?b\b)/i,
];

/** Whether a question is of a kind no model is ever asked. */
export function sensitiveQuestion(question: unknown): boolean {
  const q = String(question ?? "");
  return SENSITIVE_Q.some((re) => re.test(q));
}

/** The QUESTION a prompt ends with (answers.mjs writes "QUESTION:" before it), or "". */
export function promptQuestion(prompt: unknown): string {
  const s = String(prompt ?? "");
  const at = s.lastIndexOf("\nQUESTION:");
  return at < 0 ? "" : s.slice(at + 10, at + 10 + 600);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The person's identifiers, from a profile row: each kind with its values,
 * longest first so "Jane Doe" goes before "Jane". Takes any profile shape
 * and keeps only strings that are worth replacing.
 */
export type Fact = { token: string; value: string };
export function personalFacts(profile: unknown): Fact[] {
  const p = (profile && typeof profile === "object" ? profile : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out: Fact[] = [];
  const add = (token: string, value: unknown, min = 3) => {
    const v = str(value);
    if (v.length >= min && !out.some((f) => f.value === v)) out.push({ token, value: v });
  };
  const full = str(p["full_name"]) || [str(p["first_name"]), str(p["last_name"])].filter(Boolean).join(" ");
  add("NAME", full, 4);
  const parts = full.split(/\s+/).filter(Boolean);
  // First and last names on their own, only where they are a real name's
  // length and capitalised (they are matched case-sensitively, as words).
  if (parts.length > 1) {
    add("FIRST_NAME", str(p["first_name"]) || parts[0], 3);
    add("LAST_NAME", str(p["last_name"]) || parts[parts.length - 1], 3);
  }
  for (const [k, v] of Object.entries(p)) {
    if (typeof v !== "string") continue;
    if (/^(email|contact_email|alt_email)$/i.test(k)) add("EMAIL", v, 5);
    else if (/phone|mobile/i.test(k)) add("PHONE", v, 7);
    else if (/^(address|address_line\d?|street|street_address|address1|address2)$/i.test(k)) add("ADDRESS", v, 6);
    else if (/^(zip|zipcode|zip_code|postal|postal_code|postcode)$/i.test(k)) add("POSTCODE", v, 4);
    else if (/linkedin|github|portfolio|website|personal_url|homepage|url$/i.test(k)) add("LINK", v, 6);
  }
  return out.sort((a, b) => b.value.length - a.value.length);
}

/**
 * The text with the person's identifiers as placeholders and sensitive
 * values cut out. Returns { text, map, replaced, cut }: map turns each
 * placeholder back into what it stood for (kept on this machine only).
 */
export function deidentify(text: unknown, facts: Fact[] = []): { text: string; map: Map<string, string>; replaced: number; cut: number } {
  let s = String(text ?? "");
  const map = new Map<string, string>();
  let replaced = 0;
  let cut = 0;
  // Sensitive values first: gone, and never put back.
  s = s.replace(SSN, () => { cut++; return "[removed]"; });
  s = s.replace(DOB_LINE, (m) => { cut++; return m.replace(/\d{1,4}[/.\- ]\d{1,2}[/.\- ]\d{1,4}/, "[removed]"); });
  const counters: Record<string, number> = {};
  const tokenFor = (kind: string, value: string) => {
    for (const [t, v] of map) if (v === value) return t;
    counters[kind] = (counters[kind] ?? 0) + 1;
    const t = `[[${kind}${counters[kind] > 1 ? counters[kind] : ""}]]`;
    map.set(t, value);
    return t;
  };
  for (const f of facts) {
    const plain = /^(FIRST_NAME|LAST_NAME|NAME)$/.test(f.token);
    // Names as whole words, as written; the rest wherever they appear, any case.
    const re = plain ? new RegExp(`(?<![\\w])${esc(f.value)}(?![\\w])`, "g") : new RegExp(esc(f.value), "gi");
    s = s.replace(re, (m) => { replaced++; return tokenFor(f.token, plain ? f.value : m); });
  }
  s = s.replace(EMAIL, (m) => { replaced++; return tokenFor("EMAIL", m); });
  s = s.replace(LINK, (m) => { replaced++; return tokenFor("LINK", m); });
  s = s.replace(PHONE, (m) => { replaced++; return tokenFor("PHONE", m); });
  return { text: s, map, replaced, cut };
}

/** The reply with each placeholder put back as what it stood for. */
export function reidentify(text: unknown, map: Map<string, string> | null | undefined): string {
  let s = String(text ?? "");
  if (!map || !map.size) return s;
  // Longest placeholder first, so [[NAME]] never eats [[NAME2]].
  const tokens = [...map.keys()].sort((a, b) => b.length - a.length);
  for (const t of tokens) s = s.split(t).join(map.get(t) ?? t);
  // A model that dropped the brackets ("[NAME]") is put right too.
  for (const t of tokens) s = s.split(t.slice(1, -1)).join(map.get(t) ?? t);
  return s;
}

/** Whether a reply still carries a placeholder that could not be put back. */
export const leftoverPlaceholder = (text: unknown): boolean => /\[\[[A-Z_]+\d*\]\]/.test(String(text ?? ""));

/** The one line put before a de-identified prompt so the model keeps the placeholders. */
export const PLACEHOLDER_RULE = "Placeholders in double square brackets, such as [[NAME]] or [[EMAIL]], stand for the candidate's real details: where one is needed, write the placeholder exactly as it is.";
