// A fixture corpus for measuring generated search titles (loadtest/titles/bench.mjs):
// made-up posting titles, each labelled by hand with the people (fictional,
// loadtest/e2e/candidates.mjs and the five below) it is a fair fit for on
// their record alone. The labels were written before the ranking was run and
// are not derived from it. Nothing real.
const C = "central-nj", N = "north-nj", S = "south-nj", P = "pennsylvania", F = "florida";
const K = "cashier", W = "warehouse", A = "accountant", M = "marketing", H = "hr";

/** Five more fictional people: a cashier, a warehouse associate, a staff accountant, a marketing coordinator, an HR coordinator. */
export const MORE = [
  { key: K, resume: "Jamie Example\nTrenton, NJ\n\nEXPERIENCE\nCashier, Example Grocery (Trenton, NJ), 2022 - present\n- Ran a register and handled cash and card payments; balanced the drawer each shift.\n- Helped customers find products and restocked shelves.\nStock Clerk, Sample Pharmacy (Trenton, NJ), 2021 - 2022\n- Unloaded deliveries and kept inventory counts.\n\nEDUCATION\nHigh School Diploma, Example High School, 2021\n\nSKILLS\nCash handling, customer service, point of sale, stocking" },
  { key: W, resume: "Riley Example\nAllentown, PA\n\nEXPERIENCE\nWarehouse Associate, Example Fulfillment Center (Allentown, PA), 2020 - present\n- Picked and packed 300 orders a shift; forklift certified.\n- Receiving, putaway and cycle counts in the WMS.\nDelivery Driver, Sample Pizza (Bethlehem, PA), 2018 - 2020\n- Delivered orders on time; handled cash.\n\nSKILLS\nForklift, shipping and receiving, inventory, safety" },
  { key: A, resume: "Morgan Example\nPrinceton, NJ\n\nEXPERIENCE\nStaff Accountant, Example Manufacturing (Princeton, NJ), 2019 - present\n- Month-end close, journal entries and account reconciliations.\n- Accounts payable and vendor payments; supported the annual audit.\nAccounting Clerk, Sample Services (Trenton, NJ), 2017 - 2019\n- Invoicing and accounts receivable in QuickBooks.\n\nEDUCATION\nB.S. Accounting, Example University, 2017\n\nSKILLS\nGAAP, reconciliation, Excel, QuickBooks" },
  { key: M, resume: "Casey Example\nPhiladelphia, PA\n\nEXPERIENCE\nMarketing Coordinator, Example Brands (Philadelphia, PA), 2021 - present\n- Planned email campaigns and social media calendars; wrote content for the website.\n- Tracked campaign metrics in a weekly report.\nSales Associate, Sample Boutique (Philadelphia, PA), 2019 - 2021\n- Helped customers and ran the register.\n\nEDUCATION\nB.A. Communications, Example College, 2019\n\nSKILLS\nSocial media, email marketing, Canva, copywriting" },
  { key: H, resume: "Taylor Example\nNewark, NJ\n\nEXPERIENCE\nHR Coordinator, Example Health System (Newark, NJ), 2020 - present\n- Scheduled interviews and onboarded new hires; kept personnel files.\n- Answered employee questions on benefits and payroll.\nRecruiting Assistant, Sample Staffing (Newark, NJ), 2018 - 2020\n- Screened applicants and posted job openings.\n\nEDUCATION\nB.S. Human Resources Management, Example University, 2018\n\nSKILLS\nRecruiting, onboarding, HRIS, scheduling" },
];

/** [posting title, the people it fits]. */
export const POSTINGS = [
  // operations / logistics
  ["Operations Manager", [C]], ["Assistant Operations Manager", [C]], ["Operations Supervisor - Distribution Center", [C, W]], ["Distribution Center Manager", [C]],
  ["Warehouse Supervisor", [C, W]], ["Warehouse Associate", [W, C]], ["Forklift Operator", [W]], ["Inventory Control Specialist", [C, W]], ["Logistics Coordinator", [C, W]],
  ["Shift Supervisor, Fulfillment", [C, W]], ["Site Supervisor", [C]], ["Supply Chain Analyst", [C]], ["Material Handler", [W]], ["Shipping and Receiving Clerk", [W, C]],
  ["Store Manager", [C]], ["Assistant Store Manager", [C, K]], ["Plant Manager", []], ["Office Manager", [C, S]],
  // banking / finance / accounting
  ["Personal Banker", [N]], ["Universal Banker", [N]], ["Bank Teller", [N, K]], ["Branch Manager - Retail Banking", [N]], ["Financial Services Representative", [N]],
  ["Loan Officer", [N]], ["Staff Accountant", [A]], ["Accounts Payable Specialist", [A]], ["Accounts Receivable Clerk", [A]], ["Bookkeeper", [A]],
  ["Senior Financial Analyst", []], ["Payroll Specialist", [A, H]], ["Billing Specialist", [A, S]], ["Credit Analyst", [N]], ["Treasury Analyst", []], ["Auditor", [A]],
  // healthcare administration / office
  ["Medical Office Administrator", [S]], ["Medical Receptionist", [S]], ["Patient Access Representative", [S]], ["Patient Services Coordinator", [S]], ["Medical Billing Specialist", [S]],
  ["Front Desk Coordinator - Clinic", [S]], ["Scheduling Coordinator", [S, H]], ["Administrative Assistant", [S, H, C]], ["Executive Assistant", [S]], ["Office Coordinator", [S, C]],
  ["Data Entry Specialist", [S, K]], ["Records Clerk", [S]], ["Registered Nurse", []], ["Medical Assistant", []],
  // technology
  ["Software Developer", [P]], ["Software Engineer", [P]], ["Full Stack Developer", [P]], ["Backend Developer (Python)", [P]], ["Frontend Developer", [P]],
  ["IT Support Specialist", [P]], ["Help Desk Technician", [P]], ["Service Desk Analyst", [P]], ["Desktop Support Technician", [P]], ["Systems Administrator", [P]],
  ["Data Analyst", [P]], ["Data Engineer", [P]], ["QA Engineer", [P]], ["DevOps Engineer", []], ["Database Administrator", []],
  // customer service / sales / retail
  ["Customer Service Representative", [F, N, K]], ["Call Center Representative", [F]], ["Customer Support Specialist", [F, P]], ["Inside Sales Representative", [F]],
  ["Sales Representative", [F]], ["Retail Sales Associate", [F, K, M]], ["Cashier", [K, F]], ["Store Associate", [K, F, W]], ["Account Executive", []],
  ["Customer Success Manager", []], ["Bilingual Customer Service Agent (Spanish)", [F]], ["Member Services Representative", [N, F]], ["Business Development Representative", [F]],
  // marketing / people
  ["Marketing Coordinator", [M]], ["Social Media Coordinator", [M]], ["Content Writer", [M]], ["Email Marketing Specialist", [M]], ["Marketing Manager", []],
  ["HR Coordinator", [H]], ["Recruiting Coordinator", [H]], ["Talent Acquisition Specialist", [H]], ["HR Generalist", [H]], ["Onboarding Specialist", [H]],
  // unrelated
  ["Registered Dietitian", []], ["CDL-A Truck Driver", []], ["Electrician", []], ["Line Cook", []], ["Pharmacist", []], ["Civil Engineer", []], ["Teacher", []],
];
