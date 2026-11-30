// Resume benchmark, part 2: the five fictional people of resumebench.mjs,
// each against ten fictional postings in their family (50 in all), every
// version printed by the applier's own renderer and read back with pdfjs.
//
//   node resumebench2.mjs              (RESUMEBENCH_PDF=0 skips printing)
//
// Versions: original (standard layout, mode A); existing (the arrangement
// the applier sends when the model is unavailable: tailor.mjs
// arrangedResume, else resumerecord.mjs smartTailor); enhanced (smartTailor,
// E's free mode B); v2 (resumecraft.mjs craftResume, this branch). The
// model-written version is not run: no free-provider key is in this session.
// Premium is not run: no owner-authorised key exists; nothing is spent.
// Every employer, posting and person is made up; nothing leaves the machine.

import "./quiet.mjs";
import { BENCH_PEOPLE } from "./resumebench.mjs";
import { buildRecord, smartTailor, analyzePosting, qualificationCoverage, resetRecordCaches } from "./resumerecord.mjs";
import { verifyExtracted, extractPdfText, readability } from "./resumeverify.mjs";
import { arrangedResume, standardResume } from "./tailor.mjs";
import { requirementReport } from "./quality.mjs";
import { craftResume, alignment, summarySpecificity, resetCraftCaches } from "./resumecraft.mjs";

const J = (id, title, company, resp, req, pref) => ({
  id, title, company, score: 7,
  description: [`${company} is hiring a ${title}.`, "Responsibilities", ...resp.map((x) => `- ${x}`), "Requirements", ...req.map((x) => `- ${x}`), ...(pref.length ? ["Preferred", ...pref.map((x) => `- ${x}`)] : [])].join("\n"),
});

export const POSTINGS = {
  ops: [
    J("ops-01", "Operations Manager", "Example Logistics Group", ["Lead daily operations of a multi-shift warehouse team", "Own scheduling, inventory control and vendor management", "Report KPIs and manage the operating budget"], ["5+ years of operations management in warehousing or distribution", "Experience with inventory control and scheduling", "Strong Excel skills", "Vendor management experience", "Budget management"], ["Lean or Six Sigma experience", "Experience with a WMS (warehouse management system)", "OSHA safety knowledge"]),
    J("ops-02", "Office Manager", "Example Professional Services", ["Manage office operations, supplies and vendors", "Coordinate schedules and onboarding for new staff", "Prepare reports in Excel"], ["3+ years of office or operations management", "Vendor management and scheduling experience", "Proficiency with Microsoft Office including Excel", "Training and onboarding experience"], ["QuickBooks experience", "Budget tracking"]),
    J("ops-03", "Warehouse Supervisor", "Example Distribution Co", ["Supervise receiving, putaway and shipping associates on second shift", "Run cycle counts and resolve inventory discrepancies", "Enforce safety procedures and hold safety meetings"], ["3+ years supervising warehouse staff", "Inventory accuracy and cycle count experience", "Shift scheduling", "Working knowledge of safety programs"], ["Forklift certification", "WMS experience"]),
    J("ops-04", "Distribution Center Manager", "Example Retail Supply", ["Direct all distribution center operations across two shifts", "Improve on-time shipping and labor productivity", "Manage carrier relationships and freight costs"], ["7+ years in distribution operations with people leadership", "Track record improving on-time shipments", "Carrier and vendor negotiations", "Labor scheduling and overtime control"], ["Lean or continuous improvement training", "Bachelor's degree"]),
    J("ops-05", "Logistics Coordinator", "Example Freight Partners", ["Schedule inbound and outbound shipments with carriers", "Track shipments and resolve delays", "Maintain shipping reports"], ["2+ years in logistics or shipping", "Carrier communication and scheduling", "Excel reporting", "Attention to detail"], ["TMS experience", "Bilingual Spanish"]),
    J("ops-06", "Inventory Control Manager", "Example Parts Depot", ["Own inventory accuracy for a 10,000-item stockroom", "Lead cycle count program and root-cause variances", "Train staff on receiving and inventory procedures"], ["5+ years of inventory control", "Cycle counting and reconciliation", "Team leadership and training", "Advanced Excel"], ["ERP system experience", "APICS certification"]),
    J("ops-07", "Operations Supervisor", "Example Fulfillment Center", ["Supervise a team of 30 associates", "Monitor productivity and KPIs", "Coach and train new hires"], ["Supervisory experience in operations", "KPI tracking and reporting", "Training new employees", "Scheduling and attendance management"], ["Lean experience", "Safety committee participation"]),
    J("ops-08", "Purchasing Manager", "Example Manufacturing", ["Manage supplier relationships and purchase orders", "Negotiate pricing and terms", "Report on spend and savings"], ["5+ years in purchasing or vendor management", "Negotiation skills", "Budget and cost control", "Excel"], ["Certified Purchasing Manager", "SAP experience"]),
    J("ops-09", "Facilities Coordinator", "Example Office Campus", ["Coordinate vendors for cleaning, repairs and supplies", "Schedule maintenance work", "Maintain the safety log and inspections"], ["Vendor coordination experience", "Scheduling", "Safety and compliance awareness", "Microsoft Office"], ["Facilities management certification", "Budget tracking"]),
    J("ops-10", "Shift Manager", "Example Food Distribution", ["Run a shift of 25 warehouse associates", "Cover call-outs and adjust staffing", "Keep shipments on time"], ["Experience managing warehouse shifts", "Staff scheduling", "On-time shipping performance", "Safety leadership"], ["Inventory management", "Bachelor's degree in business"]),
  ],
  bank: [
    J("bank-01", "Personal Banker", "Example Savings Bank", ["Open and service consumer accounts and identify client needs", "Make referrals to lending and investment partners"], ["2+ years of retail banking experience", "Account opening and KYC/AML compliance", "Cash handling accuracy", "Excellent customer service"], ["SIE or Series 6 license", "Experience with Salesforce or another CRM", "Bilingual Spanish"]),
    J("bank-02", "Financial Analyst", "Example Credit Union", ["Build monthly financial reports", "Support budgeting and forecasting"], ["Bachelor's degree in Finance or Accounting", "Advanced Excel including pivot tables", "Financial modeling and forecasting", "SQL a plus"], ["CFA progress", "Power BI or Tableau reporting"]),
    J("bank-03", "Universal Banker", "Example Community Trust", ["Handle teller transactions and open new accounts", "Refer clients to loan officers", "Balance cash drawer daily"], ["Teller or banking experience", "Cash handling and balancing", "Account opening", "Customer service skills"], ["Sales or referral goals experience", "Notary public"]),
    J("bank-04", "Relationship Banker", "Example National Bank", ["Grow relationships with branch clients", "Meet referral and sales goals", "Resolve client account issues"], ["3+ years in consumer banking", "Referral or sales goal achievement", "Problem resolution", "KYC procedures"], ["Series 6 or 63", "CRM experience"]),
    J("bank-05", "Teller Supervisor", "Example Federal Savings", ["Supervise tellers and vault operations", "Train new tellers on cash procedures", "Ensure compliance with BSA/AML"], ["Teller experience with vault responsibilities", "Training and coaching staff", "BSA/AML compliance", "Cash handling accuracy"], ["Supervisory experience", "Bachelor's degree"]),
    J("bank-06", "KYC Analyst", "Example Bank Operations", ["Complete KYC reviews on new and existing clients", "Escalate unusual activity", "Document findings"], ["KYC/AML experience", "Attention to detail", "Escalation of suspicious activity", "Excel"], ["CAMS certification", "Bachelor's degree in Finance"]),
    J("bank-07", "Member Service Representative", "Example Federal Credit Union", ["Open accounts and process transactions for members", "Answer member questions by phone and in person"], ["Customer service experience", "Cash handling", "Account opening", "Accuracy with transactions"], ["Credit union experience", "Bilingual"]),
    J("bank-08", "Loan Servicing Specialist", "Example Mortgage Services", ["Process loan payments and payoffs", "Resolve borrower account questions", "Reconcile daily loan activity"], ["Loan payment processing", "Customer service by phone", "Reconciliation", "Excel"], ["Mortgage servicing experience", "Bachelor's degree"]),
    J("bank-09", "Branch Operations Associate", "Example Hometown Bank", ["Support branch operations and compliance checks", "Process deposits and withdrawals", "Cross-train on vault and night drop"], ["Branch banking experience", "Deposit processing", "Policies and procedures compliance", "Cash handling"], ["Vault custodian experience", "Notary"]),
    J("bank-10", "Client Service Associate", "Example Wealth Advisors", ["Service client accounts and paperwork", "Coordinate with advisors on client needs"], ["Client service experience in financial services", "Account opening paperwork", "KYC documentation", "Microsoft Excel"], ["SIE license", "Salesforce"]),
  ],
  health: [
    J("health-01", "Medical Office Administrator", "Example Medical Group", ["Manage provider schedules and patient flow", "Verify insurance and obtain prior authorizations", "Supervise front desk staff"], ["3+ years in a medical office", "Insurance verification and prior authorization experience", "Working knowledge of HIPAA", "EHR experience (Epic preferred)"], ["ICD-10 and CPT coding knowledge", "Certified Medical Administrative Assistant (CMAA)"]),
    J("health-02", "Patient Access Representative", "Example Health System", ["Register patients and verify coverage"], ["Patient registration experience", "Insurance verification", "Collect copays and point-of-service payments", "Customer service skills"], ["Epic experience", "Medical terminology"]),
    J("health-03", "Medical Receptionist", "Example Pediatrics", ["Greet patients and check them in", "Schedule appointments", "Answer phones and collect copays"], ["Front desk experience in healthcare", "Appointment scheduling", "Copay collection", "HIPAA knowledge"], ["EHR experience", "Bilingual Spanish"]),
    J("health-04", "Practice Manager", "Example Orthopedic Associates", ["Lead front office and billing staff", "Oversee scheduling and revenue cycle", "Ensure HIPAA compliance"], ["5+ years of medical office experience with supervision", "Staff training", "Revenue cycle and billing knowledge", "HIPAA compliance"], ["Practice management certification", "Epic"]),
    J("health-05", "Insurance Verification Specialist", "Example Surgical Center", ["Verify eligibility and benefits for scheduled procedures", "Obtain prior authorizations", "Document verification in the EHR"], ["Insurance eligibility and benefits verification", "Prior authorizations", "EHR documentation", "Attention to detail"], ["Medical terminology", "ICD-10 and CPT"]),
    J("health-06", "Medical Billing Specialist", "Example Billing Partners", ["Post payments and reconcile deposits", "Work claim denials", "Code visits for billing"], ["Medical billing experience", "Payment posting and reconciliation", "ICD-10 coding", "HIPAA"], ["CPC certification", "Epic"]),
    J("health-07", "Patient Services Coordinator", "Example Cardiology", ["Coordinate patient scheduling across providers", "Handle referrals and authorizations", "Train new front desk staff"], ["Scheduling for multiple providers", "Authorizations", "Training staff", "Customer service"], ["EHR experience", "Medical terminology"]),
    J("health-08", "Front Desk Supervisor", "Example Urgent Care", ["Supervise front desk team", "Manage check-in and registration", "Resolve patient concerns"], ["Supervisory experience in a medical front office", "Patient registration and check-in", "HIPAA privacy", "Copay collection"], ["Epic", "Bilingual"]),
    J("health-09", "Scheduling Coordinator", "Example Imaging Center", ["Schedule imaging appointments", "Fill cancellations from wait lists", "Verify insurance"], ["Medical scheduling experience", "EHR scheduling", "Insurance verification", "Customer service"], ["Prior authorization experience", "Medical terminology"]),
    J("health-10", "Health Information Clerk", "Example Community Hospital", ["Scan and index consent forms and records", "Maintain patient demographics accuracy", "Protect patient privacy"], ["Health information or records experience", "Data entry accuracy", "HIPAA", "Medical terminology"], ["Associate degree in Health Information Technology", "RHIT"]),
  ],
  tech: [
    J("tech-01", "Software Engineer", "Example Data Systems", ["Build web services"], ["3+ years building web services", "TypeScript or Node.js", "Python", "SQL and PostgreSQL", "Git and CI/CD"], ["Docker and Kubernetes", "AWS", "React"]),
    J("tech-02", "IT Support Specialist", "Example University Hospital", ["Resolve help desk tickets"], ["Help desk support experience", "Active Directory and account administration", "Windows and Linux troubleshooting", "Customer service"], ["Scripting in Python or PowerShell", "CompTIA A+"]),
    J("tech-03", "Backend Developer", "Example Payments", ["Design and build REST APIs", "Write database migrations", "Review code"], ["REST API development", "Python or TypeScript", "PostgreSQL", "Automated testing"], ["AWS", "Docker"]),
    J("tech-04", "Full Stack Developer", "Example Health Apps", ["Build features across the web app and API", "Write tests"], ["TypeScript", "React", "SQL databases", "Git"], ["Python", "CI/CD pipelines"]),
    J("tech-05", "DevOps Engineer", "Example Cloud Services", ["Maintain CI/CD pipelines", "Run containerized services on AWS", "Automate deployments"], ["CI/CD with GitHub Actions or similar", "Docker", "AWS", "Linux"], ["Kubernetes", "Python scripting"]),
    J("tech-06", "Python Developer", "Example Analytics", ["Write Python services and scripts", "Query databases with SQL"], ["Python", "SQL", "Git", "Automated testing"], ["PostgreSQL", "Linux"]),
    J("tech-07", "Systems Administrator", "Example Manufacturing IT", ["Administer Linux and Windows servers", "Manage user accounts", "Automate routine tasks"], ["Linux administration", "Account administration", "Scripting and automation", "Help desk escalation support"], ["AWS", "Docker"]),
    J("tech-08", "QA Automation Engineer", "Example Software Co", ["Write automated tests", "Review code for quality"], ["Automated testing experience", "Python or TypeScript", "Git", "CI pipelines"], ["SQL", "Docker"]),
    J("tech-09", "Web Developer", "Example Media", ["Build and maintain web applications", "Deploy releases"], ["Web development in TypeScript", "REST services", "Git-based release process", "SQL"], ["React", "AWS"]),
    J("tech-10", "Technical Support Engineer", "Example SaaS", ["Resolve customer technical tickets", "Write scripts to diagnose issues", "Escalate bugs to engineering"], ["Technical support or help desk experience", "SQL queries", "Python scripting", "Customer service"], ["Linux", "API troubleshooting"]),
  ],
  sales: [
    J("sales-01", "Customer Service Representative", "Example Insurance", ["Answer customer calls"], ["2+ years in a call center or customer service role", "Bilingual English/Spanish", "CRM experience (Salesforce preferred)", "De-escalation skills"], ["Insurance license (2-15)", "Zendesk"]),
    J("sales-02", "Inside Sales Representative", "Example Outfitters", ["Call leads"], ["Sales experience with a track record of hitting targets", "Upselling and cross-selling", "Salesforce or similar CRM", "Strong phone skills"], ["B2B sales", "HubSpot"]),
    J("sales-03", "Call Center Agent", "Example Utilities", ["Handle a high volume of inbound calls", "Resolve billing questions", "Document every call"], ["Call center experience", "Billing inquiries", "CRM documentation", "Customer satisfaction focus"], ["Bilingual Spanish", "Utility industry experience"]),
    J("sales-04", "Bilingual Support Specialist", "Example Wireless", ["Support customers by phone and chat in English and Spanish", "Troubleshoot service issues"], ["Bilingual English and Spanish", "Phone and chat support", "Problem resolution", "Salesforce"], ["Telecom experience", "Retention experience"]),
    J("sales-05", "Retention Specialist", "Example Cable Co", ["Save customers who call to cancel", "Offer upgrades and plans"], ["Customer retention or save desk experience", "De-escalation", "Upselling", "Meeting targets"], ["Telecom experience", "CRM"]),
    J("sales-06", "Retail Sales Associate", "Example Electronics", ["Help customers choose products", "Sell protection plans and accessories"], ["Retail sales experience", "Upselling protection plans", "Customer service", "Cash register"], ["Bilingual", "Electronics knowledge"]),
    J("sales-07", "Customer Success Associate", "Example Software Co", ["Onboard and support customers", "Follow up on open tickets", "Track satisfaction"], ["Customer support experience", "Ticket follow-up", "CRM (Salesforce or HubSpot)", "Customer satisfaction metrics"], ["SaaS experience", "Zendesk"]),
    J("sales-08", "Collections Representative", "Example Finance", ["Call customers about past-due accounts", "Set up payment plans"], ["Phone experience in collections or customer service", "Billing knowledge", "Negotiation", "CRM documentation"], ["Bilingual Spanish", "FDCPA knowledge"]),
    J("sales-09", "Sales Development Representative", "Example Tech", ["Prospect and qualify leads", "Book meetings"], ["Outbound sales calls", "Meeting quotas", "Salesforce", "Strong communication"], ["B2B experience", "HubSpot"]),
    J("sales-10", "Member Services Representative", "Example Health Plan", ["Answer member calls about benefits and billing", "Resolve complaints"], ["Customer service by phone", "Complaint resolution", "Bilingual Spanish", "CRM"], ["Health insurance knowledge", "Satisfaction scores"]),
  ],
};

const ms = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

async function measure({ label, text, genMs, record, job, profile, print }) {
  let got;
  if (print) {
    const buf = await print(text);
    got = await extractPdfText(buf.pdf);
    got.printed = buf.printed;
  } else got = { reader: "text", lines: text.split("\n"), text, pages: null };
  const v = verifyExtracted({ got, expected: got.printed ?? text, record, job, profile });
  const cov = qualificationCoverage(got.text, analyzePosting(job), record);
  return {
    label, genMs, claims: v.claims.length, claimList: v.claims, problems: v.problems, ok: v.ok, words: v.extraction?.wordShare ?? 0, pages: got.pages ?? null,
    ess: cov.essential, pref: cov.preferred, named: requirementReport(got.text, job.description, job.company).named,
    align: alignment(got.text, record, job), spec: summarySpecificity(text, job), read: readability(text), text,
  };
}

export async function runBench2({ print = null } = {}) {
  const rows = [];
  for (const person of BENCH_PEOPLE) {
    const record = buildRecord(person.profile, person.bank, []);
    for (const job of POSTINGS[person.key]) {
      resetRecordCaches();
      resetCraftCaches();
      const out = [];
      let t0 = process.hrtime.bigint();
      const original = standardResume(person.profile.resume_text, person.profile);
      const oMs = ms(t0);
      t0 = process.hrtime.bigint();
      const existing = arrangedResume(person.profile, job, person.bank)?.text ?? smartTailor(record, job, person.profile, { bankRows: person.bank })?.text ?? original;
      const xMs = ms(t0);
      resetRecordCaches();
      t0 = process.hrtime.bigint();
      const enhanced = smartTailor(record, job, person.profile, { bankRows: person.bank })?.text ?? existing;
      const eMs = ms(t0);
      resetRecordCaches();
      t0 = process.hrtime.bigint();
      const v2 = craftResume(record, job, person.profile);
      const vMs = ms(t0);
      t0 = process.hrtime.bigint();
      craftResume(record, job, person.profile);
      const hitMs = ms(t0);
      for (const [label, text, genMs] of [["original", original, oMs], ["existing", existing, xMs], ["enhanced", enhanced, eMs], ["v2", v2?.text ?? enhanced, vMs]]) out.push(await measure({ label, text, genMs, record, job, profile: person.profile, print }));
      rows.push({ person: person.key, job: job.id, out, hitMs });
    }
  }
  return rows;
}

async function main() {
  process.env.APPLY_SELFTEST = "1";
  const port = Number(process.env.RESUMEBENCH_PORT || 56931);
  const http = await import("node:http");
  const stub = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(req.url.includes("/auth/") ? JSON.stringify({ access_token: "stub", refresh_token: "stub", expires_in: 3600 }) : "[]"); });
  await new Promise((ok) => stub.listen(port, "127.0.0.1", ok));
  stub.unref();
  for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "APPLYPILOT_EMAIL", "APPLYPILOT_PASSWORD"]) process.env[k] = k === "SUPABASE_URL" ? `http://127.0.0.1:${port}` : "unused";
  let print = null;
  let browser = null;
  if (process.env.RESUMEBENCH_PDF !== "0") {
    const { renderResumePdf, PRINTED } = await import("./apply.mjs");
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
    const page = await browser.newPage();
    const fs = await import("node:fs");
    const os = await import("node:os");
    const dir = fs.mkdtempSync(`${os.tmpdir()}/resumebench2-`);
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
  const rows = await runBench2({ print });
  if (browser) await browser.close();
  const by = {};
  for (const r of rows) for (const o of r.out) (by[o.label] ??= []).push(o);
  const sum = (xs, f) => xs.reduce((a, x) => a + (f(x) ?? 0), 0);
  const pct = (a, b) => `${a}/${b} (${Math.round((100 * a) / Math.max(1, b))}%)`;
  const mean = (xs, f) => Math.round((10 * sum(xs, f)) / Math.max(1, xs.length)) / 10;
  const p95 = (xs) => { const s = [...xs].sort((a, b) => a - b); return Math.round(10 * s[Math.min(s.length - 1, Math.floor(0.95 * s.length))]) / 10; };
  console.log(`resume benchmark 2: ${rows.length} fictional postings (5 people x 10 in their family) x 4 versions, ${Date.now() - t0} ms; reader ${rows[0]?.out[0]?.words ? (print ? "pdfjs" : "text") : "?"}`);
  console.log("version | unsupported claims | essential terms shown | preferred terms shown | named quals (quality.mjs) | essential lines met | preferred lines met | semantic alignment (mean) | essential terms in top third | summary lines met (mean) | distinct summaries | pages (max) | words read back (min) | passes read-back | Flesch | mean bullet words | gen ms mean / p95 | model calls");
  for (const [label, xs] of Object.entries(by)) {
    const S = (f) => sum(xs, f);
    console.log([
      label, S((x) => x.claims),
      pct(S((x) => x.ess.shown), S((x) => x.ess.total)), pct(S((x) => x.pref.shown), S((x) => x.pref.total)), pct(S((x) => x.named.covered), S((x) => x.named.total)),
      pct(S((x) => x.align.essentialLines[0]), S((x) => x.align.essentialLines[1])), pct(S((x) => x.align.preferredLines[0]), S((x) => x.align.preferredLines[1])),
      mean(xs, (x) => x.align.score), pct(S((x) => x.align.topThirdEssentialTerms[0]), S((x) => x.align.topThirdEssentialTerms[1])),
      mean(xs, (x) => x.spec.lines), `${new Set(xs.map((x) => x.spec.summary)).size}/${xs.length}`,
      print ? Math.max(...xs.map((x) => x.pages ?? 0)) : "n/a", `${Math.min(...xs.map((x) => x.words))}%`, `${xs.filter((x) => x.ok).length}/${xs.length}`,
      mean(xs, (x) => x.read.flesch), mean(xs, (x) => x.read.meanBulletWords), `${mean(xs, (x) => x.genMs)} / ${p95(xs.map((x) => x.genMs))}`, 0,
    ].join(" | "));
  }
  console.log(`v2 cache hit (same record version and posting): mean ${mean(rows, (r) => r.hitMs)} ms`);
  console.log("model-written (free provider): not run here, no provider key in this session; premium: not run, no owner-authorised key, nothing spent");
  for (const r of rows) for (const o of r.out) if (o.claims || o.problems.length) console.log(`  ${r.job} ${o.label}: ${[...o.claimList, ...o.problems].join("; ")}`);
  if (process.env.RESUMEBENCH_SHOW) for (const r of rows) if (r.job === process.env.RESUMEBENCH_SHOW) for (const o of r.out) console.log(`----- ${o.label}\n${o.text}`);
}

if (process.argv[1]?.endsWith("resumebench2.mjs")) main().catch((e) => { console.error(`resumebench2: ${String(e?.stack ?? e).slice(0, 400)}`); process.exit(1); });
