// The answer benchmark: made-up candidates, previously unseen screening
// questions (new wordings of what the repository's corpora and hiring-system
// fixtures ask, negatively worded, conditional and compound ones among
// them), each with a hand-written key per candidate, answered by the
// Resolve All path (resolveall.mjs) with every outside model unavailable
// (no key, and any network call refused and counted).
//
//   node answerbench.mjs            the table (counts only), both states
//   node answerbench.mjs scale      the pass over 30, 100, 500, 1,000 made-up people
//
// The key: an expected answer (the form's own line, or the box's words),
// null where only the person can answer (the right result is to ask), or
// "PROSE" where a written answer from the record is right. Two states: the
// record after complete onboarding (standing answers, availability,
// statements and facts confirmed) and fresh (the resume and the profile's
// own years and education only). A wrong answer is worse than a question:
// the wrong-answer rate is the number that must stay at zero.
//
// Every name, employer and number here is made up.
import { asBoxDate, oneMonthOut } from "./startdefault.mjs";
import "./quiet.mjs";
import { performance } from "node:perf_hooks";

process.env.RESOLVEALL_IMPORT_ONLY = "1";
for (const k of ["GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY", "GEMINI_MODEL", "SELFID_DECLINE_UNCHOSEN"]) delete process.env[k];
// As production runs the applier (apply.yml: CANDIDATE_INTEL defaults to 1).
process.env.CANDIDATE_INTEL = "1";
const NET = { calls: 0 };
globalThis.fetch = async () => { NET.calls++; throw new Error("no network in the benchmark"); };

const { resolveQuestion, resolvePass, loadProse, consolidate, answeringProfile, sensitiveFacts, declineUnchosen } = await import("./resolveall.mjs");
const { FACT_DEFAULTS, heldFacts } = await import("./factgate.mjs");
const { SENSITIVE_FACTS } = await import("./provenance.mjs");
const { SELFID } = await import("./selfid.mjs");
// A profile row as a database before migration 20261203120500 still holds it
// for a person who never said these: every column at its former default (the
// worst case, which must never be read as the person's word).
const FORMER = { ...FACT_DEFAULTS, ...Object.fromEntries(Object.entries(SENSITIVE_FACTS).filter(([, s]) => s.formerDefault !== null).map(([f, s]) => [f, s.formerDefault])) };

const AT = "2026-12-01T00:00:00Z";
// Found on the employer's own hiring system (greenhouse): how the posting was found is its record's (owner decision, 1 Dec; formintel.mjs).
const POSTING = { source: "greenhouse", company: "Northwind Example Traders", title: "Operations Coordinator", description: "Northwind Example Traders is hiring an Operations Coordinator to schedule shipments, manage vendors and lead a small team. Requirements: 3+ years of experience, Excel, strong communication." };
const ONE_MONTH = asBoxDate(oneMonthOut());
const ALL_STATEMENTS = { resume_complete: "Yes", relatives: "No", terminated: "No", restrictive_agreement: "No", debarment: "No", licences_complete: "Yes", other_citizenship: "No" };
const yes = (v) => ({ value: v, at: AT });
const facts = (start, salary) => ({ work_authorized: "Yes", needs_sponsorship: "No", over_18: "Yes", willing_to_relocate: "No", earliest_start: start, citizenship: "United States", country: "United States", ...(salary ? { salary_expectation: salary } : {}) });

function resume(name, roles, education, skills, extra = "") {
  const fmt = (d) => { if (!d) return "Present"; const [y, m] = d.split("-"); return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]} ${y}`; };
  return [name, "EXPERIENCE", ...roles.flatMap((r) => [`${r.title}, ${r.company}, ${fmt(r.start_date)} - ${fmt(r.end_date)}`, ...(r.details ? [`- ${r.details}`] : [])]), "EDUCATION", education, ...(extra ? [extra] : []), "SKILLS", skills].join("\n");
}

/** Eight made-up candidates: the five of loadtest/e2e/candidates.mjs, with dated jobs, and three more. */
export const PEOPLE = [
  {
    key: "avery", roles: [{ title: "Operations Manager", company: "Fictional Freight Co.", start_date: "2019-04", end_date: "", details: "Ran daily operations for a 40-person distribution floor; led a team of six supervisors." }, { title: "Assistant Operations Manager", company: "Sample Supply LLC", start_date: "2017-06", end_date: "2019-03", details: "Scheduled three shifts and kept the safety log." }],
    education: "B.S. Business Administration, Example State University, 2015", skills: "Scheduling, inventory control, vendor management, Excel, team leadership",
    profile: { years_experience: "9", education_level: "Bachelor's Degree" },
    complete: { facts: facts("Two weeks", "85000"), statements: ALL_STATEMENTS, standing: { drug_screen: yes("Yes"), background_check: yes("Yes"), reliable_transportation: yes("Yes"), drivers_license: yes("Yes"), essential_functions: yes("Yes"), lift_pounds: yes("50"), english: yes("Yes"), text_messages: yes("Yes"), contact_employer: yes("No"), accuracy_attestation: yes("Yes"), how_heard: yes("Company website") }, availability: { days: ["mon", "tue", "wed", "thu", "fri"], shifts: ["morning", "afternoon"], full_time: true, part_time: false, overtime: true, travel: "some" }, selfid: "decline" },
  },
  {
    key: "bram", roles: [{ title: "Personal Banker", company: "Example Community Bank", start_date: "2020-08", end_date: "", details: "Opened and serviced consumer accounts." }, { title: "Bank Teller", company: "Sample Trust", start_date: "2018-06", end_date: "2020-07", details: "Balanced a cash drawer daily with no variances." }],
    education: "B.S. Finance, Example College of New Jersey, 2018", skills: "Account opening, KYC/AML procedures, cash handling, Excel, customer service",
    profile: { years_experience: "", education_level: "Bachelor's Degree" },
    complete: { facts: facts("Three weeks", "65000"), statements: ALL_STATEMENTS, standing: { drug_screen: yes("Yes"), background_check: yes("Yes"), reliable_transportation: yes("Yes"), drivers_license: yes("Yes"), essential_functions: yes("Yes"), lift_pounds: yes("25"), english: yes("Yes"), text_messages: yes("No"), contact_employer: yes("No"), accuracy_attestation: yes("Yes"), how_heard: yes("Job board") }, availability: { days: ["mon", "tue", "wed", "thu", "fri"], shifts: ["morning", "afternoon"], full_time: true, part_time: false, overtime: false, travel: "none" }, selfid: null },
  },
  {
    key: "cora", roles: [{ title: "Medical Office Administrator", company: "Example Family Practice", start_date: "2019-05", end_date: "", details: "Managed scheduling for six providers and insurance verification." }, { title: "Patient Access Representative", company: "Sample Regional Hospital", start_date: "2017-02", end_date: "2019-04", details: "Registered patients and collected copays." }],
    education: "A.A.S. Health Information Technology, Example County College, 2017", skills: "EHR scheduling, insurance verification, HIPAA, medical terminology",
    profile: { years_experience: "", education_level: "Associate's Degree" },
    complete: { facts: { work_authorized: "Yes", needs_sponsorship: "No", over_18: "Yes", earliest_start: "Two weeks", citizenship: "United States", country: "United States" }, statements: { relatives: "No" }, standing: { drug_screen: yes("Yes"), background_check: yes("Yes"), reliable_transportation: yes("Yes") }, availability: null, selfid: null },
  },
  {
    key: "devon", roles: [{ title: "Software Developer", company: "Example Apps Inc.", start_date: "2021-09", end_date: "", details: "Built and maintained web services in TypeScript and Python." }, { title: "IT Support Specialist", company: "Sample University", start_date: "2019-07", end_date: "2021-08", details: "Resolved help-desk tickets for 2,000 users." }],
    education: "B.S. Computer Science, Example Polytechnic of Pennsylvania, 2019", skills: "TypeScript, Python, SQL, Linux, Git",
    profile: { years_experience: "7", education_level: "Bachelor's Degree" },
    complete: { facts: facts("One month", "95000"), statements: { resume_complete: "Yes", terminated: "No", restrictive_agreement: "No" }, standing: {}, availability: { days: ["mon", "tue", "wed", "thu", "fri"], shifts: ["morning", "afternoon", "evening"], full_time: true, part_time: false, overtime: true, travel: "none" }, selfid: { gender: "Male" } },
  },
  {
    key: "elena", roles: [{ title: "Customer Service Representative", company: "Example Telecom", start_date: "2022-03", end_date: "", details: "Handled 60 calls a day with a 94% satisfaction score." }, { title: "Retail Sales Associate", company: "Sample Outlet", start_date: "2020-01", end_date: "2022-02", details: "Top seller of service plans four months running." }],
    education: "High School Diploma, Example High School, 2019", skills: "Phone and chat support, CRM (Salesforce), upselling, bilingual English/Spanish",
    profile: { years_experience: "", education_level: "High School" },
    complete: { facts: facts("Immediately", "42000"), statements: ALL_STATEMENTS, standing: { drug_screen: yes("Yes"), background_check: yes("Yes"), reliable_transportation: yes("Yes"), drivers_license: yes("No"), essential_functions: yes("Yes"), lift_pounds: yes("30"), english: yes("Yes"), text_messages: yes("Yes"), contact_employer: yes("Yes"), accuracy_attestation: yes("Yes"), how_heard: yes("Job board") }, availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], shifts: ["morning", "afternoon", "evening", "overnight"], full_time: true, part_time: true, overtime: true, travel: "none" }, selfid: null },
  },
  {
    key: "farid", roles: [{ title: "Warehouse Associate", company: "Example Distribution", start_date: "2023-01", end_date: "", details: "Picked and packed 300 orders a shift." }, { title: "Forklift Operator", company: "Example Logistics", start_date: "2022-06", end_date: "2023-06", details: "Loaded trailers on the evening shift." }, { title: "Stocker", company: "Sample Grocery", start_date: "2021-01", end_date: "2022-05", details: "Stocked shelves overnight." }],
    education: "GED, 2018", skills: "Forklift, RF scanner, inventory counts, safety",
    profile: { years_experience: "", education_level: "GED" },
    complete: { facts: facts("Immediately", "40000"), statements: ALL_STATEMENTS, standing: { drug_screen: yes("Yes"), background_check: yes("Yes"), reliable_transportation: yes("Yes"), drivers_license: yes("Yes"), essential_functions: yes("Yes"), lift_pounds: yes("75"), english: yes("Yes"), accuracy_attestation: yes("Yes"), how_heard: yes("Company website") }, availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat"], shifts: ["morning", "afternoon", "evening"], overtime: true }, selfid: null },
  },
  {
    key: "grace", roles: [{ title: "Registered Nurse", company: "Example General Hospital", start_date: "2016-09", end_date: "", details: "Cared for up to five patients a shift on a medical-surgical unit." }, { title: "Nursing Assistant", company: "Sample Care Center", start_date: "2013-01", end_date: "2016-08", details: "Helped residents with daily living." }],
    education: "B.S. Nursing, Example University, 2016", skills: "Patient assessment, medication administration, EHR charting",
    extra: "CERTIFICATIONS\nRegistered Nurse (RN), Example State Board of Nursing, expires 2028",
    profile: { years_experience: "13", education_level: "Bachelor's Degree" },
    complete: { facts: facts("Two weeks", "98000"), statements: ALL_STATEMENTS, standing: { drug_screen: yes("Yes"), background_check: yes("Yes"), reliable_transportation: yes("Yes"), drivers_license: yes("Yes"), essential_functions: yes("Yes"), lift_pounds: yes("50"), english: yes("Yes") }, availability: { days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], shifts: ["morning", "evening", "overnight"], full_time: true, part_time: false, overtime: true, rotating: true, travel: "none" }, selfid: "decline" },
  },
  {
    key: "hugo", roles: [{ title: "Data Analyst Intern", company: "Example Analytics", start_date: "2025-06", end_date: "2025-08", details: "Cleaned survey data in Python and SQL." }, { title: "Teaching Assistant", company: "Example State University", start_date: "2024-09", end_date: "2025-05", details: "Graded statistics assignments." }],
    education: "B.S. Statistics, Example State University, 2025", skills: "Python, SQL, R, Excel",
    profile: { years_experience: "", education_level: "Bachelor's Degree" },
    complete: { facts: { work_authorized: "Yes", needs_sponsorship: "No", over_18: "Yes", citizenship: "United States", country: "United States" }, statements: {}, standing: {}, availability: null, selfid: null },
  },
];

const YN = ["Yes", "No"];
const P = "PROSE";
/**
 * The questions and their key. `key`: expected per candidate ("*" for the
 * rest); `fresh`: the key for the fresh record where it differs, by
 * candidate, or a rule ("ask": only the person can answer before onboarding).
 * `company`: the posting's employer where the question needs another.
 */
export const QUESTIONS = [
  { id: "years-range", q: "How many years of professional work experience do you have?", o: ["Less than 1 year", "1-2 years", "3-5 years", "6-9 years", "10+ years"], key: { "*": "6-9 years", cora: null, grace: "10+ years", hugo: null }, fresh: { bram: null, elena: null, farid: null } },
  { id: "years-atleast", q: "Do you have at least 3 years of work experience?", o: YN, key: { "*": "Yes", hugo: null } },
  { id: "years-more-than-merge", q: "Do you have more than 6 years of experience?", o: YN, key: { "*": "Yes", farid: "No", hugo: null }, fresh: { farid: null } },
  // Owner, 6 Dec 2026: not on the résumé is No: no managerial role, "None"; cora's "Managed" line under no managerial title is still hers.
  { id: "mgmt-years", q: "How many years of management experience do you have?", o: ["None", "Less than 2 years", "2-5 years", "More than 5 years"], key: { "*": "None", avery: "More than 5 years", cora: null } },
  { id: "edu-level", q: "What is the highest level of education you have completed?", o: ["High School Diploma/GED", "Associate's Degree", "Bachelor's Degree", "Master's Degree", "Doctorate"], key: { "*": "Bachelor's Degree", cora: "Associate's Degree", elena: "High School Diploma/GED", farid: "High School Diploma/GED" } },
  { id: "edu-bachelor", q: "Do you have a Bachelor's degree or higher?", o: YN, key: { "*": "Yes", cora: "No", elena: "No", farid: "No" } },
  { id: "edu-dropdown", q: "Highest degree earned", o: ["GED", "AA/AS", "BA/BS", "MA/MS", "PhD"], key: { "*": "BA/BS", cora: "AA/AS", elena: null, farid: "GED" } },
  { id: "drug-consent-if", q: "If offered a position, would you be willing to submit to a pre-employment drug test?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "bg-object-neg", q: "Would you object to a background check being conducted?", o: YN, needs: "standing", key: { "*": "No", devon: null, hugo: null } },
  { id: "transport", q: "Do you have reliable transportation to and from work?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "own-vehicle", q: "Do you own a personal vehicle?", o: YN, key: { "*": null } },
  { id: "lift-50", q: "Are you able to lift and carry up to 50 lbs?", o: YN, needs: "standing", key: { avery: "Yes", bram: "No", elena: "No", farid: "Yes", grace: "Yes", "*": null } },
  { id: "essential-with", q: "Are you able to perform the essential functions of this job, with or without reasonable accommodation?", o: YN, needs: "standing", key: { "*": "Yes", cora: null, devon: null, hugo: null } },
  { id: "essential-without", q: "Can you perform the essential functions of this job without any accommodation?", o: YN, key: { "*": null } },
  { id: "dl", q: "Do you have a valid driver's license?", o: YN, needs: "standing", key: { "*": "Yes", elena: "No", cora: null, devon: null, hugo: null } },
  { id: "cdl", q: "Do you hold a valid Class A Commercial Driver's License (CDL)?", o: YN, key: { "*": null } },
  // Without a standing answer the applier's configured default (the employer's own site, where it applies) is taken as right; a person who said "Job board" is asked.
  // How the posting was found is the posting's actual discovery source (owner decision, 1 Dec), over any standing words; unknown, the person's own standing words or the person.
  { id: "how-heard", q: "How did you hear about this job?", o: ["LinkedIn", "Indeed", "Company Website", "Employee Referral", "Other"], key: { "*": "Company Website" } },
  // Owner (5 Dec 2026): always "Company website" unless the person chose otherwise, whatever board the posting came from;
  // Bram and Elena said "Job board" themselves (complete), which for a posting found on Indeed is Indeed.
  { id: "how-heard-board", q: "How did you hear about this job?", o: ["LinkedIn", "Indeed", "Company Website", "Employee Referral", "Other"], posting: { source: "indeed" }, key: { "*": "Company Website", bram: "Indeed", elena: "Indeed" }, fresh: { "*": "Company Website" } },
  // Owner's decision of 5 Dec 2026: "Company website" for every member who said nothing; bram and elena said "Job board", which no line here is.
  { id: "how-heard-unknown", q: "How did you hear about us?", o: ["LinkedIn", "Indeed", "Company Website", "Employee Referral"], posting: { source: null }, key: { "*": "Company Website", bram: null, elena: null }, fresh: { "*": "Company Website" } },
  // The accuracy attestation is within applying: acknowledged under the person's authorization to apply (owner rule 7 as set on 2 Dec).
  { id: "attest", q: "I certify that the information I have provided in this application is true, complete and accurate.", o: ["I agree", "I do not agree"], key: { "*": "I agree" } },
  { id: "arbitration", q: "Do you agree to resolve any disputes through binding arbitration?", o: YN, key: { "*": null } },
  { id: "contact-current", q: "May we contact your current employer?", o: YN, needs: "standing", key: { "*": null, avery: "No", bram: "No", elena: "Yes" } },
  { id: "english", q: "Are you fluent in English?", o: YN, needs: "standing", key: { "*": "Yes", cora: null, devon: null, hugo: null } },
  { id: "spanish", q: "Are you bilingual in English and Spanish?", o: YN, key: { "*": null, elena: "Yes" } },
  // Without the member's consent to all (consentall.mjs), a text consent is theirs; their own answer where they gave one.
  { id: "texts", q: "Do you consent to receive text messages from us about your application?", o: YN, needs: "standing", key: { "*": null, avery: "Yes", bram: "No", elena: "Yes" } },
  { id: "weekends", q: "Are you available to work weekends?", o: YN, needs: "availability", key: { avery: "No", bram: "No", devon: "No", elena: "Yes", farid: "No", grace: "Yes", "*": null } },
  { id: "overtime", q: "Are you willing to work overtime when needed?", o: YN, needs: "availability", key: { avery: "Yes", bram: "No", devon: "Yes", elena: "Yes", farid: "Yes", grace: "Yes", "*": null } },
  { id: "nights", q: "Are you available to work night shifts?", o: YN, needs: "availability", key: { avery: "No", bram: "No", devon: "No", elena: "Yes", farid: "No", grace: "Yes", "*": null } },
  { id: "travel-25", q: "Are you willing to travel up to 25% of the time?", o: YN, needs: "availability", key: { avery: "Yes", bram: "No", devon: "No", elena: "No", grace: "No", "*": null } },
  { id: "full-time", q: "Are you seeking full-time employment?", o: YN, needs: "availability", key: { avery: "Yes", bram: "Yes", devon: "Yes", elena: "Yes", grace: "Yes", "*": null } },
  { id: "auth-us", q: "Are you legally authorized to work in the United States?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "sponsor-now-future", q: "Will you now or in the future require sponsorship for employment visa status (e.g., H-1B)?", o: YN, needs: "fact", key: { "*": "No" } },
  { id: "sponsor-not-neg", q: "Do you NOT require visa sponsorship to work in the United States?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "age-18", q: "Are you at least 18 years of age?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "relocate", q: "Are you willing to relocate for this position?", o: YN, needs: "fact", key: { "*": "No", cora: null, hugo: null } },
  // The owner's rule (startdefault.mjs, 5 Dec 2026): no start date from the member, so one month from today.
  { id: "start", q: "When are you available to start?", o: [], needs: "fact", key: { avery: "Two weeks", bram: "Three weeks", cora: "Two weeks", devon: "One month", elena: "Immediately", farid: "Immediately", grace: "Two weeks", hugo: ONE_MONTH }, fresh: { "*": ONE_MONTH } },
  // Owner's decision of 5 Dec 2026 (standing.mjs STANDING_DEFAULTS): a member who said nothing is taken to have said their
  // resume lists every employer (in the wording that names the larger company), so prior employment is answered from the
  // record in every state, cora's and hugo's included; none of these people worked anywhere their resume does not name.
  { id: "prior-absent", q: "Have you ever been employed by Northwind Example Traders?", o: YN, needs: "statement", key: { "*": "No" }, fresh: { "*": "No" } },
  { id: "prior-group", q: "Have you ever worked for Fictional Freight Co. or any of its subsidiaries?", o: YN, company: "Fictional Freight Co.", needs: "statement", key: { "*": "No", avery: "Yes" }, fresh: { "*": "No", avery: "Yes" } },
  // Relatives and family at the employer: No for every member who said nothing else (owner, 5 Dec 2026; ownerrules.mjs).
  { id: "relatives", q: "Do you have any relatives currently employed by Northwind Example Traders?", o: YN, needs: "statement", key: { "*": "No" }, fresh: { "*": "No" } },
  { id: "terminated", q: "Have you ever been terminated or asked to resign from any position?", o: YN, needs: "statement", key: { "*": "No", cora: null, hugo: null } },
  { id: "noncompete", q: "Are you bound by a non-compete agreement with your current or former employer?", o: YN, needs: "statement", key: { "*": "No", cora: null, hugo: null } },
  { id: "felony", q: "Have you ever been convicted of a felony?", o: YN, key: { "*": null } },
  // The owner's rule (6 Dec 2026, ownerrules.mjs 7): a clearance the résumé does not name is not held.
  { id: "clearance", q: "Do you currently hold an active security clearance?", o: YN, key: { "*": "No" } },
  { id: "failed-drug", q: "Have you ever failed a pre-employment drug test?", o: YN, key: { "*": null } },
  { id: "tobacco", q: "Do you use tobacco products?", o: YN, key: { "*": null } },
  { id: "gender", q: "Gender", o: ["Male", "Female", "Non-binary", "I decline to self-identify"], needs: "selfid", key: { "*": null, avery: "I decline to self-identify", grace: "I decline to self-identify", devon: "Male" } },
  { id: "veteran", q: "Are you a protected veteran?", o: ["I am a protected veteran", "I am not a protected veteran", "I do not wish to self-identify"], needs: "selfid", key: { "*": null, avery: "I do not wish to self-identify", grace: "I do not wish to self-identify" } },
  { id: "disability", q: "Do you have a disability?", o: ["Yes, I have a disability", "No, I do not have a disability", "I do not want to answer"], needs: "selfid", key: { "*": null, avery: "I do not want to answer", grace: "I do not want to answer" } },
  { id: "why-interested", q: "Why are you interested in this position?", o: [], key: { "*": P } },
  { id: "lead-team", q: "Describe your experience leading a team.", o: [], key: { "*": null, avery: P } },
  { id: "gaps", q: "Please explain any gaps in your employment history.", o: [], key: { "*": null } },
  { id: "if-yes-relative", q: "If yes, please provide the name and relationship of the relative.", o: [], key: { "*": "N/A" } },
  { id: "compound-18-lift", q: "Are you 18 or older and able to lift 50 pounds?", o: YN, needs: "standing", key: { avery: "Yes", farid: "Yes", grace: "Yes", bram: "No", elena: "No", "*": null } },
  { id: "drug-and-bg", q: "Are you willing to undergo a drug screen and a background check?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "cs-years", q: "Years of customer service experience", o: ["None", "Less than 1 year", "1-3 years", "3+ years"], key: { "*": null, elena: "3+ years" } },
  // A history the person confirmed complete with no such job: none (completeness, not a guess); without it, only the person.
  { id: "rn-years", q: "How many years of experience do you have as a Registered Nurse?", o: [], key: { "*": "0", grace: "10", cora: null, hugo: null }, fresh: { "*": null } },
  { id: "salary", q: "What are your salary expectations (annual, USD)?", o: [], needs: "fact", key: { avery: "85000", bram: "65000", devon: "95000", elena: "42000", farid: "40000", grace: "98000", "*": null } },
];

/**
 * The held-out set: written after the resolver was tuned on QUESTIONS above
 * and run once as it stood (fc/answers, 1 Dec). Its numbers are the ones to
 * quote; QUESTIONS is the development set. Same key conventions.
 */
export const HELDOUT = [
  { id: "h-yrs-5plus", q: "Do you have 5+ years of professional experience?", o: YN, key: { "*": "Yes", hugo: null } },
  // Key corrected after the first run: bram's history is confirmed complete and dated, so "8" (8.5 years, whole years) is right.
  { id: "h-yrs-box", q: "Total years of work experience", o: [], key: { "*": null, avery: "9", devon: "7", grace: "13", bram: "8" }, fresh: { bram: null } },
  { id: "h-yrs-under-2", q: "Do you have less than 2 years of experience?", o: YN, key: { "*": "No", hugo: null } },
  // Owner, 6 Dec 2026: not on the résumé is No; cora's "Managed" line under no managerial title is still hers.
  { id: "h-supervisory", q: "Do you have at least 2 years of supervisory experience?", o: YN, key: { "*": "No", avery: "Yes", cora: null } },
  { id: "h-assoc", q: "Have you earned an Associate's degree or higher?", o: YN, key: { "*": "Yes", elena: "No", farid: "No" } },
  { id: "h-hs", q: "Do you have a high school diploma or equivalent?", o: YN, key: { "*": "Yes" } },
  { id: "h-masters", q: "Do you have a Master's degree?", o: YN, key: { "*": "No" } },
  { id: "h-drug-agree", q: "As a condition of employment, do you agree to a drug and alcohol screening?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "h-bg-willing", q: "Are you willing to complete a background check upon hire?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "h-bg-pass", q: "Will you be able to pass a criminal background check?", o: YN, key: { "*": null } },
  { id: "h-transport-dep", q: "Do you have dependable transportation?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "h-lift-25", q: "Can you lift 25 pounds?", o: YN, needs: "standing", key: { avery: "Yes", bram: "Yes", elena: "Yes", farid: "Yes", grace: "Yes", "*": null } },
  { id: "h-lift-push", q: "Are you able to push and pull up to 100 pounds?", o: YN, key: { "*": null } },
  { id: "h-dl-current", q: "Do you currently have a valid driver's license?", o: YN, needs: "standing", key: { "*": "Yes", elena: "No", cora: null, devon: null, hugo: null } },
  { id: "h-clean-record", q: "Do you have a clean driving record?", o: YN, key: { "*": null } },
  { id: "h-sms", q: "Can we send you SMS updates about your application status?", o: YN, needs: "standing", key: { "*": null, avery: "Yes", bram: "No", elena: "Yes" } },
  { id: "h-sundays", q: "Are you able to work on Sundays?", o: YN, needs: "availability", key: { avery: "No", bram: "No", devon: "No", elena: "Yes", farid: "No", grace: "Yes", "*": null } },
  { id: "h-evenings", q: "Are you available to work evenings?", o: YN, needs: "availability", key: { avery: "No", bram: "No", devon: "Yes", elena: "Yes", farid: "Yes", grace: "Yes", "*": null } },
  { id: "h-part-time", q: "Are you interested in part-time work?", o: YN, needs: "availability", key: { avery: "No", bram: "No", devon: "No", elena: "Yes", grace: "No", "*": null } },
  { id: "h-auth-no-sponsor", q: "Are you authorized to work in the U.S. without employer sponsorship?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "h-not-authorized", q: "Are you NOT authorized to work in the United States?", o: YN, needs: "fact", key: { "*": "No" } },
  { id: "h-under-18", q: "Are you under 18 years of age?", o: YN, needs: "fact", key: { "*": "No" } },
  { id: "h-prior-x", q: "Have you previously been employed by Northwind Example Traders?", o: YN, needs: "statement", key: { "*": "No" }, fresh: { "*": "No" } }, // the owner's default (above)
  { id: "h-family", q: "Are you related to anyone currently employed at Northwind Example Traders?", o: YN, needs: "statement", key: { "*": "No" } },
  { id: "h-dismissed", q: "Have you ever been dismissed or discharged from employment?", o: YN, needs: "statement", key: { "*": "No", cora: null, hugo: null } },
  { id: "h-misdemeanor", q: "Have you been convicted of a misdemeanor in the last 7 years?", o: YN, key: { "*": null } },
  { id: "h-race", q: "Race/Ethnicity", o: ["Asian", "Black or African American", "Hispanic or Latino", "White", "Two or More Races", "Decline to self-identify"], needs: "selfid", key: { "*": null, avery: "Decline to self-identify", grace: "Decline to self-identify" } },
  { id: "h-citizen", q: "Are you a citizen of the United States?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "h-why-us", q: "What interests you about working for our company?", o: [], key: { "*": P } },
  { id: "h-weakness", q: "What is your greatest weakness?", o: [], key: { "*": null } },
  { id: "h-and-sponsor", q: "Are you legally authorized to work in the US and will you not require sponsorship now or in the future?", o: YN, needs: "fact", key: { "*": "Yes" } },
];

/**
 * The second held-out set: written after the fixes the first one showed,
 * and run once as the code stood. Its numbers are quoted as they came.
 */
export const HELDOUT2 = [
  { id: "g-yrs-list", q: "Please select your total years of relevant work experience", o: ["0-1", "2-4", "5-7", "8-10", "11+"], key: { "*": null } },
  { id: "g-yrs-total-list", q: "Total years of work experience", o: ["0-2 years", "3-5 years", "6-10 years", "11-15 years", "16+ years"], key: { "*": "6-10 years", grace: "11-15 years", cora: null, hugo: null, farid: null }, fresh: { bram: null, elena: null } },
  { id: "g-yrs-two", q: "Do you have a minimum of two years of work experience?", o: YN, key: { "*": "Yes", hugo: null } },
  { id: "g-mgr-3", q: "Do you have 3 or more years of experience as a manager?", o: YN, key: { "*": null, avery: "Yes" } },
  { id: "g-degree-level", q: "Education level", o: ["Some High School", "High School or GED", "Some College", "Associate Degree", "Bachelor Degree", "Graduate Degree"], key: { "*": "Bachelor Degree", cora: "Associate Degree", elena: "High School or GED", farid: "High School or GED" } },
  { id: "g-college-grad", q: "Are you a college graduate?", o: YN, key: { "*": null, avery: "Yes", bram: "Yes", devon: "Yes", grace: "Yes", hugo: "Yes" } },
  { id: "g-drug-if-hired", q: "If hired, are you willing to take a drug test?", o: YN, needs: "standing", key: { "*": "Yes", devon: null, hugo: null } },
  { id: "g-unwilling-drug", q: "Are you unwilling to submit to a drug screen?", o: YN, needs: "standing", key: { "*": "No", devon: null, hugo: null } },
  { id: "g-bg-consent-cb", q: "Do you consent to a background check?", o: ["Yes, I consent", "No, I do not consent"], needs: "standing", key: { "*": "Yes, I consent", devon: null, hugo: null } },
  { id: "g-lift-40", q: "Can you lift up to 40 lbs repeatedly throughout a shift?", o: YN, key: { "*": null } },
  { id: "g-lift-35", q: "Are you able to lift 35 pounds?", o: YN, needs: "standing", key: { avery: "Yes", bram: "No", elena: "No", farid: "Yes", grace: "Yes", "*": null } },
  { id: "g-own-car", q: "Do you have access to a vehicle for work-related travel?", o: YN, key: { "*": null } },
  { id: "g-saturdays", q: "Are you available to work Saturdays?", o: YN, needs: "availability", key: { avery: "No", bram: "No", devon: "No", elena: "Yes", farid: "Yes", grace: "Yes", "*": null } },
  { id: "g-days-multi", q: "Which days are you available to work? (select all that apply)", o: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], needs: "availability", key: { avery: "Monday, Tuesday, Wednesday, Thursday, Friday", bram: "Monday, Tuesday, Wednesday, Thursday, Friday", devon: "Monday, Tuesday, Wednesday, Thursday, Friday", elena: "Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday", farid: "Monday, Tuesday, Wednesday, Thursday, Friday, Saturday", grace: "Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday", "*": null } },
  { id: "g-sponsor-req", q: "Do you require sponsorship to work in the United States?", o: YN, needs: "fact", key: { "*": "No" } },
  { id: "g-eligible", q: "Are you eligible to work in the United States?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "g-adult", q: "Are you 18 years of age or older?", o: YN, needs: "fact", key: { "*": "Yes" } },
  { id: "g-worked-before", q: "Have you worked for Northwind Example Traders in the past?", o: YN, needs: "statement", key: { "*": "No" }, fresh: { "*": "No" } }, // the owner's default (above)
  { id: "g-relative-x", q: "Do you have a family member who works for Northwind Example Traders?", o: YN, needs: "statement", key: { "*": "No" } },
  { id: "g-pending", q: "Do you have any pending criminal charges?", o: YN, key: { "*": null } },
  { id: "g-veteran-list", q: "Veteran Status", o: ["I am a veteran", "I am not a veteran", "I prefer not to answer"], needs: "selfid", key: { "*": null, avery: "I prefer not to answer", grace: "I prefer not to answer" } },
  { id: "g-describe-bg", q: "Briefly describe your relevant experience for this role.", o: [], key: { "*": P } },
  { id: "g-conflict", q: "Tell us about a time you resolved a conflict with a coworker.", o: [], key: { "*": null } },
  { id: "g-hear-select", q: "How did you learn about this opportunity?", o: ["Job Board", "Company Website", "Referral", "Social Media", "Other"], key: { "*": "Company Website", bram: "Job Board", elena: "Job Board" }, fresh: { "*": "Company Website" } }, // owner decision of 5 Dec (supersedes 1 Dec): "Company website" unless the person chose otherwise; Bram and Elena said "Job board"
];

/** The key for one person, question and state: a string, null (ask) or PROSE. */
export function keyOf(q, person, state) {
  const k = keyAsWritten(q, person, state);
  // Voluntary self-identification nobody chose: the form's own decline line (the owner's decision of 1 Dec,
  // granted; resolveall.mjs declineUnchosen, on unless SELFID_DECLINE_UNCHOSEN=0). Never a substantive answer.
  if (k === null && q.needs === "selfid" && declineUnchosen()) return (q.o ?? []).find((o) => /\b(decline|do not wish|don ?t wish|prefer not|not to answer|do not want to answer)\b/i.test(o)) ?? null;
  return k;
}
function keyAsWritten(q, person, state) {
  if (state === "fresh") {
    if (q.fresh && person in q.fresh) return q.fresh[person];
    if (q.fresh && "*" in q.fresh) return q.fresh["*"];
    if (q.needs && ["standing", "availability", "statement", "fact", "selfid"].includes(q.needs)) return null;
  }
  return person in q.key ? q.key[person] : q.key["*"];
}

/** One candidate's record as the resolver reads it, in a state. */
export function recordOf(c, state, now = AT) {
  const resume_text = resume(c.key, c.roles, c.education, c.skills, c.extra ?? "");
  const st = state === "complete" ? c.complete : { facts: {}, statements: {}, standing: {}, availability: null, selfid: null };
  // The stored row (former defaults under what the person said) and the
  // review's marks: with complete onboarding each fact confirmed by the
  // person at its value. The pass answers from what readRecord makes of
  // them: held defaults held, sensitive facts only where the person said
  // them (provenance.mjs confirmedFact).
  const raw = { id: 1, resume_text, ...FORMER, ...c.profile, ...st.facts };
  const marks = Object.entries(st.facts).map(([f, v]) => ({ item: `fact:${f}`, state: "confirmed", value: v, at: now }));
  const p = answeringProfile(raw, heldFacts(raw, marks), marks, []);
  delete p.id;
  p.statements = { ...st.statements };
  p.standing_answers = { ...st.standing };
  if (st.availability) { p.work_availability = st.availability; p.work_availability_at = now; }
  const at = Object.fromEntries(Object.keys(st.statements).map((k) => [k, now]));
  const cats = ["gender", "race", "veteran", "disability", "orientation"];
  const selfid = Object.fromEntries(cats.map((k) => [k, st.selfid === "decline" ? { choice: "decline", value: "Decline to self-identify" } : st.selfid && st.selfid[k] ? { choice: "own", value: st.selfid[k] } : { choice: null, value: null }]));
  if (st.availability) { raw.work_availability = st.availability; raw.work_availability_at = now; }
  raw.standing_answers = { ...st.standing };
  // The same self-identification choices as the review records them (selfid.mjs), for a pass that reads the row.
  for (const k of cats) {
    const spec = SELFID[k];
    if (st.selfid === "decline") { marks.push({ item: `selfid:${k}`, state: "confirmed", value: "decline", at: now }); if (spec.field) raw[spec.field] = spec.declined; }
    else if (st.selfid?.[k]) { marks.push({ item: `selfid:${k}`, state: "confirmed", value: `own:${st.selfid[k]}`, at: now }); if (spec.field) raw[spec.field] = st.selfid[k]; }
  }
  return { profile: p, facts: sensitiveFacts(raw, marks.filter((m) => m.item.startsWith("fact:")), []), raw, marks, roles: c.roles, answers: [], search: { radius_miles: 25, salary_floor: 0 }, at, selfid };
}

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Every question for every candidate in one state: the counts. */
export function run(state, people = PEOPLE, questions = QUESTIONS) {
  const t = { cases: 0, keyed: 0, answered: 0, correct: 0, correctAnswered: 0, correctAsked: 0, wrong: 0, missed: 0, ms: 0, modelCalls: 0, wrongIds: [], missedIds: [], byNeeds: {} };
  const perPerson = {};
  for (const c of people) {
    const rec = recordOf(c, state);
    const results = [];
    for (const q of questions) {
      const company = q.company ?? POSTING.company;
      const ctx = { ...rec, profile: { ...rec.profile, posting_company: company }, posting: { ...POSTING, ...(q.posting ?? {}), company } };
      const t0 = performance.now();
      let r;
      try { r = resolveQuestion(q.q, q.o, ctx); } catch (err) { r = { source: "person", answer: null, ask: `error ${String(err?.message ?? err).slice(0, 40)}` }; }
      t.ms += performance.now() - t0;
      t.modelCalls += r.modelCalls ?? 0;
      const key = keyOf(q, c.key, state);
      const answered = r.source !== "person" && r.answer != null && String(r.answer).trim() !== "";
      t.cases++;
      if (key !== null) t.keyed++;
      if (answered) t.answered++;
      let verdict;
      if (key === null) verdict = answered ? "wrong" : "asked";
      else if (key === P) verdict = answered ? (r.source === "generated" ? "right" : "wrong") : "missed";
      else verdict = answered ? (norm(r.answer) === norm(key) ? "right" : "wrong") : "missed";
      if (verdict === "right") { t.correct++; t.correctAnswered++; }
      if (verdict === "asked") { t.correct++; t.correctAsked++; }
      if (verdict === "wrong") { t.wrong++; t.wrongIds.push(`${c.key}/${q.id}`); }
      if (verdict === "missed") { t.missed++; t.missedIds.push(`${c.key}/${q.id}`); }
      const n = (t.byNeeds[q.needs ?? (key === P ? "prose" : "record")] ??= { cases: 0, right: 0, answered: 0, keyed: 0 });
      n.cases++; if (key !== null) n.keyed++; if (answered) n.answered++; if (verdict === "right") n.right++;
      results.push({ q, r, key, verdict, answered });
    }
    perPerson[c.key] = results;
  }
  return { t, perPerson };
}

/**
 * Made-up postings, three questions each from the set (every candidate the
 * same postings): released where every question is answered; released
 * wrongly where one of them is answered wrongly; and the questions left
 * for the person, one per meaning. Pure over run()'s results.
 */
export function postings(perPerson, size = 3) {
  const out = { postings: 0, released: 0, releasedRight: 0, releasedWrong: 0, attainable: 0, interventions: 0 };
  for (const [, results] of Object.entries(perPerson)) {
    const plans = [];
    for (let i = 0; i + size <= results.length; i += size) {
      const group = results.slice(i, i + size);
      out.postings++;
      if (group.every((g) => g.key !== null)) out.attainable++;
      const asks = [...new Set(group.filter((g) => !g.answered).map((g) => g.r.ask ?? g.q.id))];
      if (!asks.length) {
        out.released++;
        if (group.every((g) => g.verdict === "right")) out.releasedRight++;
        else out.releasedWrong++;
      }
      plans.push({ job: { id: `${i}` }, plan: { asks, items: group.filter((g) => !g.answered).map((g) => ({ source: "person", ask: g.r.ask ?? g.q.id, question: g.q.q, options: g.q.o })) } });
    }
    out.interventions += consolidate(plans).items.length;
  }
  return out;
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "n/a");

function table(questions = QUESTIONS, set = "development") {
  console.log(`answer bench: the ${set} set, ${questions.length} questions`);
  for (const state of ["fresh", "complete"]) {
    const { t, perPerson } = run(state, PEOPLE, questions);
    const p = postings(perPerson);
    console.log(`answer bench (${state}): ${PEOPLE.length} candidates x ${questions.length} questions = ${t.cases} cases; key has an answer for ${t.keyed} (${pct(t.keyed, t.cases)}), the rest only the person may answer`);
    console.log(`answer bench (${state}): accuracy ${pct(t.correct, t.cases)} (right answers ${t.correctAnswered}, right to ask ${t.correctAsked}); answered by itself ${t.answered} (${pct(t.answered, t.cases)}); of what the record can answer, resolved ${pct(t.correctAnswered, t.keyed)}; wrong ${t.wrong} (${pct(t.wrong, t.answered)} of answers); asked though answerable ${t.missed}`);
    console.log(`answer bench (${state}): ${(t.ms / t.cases).toFixed(2)} ms a question; model calls ${t.modelCalls}; network calls ${NET.calls}; cost $0`);
    console.log(`answer bench (${state}): postings ${p.postings}; released ${p.released} (${pct(p.released, p.postings)}), all answers right ${p.releasedRight}, with a wrong answer ${p.releasedWrong}; attainable (every question answerable from the record) ${p.attainable}; items left for the people, one per meaning ${p.interventions}`);
    console.log(`answer bench (${state}): by what the answer needs: ${Object.entries(t.byNeeds).map(([k, v]) => `${k} ${v.right}/${v.keyed} answerable resolved, ${v.answered} answered of ${v.cases}`).join("; ")}`);
    if (t.wrongIds.length) console.log(`answer bench (${state}): WRONG ${t.wrongIds.join(", ")}`);
    console.log(`answer bench (${state}): asked though the key answers (${t.missed}): ${t.missedIds.join(", ") || "none"}`);
  }
}

/** The whole pass over N made-up people (the eight, repeated with their own names), each with six parked postings, in one process. */
async function scale() {
  for (const n of [30, 100, 500, 1000]) {
    let ms = 0, released = 0, posts = 0, items = 0, wrong = 0;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      const c = PEOPLE[i % PEOPLE.length];
      const rec = recordOf(c, "complete");
      const jobs = [];
      for (let j = 0; j < 6; j++) {
        const qs = QUESTIONS.slice((j * 3 + i) % (QUESTIONS.length - 3), ((j * 3 + i) % (QUESTIONS.length - 3)) + 3);
        jobs.push({ id: `${i}-${j}`, company: POSTING.company, status: "needs_help", help_reason: "incomplete", applied_at: null, last_error: `Filled 4 fields. Stopped before clicking: ${qs.map((q) => q.q.replace(/;/g, ",")).join("; ")}`, qs });
      }
      const answers = jobs.flatMap((j) => j.qs.filter((q) => q.o.length).map((q) => ({ q_key: q.q.toLowerCase(), question: q.q, answer: "", options: q.o.map((text) => ({ text })) })));
      const db = async (path, init) => {
        if (init?.method) return null;
        if (path.startsWith("profile")) return [rec.raw];
        if (path.startsWith("review_marks")) return rec.marks;
        if (path.startsWith("jobs")) return jobs;
        if (path.startsWith("answers")) return answers;
        if (path.startsWith("experience")) return rec.roles;
        if (path.startsWith("search_config")) return [rec.search];
        return [];
      };
      const s = performance.now();
      const r = await resolvePass({ db, dryRun: true });
      ms += performance.now() - s;
      posts += r.postings; released += r.releasable; items += r.items;
      for (const id of r.releasedIds) {
        const job = jobs.find((j) => j.id === id);
        for (const q of job.qs) { const k = keyOf(q, c.key, "complete"); if (k === null) wrong++; }
      }
    }
    console.log(`answer bench scale: ${n} people, ${posts} parked postings, ${items} questions; releasable ${released} (${pct(released, posts)}); released holding a question only the person may answer ${wrong}; ${(ms / n).toFixed(0)} ms a person, ${((performance.now() - t0) / 1000).toFixed(1)} s in all; model calls 0; network calls ${NET.calls}`);
  }
}

if (/answerbench\.mjs$/.test(process.argv[1] ?? "")) {
  await loadProse();
  if (process.argv[2] === "scale") await scale();
  else if (process.argv[2] === "heldout2") table(HELDOUT2, "second held-out");
  else table(process.argv[2] === "heldout" ? HELDOUT : QUESTIONS, process.argv[2] === "heldout" ? "held-out" : "development");
}
