// ============================================================================
// eligible.ts — Eligible Roles: every role a person's resume shows they could
// realistically be hired for, each with the resume lines that show it, its
// seniority, the credentials it needs and whether they hold them; and the one
// function that turns a person's search mode into the titles the engine
// searches for (effectiveTitles).
//
// Pure: imports only other pure modules by relative path, reads and writes
// nothing; Node reads it as it is (loadtest/roles/bench.mjs, unit.mjs).
//
// In-house and free (Tier 1): rules over the resume text, the jobs it lists
// (roles.ts rolesFrom) and the record's own numbers. No model is called.
//
// Gates (a role failing one is never recommended; it is listed in `withheld`
// with the reason, so nothing is hidden):
//   credentials   a license or degree the role needs and the resume does not
//                 show (credgate.ts)
//   pay           the role's typical upper pay is below the person's own
//                 minimum (salary_min / salary_floor / salary_expectation)
//   seniority     without a minimum on file, roles well below the level the
//                 resume shows (a store owner is not offered Cashier); and
//                 roles more than one step above it
//   remote        a role done only on site, where the person searches remote only
//   employment    a role that is typically part-time, where the person chose
//                 full-time only
// Pay ranges are typical United States ranges, ESTIMATES kept in this file,
// used only as a floor check; they are never shown as an offer.
// ============================================================================

import {
  checkCredentials,
  CREDENTIAL_LABEL,
  heldCredentials,
  type Credential,
} from "./credgate.ts";
import { rolesFrom } from "./roles.ts";

export type Level = "entry" | "mid" | "senior" | "lead";
const LEVELS: Level[] = ["entry", "mid", "senior", "lead"];

export type SearchMode = "targeted" | "eligible" | "both";
export const SEARCH_MODES: SearchMode[] = ["targeted", "eligible", "both"];

export type RoleStatus = "suggested" | "approved" | "excluded" | "manual";

export type EligibleRole = {
  key: string;
  title: string;
  family: string;
  level: Level;
  reason: string;
  evidence: string[];
  credentials: string[];
  meets: boolean;
  pay: { lo: number; hi: number; estimate: true } | null;
  status: RoleStatus;
  source: "generated" | "manual";
};

export type Withheld = { title: string; why: string };

// ---------------------------------------------------------------------------
// What a resume can show, as capability. Each signal names what it is in
// plain words (for the reason) and the lines that show it.
// ---------------------------------------------------------------------------
type Signal = { key: string; label: string; re: RegExp };
const SIGNALS: Signal[] = [
  {
    key: "retail",
    label: "retail and cash handling",
    re: /\b(cashier|point of sale|pos system|cash register|register|retail|sales floor|merchandis\w*)\b/i,
  },
  {
    key: "cust",
    label: "customer service",
    re: /\b(customer service|customers?|clients?|guests?|escalat\w*|complaints?)\b/i,
  },
  {
    key: "mgmt",
    label: "managing people",
    re: /\b(store manager|general manager|assistant manager|operations manager|office manager|shift (lead|supervisor)|supervis\w+|managed (a )?(team|staff|crew|\d+)|led a team|direct reports|team of \d+|manager)\b/i,
  },
  {
    key: "owner",
    label: "running a business",
    re: /\b(owner|co-?founder|founder|self-employed|proprietor|owned and operated|my own business|ran (my|our|a) (own )?business)\b/i,
  },
  {
    key: "sales",
    label: "sales",
    re: /\b(sales|quota|pipeline|prospect\w*|closed \w+ deals|upsell\w*|b2b|new accounts)\b/i,
  },
  {
    key: "fin",
    label: "money and books",
    re: /\b(bookkeep\w*|payroll|invoic\w*|budget\w*|p&l|profit and loss|quickbooks|reconcil\w*|accounts payable|accounts receivable|financial statements?|accounting)\b/i,
  },
  {
    key: "ops",
    label: "operations",
    re: /\b(operations|vendors?|suppliers?|procure\w*|purchasing|process improvement|cost (control|reduction|savings)|logistics)\b/i,
  },
  {
    key: "inv",
    label: "inventory and logistics",
    re: /\b(inventory|warehouse|supply chain|shipping|receiving|fulfil+ment|stock(ing|room)?)\b/i,
  },
  {
    key: "hr",
    label: "hiring and staff scheduling",
    re: /\b(hir(ed|ing)|recruit\w*|interview\w*|onboard\w*|human resources|staffing|schedul\w+ (staff|employees|shifts)|employee schedules?)\b/i,
  },
  {
    key: "train",
    label: "training and coaching",
    re: /\b(train(ed|ing)|coach\w*|mentor\w*|taught|instruct\w*|curriculum)\b/i,
  },
  {
    key: "software",
    label: "software development",
    re: /\b(software|developer|programm\w+|python|javascript|typescript|java|react|node\.?js|git|rest api|apis?)\b/i,
  },
  {
    key: "data",
    label: "data and reporting",
    re: /\b(sql|excel|dashboards?|analytics|kpis?|metrics|tableau|power bi|data analysis|(sales|weekly|monthly|financial|management) reports?|reporting)\b/i,
  },
  {
    key: "mkt",
    label: "marketing",
    re: /\b(marketing|social media|content|seo|campaigns?|brand\w*|instagram|newsletters?)\b/i,
  },
  {
    key: "admin",
    label: "office administration",
    re: /\b(administrative|clerical|filing|data entry|front office|calendars?|reception\w*)\b/i,
  },
  {
    key: "it",
    label: "technical support",
    re: /\b(help desk|troubleshoot\w*|it support|networks?|hardware|technical support|active directory|service desk)\b/i,
  },
  {
    key: "clinical",
    label: "clinical patient care",
    re: /\b(patients?|clinical|nursing|hospital|medications?|vital signs|charting|ehr|epic|telemetry|med-surg|icu)\b/i,
  },
  {
    key: "hadmin",
    label: "healthcare administration",
    re: /\b(medical billing|medical records|insurance verification|patient registration|hipaa|prior authori[sz]ation|coding \(icd|icd-10)\b/i,
  },
  {
    key: "food",
    label: "food service and hospitality",
    re: /\b(restaurant|food service|kitchen|barista|line cook|hospitality|front of house|banquet|catering)\b/i,
  },
  {
    key: "edu",
    label: "teaching and tutoring",
    re: /\b(teach\w*|tutor\w*|classroom|students?|lesson plans?)\b/i,
  },
  {
    key: "trades",
    label: "maintenance and trades",
    re: /\b(construction|carpent\w*|electrical|plumbing|hvac|maintenance|repairs?|install\w*)\b/i,
  },
  {
    key: "driving",
    label: "driving and delivery",
    re: /\b(driver|deliver(y|ies)|routes?|cdl|forklift)\b/i,
  },
  {
    key: "writing",
    label: "writing and editing",
    re: /\b(wrote|write|writ(ing|er)|edit(ed|ing|or)|copywrit\w*|publish\w*|documentation)\b/i,
  },
  {
    key: "pm",
    label: "project coordination",
    re: /\b(projects?|timelines?|stakeholders?|milestones?|agile|scrum|roadmaps?)\b/i,
  },
  {
    key: "research",
    label: "research and analysis",
    re: /\b(research\w*|laborator(y|ies)|experiments?|thesis|statistic\w*)\b/i,
  },
  {
    key: "legal",
    label: "legal and compliance",
    re: /\b(legal|paralegal|contracts?|compliance|regulatory)\b/i,
  },
  {
    key: "design",
    label: "design",
    re: /\b(graphic design|figma|adobe|photoshop|illustrator|ux|user interface|visual design)\b/i,
  },
];

// ---------------------------------------------------------------------------
// The role catalog: title | family | level | pay lo-hi ($k, typical US range,
// an ESTIMATE) | signals (any one qualifies; "+" joins ones all needed) |
// flags (p = typically part-time, o = on site only).
// ---------------------------------------------------------------------------
const TABLE = `
Cashier|retail|entry|24-36|retail|po
Retail Sales Associate|retail|entry|25-38|retail|po
Customer Service Representative|service|entry|32-45|cust|
Call Center Representative|service|entry|31-44|cust|
Front Desk Associate|service|entry|28-40|cust+admin|o
Bank Teller|finance|entry|30-42|retail+fin,retail+cust|o
Keyholder|retail|entry|30-40|retail+mgmt|o
Shift Supervisor|retail|mid|35-50|mgmt+retail,mgmt+food|o
Assistant Store Manager|retail|mid|42-60|mgmt+retail|o
Store Manager|retail|senior|55-90|mgmt+retail|o
District Manager|retail|lead|85-130|mgmt+retail+owner,mgmt+retail+ops|o
Retail Operations Manager|operations|senior|65-100|mgmt+retail+ops,owner+retail|
Customer Service Manager|service|senior|55-85|mgmt+cust|
Customer Success Manager|service|mid|60-100|cust+sales,cust+mgmt|
Client Relationship Manager|service|senior|65-105|cust+owner,cust+sales+mgmt|
Customer Experience Manager|service|senior|65-100|cust+mgmt|
Member Services Representative|service|entry|33-46|cust|
Patient Access Representative|healthcare|entry|33-45|cust+hadmin,cust+clinical|o
Office Manager|operations|mid|50-75|mgmt+admin,owner+admin,owner+fin|o
Operations Coordinator|operations|mid|45-62|ops,admin+pm|
Operations Manager|operations|senior|70-115|mgmt+ops,owner|
General Manager|operations|senior|70-120|mgmt+owner,mgmt+ops,owner|o
Business Operations Manager|operations|senior|80-125|owner+ops,owner+fin|
Small Business Consultant|operations|senior|70-120|owner|
Franchise Business Consultant|operations|senior|70-110|owner+retail,owner+food|
Business Development Manager|sales|senior|75-130|owner+sales,sales+mgmt|
Business Development Representative|sales|entry|45-70|sales|
Sales Representative|sales|entry|40-75|sales|
Inside Sales Representative|sales|entry|40-65|sales|
Account Executive|sales|mid|60-120|sales+cust,sales+owner|
Account Manager|sales|mid|55-90|sales+cust,owner+cust|
Territory Sales Manager|sales|senior|75-125|sales+mgmt,sales+owner|
Sales Manager|sales|senior|75-130|sales+mgmt|
Partnerships Manager|sales|senior|80-130|owner+sales|
Vendor Relations Manager|operations|senior|65-105|owner+ops,mgmt+ops|
Purchasing Manager|operations|senior|70-115|ops+mgmt,owner+inv|
Buyer|operations|mid|55-85|ops+inv,owner+inv,retail+inv|
Procurement Specialist|operations|mid|55-80|ops|
Inventory Control Specialist|logistics|entry|38-55|inv|o
Inventory Manager|logistics|senior|60-90|inv+mgmt,inv+owner|o
Logistics Coordinator|logistics|mid|45-62|inv+ops,inv+admin|
Supply Chain Analyst|logistics|mid|60-90|inv+data|
Warehouse Supervisor|logistics|mid|50-72|inv+mgmt|o
Warehouse Associate|logistics|entry|32-42|inv|o
Distribution Center Manager|logistics|senior|80-120|inv+mgmt+ops|o
Bookkeeper|finance|mid|42-60|fin|
Accounts Payable Specialist|finance|entry|42-58|fin|
Accounts Receivable Specialist|finance|entry|42-58|fin|
Payroll Specialist|finance|mid|48-68|fin+hr|
Billing Specialist|finance|entry|40-55|fin,hadmin|
Staff Accountant|finance|mid|55-80|fin|
Senior Accountant|finance|senior|75-105|fin+data|
Financial Analyst|finance|mid|65-95|fin+data|
Finance Manager|finance|senior|95-145|fin+mgmt,fin+owner|
Controller|finance|lead|120-180|fin+mgmt+owner|
Budget Analyst|finance|mid|65-90|fin+data|
Credit Analyst|finance|mid|55-85|fin+data|
Recruiting Coordinator|hr|entry|45-62|hr|
Recruiter|hr|mid|55-85|hr+sales,hr|
HR Coordinator|hr|entry|45-60|hr+admin,hr|
HR Generalist|hr|mid|58-82|hr+mgmt,hr+fin|
HR Manager|hr|senior|80-125|hr+mgmt+owner,hr+mgmt+fin|
Training Coordinator|hr|mid|48-68|train|
Training Specialist|hr|mid|52-75|train|
Corporate Trainer|hr|mid|58-85|train+mgmt,train+sales|
Learning and Development Manager|hr|senior|85-125|train+mgmt|
Workforce Planning Analyst|hr|mid|58-85|hr+data|
Administrative Assistant|admin|entry|38-52|admin|
Executive Assistant|admin|mid|55-80|admin+pm,admin+mgmt|
Office Administrator|admin|entry|40-55|admin|o
Data Entry Specialist|admin|entry|32-42|admin+data|p
Program Coordinator|admin|mid|45-62|pm,admin+train|
Project Coordinator|projects|mid|50-70|pm|
Project Manager|projects|senior|80-125|pm+mgmt,pm+owner|
Program Manager|projects|senior|90-140|pm+mgmt|
Operations Analyst|operations|mid|60-88|ops+data|
Business Analyst|operations|mid|70-100|data+ops,data+pm,data+owner|
Data Analyst|data|mid|65-95|data|
Reporting Analyst|data|mid|58-82|data|
Business Intelligence Analyst|data|mid|75-110|data+software|
Data Engineer|data|mid|100-150|software+data|
Software Engineer|software|mid|100-160|software|
Junior Software Developer|software|entry|65-90|software|
Frontend Developer|software|mid|85-135|software+design,software|
Backend Developer|software|mid|95-150|software|
Full Stack Developer|software|mid|95-145|software|
Senior Software Engineer|software|senior|140-200|software|
QA Analyst|software|mid|60-90|software,it+data|
Solutions Engineer|software|mid|100-150|software+sales,software+cust|
Technical Support Specialist|it|entry|45-62|it,software+cust|
Help Desk Technician|it|entry|40-55|it|
IT Support Specialist|it|entry|45-62|it|
Systems Administrator|it|mid|70-100|it|
Implementation Specialist|it|mid|60-90|software+cust,it+train|
Marketing Coordinator|marketing|entry|45-60|mkt|
Marketing Specialist|marketing|mid|52-75|mkt|
Social Media Manager|marketing|mid|55-85|mkt|
Content Writer|marketing|entry|45-65|writing|
Copywriter|marketing|mid|55-85|writing+mkt|
Marketing Manager|marketing|senior|80-130|mkt+mgmt,mkt+owner|
Digital Marketing Specialist|marketing|mid|52-75|mkt+data|
Brand Manager|marketing|senior|85-130|mkt+mgmt|
Technical Writer|writing|mid|70-100|writing+software,writing+it|
Editor|writing|mid|52-78|writing|
Graphic Designer|design|mid|50-75|design|
UX Designer|design|mid|85-125|design+software,design+research|
Restaurant Manager|food|senior|52-80|food+mgmt,food+owner|o
Food Service Manager|food|senior|50-75|food+mgmt|o
Kitchen Manager|food|senior|50-72|food+mgmt|o
Catering Manager|food|senior|52-78|food+mgmt,food+owner|o
Server|food|entry|25-45|food|po
Barista|food|entry|24-34|food|po
Line Cook|food|entry|30-42|food|o
Hotel Front Desk Agent|hospitality|entry|30-40|food+cust|o
Hotel Operations Manager|hospitality|senior|60-95|food+mgmt|o
Event Coordinator|hospitality|mid|45-62|food+pm,pm+cust|
Registered Nurse|clinical|mid|75-110|clinical|o
Charge Nurse|clinical|senior|85-120|clinical+mgmt|o
Nurse Manager|clinical|lead|105-150|clinical+mgmt|o
Clinical Nurse Educator|clinical|senior|90-125|clinical+train|
Nurse Case Manager|clinical|senior|82-110|clinical|
Telehealth Nurse|clinical|mid|75-100|clinical|
Utilization Review Nurse|clinical|senior|80-105|clinical|
Licensed Practical Nurse|clinical|entry|50-65|clinical|o
Certified Nursing Assistant|clinical|entry|33-42|clinical|o
Medical Assistant|clinical|entry|36-46|clinical|o
Patient Care Coordinator|healthcare|mid|42-58|clinical+admin,hadmin|
Medical Billing Specialist|healthcare|entry|40-55|hadmin|
Medical Records Specialist|healthcare|entry|38-52|hadmin|
Medical Office Manager|healthcare|senior|55-80|hadmin+mgmt,clinical+mgmt+admin|o
Clinical Research Coordinator|healthcare|mid|52-72|clinical+research|o
Pharmacist|clinical|senior|125-160|clinical|o
Physical Therapist|clinical|mid|85-110|clinical|o
Teacher|education|mid|48-75|edu|o
Tutor|education|entry|30-50|edu|p
Teaching Assistant|education|entry|28-38|edu|o
Instructional Designer|education|mid|65-95|edu+design,train+writing|
Academic Advisor|education|mid|45-60|edu+cust|
Maintenance Technician|trades|mid|42-62|trades|o
Facilities Manager|trades|senior|70-105|trades+mgmt,trades+owner|o
Construction Project Manager|trades|senior|85-130|trades+pm,trades+owner|o
Electrician|trades|mid|55-90|trades|o
Plumber|trades|mid|52-85|trades|o
HVAC Technician|trades|mid|50-78|trades|o
Delivery Driver|logistics|entry|35-50|driving|o
Truck Driver|logistics|mid|55-80|driving|o
Dispatcher|logistics|mid|42-58|driving+admin,driving+cust|o
Fleet Manager|logistics|senior|70-100|driving+mgmt|o
Paralegal|legal|mid|50-72|legal|
Compliance Analyst|legal|mid|62-90|legal+data|
Contract Administrator|legal|mid|58-85|legal+admin,legal+ops|
Attorney|legal|senior|110-190|legal|
Research Assistant|research|entry|38-52|research|
Research Analyst|research|mid|58-85|research+data|
Real Estate Agent|sales|mid|45-110|sales|
Insurance Agent|sales|mid|45-85|sales+cust|
Financial Advisor|finance|mid|60-120|fin+sales|
Loan Officer|finance|mid|55-100|fin+sales|
Certified Public Accountant|finance|senior|80-125|fin|
Civil Engineer|engineering|mid|75-110|research+pm|
Home Health Nurse|clinical|mid|75-100|clinical|o
Travel Nurse|clinical|mid|90-140|clinical|o
Triage Nurse|clinical|mid|75-100|clinical|
Occupational Health Nurse|clinical|mid|75-100|clinical|o
Quality Improvement Nurse|clinical|senior|82-108|clinical+data,clinical+mgmt|
Clinical Documentation Specialist|clinical|senior|80-105|clinical|
Nurse Auditor|clinical|senior|80-105|clinical|
Infusion Nurse|clinical|mid|78-105|clinical|o
Clinical Operations Manager|healthcare|senior|90-130|clinical+mgmt|
Director of Nursing|clinical|lead|115-165|clinical+mgmt|o
Clinical Informatics Specialist|healthcare|senior|85-120|clinical+data,clinical+software|
Healthcare Quality Analyst|healthcare|mid|68-95|clinical+data|
Clinical Program Manager|healthcare|senior|90-130|clinical+pm,clinical+mgmt+train|
Nurse Recruiter|hr|mid|65-90|clinical+hr,clinical+mgmt+train|
Admissions Counselor|education|entry|42-55|edu+cust,edu+admin|
Curriculum Developer|education|mid|55-80|edu+writing|
Education Program Coordinator|education|mid|45-60|edu+admin|
Enrollment Specialist|education|entry|40-52|edu+admin|
Substitute Teacher|education|entry|28-40|edu|po
Proofreader|writing|entry|40-60|writing|
Communications Coordinator|marketing|entry|45-62|writing+admin,writing+mkt|
Customer Support Specialist|service|entry|38-52|cust,it|
Scheduling Coordinator|admin|entry|38-50|admin|
Receptionist|admin|entry|32-42|admin|o
Records Clerk|admin|entry|34-45|admin|
Library Assistant|education|entry|30-40|edu+admin|o
Cloud Support Associate|it|entry|60-85|it+software|
Associate Product Manager|software|entry|85-120|software+pm|
Data Analyst Associate|data|entry|55-75|data+software,data+research|
Junior Data Engineer|data|entry|75-100|software+data|
Shipping and Receiving Clerk|logistics|entry|34-45|inv|o
Material Handler|logistics|entry|33-44|inv|o
Order Picker|logistics|entry|32-42|inv|o
Fulfillment Associate|logistics|entry|32-43|inv|o
Forklift Operator|logistics|entry|36-48|driving+inv|o
Shipping Coordinator|logistics|mid|40-55|inv+admin,inv+ops,inv+driving|
Production Associate|logistics|entry|33-44|inv|o
Courier|logistics|entry|33-45|driving|o
Prep Cook|food|entry|28-38|food|o
Warehouse Lead|logistics|mid|42-55|inv+train,inv+mgmt|o
Commercial Driver|logistics|mid|52-78|driving|o
`;

type Entry = {
  title: string;
  family: string;
  level: Level;
  lo: number;
  hi: number;
  any: string[][];
  partTime: boolean;
  onsite: boolean;
};
export const ROLE_TABLE: Entry[] = TABLE.trim()
  .split("\n")
  .map((line) => {
    const [title = "", family = "", level = "entry", pay = "0-0", sig = "", flags = ""] =
      line.split("|");
    const [lo, hi] = pay.split("-").map(Number);
    return {
      title,
      family,
      level: level as Level,
      lo: (lo ?? 0) * 1000,
      hi: (hi ?? 0) * 1000,
      any: sig.split(",").map((g) => g.split("+").filter(Boolean)),
      partTime: flags.includes("p"),
      onsite: flags.includes("o"),
    };
  });

// ---------------------------------------------------------------------------
// Reading the person.
// ---------------------------------------------------------------------------
export type Person = {
  resume: string;
  profile?: Record<string, unknown> | null;
  search?: Record<string, unknown> | null;
};

export const titleKey = (t: string) =>
  String(t ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const lineList = (resume: string) =>
  String(resume ?? "")
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^[\s•●▪◦·\-*–]+/, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((l) => l.length > 2);

/** A yearly figure from a stored amount: an hourly rate (under $200) is taken as 2,080 hours. */
export function yearly(v: unknown): number | null {
  const n = Number(
    String(v ?? "")
      .replace(/[$,\s]/g, "")
      .replace(/k$/i, "000"),
  );
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n < 200) return Math.round(n * 2080);
  if (n < 1000) return null;
  return Math.round(n);
}

/** The person's own minimum pay: the highest of what they set; null when nothing is on file. */
export function minimumPay(p: Person): number | null {
  const vals = [
    p.profile?.["salary_min"],
    p.search?.["salary_floor"],
    p.profile?.["salary_expectation"],
  ]
    .map(yearly)
    .filter((n): n is number => n !== null);
  return vals.length ? Math.max(...vals) : null;
}

/** Years of work the resume shows: the dated jobs (overlaps counted once), else the span of years named. */
export function yearsOfWork(resume: string, now = new Date()): number {
  const year = (s: string | null) => {
    if (!s) return null;
    if (/present|current|now/i.test(s)) return now.getUTCFullYear();
    const m = s.match(/(19|20)\d{2}/);
    return m ? Number(m[0]) : null;
  };
  const spans = rolesFrom(resume)
    .map((r) => [year(r.start_date), year(r.end_date)] as const)
    .filter((s): s is readonly [number, number] => s[0] !== null && s[1] !== null && s[1] >= s[0]);
  if (spans.length) {
    const years = new Set<number>();
    for (const [a, b] of spans) for (let y = a; y < Math.max(b, a + 1); y++) years.add(y);
    return years.size;
  }
  return 0;
}

/** A degree line dated this year or last (or expected). */
export function recentGraduate(lines: string[], now = new Date()): boolean {
  const y = now.getUTCFullYear();
  return lines.some((l) => {
    if (
      !/\b(bachelor|master|associate'?s degree|b\.?s\.?|b\.?a\.?|m\.?s\.?|graduat|class of|diploma|degree)\b/i.test(
        l,
      )
    )
      return false;
    const years = [...l.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
    return (
      years.length > 0 &&
      Math.max(...years) >= y - 1 &&
      Math.max(...years) <= y + 1 &&
      !/\b(present|current)\b/i.test(l)
    );
  });
}

export type Reading = {
  lines: string[];
  signals: Map<string, string[]>;
  years: number;
  level: Level;
  held: Map<Credential, string>;
  heldTitles: string[];
  minPay: number | null;
};

/** What the resume and record show: signals with their lines, years, level, credentials, pay floor. */
export function readPerson(p: Person, now = new Date()): Reading {
  const lines = lineList(p.resume);
  const signals = new Map<string, string[]>();
  for (const s of SIGNALS) {
    const hits = lines.filter((l) => s.re.test(l));
    if (hits.length)
      signals.set(
        s.key,
        hits.slice(0, 3).map((l) => l.slice(0, 160)),
      );
  }
  const typed = Number(p.profile?.["years_experience"]);
  const years = Number.isFinite(typed) && typed > 0 ? typed : yearsOfWork(p.resume, now);
  let rank = years >= 10 ? 2 : years >= 3 ? 1 : 0;
  if (signals.has("mgmt")) rank = Math.max(rank, years >= 3 ? 2 : 1);
  if (signals.has("owner") && years >= 3) rank = Math.max(rank, 2);
  if (signals.has("owner") && signals.has("mgmt") && years >= 8) rank = 3;
  // A degree finished within the last year, with no management behind it:
  // a new graduate, entry level whatever part-time jobs ran beside the studies.
  if (recentGraduate(lines, now) && !signals.has("mgmt") && !signals.has("owner") && years < 5)
    rank = 0;
  return {
    lines,
    signals,
    years,
    level: LEVELS[rank] as Level,
    held: heldCredentials(p.resume, String(p.profile?.["education_level"] ?? "")),
    heldTitles: rolesFrom(p.resume)
      .map((r) => r.title)
      .filter(Boolean),
    minPay: minimumPay(p),
  };
}

const remoteOnly = (s: Record<string, unknown> | null | undefined) => s?.["remote_only"] === true;
const fullTimeOnly = (s: Record<string, unknown> | null | undefined) => {
  const t = s?.["employment_types"];
  return (
    Array.isArray(t) && t.length > 0 && !t.some((x) => /part|any|contract|temp/i.test(String(x)))
  );
};

const money = (n: number) => `$${Math.round(n / 1000)}k`;

// ---------------------------------------------------------------------------
// The catalog.
// ---------------------------------------------------------------------------
export type Catalog = {
  roles: EligibleRole[];
  withheld: Withheld[];
  level: Level;
  years: number;
  minPay: number | null;
  floor: "pay" | "seniority" | "none";
};

export const CATALOG_MAX = 60;

/** Every role the resume supports, through every gate; most fitting first. */
export function buildCatalog(p: Person, now = new Date()): Catalog {
  const r = readPerson(p, now);
  const rank = LEVELS.indexOf(r.level);
  // Salary evidence where the person gave a minimum; a seniority floor otherwise.
  const floor: Catalog["floor"] = r.minPay !== null ? "pay" : rank >= 2 ? "seniority" : "none";
  const held = new Set(r.heldTitles.map(titleKey));
  const out: Array<EligibleRole & { score: number }> = [];
  const withheld: Withheld[] = [];
  for (const e of ROLE_TABLE) {
    const group = e.any.find((g) => g.every((k) => r.signals.has(k)));
    if (!group) continue;
    const lvl = LEVELS.indexOf(e.level);
    const cred = checkCredentials(e.title, r.held);
    if (!cred.meets) {
      withheld.push({
        title: e.title,
        why: `needs ${cred.missing.map((c) => CREDENTIAL_LABEL[c]).join(" and ")}, which your resume does not show`,
      });
      continue;
    }
    if (r.minPay !== null && e.hi < r.minPay) {
      withheld.push({
        title: e.title,
        why: `typically pays up to ${money(e.hi)} (estimate), below your minimum of ${money(r.minPay)}`,
      });
      continue;
    }
    if (floor === "seniority" && lvl < rank - 1) {
      withheld.push({
        title: e.title,
        why: `an ${e.level}-level role, well below the ${r.level}-level experience your resume shows`,
      });
      continue;
    }
    if (lvl > rank + 1) {
      withheld.push({
        title: e.title,
        why: `a ${e.level}-level role, more than one step above the ${r.level}-level experience your resume shows`,
      });
      continue;
    }
    if (e.onsite && remoteOnly(p.search)) {
      withheld.push({ title: e.title, why: "done on site, and you search remote roles only" });
      continue;
    }
    if (e.partTime && fullTimeOnly(p.search)) {
      withheld.push({ title: e.title, why: "usually part-time, and you chose full-time roles" });
      continue;
    }
    const evidence = [...new Set(group.flatMap((k) => (r.signals.get(k) ?? []).slice(0, 1)))];
    for (const c of cred.evidence) if (!evidence.includes(c.line)) evidence.push(c.line);
    const shows = group.map((k) => SIGNALS.find((s) => s.key === k)?.label ?? k).join(", ");
    const heldIt = held.has(titleKey(e.title));
    const reason =
      (heldIt ? `You have held this role. ` : "") +
      `Your resume shows ${shows}` +
      (cred.required.length
        ? `, and the ${cred.required.map((c) => CREDENTIAL_LABEL[c]).join(" and ")} it needs`
        : "") +
      `: "${evidence[0] ?? ""}".` +
      (lvl === rank + 1 ? " One step up from your experience so far." : "");
    out.push({
      key: titleKey(e.title),
      title: e.title,
      family: e.family,
      level: e.level,
      reason,
      evidence: evidence.slice(0, 4),
      credentials: cred.required.map((c) => CREDENTIAL_LABEL[c]),
      meets: true,
      pay: { lo: e.lo, hi: e.hi, estimate: true },
      status: "suggested",
      source: "generated",
      score:
        group.length * 2 +
        (heldIt ? 3 : 0) +
        (lvl === rank ? 2 : lvl === rank - 1 ? 1 : 0) +
        (cred.required.length ? 1 : 0),
    });
  }
  out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const roles = out.slice(0, CATALOG_MAX).map(({ score: _s, ...role }) => role);
  for (const extra of out.slice(CATALOG_MAX))
    withheld.push({ title: extra.title, why: `beyond the ${CATALOG_MAX} closest fits` });
  return { roles, withheld, level: r.level, years: r.years, minPay: r.minPay, floor };
}

// ---------------------------------------------------------------------------
// The person's own choices, kept across a regeneration.
// ---------------------------------------------------------------------------

/**
 * A new catalog over the old one: approvals and exclusions are kept for the
 * roles still generated; manual roles are kept whatever; an excluded role is
 * kept (excluded) even when no longer generated, so it never comes back.
 */
export function mergeCatalog(previous: EligibleRole[], fresh: EligibleRole[]): EligibleRole[] {
  const old = new Map(previous.map((r) => [r.key, r]));
  const out = fresh.map((r) => {
    const o = old.get(r.key);
    return o && (o.status === "approved" || o.status === "excluded" || o.status === "manual")
      ? { ...r, status: o.status }
      : r;
  });
  const have = new Set(out.map((r) => r.key));
  for (const o of previous) {
    if (have.has(o.key)) continue;
    if (o.status === "manual" || o.status === "excluded") out.push(o);
  }
  return out;
}

/** A role the person typed: approved by them, through the credential gate all the same. */
export function manualRole(title: string, p: Person): { role: EligibleRole | null; why?: string } {
  const t = String(title ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (t.length < 2) return { role: null, why: "No title to add." };
  const cred = checkCredentials(
    t,
    heldCredentials(p.resume, String(p.profile?.["education_level"] ?? "")),
  );
  if (!cred.meets) {
    return {
      role: null,
      why: `This role needs ${cred.missing.map((c) => CREDENTIAL_LABEL[c]).join(" and ")}, which your resume does not show. Add it to your resume first.`,
    };
  }
  return {
    role: {
      key: titleKey(t),
      title: t,
      family: "manual",
      level: "mid",
      reason: "You added this role yourself.",
      evidence: cred.evidence.map((c) => c.line),
      credentials: cred.required.map((c) => CREDENTIAL_LABEL[c]),
      meets: true,
      pay: null,
      status: "manual",
      source: "manual",
    },
  };
}

/** A person's change to one role's status: approve, exclude or put back to suggested. */
export function setStatus(
  roles: EligibleRole[],
  key: string,
  status: "approved" | "excluded" | "suggested",
): EligibleRole[] {
  return roles.map((r) =>
    r.key === titleKey(key) || r.key === key
      ? { ...r, status: r.source === "manual" && status === "suggested" ? "manual" : status }
      : r,
  );
}

// ---------------------------------------------------------------------------
// The one function the engine's title list comes from.
// ---------------------------------------------------------------------------

/** The approved Eligible Roles' titles (approved and manual), in catalog order. */
export const approvedTitles = (roles: EligibleRole[]) =>
  roles.filter((r) => r.status === "approved" || r.status === "manual").map((r) => r.title);

/**
 * The titles the engine searches for, by mode: Targeted, the titles the
 * person chose (unchanged); Eligible, their approved Eligible Roles; Both,
 * the two together (theirs first), each title once. Eligible with nothing
 * approved yet falls back to the targeted titles, so a person is never left
 * searching for nothing.
 */
export function effectiveTitles(
  mode: SearchMode | string | null | undefined,
  targeted: string[],
  roles: EligibleRole[],
): string[] {
  const mine = (targeted ?? []).map((t) => String(t ?? "").trim()).filter(Boolean);
  if (mode !== "eligible" && mode !== "both") return mine;
  const approved = approvedTitles(roles ?? []);
  const list = mode === "both" ? [...mine, ...approved] : approved.length ? approved : mine;
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = titleKey(t);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * The person's targeted titles, given what search_config.titles holds now and
 * what a mode change last wrote there: a title added there since (by hand, in
 * Settings) becomes one of theirs, and one of theirs removed there since goes.
 */
export function reconcileTargeted(
  targeted: string[],
  written: string[] | null,
  current: string[],
  roles: EligibleRole[],
): string[] {
  if (!written) return current;
  const wrote = new Set(written.map(titleKey));
  const now = new Set(current.map(titleKey));
  const eligible = new Set(approvedTitles(roles).map(titleKey));
  const kept = targeted.filter((t) => !wrote.has(titleKey(t)) || now.has(titleKey(t)));
  const added = current.filter(
    (t) =>
      !wrote.has(titleKey(t)) &&
      !eligible.has(titleKey(t)) &&
      !kept.some((k) => titleKey(k) === titleKey(t)),
  );
  return [...kept, ...added];
}

// ---------------------------------------------------------------------------
// When the catalog is out of date: a fingerprint of what it was made from.
// ---------------------------------------------------------------------------
const FINGERPRINT_FIELDS = [
  "education_level",
  "years_experience",
  "salary_min",
  "salary_expectation",
];
const SEARCH_FIELDS = ["salary_floor", "remote_only", "employment_types"];

/** FNV-1a over the resume text and the record's fields the catalog reads (16 hex characters). */
export function fingerprint(p: Person): string {
  const text = [
    String(p.resume ?? "")
      .replace(/\s+/g, " ")
      .trim(),
    ...FINGERPRINT_FIELDS.map((k) => JSON.stringify(p.profile?.[k] ?? null)),
    ...SEARCH_FIELDS.map((k) => JSON.stringify(p.search?.[k] ?? null)),
  ].join("\u0001");
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
