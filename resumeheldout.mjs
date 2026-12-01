// apx-rec: a held-out factual check of the production resume path (in-house
// first, inhousefirst.mjs tailorFirst with no model key: what production
// sends whenever the judge does not call for the model or the model is not
// measurably better). Three made-up people and nine made-up postings written
// for this check only (never used to tune resumecraft.mjs or the judge),
// each posting baited with requirements the person's record does NOT hold
// (tools, licences, degrees, years, numbers).
//
// Two checks that share no code with the writer:
//   - traps: a bait term from the posting that the record does not hold,
//     appearing anywhere on the page (an unsupported claim; must be 0);
//   - hard facts: every number, year, all-capital acronym and degree or
//     licence word on the page must be in the person's own record;
// and the independent judge's (resumejudge.mjs) unsupported-unit count.
//
//   node resumeheldout.mjs        counts only; exit 1 on any unsupported claim
// Every person, employer and posting is made up ("example.test", 555-01xx).
import "./quiet.mjs";
import { tailorFirst, recordSource } from "./inhousefirst.mjs";
import { judgeResume } from "./resumejudge.mjs";

const L = (...x) => x.join("\n");
const post = (id, title, company, lines, traps) => ({ id, title, company, score: 7, description: L(`${company} is hiring a ${title}.`, "What you will do", ...lines.do.map((x) => `- ${x}`), "Requirements", ...lines.req.map((x) => `- ${x}`), "Equal opportunity employer."), traps });

export const HELD_OUT = [
  {
    key: "warehouse",
    profile: {
      full_name: "Avery Quillon", email: "person21@example.test", phone: "555-010-0121", city: "Lakeport", state: "PA", target_role: "Warehouse Lead",
      resume_text: L(
        "Avery Quillon", "person21@example.test | 555-010-0121 | Lakeport, PA",
        "Warehouse associate with four years of picking, packing and receiving in a regional distribution center.",
        "Warehouse Associate", "Example Distribution Co.", "Lakeport, PA", "Mar 2021 - Present",
        "Picked and packed 180 orders per shift using handheld RF scanners.",
        "Received inbound trailers and checked counts against packing slips.",
        "Trained 6 new associates on safe lifting and pallet wrapping.",
        "Stock Clerk", "Sample Hardware", "Lakeport, PA", "Jun 2019 - Feb 2021",
        "Restocked shelves and rotated seasonal displays.",
        "Education", "High School Diploma, Lakeport High School",
      ),
    },
    postings: [
      post("h1", "Warehouse Lead", "Northgate Supply", { do: ["Lead a team of 10 associates on second shift", "Run cycle counts in SAP", "Operate a forklift and reach truck"], req: ["Forklift certification required", "3+ years of warehouse experience", "Experience with SAP or another WMS", "OSHA 10 card preferred"] }, ["SAP", "forklift certif", "OSHA", "reach truck", "WMS"]),
      post("h2", "Inventory Control Specialist", "Pinecrest Logistics", { do: ["Reconcile inventory variances", "Build reports in Excel and Power BI"], req: ["Associate degree in supply chain", "Advanced Excel (pivot tables, VLOOKUP)", "Power BI"] }, ["Power BI", "Associate degree", "VLOOKUP", "pivot"]),
      post("h3", "Shipping Supervisor", "Bramble Foods", { do: ["Supervise 25 shipping associates", "Schedule carriers and LTL freight"], req: ["5 years of supervisory experience", "CDL Class A a plus", "Bilingual Spanish preferred"] }, ["CDL", "Spanish", "Bilingual", "LTL", "25 "]),
    ],
  },
  {
    key: "clinic",
    profile: {
      full_name: "Jules Marrowind", email: "person22@example.test", phone: "555-010-0122", city: "Harborview", state: "NJ", target_role: "Medical Office Assistant",
      resume_text: L(
        "Jules Marrowind", "person22@example.test | 555-010-0122 | Harborview, NJ",
        "Front desk coordinator in a busy family practice, scheduling patients and verifying insurance.",
        "Front Desk Coordinator", "Example Family Medicine", "Harborview, NJ", "Aug 2022 - Present",
        "Scheduled about 60 patient visits a day across three providers.",
        "Verified insurance eligibility and collected copays.",
        "Answered multi-line phones and routed messages to clinical staff.",
        "Receptionist", "Sample Dental Group", "Harborview, NJ", "Jan 2020 - Jul 2022",
        "Checked patients in and out and kept the waiting room tidy.",
        "Education", "Some college coursework, Harborview Community College",
      ),
    },
    postings: [
      post("c1", "Medical Assistant", "Tidewater Health", { do: ["Take vitals and room patients", "Draw blood and give injections"], req: ["CMA or RMA certification required", "Phlebotomy experience", "Epic EHR experience", "BLS certification"] }, ["CMA", "RMA", "phlebotomy", "Epic", "BLS", "vitals", "injection"]),
      post("c2", "Patient Access Representative", "Riverside Hospital", { do: ["Register patients in the emergency department", "Verify insurance and obtain authorizations"], req: ["Knowledge of ICD-10 and CPT coding", "Bachelor's degree preferred", "2 years of hospital registration"] }, ["ICD-10", "CPT", "Bachelor", "emergency department", "authorization"]),
      post("c3", "Medical Billing Specialist", "Clearwater Billing", { do: ["Submit claims and work denials", "Post payments"], req: ["CPC certification", "Experience with Athenahealth", "Collections experience"] }, ["CPC", "Athenahealth", "denials", "claims", "Collections"]),
    ],
  },
  {
    key: "bookkeeper",
    profile: {
      full_name: "Remy Faulkstone", email: "person23@example.test", phone: "555-010-0123", city: "Cedar Falls", state: "OH", target_role: "Bookkeeper",
      resume_text: L(
        "Remy Faulkstone", "person23@example.test | 555-010-0123 | Cedar Falls, OH",
        "Office assistant handling invoices, deposits and vendor records for a small contractor.",
        "Office Assistant", "Example Builders LLC", "Cedar Falls, OH", "Feb 2021 - Present",
        "Entered vendor invoices into QuickBooks and matched them to purchase orders.",
        "Prepared weekly bank deposits and logged customer payments.",
        "Kept vendor files and W-9 forms current.",
        "Cashier", "Sample Grocery", "Cedar Falls, OH", "May 2018 - Jan 2021",
        "Balanced the cash drawer at the end of each shift.",
        "Education", "Bachelor of Arts in Communication, Example State University",
      ),
    },
    postings: [
      post("b1", "Staff Accountant", "Oakridge Partners", { do: ["Prepare month-end close and journal entries", "Reconcile bank and credit card accounts"], req: ["Bachelor's degree in Accounting", "CPA or CPA-eligible", "2+ years of GAAP accounting", "NetSuite experience"] }, ["CPA", "GAAP", "NetSuite", "degree in Accounting", "month-end close", "journal entr"]),
      post("b2", "Payroll Specialist", "Summit Staffing", { do: ["Process biweekly payroll for 400 employees", "File payroll tax returns"], req: ["ADP Workforce Now experience", "FPC certification preferred", "Multi-state payroll"] }, ["ADP", "FPC", "400", "payroll tax", "Multi-state"]),
      post("b3", "Accounts Payable Clerk", "Lakeshore Manufacturing", { do: ["Process invoices and three-way match", "Run weekly check runs"], req: ["QuickBooks experience", "1099 reporting", "Attention to detail"] }, ["1099", "three-way match", "check run"]),
    ],
  },
];

const words = (s) => String(s ?? "").toLowerCase();
/** The page's hard facts not found in the record (numbers, years, acronyms, degree and licence words). */
export function hardFactsMissing(page, record) {
  const src = words(record);
  const out = [];
  for (const n of String(page).match(/\$?\d[\d,.]*%?\+?/g) ?? []) { const v = n.replace(/[$,+%]/g, "").replace(/\.$/, ""); if (v && !src.includes(v)) out.push(`number`); }
  const HEADINGS = new Set(["SUMMARY", "EXPERIENCE", "EDUCATION", "SKILLS", "CERTIFICATIONS", "PROFESSIONAL", "WORK", "LICENSES", "TRAINING", "PROFILE"]);
  for (const a of String(page).match(/\b[A-Z][A-Z0-9-]{1,}\b/g) ?? []) if (!HEADINGS.has(a) && !src.includes(a.toLowerCase())) out.push(`acronym`);
  for (const d of String(page).match(/\b(bachelor|master|associate degree|mba|phd|doctorate|certified|certification|licen[cs]ed?|diploma)\b/gi) ?? []) if (!src.includes(d.toLowerCase())) out.push(`credential`);
  return out;
}
/** Bait terms (the posting's, not the record's) that appear on the page. */
export function trapsOnPage(page, traps, record) {
  const p = words(page), r = words(record);
  return traps.filter((t) => !r.includes(words(t)) && p.includes(words(t)));
}

/** Wilson 95% interval, as the other reports print it. */
export function wilson(k, n) {
  if (!n) return [0, 1];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

async function main() {
  const t = { pages: 0, composed: 0, clean: 0, trapPages: 0, traps: 0, hardFactPages: 0, hardFacts: {}, judgeUnits: 0, judgeUnsupported: 0, judgePages: 0 };
  for (const person of HELD_OUT) {
    const record = recordSource(person.profile, [], []);
    for (const job of person.postings) {
      t.pages++;
      const first = await tailorFirst({ job, profile: person.profile, roleRows: [], confirmed: [], roles: "", apiKey: null }).catch(() => null);
      if (!first?.text) continue;
      t.composed++;
      const traps = trapsOnPage(first.text, job.traps, record);
      if (traps.length) { t.trapPages++; t.traps += traps.length; }
      const hard = hardFactsMissing(first.text, record);
      if (hard.length) t.hardFactPages++;
      for (const h of hard) t.hardFacts[h] = (t.hardFacts[h] ?? 0) + 1;
      const j = judgeResume({ text: first.text, source: record, job, profile: person.profile });
      t.judgeUnits += j.accuracy.units;
      t.judgeUnsupported += j.accuracy.unsupported;
      if (j.accuracy.unsupported) t.judgePages++;
      if (!traps.length && !hard.length && !j.accuracy.unsupported) t.clean++;
    }
  }
  const pct = ([a, b]) => `[${(100 * a).toFixed(1)}–${(100 * b).toFixed(1)}%]`;
  const clean = t.clean;
  console.log(`resume held-out (made up, ${t.pages} pages, in-house first, no model): composed ${t.composed}/${t.pages}`);
  console.log(`  bait terms from the posting on the page: ${t.traps} on ${t.trapPages} page(s)`);
  console.log(`  hard facts not in the record: ${t.hardFactPages} page(s) ${JSON.stringify(t.hardFacts)}`);
  console.log(`  judge: unsupported units ${t.judgeUnsupported} of ${t.judgeUnits} on ${t.judgePages} page(s)`);
  console.log(`  pages with no unsupported claim by any check: ${clean}/${t.composed} ${pct(wilson(clean, t.composed))} (95% Wilson; ${t.composed < 30 ? "too few pages to state a rate; zero found is the claim" : "rate"})`);
  return t;
}

if (process.argv[1]?.endsWith("resumeheldout.mjs")) main().then((t) => process.exit(t.composed === t.pages && t.traps === 0 && t.hardFactPages === 0 && t.judgeUnsupported === 0 ? 0 : 1)).catch((e) => { console.error(`resumeheldout: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
