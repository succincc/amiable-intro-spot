// ============================================================================
// credgate.ts — the credential gate: which licenses, degrees and
// certifications a role needs, which ones a resume shows a person holds, and
// whether they meet them. Pure: no imports, nothing read or written; Node
// reads it as it is (loadtest/roles/bench.mjs).
//
// Shared by the Eligible Roles catalog (eligible.ts) and, conceptually, the
// assessment gate (GEN-ASSESS): a role that needs a license or degree the
// person does not show is never recommended. A credential is "held" only when
// the person's own resume or record names it; nothing is inferred from a job
// title alone (a "Nurse Manager" title is not a nursing license).
// ============================================================================

export type Credential =
  | "rn_license"
  | "lpn_license"
  | "cna_cert"
  | "np_license"
  | "md_do"
  | "pharmacist_license"
  | "pt_ot_license"
  | "dental_hygiene_license"
  | "social_work_license"
  | "counselor_license"
  | "psychology_license"
  | "cpa"
  | "bar_admission"
  | "pe_license"
  | "architect_license"
  | "teaching_license"
  | "cdl"
  | "electrician_license"
  | "plumber_license"
  | "hvac_cert"
  | "real_estate_license"
  | "insurance_license"
  | "securities_license"
  | "emt_cert"
  | "nmls_license"
  | "bachelors"
  | "masters"
  | "doctorate";

export const CREDENTIAL_LABEL: Record<Credential, string> = {
  rn_license: "Registered Nurse (RN) license",
  lpn_license: "LPN/LVN license",
  cna_cert: "CNA certification",
  np_license: "Nurse Practitioner license",
  md_do: "Medical degree (MD/DO) and license",
  pharmacist_license: "Pharmacist license (PharmD)",
  pt_ot_license: "Physical/Occupational Therapy license",
  dental_hygiene_license: "Dental hygiene license",
  social_work_license: "Social work license (LCSW/LMSW)",
  counselor_license: "Counselor license (LPC/LMHC)",
  psychology_license: "Psychologist license",
  cpa: "CPA license",
  bar_admission: "Law degree and bar admission",
  pe_license: "Professional Engineer (PE) license",
  architect_license: "Architect license",
  teaching_license: "Teaching license/certification",
  cdl: "Commercial driver's license (CDL)",
  electrician_license: "Electrician license",
  plumber_license: "Plumbing license",
  hvac_cert: "HVAC/EPA 608 certification",
  real_estate_license: "Real estate license",
  insurance_license: "Insurance producer license",
  securities_license: "Securities license (Series 7/63/65)",
  emt_cert: "EMT/paramedic certification",
  nmls_license: "Mortgage loan originator license (NMLS)",
  bachelors: "Bachelor's degree",
  masters: "Master's degree",
  doctorate: "Doctorate",
};

/** What a resume line has to say for the person to hold each credential. */
const HELD: Array<[Credential, RegExp]> = [
  ["np_license", /\b(nurse practitioner|aprn|fnp-bc|fnp-c)\b/i],
  ["rn_license", /\b(registered nurse|rn license|nclex-rn)\b/i],
  ["rn_license", /(^|[^A-Za-z])RN(?![A-Za-z])/],
  ["lpn_license", /\b(licensed practical nurse|licensed vocational nurse)\b/i],
  ["lpn_license", /(^|[^A-Za-z])(LPN|LVN)(?![A-Za-z])/],
  ["cna_cert", /\bcertified nursing assistant\b/i],
  ["cna_cert", /(^|[^A-Za-z])CNA(?![A-Za-z])/],
  ["md_do", /\b(doctor of medicine|doctor of osteopathic medicine|medical license)\b/i],
  ["md_do", /(^|[^A-Za-z])(M\.D\.|D\.O\.)/],
  ["pharmacist_license", /\b(pharm\.?d|registered pharmacist|pharmacist license)\b/i],
  [
    "pt_ot_license",
    /\b(licensed physical therapist|licensed occupational therapist|doctor of physical therapy)\b/i,
  ],
  ["dental_hygiene_license", /\bregistered dental hygienist\b/i],
  ["social_work_license", /\b(lcsw|lmsw|licensed (clinical )?social worker)\b/i],
  ["counselor_license", /\b(licensed professional counselor|licensed mental health counselor)\b/i],
  ["counselor_license", /(^|[^A-Za-z])(LPC|LMHC)(?![A-Za-z])/],
  ["psychology_license", /\blicensed psychologist\b/i],
  ["cpa", /\bcertified public accountant\b/i],
  ["cpa", /(^|[^A-Za-z])CPA(?![A-Za-z])/],
  ["bar_admission", /\b(admitted to the .{0,30}bar|bar admission|member of the .{0,30}bar)\b/i],
  ["pe_license", /\b(professional engineer \(?pe\)?|licensed professional engineer|pe license)\b/i],
  ["architect_license", /\b(licensed architect|registered architect|ncarb)\b/i],
  [
    "teaching_license",
    /\b(teaching (license|certificate|certification)|certified teacher|state teaching)\b/i,
  ],
  ["cdl", /\bcommercial driver'?s? licen[cs]e\b/i],
  ["cdl", /(^|[^A-Za-z])CDL(?![A-Za-z])/],
  [
    "electrician_license",
    /\b(journeyman electrician|master electrician|licensed electrician|electrician license)\b/i,
  ],
  ["plumber_license", /\b(journeyman plumber|master plumber|licensed plumber|plumbing license)\b/i],
  ["hvac_cert", /\b(epa 608|hvac certification|nate certified)\b/i],
  [
    "real_estate_license",
    /\b(real estate (license|licensee|salesperson license)|licensed realtor|licensed real estate)\b/i,
  ],
  [
    "insurance_license",
    /\b(insurance (producer )?license|licensed insurance agent|life and health license)\b/i,
  ],
  ["securities_license", /\bseries (7|63|65|66)\b/i],
  ["emt_cert", /\b(emt-b|emt-basic|paramedic|nremt)\b/i],
  ["emt_cert", /(^|[^A-Za-z])EMT(?![A-Za-z])/],
  ["nmls_license", /\b(nmls|mortgage loan originator license)\b/i],
  ["doctorate", /\b(doctor of philosophy|doctor of education)\b/i],
  ["doctorate", /(^|[^A-Za-z])(Ph\.?D|Ed\.D)(?![A-Za-z])/],
  ["masters", /\b(master'?s (degree|of|in)|master of)\b/i],
  ["masters", /(^|[^A-Za-z])(MBA|MSW|MSN|M\.S\.|M\.A\.|M\.Ed|MS in|MA in)(?![A-Za-z])/],
  ["bachelors", /\b(bachelor'?s (degree|of|in)|bachelor of)\b/i],
  ["bachelors", /(^|[^A-Za-z])(BSN|BBA|B\.S\.|B\.A\.|B\.Sc|BS in|BA in)(?![A-Za-z])/],
];

/** A line that names a credential not (yet) the person's own: in progress, expected, or someone else's. */
const NOT_HELD =
  /\b(pursuing|expected|anticipated|candidate|in progress|working toward|currently enrolled|enrolled in|studying for|preparing for|eligible to sit|not yet)\b/i;
const OTHERS =
  /\b(assist\w*|report\w*|support\w*|help\w*|alongside|under|for|with|to) (the|a|an|our|my|each|licensed|supervising) (rn|lpn|cpa|nurses?|registered nurses?|attorneys?|physicians?|pharmacists?|engineers?|architects?|teachers?|electricians?|plumbers?|agents?)\b/i;

/** The credentials a resume (and the record's education level) shows, with the line that shows each. */
export function heldCredentials(
  resume: string,
  educationLevel?: string | null,
): Map<Credential, string> {
  const held = new Map<Credential, string>();
  const lines = String(resume ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  for (const [cred, re] of HELD) {
    if (held.has(cred)) continue;
    const line = lines.find((l) => re.test(l) && !NOT_HELD.test(l) && !OTHERS.test(l));
    if (line) held.set(cred, line.slice(0, 160));
  }
  const said = String(educationLevel ?? "").toLowerCase();
  // "Some college, working toward a bachelor's" is not a bachelor's.
  const edu = /some|toward|pursuing|progress|expected|incomplete|current/.test(said) ? "" : said;
  if (/doctor|ph\.?d/.test(edu) && !held.has("doctorate"))
    held.set("doctorate", `Education on file: ${educationLevel}`);
  if (/master|doctor|ph\.?d/.test(edu) && !held.has("masters"))
    held.set("masters", `Education on file: ${educationLevel}`);
  if (/bachelor|master|doctor|ph\.?d/.test(edu) && !held.has("bachelors"))
    held.set("bachelors", `Education on file: ${educationLevel}`);
  // A higher degree includes the lower one.
  if (held.has("doctorate") && !held.has("masters"))
    held.set("masters", held.get("doctorate") as string);
  if (
    (held.has("masters") || held.has("md_do") || held.has("pharmacist_license")) &&
    !held.has("bachelors")
  ) {
    held.set(
      "bachelors",
      (held.get("masters") ?? held.get("md_do") ?? held.get("pharmacist_license")) as string,
    );
  }
  // A nurse practitioner is a registered nurse.
  if (held.has("np_license") && !held.has("rn_license"))
    held.set("rn_license", held.get("np_license") as string);
  return held;
}

/**
 * What a role title needs, by the title's own words. Roles whose postings
 * nearly always demand a license or degree by law or by profession; any other
 * role needs nothing here (its posting may still ask, and the assessment gate
 * reads the posting itself).
 */
const NEEDS: Array<[RegExp, Credential[]]> = [
  [/\bnurse practitioner\b/i, ["np_license"]],
  [/\b(registered nurse|charge nurse|director of nursing)\b/i, ["rn_license"]],
  [
    /(?<!practical |vocational |nursing )\bnurse\b(?! practitioner| aide| assistant| recruiter)/i,
    ["rn_license"],
  ],
  [/\b(lpn|lvn|licensed practical nurse|licensed vocational nurse)\b/i, ["lpn_license"]],
  [/\b(certified nursing assistant|\bcna\b)/i, ["cna_cert"]],
  [
    /\b(physician|surgeon|hospitalist|psychiatrist)\b(?! assistant| associate| recruiter| liaison| relations| scheduler)/i,
    ["md_do"],
  ],
  [/\bpharmacist\b/i, ["pharmacist_license"]],
  [/\b(physical therapist|occupational therapist)\b/i, ["pt_ot_license"]],
  [/\bdental hygienist\b/i, ["dental_hygiene_license"]],
  [/\b(clinical social worker|licensed social worker|lcsw)\b/i, ["social_work_license"]],
  [
    /\b(licensed professional counselor|mental health counselor|therapist \(lpc\))\b/i,
    ["counselor_license"],
  ],
  [/\b(psychologist)\b/i, ["psychology_license"]],
  [/\b(cpa|certified public accountant|audit senior|senior auditor)\b/i, ["cpa"]],
  [/\b(attorney|lawyer|counsel\b|associate counsel)\b/i, ["bar_admission"]],
  [
    /\b(professional engineer|licensed engineer|civil engineer|structural engineer)\b/i,
    ["pe_license", "bachelors"],
  ],
  [
    /^(?!.*\b(software|solutions|cloud|data|enterprise|systems|security|technical|network|application|it|salesforce|integration)\b).*\barchitect\b/i,
    ["architect_license"],
  ],
  [
    /(?<!substitute )\b(teacher|classroom instructor)\b(?! assistant| aide|'s aide|'s assistant)/i,
    ["teaching_license", "bachelors"],
  ],
  [/\bsubstitute teacher\b/i, ["bachelors"]],
  [/\b(cdl|truck driver|tractor[- ]trailer|class a driver|commercial driver)\b/i, ["cdl"]],
  [/\b(loan officer|mortgage loan originator)\b/i, ["nmls_license"]],
  [
    /\b(controller|financial analyst|budget analyst|credit analyst|finance manager)\b/i,
    ["bachelors"],
  ],
  [/\b(electrician)\b(?!'?s? (apprentice|helper|assistant))/i, ["electrician_license"]],
  [/\b(plumber)\b(?!'?s? (apprentice|helper|assistant))/i, ["plumber_license"]],
  [/\b(hvac technician)\b/i, ["hvac_cert"]],
  [/\b(real estate agent|realtor|leasing agent \(licensed\))\b/i, ["real_estate_license"]],
  [/\b(insurance agent|insurance producer)\b/i, ["insurance_license"]],
  [/\b(financial advisor|stockbroker|registered representative)\b/i, ["securities_license"]],
  [/\b(emt|paramedic)\b/i, ["emt_cert"]],
  [/\b(staff accountant|senior accountant|auditor|actuary|economist)\b/i, ["bachelors"]],
  [/\b(software engineer|data scientist)\b/i, []],
  [/\b(school counselor|librarian)\b/i, ["masters"]],
  [/\b(professor|research scientist)\b/i, ["doctorate"]],
];

/** The credentials a role title needs (deduplicated). */
export function requiredCredentials(title: string): Credential[] {
  const out = new Set<Credential>();
  for (const [re, creds] of NEEDS)
    if (re.test(String(title ?? ""))) for (const c of creds) out.add(c);
  return [...out];
}

export type CredentialCheck = {
  required: Credential[];
  missing: Credential[];
  meets: boolean;
  /** For each required credential the person holds: the line that shows it. */
  evidence: Array<{ credential: Credential; line: string }>;
};

/** Whether the person meets a role's credentials, and which ones they lack. */
export function checkCredentials(
  title: string,
  held: Map<Credential, string>,
  extra: Credential[] = [],
): CredentialCheck {
  const required = [...new Set([...requiredCredentials(title), ...extra])];
  const missing = required.filter((c) => !held.has(c));
  return {
    required,
    missing,
    meets: missing.length === 0,
    evidence: required
      .filter((c) => held.has(c))
      .map((c) => ({ credential: c, line: held.get(c) as string })),
  };
}
