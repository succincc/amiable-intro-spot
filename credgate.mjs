// gen/assess (qualification accuracy): a posting that requires a license or
// certification the person's record does not show is not qualified, and is
// never applied to.
//
// Before this, a regulated clinical role (registered nurse, LPN, CNA,
// pharmacist, therapist, certified medical assistant...) could reach the
// queue on title words alone ("care", "patient", "assistant", "technician")
// and the scorer's overlap, and the round opened its form: the minimum
// qualifications were read only when a form asked "do you meet them?"
// (requirements.mjs), never before the visit.
//
// A credential is required when:
//   the title names it ("Registered Nurse", "LPN", "CNA", "Pharmacist",
//   "Physical Therapist", "Certified Medical Assistant", "CDL-A Driver"...),
//   and the title is not plainly a non-clinical role that only mentions it
//   ("Nurse Recruiter", "Pharmaceutical Sales", "Medical Billing"); or
//   the posting's text requires it in so many words ("active RN license
//   required", "must hold a current CNA certification", "licensed as a
//   pharmacist").
// The record shows it when the resume, the roles entered, the target role or
// a qualification the person confirmed names it (an abbreviation counts).
// Nothing is guessed: a family not in this list is never gated, a driver's
// license (ordinary) is never gated, and a role the record shows is kept.
//
// Pure: no network, nothing printed.

/** Each credential family: what names it in a title, what in a posting requires it, what on a record shows it. */
export const CREDENTIALS = [
  { key: "rn", label: "a registered nurse (RN) license", title: /\b(registered nurse|r\.?n\.?(?=\b|\s|,|-|$)|staff nurse|charge nurse|travel nurse|icu nurse|emergency room nurse|operating room nurse|perioperative nurse|nurse (?:manager|supervisor|educator|case manager|navigator|clinician)|clinical nurse|school nurse|home health nurse|hospice nurse|triage nurse)\b/i, need: /\b(rn|registered nurse)\b[^.\n]{0,40}\b(licen[cs]e|licensure)\b|\blicen[cs]ed (?:as an? )?(?:rn|registered nurse)\b|\b(licen[cs]e|licensure)\b[^.\n]{0,30}\b(?:as an? )?(?:rn|registered nurse)\b/i, shows: /\b(rn|r\.n\.|registered nurse|bsn|adn|nclex[- ]?rn|nursing licen[cs]e)\b/i },
  { key: "lpn", label: "a practical/vocational nurse (LPN/LVN) license", title: /\b(lpn|lvn|licensed (?:practical|vocational) nurse)\b/i, need: /\b(lpn|lvn|licensed (?:practical|vocational) nurse)\b[^.\n]{0,40}\b(licen[cs]e|licensure)\b/i, shows: /\b(lpn|lvn|licensed (?:practical|vocational) nurse|nclex[- ]?pn|rn|registered nurse)\b/i },
  { key: "np", label: "a nurse practitioner license", title: /\b(nurse practitioner|aprn|fnp|pmhnp|crnp)\b/i, need: /\b(np|aprn|nurse practitioner)\b[^.\n]{0,40}\b(licen[cs]e|certification|board certified)\b/i, shows: /\b(nurse practitioner|aprn|fnp|pmhnp|crnp|np-c)\b/i },
  { key: "cna", label: "a nursing assistant (CNA) certification", title: /\b(cna|c\.n\.a\.|certified nursing assistant|certified nurse aide|stna|state tested nurse aide)\b/i, need: /\b(cna|certified nursing assistant|nurse aide)\b[^.\n]{0,40}\b(certification|certified|licen[cs]e|registry)\b|\b(active|current|valid)\b[^.\n]{0,20}\bcna\b/i, shows: /\b(cna|c\.n\.a\.|certified nursing assistant|nurse aide|stna|nursing assistant|lpn|lvn|rn|registered nurse)\b/i },
  { key: "pharmacist", label: "a pharmacist license", title: /\b(pharmacist|pharm\.?d)\b/i, need: /\bpharmacist\b[^.\n]{0,40}\blicen[cs]e\b|\blicensed (?:as a )?pharmacist\b/i, shows: /\b(pharmacist|pharm\.?d|r\.?ph)\b/i },
  { key: "pharmacy_tech", label: "a pharmacy technician license or certification", title: /\b(certified pharmacy tech\w*|cpht|pharmacy tech\w*)\b/i, need: /\b(pharmacy tech\w*|cpht|ptcb)\b[^.\n]{0,40}\b(licen[cs]e|registration|registered|certification|certified)\b|\b(licen[cs]e|registration|certification)\b[^.\n]{0,30}\bpharmacy tech/i, shows: /\b(pharmacy tech\w*|cpht|ptcb|pharmacist)\b/i, needsText: true },
  { key: "pt", label: "a physical therapy license", title: /\b(physical therapist|physical therapy assistant|dpt)\b/i, need: /\b(physical therap\w*)\b[^.\n]{0,40}\blicen[cs]e\b/i, shows: /\b(physical therap\w*|dpt|pta|pt licen[cs]e)\b/i },
  { key: "ot", label: "an occupational therapy license", title: /\b(occupational therapist|occupational therapy assistant|cota|otr\/l)\b/i, need: /\b(occupational therap\w*|cota)\b[^.\n]{0,40}\blicen[cs]e\b/i, shows: /\b(occupational therap\w*|cota|otr\/?l?)\b/i },
  { key: "slp", label: "a speech-language pathology license", title: /\b(speech[- ]language pathologist|speech therapist|slp|ccc-slp)\b/i, need: /\b(slp|speech[- ]language)\b[^.\n]{0,40}\b(licen[cs]e|ccc)\b/i, shows: /\b(speech[- ]language|slp|ccc-slp|speech therap\w*)\b/i },
  { key: "rt", label: "a respiratory therapy license", title: /\b(respiratory therapist|respiratory care practitioner|\brrt\b|\bcrt\b)\b/i, need: /\b(respiratory therap\w*|rrt|crt)\b[^.\n]{0,40}\b(licen[cs]e|credential)\b/i, shows: /\b(respiratory therap\w*|rrt|crt)\b/i },
  { key: "cma", label: "a medical assistant certification", title: /\b(certified medical assistant|registered medical assistant|cma|rma|ccma)\b/i, need: /\b(cma|rma|ccma|medical assistant)\b[^.\n]{0,40}\b(certification|certified|registration)\b[^.\n]{0,20}\b(required|must)\b|\b(must|required)\b[^.\n]{0,30}\b(cma|rma|ccma|medical assistant certification)\b/i, shows: /\b(cma|rma|ccma|medical assistant)\b/i },
  { key: "phleb", label: "a phlebotomy certification", title: /\b(certified phlebotom\w*)\b/i, need: /\bphlebotom\w*\b[^.\n]{0,40}\b(certification|certified|licen[cs]e)\b[^.\n]{0,20}\b(required|must)\b|\b(must|required)\b[^.\n]{0,30}\bphlebotomy (?:certification|licen[cs]e)\b/i, shows: /\b(phlebotom\w*|cpt-?1?|nha cpt)\b/i },
  { key: "emt", label: "an EMT or paramedic certification", title: /\b(emt|e\.m\.t\.|emergency medical technician|paramedic|aemt)\b/i, need: /\b(emt|paramedic|nremt)\b[^.\n]{0,40}\b(certification|certified|licen[cs]e)\b/i, shows: /\b(emt|e\.m\.t\.|emergency medical technician|paramedic|nremt|aemt)\b/i },
  { key: "dental_hyg", label: "a dental hygienist license", title: /\b(dental hygienist|\brdh\b)\b/i, need: /\b(dental hygien\w*|rdh)\b[^.\n]{0,40}\blicen[cs]e\b/i, shows: /\b(dental hygien\w*|rdh)\b/i },
  { key: "rad_tech", label: "a radiologic technologist registration", title: /\b(radiologic technologist|rad tech|x-ray tech\w*|ct technologist|mri technologist|arrt)\b/i, need: /\b(arrt|radiologic)\b[^.\n]{0,40}\b(registr\w*|certification|licen[cs]e)\b/i, shows: /\b(arrt|radiologic technolog\w*|rad tech|x-ray tech\w*|r\.?t\.?\(r\))\b/i },
  { key: "pa", label: "a physician assistant license", title: /\b(physician assistant|pa-c)\b/i, need: /\b(physician assistant|pa-c|nccpa)\b[^.\n]{0,40}\b(licen[cs]e|certification|certified)\b/i, shows: /\b(physician assistant|pa-c|nccpa)\b/i },
  { key: "social_work", label: "a clinical social work or counseling license", title: /\b(lcsw|lmsw|lpc|lmhc|lmft|licensed (?:clinical )?social worker|licensed professional counselor|licensed mental health counselor|marriage and family therapist)\b/i, need: /\b(lcsw|lmsw|lpc|lmhc|lmft)\b[^.\n]{0,40}\b(licen[cs]e|licensure|required)\b|\blicensed (?:clinical )?social worker\b[^.\n]{0,30}\b(required|must)\b/i, shows: /\b(lcsw|lmsw|lpc|lmhc|lmft|licensed (?:clinical )?social worker|licensed professional counselor|marriage and family therapist)\b/i },
  { key: "cdl", label: "a commercial driver's license (CDL)", title: /\b(cdl(?:[- ]?[abc])?|class [ab] (?:cdl|driver)|commercial driver)\b/i, need: /\b(cdl|commercial driver'?s licen[cs]e)\b[^.\n]{0,40}\b(required|must|valid|current|active|class [abc])\b|\b(class [ab]|valid|current|active)\b[^.\n]{0,20}\bcdl\b/i, shows: /\b(cdl|commercial driver'?s licen[cs]e|class [ab] licen[cs]e)\b/i },
];

/** A title that only mentions a clinical word and is plainly not the regulated role itself. */
const NOT_THE_ROLE = /\b(recruit\w*|talent|sales|marketing|billing|coder|coding|biller|software|engineer|developer|data|analyst|scientist|insurance|claims|account (?:manager|executive)|business|finance|it support|help ?desk|clerk|receptionist|front desk|scheduler|transport(?:er)?|housekeep\w*|dietary|cook|janitor\w*|security|instructor|professor|faculty|teacher|writer|editor|consultant|accountant|accounting|controller|audit\w*|management accountant)\b/i;
/** "Preferred", "a plus", "or willing to obtain", "within 90 days of hire": not a requirement now. */
const SOFT = /\b(preferred|a plus|is a plus|nice to have|desired|or (?:willing|able) to obtain|willingness to obtain|obtain(?:ed)? within|within \d+ (?:days|months)|upon hire|eligible (?:for|to sit)|in progress|pursuing|not required|will train|we will (?:help|sponsor|pay)|training provided)\b/i;

const words = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ");

/** The text of a posting's sentences that require the family's credential (a soft sentence does not count). */
function requiredIn(text, re) {
  for (const sentence of words(text).split(/(?<=[.;!?])\s+|\s+[•·▪◦-]\s+/)) {
    if (sentence.length > 400) continue;
    if (re.test(sentence) && !SOFT.test(sentence)) return true;
  }
  return false;
}

/**
 * The credentials a posting requires: [{ key, label, from: "title" | "text" }].
 * `job`: { title, description }.
 */
export function requiredCredentials(job = {}) {
  const title = words(job.title);
  const text = words(job.description);
  const out = [];
  const roleTitle = !NOT_THE_ROLE.test(title);
  for (const c of CREDENTIALS) {
    if (roleTitle && !SOFT.test(title) && c.title.test(title) && (!c.needsText || requiredIn(text, c.need))) out.push({ key: c.key, label: c.label, from: "title" });
    else if (requiredIn(text, c.need)) out.push({ key: c.key, label: c.label, from: "text" });
  }
  return out;
}

/** The person's own confirmed "yes" to a license or certification question, as words of the record. */
export function confirmedLicences(answers = []) {
  return (answers ?? []).filter((a) => /licen|certif/i.test(String(a?.question ?? a?.q_key ?? "")) && /^y/i.test(String(a?.answer ?? "").trim())).map((a) => String(a.question ?? a.q_key));
}

/** The record's own words: resume, roles entered, the target role, and qualifications the person confirmed. */
export function recordText({ profile = {}, roles = [], confirmed = [] } = {}) {
  return [profile?.resume_text, profile?.target_role, ...(roles ?? []).map((r) => `${r?.title ?? ""} ${r?.details ?? ""}`), ...(confirmed ?? []).map((q) => (typeof q === "string" ? q : q?.term ?? ""))].filter(Boolean).join("\n");
}

/**
 * Whether the person may be applied for: { keep: true } or { keep: false,
 * why, key, from }. An empty record (no resume yet) gates nothing: the
 * person is asked for a resume elsewhere, and nothing is concluded from
 * its absence.
 */
export function credentialVerdict(job, record) {
  const rec = String(record ?? "");
  if (rec.trim().length < 40) return { keep: true };
  for (const r of requiredCredentials(job)) {
    const fam = CREDENTIALS.find((c) => c.key === r.key);
    if (!fam.shows.test(rec)) return { keep: false, key: r.key, from: r.from, why: `requires ${r.label}, which your resume and profile do not show` };
  }
  return { keep: true };
}

/** Counts for the measurement (credmeasure.mjs), from postings and one record. Pure. */
export function credentialCounts(jobs, record) {
  const out = { postings: 0, excluded: 0, by_family: {}, by_status: {}, by_source: { title: 0, text: 0 } };
  for (const j of jobs ?? []) {
    out.postings++;
    const v = credentialVerdict(j, record);
    if (v.keep) continue;
    out.excluded++;
    out.by_family[v.key] = (out.by_family[v.key] ?? 0) + 1;
    out.by_status[j.status ?? "unknown"] = (out.by_status[j.status ?? "unknown"] ?? 0) + 1;
    out.by_source[v.from]++;
  }
  return out;
}
