// Three more fictional people for the in-house-first comparison
// (resumecompare.mjs), each a resume shape the first five do not cover, with
// six postings written the way real ones are (an employer blurb, headings in
// several styles, benefits and an equal-opportunity line). Every person,
// employer and posting is made up; "example.test" addresses, 555-01xx phones.

const L = (...x) => x.join("\n");
const EEO = "Example employers are equal opportunity employers. All qualified applicants will receive consideration for employment without regard to race, color, religion, sex, national origin, disability or veteran status.";
const P = (id, title, company, blurb, sections) => ({
  id, title, company, score: 7,
  description: L(blurb, ...sections.flatMap(([head, lines]) => [head, ...lines.map((x) => (head ? `- ${x}` : x))]), "Benefits", "- Medical, dental and vision from day one", "- Paid time off and holidays", EEO),
});

export const MORE_PEOPLE = [
  {
    // Entry level, one main role and a part-time one, pasted from a PDF with no headings.
    key: "retail",
    profile: {
      full_name: "Rowan Tillbright", email: "person7@example.test", phone: "555-010-0107", city: "Riverbend", state: "NJ", target_role: "Shift Supervisor",
      resume_text: L(
        "Rowan Tillbright", "person7@example.test | 555-010-0107 | Riverbend, NJ",
        "Retail team member with three years in a high-volume grocery store, running the register, opening and closing the store and training new cashiers.",
        "Head Cashier", "Riverbend, NJ", "Example Fresh Market", "May 2022 - Present",
        "Opened and closed the store four days a week, counting tills and preparing the bank deposit.",
        "Trained 15 new cashiers on the POS system, coupons and age-restricted sales.",
        "Handled customer returns and complaints at the service desk.",
        "Kept the front end stocked and faced during weekend rushes.",
        "Barista", "Millbrook, NJ", "Sample Coffee House", "Sep 2020 - Apr 2022",
        "Prepared drinks to standard during morning rushes of 200 customers.",
        "Counted the drawer at close with no shortages.",
        "Example Regional High School", "High School Diploma", "2016 - 2020",
        "POS systems", "Cash handling", "Customer service", "Opening and closing",
      ),
    },
    bank: [],
    postings: [
      P("retail-01", "Shift Supervisor", "Example Grocers", "Example Grocers is a neighborhood grocery chain with 40 stores. We're looking for a Shift Supervisor to lead our front end.", [["What You'll Do", ["Supervise cashiers and baggers during your shift", "Open and close the store, including cash counts and deposits", "Resolve customer concerns and returns"]], ["What You Bring", ["1+ year of retail or grocery experience", "Cash handling and POS experience", "Experience training or leading others", "Weekend and holiday availability"]], ["Bonus Points", ["Food handler certificate", "Bilingual English/Spanish"]]]),
      P("retail-02", "Customer Service Desk Associate", "Example Home Store", "Join Example Home Store, where customers come first.", [["Responsibilities", ["Process returns, exchanges and special orders", "Answer the store phone", "Handle cash and card payments"]], ["Qualifications", ["Customer service experience", "Cash register / POS experience", "Problem-solving with upset customers"]], ["Preferred", ["Experience with a returns system"]]]),
      P("retail-03", "Assistant Store Manager", "Example Discount Stores", "Example Discount Stores is growing and needs leaders.", [["Key Responsibilities", ["Lead store teams and open/close the store", "Manage inventory, ordering and truck unloading", "Hit sales and payroll targets"]], ["Requirements", ["2+ years of retail supervisory experience", "Inventory management", "Scheduling staff", "Cash office procedures"]], ["Nice to have", ["Associate degree"]]]),
      P("retail-04", "Barista Trainer", "Example Roasters", "Example Roasters serves specialty coffee in 12 cafes.", [["The Role", ["Train new baristas on recipes and service", "Keep drink quality consistent at peak"]], ["You Have", ["Barista experience in a high-volume cafe", "Experience training team members", "Cash handling"]], ["Pluses", ["Latte art", "Food safety certification"]]]),
      P("retail-05", "Cashier", "Example Pharmacy", "Example Pharmacy cares for our community.", [["Duties", ["Ring up purchases accurately", "Verify ID for age-restricted sales", "Keep the front end clean and stocked"]], ["Requirements", ["Cashier experience", "Accuracy with cash", "Customer service skills"]]]),
      P("retail-06", "Front End Lead", "Example Warehouse Club", "Example Warehouse Club is hiring a Front End Lead.", [["What you'll do", ["Lead cashiers and assign registers", "Cover breaks and manage lines during rushes", "Count tills and prepare deposits"]], ["What we're looking for", ["Lead or head cashier experience", "POS and cash office experience", "Coaching and training cashiers"]]]),
    ],
  },
  {
    // A career changer under headings, with paragraph lines instead of bullets.
    key: "teach",
    profile: {
      full_name: "Morgan Chalkley", email: "person8@example.test", phone: "555-010-0108", city: "Oakfield", state: "NJ", target_role: "Corporate Trainer",
      resume_text: L(
        "Morgan Chalkley", "person8@example.test | 555-010-0108 | Oakfield, NJ",
        "SUMMARY", "Middle school teacher with eight years of designing lessons, coaching new teachers and running parent workshops, now moving into corporate training and instructional design.",
        "SKILLS", "Curriculum design, Google Classroom, Canvas LMS, Presentation, Microsoft PowerPoint, Coaching",
        "EXPERIENCE",
        "Example Township Schools - Grade 7 Science Teacher (Sep 2017 - Present)",
        "- Designed a year-long science curriculum aligned to state standards and taught it to 120 students a year.",
        "- Mentored four first-year teachers through the district's induction program.",
        "- Built course pages and quizzes in Canvas LMS and Google Classroom.",
        "- Led quarterly parent workshops on study skills with 60 attendees on average.",
        "- Analyzed test data each quarter to regroup students for reteaching.",
        "Sample Learning Center - Tutor (Jun 2015 - Aug 2017)",
        "- Tutored students one on one in math and reading.",
        "- Wrote practice materials for SAT preparation.",
        "EDUCATION", "Example State College - Master of Arts in Teaching (2015 - 2017)", "Example State College - B.A. Biology (2011 - 2015)",
        "CERTIFICATIONS", "New Jersey Teacher Certification, Biology (2017)",
      ),
    },
    bank: [],
    postings: [
      P("teach-01", "Corporate Trainer", "Example Insurance Group", "Example Insurance Group helps families protect what matters.", [["What You'll Do", ["Deliver new-hire training for customer service teams", "Build training materials and quizzes", "Measure training results"]], ["What You Bring", ["3+ years of training or teaching experience", "Presentation skills", "Experience with an LMS", "Coaching new employees"]], ["Preferred", ["Instructional design experience", "Articulate Storyline"]]]),
      P("teach-02", "Instructional Designer", "Example Health Learning", "Example Health Learning builds online courses for clinicians.", [["Responsibilities", ["Design e-learning courses with subject matter experts", "Write assessments", "Maintain courses in the LMS"]], ["Requirements", ["Curriculum or instructional design experience", "LMS administration (Canvas, Cornerstone or similar)", "Strong writing", "Bachelor's degree"]], ["Nice to have", ["ADDIE model", "Master's degree in education"]]]),
      P("teach-03", "Learning and Development Coordinator", "Example Logistics", "Example Logistics is investing in its people.", [["The Role", ["Schedule and run training sessions", "Track completions and report on them"]], ["Qualifications", ["Training coordination experience", "Microsoft PowerPoint and Excel", "Data analysis of training results"]], ["Preferred", ["Experience with onboarding programs"]]]),
      P("teach-04", "Onboarding Specialist", "Example Software", "Example Software makes payroll simple.", [["What you'll do", ["Run onboarding workshops for new customers", "Create how-to guides"]], ["What you have", ["Experience presenting to groups", "Writing training materials", "Customer-facing experience"]], ["Bonus", ["SaaS experience"]]]),
      P("teach-05", "Education Program Coordinator", "Example Science Museum", "Example Science Museum inspires curiosity.", [["Responsibilities", ["Develop science programs for school groups", "Train program volunteers", "Run family workshops"]], ["Requirements", ["Teaching experience in science", "Program development", "Training volunteers or staff"]], ["Preferred", ["Bachelor's degree in a science"]]]),
      P("teach-06", "Customer Training Specialist", "Example Medical Devices", "Example Medical Devices builds monitoring equipment.", [["Key Responsibilities", ["Train hospital staff on our devices", "Travel to customer sites 30%"]], ["Requirements", ["Training delivery experience", "Ability to explain technical topics", "Clinical background"]], ["Preferred", ["Biology or nursing degree"]]]),
    ],
  },
  {
    // A long history: six roles, more than fits on a page, under headings.
    key: "acct",
    profile: {
      full_name: "Sasha Debitson", email: "person9@example.test", phone: "555-010-0109", city: "Lakeview", state: "NJ", target_role: "Senior Accountant",
      resume_text: L(
        "Sasha Debitson", "person9@example.test | 555-010-0109 | Lakeview, NJ",
        "SUMMARY", "Accountant with 14 years in general ledger, month-end close, reconciliations and audit support for mid-size companies.",
        "SKILLS", "General ledger, Month-end close, Account reconciliation, Excel (pivot tables, VLOOKUP), QuickBooks, NetSuite, Accounts payable",
        "EXPERIENCE",
        "Example Manufacturing Inc. - Senior Accountant (Mar 2020 - Present)",
        "- Ran the month-end close for three entities, finishing in five business days.",
        "- Reconciled 40 balance sheet accounts monthly in NetSuite.",
        "- Prepared audit schedules and answered auditor requests for the annual audit.",
        "- Built Excel pivot-table reports on spend by department for the controller.",
        "Sample Distributors LLC - Staff Accountant (Jan 2016 - Feb 2020)",
        "- Posted journal entries and maintained the general ledger.",
        "- Reconciled bank accounts and credit cards each month.",
        "- Moved the company from QuickBooks to NetSuite with the controller.",
        "Example Property Group - Accounts Payable Specialist (Jun 2013 - Dec 2015)",
        "- Processed 600 vendor invoices a month with three-way match.",
        "- Ran weekly check and ACH payment runs.",
        "Sample Accounting Services - Bookkeeper (May 2011 - May 2013)",
        "- Kept books for 25 small business clients in QuickBooks.",
        "- Prepared quarterly sales tax filings.",
        "Example Retail Co. - Accounting Clerk (Aug 2009 - Apr 2011)",
        "- Entered daily sales and deposits.",
        "Sample Bank - Teller (Jun 2008 - Jul 2009)",
        "- Balanced a cash drawer daily.",
        "EDUCATION", "Example State University - B.S. Accounting (2004 - 2008)",
      ),
    },
    bank: [],
    postings: [
      P("acct-01", "Senior Accountant", "Example Foods Inc", "Example Foods Inc is a growing food manufacturer.", [["Responsibilities", ["Own the month-end close for two entities", "Reconcile balance sheet accounts", "Support the annual audit"]], ["Requirements", ["5+ years of accounting experience", "General ledger and month-end close", "Advanced Excel (pivot tables, VLOOKUP)", "NetSuite or another ERP", "Bachelor's degree in Accounting"]], ["Preferred", ["CPA", "Manufacturing industry experience"]]]),
      P("acct-02", "Staff Accountant", "Example Clinics", "Example Clinics runs 12 outpatient clinics.", [["What You'll Do", ["Post journal entries", "Reconcile bank and credit card accounts", "Help with month-end close"]], ["What You Bring", ["2+ years of accounting experience", "Account reconciliation", "QuickBooks or NetSuite", "Excel"]]]),
      P("acct-03", "Accounts Payable Supervisor", "Example Hotels", "Example Hotels manages 30 properties.", [["Responsibilities", ["Supervise two AP clerks", "Manage weekly payment runs", "Resolve vendor issues"]], ["Requirements", ["Accounts payable experience with three-way match", "Supervisory experience", "ACH and check payment runs", "Excel"]], ["Preferred", ["Concur experience"]]]),
      P("acct-04", "Accounting Manager", "Example Tech Corp", "Example Tech Corp is a fast-growing software company.", [["The Role", ["Lead the close process and a team of three", "Own audit preparation", "Improve accounting processes"]], ["Qualifications", ["8+ years of accounting with supervisory experience", "Month-end close leadership", "Audit preparation", "ERP implementation experience"]], ["Nice to have", ["CPA", "SaaS revenue recognition"]]]),
      P("acct-05", "Bookkeeper", "Example Dental Partners", "Example Dental Partners supports independent dentists.", [["Duties", ["Keep the books for several practices", "Prepare sales tax and payroll reports"]], ["Requirements", ["Full-cycle bookkeeping", "QuickBooks", "Sales tax filings"]]]),
      P("acct-06", "Financial Reporting Analyst", "Example Bank Holding", "Example Bank Holding is a regional bank.", [["Responsibilities", ["Prepare monthly management reports", "Build Excel models"]], ["Requirements", ["Financial reporting experience", "Advanced Excel", "Banking experience"]], ["Preferred", ["SQL", "Power BI"]]]),
    ],
  },
];
