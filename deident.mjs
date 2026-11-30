// ============================================================================
// deident.mjs — what leaves for a free model is not who the person is.
//
// The free tiers of the shared providers may keep what they are sent and
// have people read it (Gemini API "Unpaid Services": human reviewers may
// read inputs and outputs; OpenRouter's free endpoints may log or train on
// prompts). So, at the one place every model request passes (answers.mjs
// gemini()), before anything is sent outside the machine:
//
//   - the person's own identifiers (name, email, phone, street address and
//     postcode, profile links) become placeholders such as [[NAME]], and any
//     other email address, phone number or link the text carries does too;
//   - values of the sensitive kinds (a social security number, a date of
//     birth) are cut out and never restored;
//   - a request whose QUESTION is of a sensitive kind (self-identification,
//     health or disability, criminal record, immigration specifics,
//     SSN/DOB) is not sent at all: it is the person's to answer, never a
//     model's (selfid.mjs and factgate.mjs already route these; this is the
//     last net).
//
// The reply has the placeholders put back locally, so the person's answer
// carries their real details and the provider never saw them. Employers'
// names and job titles stay: an answer has to name the real experience it
// draws on, and they say nothing about who the person is on their own.
// Nothing here is printed or stored; the map lives only for one request.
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
export function sensitiveQuestion(question) {
  const q = String(question ?? "");
  return SENSITIVE_Q.some((re) => re.test(q));
}

/** The QUESTION a prompt ends with (answers.mjs writes "QUESTION:" before it), or "". */
export function promptQuestion(prompt) {
  const s = String(prompt ?? "");
  const at = s.lastIndexOf("\nQUESTION:");
  return at < 0 ? "" : s.slice(at + 10, at + 10 + 600);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The person's identifiers, from a profile row: each kind with its values,
 * longest first so "Jane Doe" goes before "Jane". Takes any profile shape
 * and keeps only strings that are worth replacing.
 */
export function personalFacts(profile) {
  const p = profile && typeof profile === "object" ? profile : {};
  const str = (v) => (typeof v === "string" ? v.trim() : "");
  const out = [];
  const add = (token, value, min = 3) => {
    const v = str(value);
    if (v.length >= min && !out.some((f) => f.value === v)) out.push({ token, value: v });
  };
  const full = str(p.full_name) || [str(p.first_name), str(p.last_name)].filter(Boolean).join(" ");
  add("NAME", full, 4);
  const parts = full.split(/\s+/).filter(Boolean);
  // First and last names on their own, only where they are a real name's
  // length and capitalised (they are matched case-sensitively, as words).
  if (parts.length > 1) {
    add("FIRST_NAME", str(p.first_name) || parts[0], 3);
    add("LAST_NAME", str(p.last_name) || parts[parts.length - 1], 3);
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
export function deidentify(text, facts = []) {
  let s = String(text ?? "");
  const map = new Map();
  let replaced = 0;
  let cut = 0;
  // Sensitive values first: gone, and never put back.
  s = s.replace(SSN, () => { cut++; return "[removed]"; });
  s = s.replace(DOB_LINE, (m) => { cut++; return m.replace(/\d{1,4}[/.\- ]\d{1,2}[/.\- ]\d{1,4}/, "[removed]"); });
  const counters = {};
  const tokenFor = (kind, value) => {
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
export function reidentify(text, map) {
  let s = String(text ?? "");
  if (!map || !map.size) return s;
  // Longest placeholder first, so [[NAME]] never eats [[NAME2]].
  const tokens = [...map.keys()].sort((a, b) => b.length - a.length);
  for (const t of tokens) s = s.split(t).join(map.get(t));
  // A model that dropped the brackets ("[NAME]") is put right too.
  for (const t of tokens) s = s.split(t.slice(1, -1)).join(map.get(t));
  return s;
}

/** Whether a reply still carries a placeholder that could not be put back. */
export const leftoverPlaceholder = (text) => /\[\[[A-Z_]+\d*\]\]/.test(String(text ?? ""));

/** The one line put before a de-identified prompt so the model keeps the placeholders. */
export const PLACEHOLDER_RULE = "Placeholders in double square brackets, such as [[NAME]] or [[EMAIL]], stand for the candidate's real details: where one is needed, write the placeholder exactly as it is.";
