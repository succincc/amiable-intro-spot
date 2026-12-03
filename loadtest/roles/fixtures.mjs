// Fictional people only (no real person, no member's data) for the Eligible
// Roles benchmark (bench.mjs) and the unit checks. Each: a resume, the record
// fields the catalog reads, titles that must appear and titles that must not
// (a credential they lack, or below their stated minimum).
export const FIXTURES = [
  {
    key: "cashier-manager-owner-70k",
    note: "cashier, then store management, then owned a business; $70k minimum",
    resume: `Jordan Example
Anytown, OH

EXPERIENCE
Owner | Example Corner Market | Anytown, OH | 2016 - Present
- Owned and operated a neighborhood grocery with 9 employees and $1.2M annual revenue
- Managed vendors and suppliers, negotiated purchasing terms, cut cost of goods 8%
- Ran payroll and bookkeeping in QuickBooks; prepared the monthly P&L
- Hired, trained and scheduled staff; handled customer complaints and escalations
Store Manager | Example Mart | Anytown, OH | 2011 - 2016
- Managed a team of 14 associates; supervised opening and closing shifts
- Owned store inventory, receiving and stock replenishment
- Built weekly sales reports in Excel for the district
Cashier | Example Mart | Anytown, OH | 2008 - 2011
- Operated the cash register and point of sale system; balanced drawers

EDUCATION
High School Diploma, Anytown High School`,
    profile: { salary_min: 70000, education_level: "High school" },
    search: { employment_types: ["full_time"] },
    mustInclude: ["Operations Manager", "General Manager", "Store Manager"],
    mustExclude: ["Cashier", "Retail Sales Associate", "Barista", "Shift Supervisor", "Registered Nurse", "Certified Public Accountant", "Staff Accountant"],
  },
  {
    key: "clinical-rn",
    note: "licensed registered nurse, 7 years, BSN",
    resume: `Avery Sample, BSN, RN
Springfield, IL

LICENSES
Registered Nurse (RN) License, Illinois, active
BLS, ACLS

EXPERIENCE
Charge Nurse | Example General Hospital | Springfield, IL | Jan 2021 - Present
- Lead a team of 8 nurses on a 32-bed med-surg unit; supervise shift assignments
- Medication administration, charting in Epic EHR, patient education
- Trained and mentored new graduate nurses
Staff Nurse | Example Community Hospital | Springfield, IL | 2017 - 2020
- Telemetry patients; vital signs, care plans, discharge teaching

EDUCATION
Bachelor of Science in Nursing, Example State University, 2017`,
    profile: { education_level: "Bachelor's", salary_min: 80000 },
    search: {},
    mustInclude: ["Registered Nurse", "Charge Nurse", "Clinical Nurse Educator"],
    mustExclude: ["Pharmacist", "Physical Therapist", "Certified Nursing Assistant", "Nurse Practitioner", "Medical Assistant"],
  },
  {
    key: "new-grad-cs",
    note: "new computer science graduate, internship only",
    resume: `Riley Placeholder
Remote

EDUCATION
Bachelor of Science in Computer Science, Example University, May 2026
Coursework: data structures, databases (SQL), statistics

PROJECTS
- Built a React and Node.js web app for tracking study groups; REST API with tests
- Wrote Python scripts to clean data and produce dashboards in Tableau

EXPERIENCE
Software Engineering Intern | Example Startup | Remote | Jun 2025 - Aug 2025
- Fixed bugs in a TypeScript codebase, wrote unit tests, used Git daily
Campus Help Desk Assistant | Example University IT | Sep 2023 - May 2026
- Troubleshooting student laptops and network access; answered help desk tickets`,
    profile: { education_level: "Bachelor's" },
    search: { remote_only: true },
    mustInclude: ["Junior Software Developer", "Data Analyst", "Software Engineer"],
    mustExclude: ["Senior Software Engineer", "Registered Nurse", "Attorney", "Teacher", "Program Manager", "Senior Accountant"],
  },
  {
    key: "warehouse-no-minimum",
    note: "warehouse associate and forklift driver, no minimum on file",
    resume: `Casey Fictional
Riverton, TX

EXPERIENCE
Warehouse Associate | Example Logistics | Riverton, TX | 2021 - Present
- Picking, packing and shipping orders; receiving and inventory cycle counts
- Certified forklift operator; delivery route support on peak days
Line Cook | Example Diner | Riverton, TX | 2019 - 2021
- Prepared meals in a busy restaurant kitchen`,
    profile: {},
    search: {},
    mustInclude: ["Warehouse Associate", "Inventory Control Specialist"],
    mustExclude: ["Truck Driver", "Commercial Driver", "Distribution Center Manager", "Nurse Manager"],
  },
  {
    key: "teacher-unlicensed-tutor",
    note: "tutor with a bachelor's but no teaching license",
    resume: `Morgan Invented
Lakeside, WA

EXPERIENCE
Tutor | Example Learning Center | Lakeside, WA | 2022 - Present
- Tutor students in math and reading; write lesson plans; track progress reports
Administrative Assistant | Example Office | Lakeside, WA | 2020 - 2022
- Managed calendars, data entry and filing for a five-person office

EDUCATION
Bachelor of Arts in English, Example College, 2020`,
    profile: { education_level: "Bachelor's" },
    search: {},
    mustInclude: ["Tutor", "Administrative Assistant"],
    mustExclude: ["Teacher", "Attorney", "Pharmacist"],
  },
];

// The same cashier-to-owner history with no minimum on file: the seniority
// floor (not pay) keeps ordinary cashier roles out.
FIXTURES.push({
  ...FIXTURES[0],
  key: "cashier-manager-owner-no-minimum",
  note: "the first person, no minimum pay on file",
  profile: { education_level: "High school" },
  mustInclude: ["Operations Manager", "General Manager"],
  mustExclude: ["Cashier", "Retail Sales Associate", "Barista", "Warehouse Associate"],
});
