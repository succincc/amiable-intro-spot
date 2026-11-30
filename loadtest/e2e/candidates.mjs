// Five fictional candidates for the mock journey (loadtest/e2e/mock.mjs).
// Every name, employer, address and number is made up; every address is on
// example.test; phone numbers are in the 555-01xx fictional range.
export const CANDIDATES = [
  {
    key: "central-nj", first: "Avery", last: "Quillfeather", region: "Central NJ", field: "management and operations",
    city: "Edison", state: "NJ", zip: "08817", phone: "555-010-0102", years: 9, education: "Bachelor's",
    titles: ["Operations Manager", "Office Manager"],
    employers: ["Quillfield Logistics Example", "Raritan Widget Works Example"],
    history: ["Operations Manager, Fictional Freight Co. (Edison, NJ), 2019 - present\\n- Ran daily operations for a 40-person distribution floor; cut late shipments by a third.", "Assistant Operations Manager, Sample Supply LLC (New Brunswick, NJ), 2015 - 2019\\n- Scheduled three shifts and kept the safety log."],
    school: "B.S. Business Administration, Example State University, 2015",
    skills: "Scheduling, inventory control, vendor management, Excel, team leadership",
    availability: "Full-time, can start in two weeks; on site or hybrid within 25 miles of Edison",
  },
  {
    key: "north-nj", first: "Bram", last: "Ledgerwood", region: "Northern NJ", field: "banking and finance",
    city: "Hackensack", state: "NJ", zip: "07601", phone: "555-010-0103", years: 6, education: "Bachelor's",
    titles: ["Personal Banker", "Financial Analyst"],
    employers: ["Bergen Example Savings Bank", "Palisade Example Credit Union"],
    history: ["Personal Banker, Example Community Bank (Paramus, NJ), 2020 - present\\n- Opened and serviced consumer accounts; met referral goals 10 of 12 quarters.", "Bank Teller, Sample Trust (Teaneck, NJ), 2018 - 2020\\n- Balanced a cash drawer daily with no variances."],
    school: "B.S. Finance, Example College of New Jersey, 2018",
    skills: "Account opening, KYC/AML procedures, cash handling, Excel, customer service",
    availability: "Full-time, weekdays; can start in three weeks",
  },
  {
    key: "south-nj", first: "Cora", last: "Wellbrook", region: "Southern NJ", field: "healthcare administration",
    city: "Cherry Hill", state: "NJ", zip: "08002", phone: "555-010-0104", years: 7, education: "Associate's",
    titles: ["Medical Office Administrator", "Patient Access Representative"],
    employers: ["Camden County Example Health", "Pinelands Example Medical Group"],
    history: ["Medical Office Administrator, Example Family Practice (Voorhees, NJ), 2019 - present\\n- Managed scheduling for six providers and insurance verification.", "Patient Access Representative, Sample Regional Hospital (Camden, NJ), 2017 - 2019\\n- Registered patients and collected copays."],
    school: "A.A.S. Health Information Technology, Example County College, 2017",
    skills: "EHR scheduling, insurance verification, HIPAA, medical terminology, billing basics",
    availability: "Full-time, day shift; can start in two weeks",
  },
  {
    key: "pennsylvania", first: "Devon", last: "Bytewright", region: "Pennsylvania", field: "technology",
    city: "Philadelphia", state: "PA", zip: "19103", phone: "555-010-0105", years: 5, education: "Bachelor's",
    titles: ["Software Developer", "IT Support Specialist"],
    employers: ["Schuylkill Example Software", "Liberty Example Data Systems"],
    history: ["Software Developer, Example Apps Inc. (Philadelphia, PA), 2021 - present\\n- Built and maintained web services in TypeScript and Python.", "IT Support Specialist, Sample University (Philadelphia, PA), 2019 - 2021\\n- Resolved help-desk tickets for 2,000 users."],
    school: "B.S. Computer Science, Example Polytechnic of Pennsylvania, 2019",
    skills: "TypeScript, Python, SQL, Linux, Git, help-desk support",
    availability: "Full-time, remote or hybrid in Philadelphia; can start in one month",
  },
  {
    key: "florida", first: "Elena", last: "Saleswick", region: "Florida", field: "sales and customer service",
    city: "Tampa", state: "FL", zip: "33602", phone: "555-010-0106", years: 4, education: "High School",
    titles: ["Customer Service Representative", "Inside Sales Representative"],
    employers: ["Gulf Coast Example Outfitters", "Sunshine Example Telecom"],
    history: ["Customer Service Representative, Example Telecom (Tampa, FL), 2022 - present\\n- Handled 60 calls a day with a 94% satisfaction score.", "Retail Sales Associate, Sample Outlet (Brandon, FL), 2020 - 2022\\n- Top seller of service plans four months running."],
    school: "High School Diploma, Example High School (Tampa, FL), 2020",
    skills: "Phone and chat support, CRM (Salesforce), upselling, bilingual English/Spanish",
    availability: "Full-time or part-time, any shift; can start immediately",
  },
];

export const emailOf = (i) => `person${i + 2}@example.test`; // person1 is the owner
export const uidOf = (i) => `00000000-0000-4000-8000-${String(i + 2).padStart(12, "0")}`;
export const postingOf = (i, k) => (i + 1) * 1000 + k; // seed.mjs numbering: person index * 1000 + k

export function resumeText(c, i) {
  return `${c.first} ${c.last}\\n${emailOf(i)} | ${c.phone} | ${c.city}, ${c.state} ${c.zip}\\n\\nSUMMARY\\n${c.years} years in ${c.field}.\\n\\nEXPERIENCE\\n${c.history.join("\\n\\n")}\\n\\nEDUCATION\\n${c.school}\\n\\nSKILLS\\n${c.skills}\\n\\nAVAILABILITY\\n${c.availability}`;
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** The SQL that turns seed.mjs's people 2..6 into the five candidates, and their postings into their own fields. */
export function candidateSql(per) {
  const out = ["begin;"];
  out.push(`update public.profile set full_name = 'Morgan Mockowner', email = 'person1@example.test' where user_id = '00000000-0000-4000-8000-000000000001';`);
  CANDIDATES.forEach((c, i) => {
    const uid = q(uidOf(i));
    out.push(`update public.members set full_name = ${q(`${c.first} ${c.last}`)} where user_id = ${uid};`);
    out.push(`update public.profile set full_name = ${q(`${c.first} ${c.last}`)}, phone = ${q(c.phone)}, city = ${q(c.city)}, state = ${q(c.state)}, home_state = ${q(c.state)}, postal_code = ${q(c.zip)}, years_experience = ${c.years}, education_level = ${q(c.education)}, resume_text = E${q(resumeText(c, i))} where user_id = ${uid};`);
    out.push(`update public.search_config set titles = array[${c.titles.map(q).join(",")}] where user_id = ${uid};`);
    for (let k = 0; k < per; k++) {
      const n = postingOf(i, k);
      const title = c.titles[k % c.titles.length];
      const company = `${c.employers[k % c.employers.length]} ${k + 1}`;
      out.push(`update public.jobs set title = ${q(title)}, company = ${q(company)}, location = ${q(`${c.city}, ${c.state}`)}, description = ${q(`${company} is hiring a ${title} in ${c.city}, ${c.state}. ${c.field} experience preferred.`)} where user_id = ${uid} and url like ${q(`%/apply/${n}%`)};`);
    }
  });
  out.push("commit;");
  return out.join("\n");
}

/** posting -> {title, company} for portal.mjs (PORTAL_TITLES). */
export function portalTitles(per) {
  const t = {};
  CANDIDATES.forEach((c, i) => {
    for (let k = 0; k < per; k++) t[postingOf(i, k)] = { title: c.titles[k % c.titles.length], company: `${c.employers[k % c.employers.length]} ${k + 1}` };
  });
  return t;
}
