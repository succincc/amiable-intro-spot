// Resume benchmark on fictional candidates and fictional postings.
//
//   node resumebench.mjs            (prints a table; RESUMEBENCH_PDF=0 skips printing PDFs)
//
// Five clearly fictional people (the industries of the mock journey: operations,
// banking, healthcare administration, technology, sales and service) and ten
// fictional postings at made-up "Example" employers. No real person, employer or
// posting is used, nothing is sent anywhere, and no model is called: the
// premium writer runs only with a key the owner authorises (RESUMEBENCH_OPENAI
// is never read from here), so its row says so.
//
// Versions compared, each printed to PDF by the applier's own renderer and
// read back with pdfjs (resumeverify.mjs):
//   original   the person's resume in the standard layout (mode A)
//   existing   the arrangement the applier used when the model was busy
//              (tailor.mjs arrangedResume, before this change)
//   enhanced   Smart Tailoring from the master record (resumerecord.mjs)
// Measures: unsupported claims read off the file (must be 0), qualification
// coverage of what the record supports (essential, all), text extraction
// fidelity (words read back), readability, generation time, model calls.

import "./quiet.mjs";
import { buildRecord, smartTailor, analyzePosting, qualificationCoverage, resetRecordCaches } from "./resumerecord.mjs";
import { verifyExtracted, extractPdfText, readability } from "./resumeverify.mjs";
import { arrangedResume, standardResume } from "./tailor.mjs";
import { requirementReport } from "./quality.mjs";

const L = (...x) => x.join("\n");

export const BENCH_PEOPLE = [
  {
    key: "ops",
    profile: {
      full_name: "Avery Quillfeather", email: "person2@example.test", phone: "555-010-0102", city: "Edison", state: "NJ", target_role: "Operations Manager",
      resume_text: L(
        "Avery Quillfeather", "person2@example.test | 555-010-0102 | Edison, NJ",
        "Operations leader with nine years running distribution floors and office operations, scheduling crews, controlling inventory and working with vendors to keep shipments on time and costs in line.",
        "Operations Manager", "Edison, NJ", "Fictional Freight Co.", "Mar 2019 - Present",
        "Ran daily operations for a 40-person distribution floor across two shifts.",
        "Cut late shipments by a third by rebuilding the dock schedule and pick sequence.",
        "Managed vendor relationships with 12 carriers and negotiated quarterly rate reviews.",
        "Kept the safety log and led weekly safety huddles with no lost-time incidents.",
        "Built Excel reports on throughput and overtime for the regional director.",
        "Assistant Operations Manager", "New Brunswick, NJ", "Sample Supply LLC", "Jun 2015 - Feb 2019",
        "Scheduled three shifts of warehouse associates and covered call-outs.",
        "Ran cycle counts and inventory control for a 9,000-item stockroom.",
        "Trained new hires on receiving, putaway and shipping procedures.",
        "Bachelor of Science in Business Administration", "Example City, NJ", "Example State University", "2011 - 2015",
        "Excel", "Inventory control", "Vendor management", "Scheduling",
      ),
    },
    bank: [{ company: "Fictional Freight Co.", title: "Operations Manager", start_date: "Mar 2019", end_date: "", details: "Introduced a Lean daily-board routine for the pick team and tracked KPIs on it each morning. Prepared the annual operating budget for the site with the director." }],
    postings: [
      { id: "ops-1", title: "Operations Manager", company: "Example Logistics Group", score: 8, description: L("Example Logistics Group is hiring an Operations Manager for its Edison distribution center.", "Responsibilities", "- Lead daily operations of a multi-shift warehouse team", "- Own scheduling, inventory control and vendor management", "- Report KPIs and manage the operating budget", "Requirements", "- 5+ years of operations management in warehousing or distribution", "- Experience with inventory control and scheduling", "- Strong Excel skills", "- Vendor management experience", "- Budget management", "Preferred", "- Lean or Six Sigma experience", "- Experience with a WMS (warehouse management system)", "- OSHA safety knowledge") },
      { id: "ops-2", title: "Office Manager", company: "Example Professional Services", score: 6, description: L("Example Professional Services seeks an Office Manager to keep a busy office running smoothly.", "What you'll do", "- Manage office operations, supplies and vendors", "- Coordinate schedules and onboarding for new staff", "- Prepare reports in Excel", "Qualifications", "- 3+ years of office or operations management", "- Vendor management and scheduling experience", "- Proficiency with Microsoft Office including Excel", "- Training and onboarding experience", "Nice to have", "- QuickBooks experience", "- Budget tracking") },
    ],
  },
  {
    key: "bank",
    profile: {
      full_name: "Bram Ledgerwood", email: "person3@example.test", phone: "555-010-0103", city: "Hackensack", state: "NJ", target_role: "Personal Banker",
      resume_text: L(
        "Bram Ledgerwood", "person3@example.test | 555-010-0103 | Hackensack, NJ",
        "SUMMARY", "Personal banker with six years in consumer banking, opening and servicing accounts, following KYC and AML procedures, and handling cash accurately.",
        "SKILLS", "Banking: Account opening, KYC/AML procedures, Cash handling, Customer service", "Tools: Excel",
        "EXPERIENCE",
        "Example Community Bank - Personal Banker (Jan 2020 - Present)",
        "- Opened and serviced consumer checking, savings and CD accounts for branch clients.",
        "- Met referral goals in 10 of 12 quarters by matching clients to lending and investment partners.",
        "- Completed KYC reviews and escalated unusual activity under the bank's AML procedures.",
        "- Resolved account problems by phone and in person, keeping complaints off the escalation queue.",
        "Sample Trust - Bank Teller (Jun 2018 - Dec 2019)",
        "- Balanced a cash drawer daily with no variances over eighteen months.",
        "- Processed deposits, withdrawals and loan payments for walk-in customers.",
        "- Cross-trained on the vault and night drop procedures.",
        "EDUCATION", "Example College of New Jersey - B.S. Finance (2014 - 2018)",
      ),
    },
    bank: [],
    postings: [
      { id: "bank-1", title: "Personal Banker", company: "Example Savings Bank", score: 7, description: L("Example Savings Bank is looking for a Personal Banker in Hackensack.", "Responsibilities", "- Open and service consumer accounts and identify client needs", "- Make referrals to lending and investment partners", "Requirements", "- 2+ years of retail banking experience", "- Account opening and KYC/AML compliance", "- Cash handling accuracy", "- Excellent customer service", "Preferred", "- SIE or Series 6 license", "- Experience with Salesforce or another CRM", "- Bilingual Spanish") },
      { id: "bank-2", title: "Financial Analyst", company: "Example Credit Union", score: 5, description: L("Example Credit Union is hiring a Financial Analyst.", "Requirements", "- Bachelor's degree in Finance or Accounting", "- Advanced Excel including pivot tables", "- Financial modeling and forecasting", "- SQL (Structured Query Language) a plus", "Preferred", "- CFA progress", "- Power BI or Tableau reporting") },
    ],
  },
  {
    key: "health",
    profile: {
      full_name: "Cora Wellbrook", email: "person4@example.test", phone: "555-010-0104", city: "Cherry Hill", state: "NJ", target_role: "Medical Office Administrator",
      resume_text: L(
        "Cora Wellbrook", "person4@example.test | 555-010-0104 | Cherry Hill, NJ",
        "Medical office administrator with seven years in scheduling, insurance verification and patient registration in busy practices, working in the EHR every day and keeping patient information private under HIPAA.",
        "Medical Office Administrator", "Voorhees, NJ", "Example Family Practice", "Apr 2019 - Present",
        "Managed scheduling for six providers in the EHR, filling cancellations from a wait list.",
        "Verified insurance eligibility and benefits before every visit and obtained prior authorizations.",
        "Supervised two front-desk staff and trained them on check-in and HIPAA privacy rules.",
        "Posted copays and reconciled the daily deposit with the billing team.",
        "Patient Access Representative", "Camden, NJ", "Sample Regional Hospital", "Aug 2017 - Mar 2019",
        "Registered patients in the emergency department and collected copays at the point of service.",
        "Entered demographics and insurance details accurately and scanned consent forms.",
        "Associate of Applied Science in Health Information Technology", "Blackwood, NJ", "Example County College", "2015 - 2017",
        "EHR scheduling", "Insurance verification", "HIPAA", "Medical terminology",
      ),
    },
    bank: [{ company: "Example Family Practice", title: "Medical Office Administrator", start_date: "Apr 2019", end_date: "", details: "Used Epic for scheduling and registration since the practice moved to it. Coded visits with ICD-10 for the billing team's review." }],
    postings: [
      { id: "health-1", title: "Medical Office Administrator", company: "Example Medical Group", score: 8, description: L("Example Medical Group needs a Medical Office Administrator for its Voorhees office.", "Responsibilities", "- Manage provider schedules and patient flow", "- Verify insurance and obtain prior authorizations", "- Supervise front desk staff", "Requirements", "- 3+ years in a medical office", "- Insurance verification and prior authorization experience", "- Working knowledge of HIPAA", "- EHR experience (Epic preferred)", "Preferred", "- ICD-10 and CPT coding knowledge", "- Certified Medical Administrative Assistant (CMAA)") },
      { id: "health-2", title: "Patient Access Representative", company: "Example Health System", score: 6, description: L("Example Health System is hiring a Patient Access Representative.", "Requirements", "- Patient registration experience", "- Insurance verification", "- Collect copays and point-of-service payments", "- Customer service skills", "Preferred", "- Epic experience", "- Medical terminology") },
    ],
  },
  {
    key: "tech",
    profile: {
      full_name: "Devon Bytewright", email: "person5@example.test", phone: "555-010-0105", city: "Philadelphia", state: "PA", target_role: "Software Developer",
      resume_text: L(
        "Devon Bytewright", "person5@example.test | 555-010-0105 | Philadelphia, PA",
        "SUMMARY", "Software developer with five years building and supporting web services and internal tools in TypeScript and Python.",
        "SKILLS", "Languages: TypeScript, Python, SQL", "Tools: Git, Linux",
        "EXPERIENCE",
        "Example Apps Inc. - Software Developer (Jul 2021 - Present)",
        "- Built and maintained REST web services in TypeScript and Python for the customer portal.",
        "- Wrote SQL queries and migrations for the PostgreSQL database behind the portal.",
        "- Added automated tests and code review checks that cut production bugs.",
        "- Deployed services to Linux servers with a Git-based release process.",
        "Sample University - IT Support Specialist (Jun 2019 - Jun 2021)",
        "- Resolved help-desk tickets for 2,000 users across email, accounts and laptops.",
        "- Wrote Python scripts that automated account setup for new staff.",
        "EDUCATION", "Example Polytechnic of Pennsylvania - B.S. Computer Science (2015 - 2019)",
      ),
    },
    bank: [{ company: "Example Apps Inc.", title: "Software Developer", start_date: "Jul 2021", end_date: "", details: "Containerised two services with Docker and ran them on AWS ECS. Set up the GitHub Actions CI pipeline for the team." }],
    postings: [
      { id: "tech-1", title: "Software Engineer", company: "Example Data Systems", score: 8, description: L("Example Data Systems is hiring a Software Engineer in Philadelphia.", "Requirements", "- 3+ years building web services", "- TypeScript or Node.js", "- Python", "- SQL and PostgreSQL", "- Git and CI/CD", "Preferred", "- Docker and Kubernetes", "- AWS", "- React") },
      { id: "tech-2", title: "IT Support Specialist", company: "Example University Hospital", score: 5, description: L("Example University Hospital seeks an IT Support Specialist.", "Requirements", "- Help desk support experience", "- Active Directory and account administration", "- Windows and Linux troubleshooting", "- Customer service", "Preferred", "- Scripting in Python or PowerShell", "- CompTIA A+") },
    ],
  },
  {
    key: "sales",
    profile: {
      full_name: "Elena Saleswick", email: "person6@example.test", phone: "555-010-0106", city: "Tampa", state: "FL", target_role: "Customer Service Representative",
      resume_text: L(
        "Elena Saleswick", "person6@example.test | 555-010-0106 | Tampa, FL",
        "Customer service representative with four years on phone and chat support and in retail sales, bilingual in English and Spanish, recording every contact in Salesforce.",
        "Customer Service Representative", "Tampa, FL", "Example Telecom", "Feb 2022 - Present",
        "Handled 60 calls a day with a 94% satisfaction score on post-call surveys.",
        "Resolved billing and service questions by phone and chat in English and Spanish.",
        "Logged every case in the Salesforce CRM and followed up on open tickets.",
        "De-escalated upset customers and saved accounts that had asked to cancel.",
        "Retail Sales Associate", "Brandon, FL", "Sample Outlet", "May 2020 - Jan 2022",
        "Top seller of service plans four months running.",
        "Upsold accessories and protection plans at the register.",
        "High School Diploma", "Tampa, FL", "Example High School", "2016 - 2020",
        "Phone and chat support", "Salesforce", "Upselling", "Bilingual English/Spanish",
      ),
    },
    bank: [],
    postings: [
      { id: "sales-1", title: "Customer Service Representative", company: "Example Insurance", score: 7, description: L("Example Insurance is hiring a bilingual Customer Service Representative in Tampa.", "Requirements", "- 2+ years in a call center or customer service role", "- Bilingual English/Spanish", "- CRM experience (Salesforce preferred)", "- De-escalation skills", "Preferred", "- Insurance license (2-15)", "- Zendesk") },
      { id: "sales-2", title: "Inside Sales Representative", company: "Example Outfitters", score: 6, description: L("Example Outfitters is looking for an Inside Sales Representative.", "Requirements", "- Sales experience with a track record of hitting targets", "- Upselling and cross-selling", "- Salesforce or similar CRM", "- Strong phone skills", "Preferred", "- B2B sales", "- HubSpot") },
    ],
  },
];

const ms = (t0) => Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10;

/** One version of one resume for one posting, measured. */
async function measure({ label, text, genMs, record, job, profile, print }) {
  if (!text) return { label, missing: true };
  let got;
  if (print) {
    const buf = await print(text);
    got = await extractPdfText(buf.pdf);
    got.printed = buf.printed;
  } else {
    got = { reader: "text", lines: text.split("\n"), text };
  }
  const v = verifyExtracted({ got, expected: got.printed ?? text, record, job, profile });
  const req = requirementReport(got.text, job.description, job.company);
  return {
    label, genMs, claims: v.claims.length, claimList: v.claims, problems: v.problems,
    ess: v.coverage?.essential, all: v.coverage?.all, named: req.named,
    words: v.extraction.wordShare, ok: v.ok, read: readability(text), reader: got.reader,
  };
}

export async function runBench({ print = null } = {}) {
  const rows = [];
  for (const person of BENCH_PEOPLE) {
    const record = buildRecord(person.profile, person.bank, []);
    for (const job of person.postings) {
      resetRecordCaches();
      const out = [];
      let t0 = process.hrtime.bigint();
      const original = standardResume(person.profile.resume_text, person.profile);
      out.push(await measure({ label: "original", text: original, genMs: ms(t0), record, job, profile: person.profile, print }));
      t0 = process.hrtime.bigint();
      const existing = arrangedResume(person.profile, job, person.bank)?.text ?? original;
      out.push(await measure({ label: "existing", text: existing, genMs: ms(t0), record, job, profile: person.profile, print }));
      t0 = process.hrtime.bigint();
      analyzePosting(job);
      const enhanced = smartTailor(record, job, person.profile, { bankRows: person.bank })?.text ?? existing;
      out.push(await measure({ label: "enhanced", text: enhanced, genMs: ms(t0), record, job, profile: person.profile, print }));
      rows.push({ person: person.key, job: job.id, out, analysis: analyzePosting(job), cov: qualificationCoverage(enhanced, analyzePosting(job), record) });
    }
  }
  return rows;
}

async function main() {
  process.env.APPLY_SELFTEST = "1";
  // The applier's renderer is imported, never run: it asks for these at load, and nothing is reached with them.
  // A local stub answers its sign-in at load (port 56841); nothing else is asked of it.
  const http = await import("node:http");
  const stub = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(req.url.includes("/auth/") ? JSON.stringify({ access_token: "stub", refresh_token: "stub", expires_in: 3600 }) : "[]"); });
  await new Promise((ok) => stub.listen(Number(process.env.RESUMEBENCH_PORT || 56841), "127.0.0.1", ok));
  stub.unref();
  for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "APPLYPILOT_EMAIL", "APPLYPILOT_PASSWORD"]) process.env[k] = k === "SUPABASE_URL" ? `http://127.0.0.1:${Number(process.env.RESUMEBENCH_PORT || 56841)}` : "unused";
  let print = null;
  let browser = null;
  if (process.env.RESUMEBENCH_PDF !== "0") {
    const { renderResumePdf, PRINTED } = await import("./apply.mjs");
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
    const page = await browser.newPage();
    const fs = await import("node:fs");
    const os = await import("node:os");
    const dir = fs.mkdtempSync(`${os.tmpdir()}/resumebench-`);
    let n = 0;
    print = async (text) => {
      const path = `${dir}/r${n++}.pdf`;
      const log = console.log;
      console.log = () => {};
      try { await renderResumePdf(page, text, "x", path); } finally { console.log = log; }
      return { pdf: path, printed: PRINTED.get(path) ?? null };
    };
  }
  const t0 = Date.now();
  const rows = await runBench({ print });
  if (browser) await browser.close();
  const by = {};
  for (const r of rows) for (const o of r.out) (by[o.label] ??= []).push(o);
  const sum = (xs, f) => xs.reduce((a, x) => a + (f(x) ?? 0), 0);
  console.log(`resume benchmark: ${rows.length} fictional postings x 3 versions, ${Date.now() - t0} ms in all; reader ${rows[0]?.out[0]?.reader}`);
  console.log("version   | unsupported claims | essential shown | all supported shown | named quals (existing measure) | words read back | passes | Flesch | mean bullet words | gen ms (mean) | model calls");
  for (const [label, xs] of Object.entries(by)) {
    const e = [sum(xs, (x) => x.ess?.shown), sum(xs, (x) => x.ess?.total)];
    const a = [sum(xs, (x) => x.all?.shown), sum(xs, (x) => x.all?.total)];
    const nm = [sum(xs, (x) => x.named?.covered), sum(xs, (x) => x.named?.total)];
    console.log(`${label.padEnd(9)} | ${sum(xs, (x) => x.claims)} | ${e[0]}/${e[1]} (${Math.round((100 * e[0]) / Math.max(1, e[1]))}%) | ${a[0]}/${a[1]} (${Math.round((100 * a[0]) / Math.max(1, a[1]))}%) | ${nm[0]}/${nm[1]} (${Math.round((100 * nm[0]) / Math.max(1, nm[1]))}%) | min ${Math.min(...xs.map((x) => x.words))}% | ${xs.filter((x) => x.ok).length}/${xs.length} | ${Math.round(sum(xs, (x) => x.read.flesch) / xs.length)} | ${Math.round(sum(xs, (x) => x.read.meanBulletWords) / xs.length)} | ${Math.round((10 * sum(xs, (x) => x.genMs)) / xs.length) / 10} | 0`);
  }
  console.log("premium   | not run: no OpenAI key authorised by the owner for this benchmark; nothing was spent");
  for (const r of rows) for (const o of r.out) if (o.claims || o.problems.length) console.log(`  ${r.job} ${o.label}: ${[...o.claimList, ...o.problems].join("; ")}`);
}

if (process.argv[1]?.endsWith("resumebench.mjs")) main().catch((e) => { console.error(`resumebench: ${String(e?.stack ?? e).slice(0, 400)}`); process.exit(1); });
