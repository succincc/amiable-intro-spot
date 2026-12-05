import { describe, expect, it } from "vitest";

import { rolesFrom } from "@/lib/roles";

describe("the jobs on a resume", () => {
  it("reads title and place over employer and dates, the way a two-column resume comes out", () => {
    const roles = rolesFrom(
      [
        "Pat Example",
        "Experience",
        "Owner and Operator | Springfield, NJ",
        "Example Goods LLC | 06/2023 - Present",
        "• Ran every part of the business",
        "• Hired and trained four people",
        "Sales Associate | Newark, NJ",
        "Sample Mart | 09/2019 - 05/2023",
        "• Served customers",
        "•",
        "• Closed the store",
        "Education",
        "Bachelor of Arts — Law",
        "Example University | 09/2015 - 05/2019",
      ].join("\n"),
    );
    expect(roles.map((r) => [r.title, r.company, r.location, r.start_date, r.end_date])).toEqual([
      ["Owner and Operator", "Example Goods LLC", "Springfield, NJ", "06/2023", "Present"],
      ["Sales Associate", "Sample Mart", "Newark, NJ", "09/2019", "05/2023"],
    ]);
    expect(roles[0]!.details).toBe(
      "• Ran every part of the business\n• Hired and trained four people",
    );
    // A bullet with nothing after it is not a line of anybody's work.
    expect(roles[1]!.details).toBe("• Served customers\n• Closed the store");
  });

  it("reads everything on one line, and dates written with months", () => {
    const roles = rolesFrom(
      "WORK EXPERIENCE\nStore Manager - Example Goods, Springfield, NJ   Jan 2020 – Present\n- Led a team of 12\nShift Lead at Sample Mart   March 2016 - Dec 2019\n- Opened the store\n\nSKILLS\nSales",
    );
    // The place after the employer is the job's location, not part of the employer's name.
    expect(roles.map((r) => [r.title, r.company, r.location, r.start_date, r.end_date])).toEqual([
      ["Store Manager", "Example Goods", "Springfield, NJ", "Jan 2020", "Present"],
      ["Shift Lead", "Sample Mart", null, "March 2016", "Dec 2019"],
    ]);
    expect(roles[1]!.details).toBe("• Opened the store");
  });

  it("does not take schooling for work, or a bullet with a year in it for a job", () => {
    expect(
      rolesFrom(
        "Experience\nCashier | Sample Mart | 2018 - 2020\n• Grew sales from 2018 - 2019 by a fifth\nEducation\nExample College | 2014 - 2018",
      ),
    ).toHaveLength(1);
    expect(rolesFrom("")).toEqual([]);
    expect(rolesFrom("just a paragraph with no dates at all")).toEqual([]);
  });

  // Beta report: "Title | dates" with "Company | City, ST" under it. The employer
  // line went into "What you did there", and the employer was read off the
  // last line of a wrapped bullet ("operational efficiency.", "monthly perform…").
  const reported = [
    "Jordan Example",
    "Edison, NJ | jordan@example.com | (555) 555-0100",
    "",
    "PROFESSIONAL SUMMARY",
    "Operations leader with eight years in client service, vendor management and process improvement, focused on",
    "operational efficiency.",
    "",
    "PROFESSIONAL EXPERIENCE",
    "Operations Manager | 2023 – Present",
    "Atlantic Business Services | Edison, NJ",
    "• Managed a portfolio of 40 client accounts and the vendor relationships behind them, improving",
    "operational efficiency.",
    "Account Manager / Project Coordinator | 2020 – 2023",
    "Garden State Logistics | Newark, NJ",
    "• Coordinated projects for twelve accounts and prepared the",
    "monthly performance reviews for each client",
    "Customer Service Representative | 2018 – 2020",
    "Shore Point Insurance | Toms River, NJ",
    "• Answered 60 calls a day",
    "",
    "EDUCATION",
    "Bachelor of Science, Business Administration | Rutgers University | 2018",
  ];

  it('reads the employer and place from the line under "Title | dates", never from a bullet carried over', () => {
    const roles = rolesFrom(reported.join("\n"));
    expect(roles.map((r) => [r.title, r.company, r.location, r.start_date, r.end_date])).toEqual([
      ["Operations Manager", "Atlantic Business Services", "Edison, NJ", "2023", "Present"],
      [
        "Account Manager / Project Coordinator",
        "Garden State Logistics",
        "Newark, NJ",
        "2020",
        "2023",
      ],
      [
        "Customer Service Representative",
        "Shore Point Insurance",
        "Toms River, NJ",
        "2018",
        "2020",
      ],
    ]);
    // The employer line is not a line of the work; a bullet's sentence carried onto the next line stays with it.
    expect(roles[0]!.details).toBe(
      "• Managed a portfolio of 40 client accounts and the vendor relationships behind them, improving operational efficiency.",
    );
    expect(roles[1]!.details).toBe(
      "• Coordinated projects for twelve accounts and prepared the monthly performance reviews for each client",
    );
    expect(roles.map((r) => r.details).join("\n")).not.toMatch(
      /Atlantic Business Services|Garden State Logistics|Shore Point Insurance/,
    );
  });

  it("reads the same without a heading above the jobs (the summary's last line is not an employer)", () => {
    const roles = rolesFrom(
      reported.filter((l) => !/^PROFESSIONAL (SUMMARY|EXPERIENCE)$/.test(l)).join("\n"),
    );
    expect(roles.map((r) => [r.title, r.company, r.location])).toEqual([
      ["Operations Manager", "Atlantic Business Services", "Edison, NJ"],
      ["Account Manager / Project Coordinator", "Garden State Logistics", "Newark, NJ"],
      ["Customer Service Representative", "Shore Point Insurance", "Toms River, NJ"],
    ]);
  });

  it("leaves the employer empty for the person when the resume does not give one, never a fragment or a bullet", () => {
    const roles = rolesFrom(
      [
        "Experience",
        "Operations Manager | 2023 – Present",
        "• Managed a portfolio of 40 client accounts, improving",
        "operational efficiency.",
        "Account Manager | 2020 – 2023",
        "- Coordinated projects and prepared the",
        "monthly performance reviews for each client",
        "Shift Lead | 2018 – 2020",
        "*Opened the store",
      ].join("\n"),
    );
    expect(roles.map((r) => [r.title, r.company, r.location])).toEqual([
      ["Operations Manager", "", null],
      ["Account Manager", "", null],
      ["Shift Lead", "", null],
    ]);
  });

  const L = (...x: string[]) =>
    ["Experience", ...x, "Education", "Example College | 2014 - 2018"].join("\n");
  const heads = (text: string) =>
    rolesFrom(text).map((r) => [r.title, r.company, r.location, r.start_date, r.end_date]);
  const both = [
    ["Operations Manager", "Atlantic Business Services", "Edison, NJ", "2023", "Present"],
    ["Account Manager", "Garden State Logistics", "Newark, NJ", "2020", "2023"],
  ];

  it('reads "Company — City, ST" and "Company, City, ST" under the title', () => {
    expect(
      heads(
        L(
          "Operations Manager | 2023 – Present",
          "Atlantic Business Services — Edison, NJ",
          "• Managed",
          "Account Manager | 2020 – 2023",
          "Garden State Logistics — Newark, NJ",
          "• Coordinated",
        ),
      ),
    ).toEqual(both);
    expect(
      heads(
        L(
          "Operations Manager | 2023 – Present",
          "Atlantic Business Services, Edison, NJ",
          "• Managed",
          "Account Manager | 2020 – 2023",
          "Garden State Logistics, Newark, NJ",
          "• Coordinated",
        ),
      ),
    ).toEqual(both);
    expect(
      heads(
        L(
          "Operations Manager | 2023 – Present",
          "Atlantic Business Services (Edison, NJ)",
          "• Managed",
          "Account Manager | 2020 – 2023",
          "Garden State Logistics (Newark, NJ)",
          "• Coordinated",
        ),
      ),
    ).toEqual(both);
  });

  it('reads "Title, Company | dates" and "Company | Title | dates", with a place on the next line or none', () => {
    expect(
      heads(
        L(
          "Operations Manager, Atlantic Business Services | 2023 – Present",
          "Edison, NJ",
          "• Managed",
          "Account Manager, Garden State Logistics | 2020 – 2023",
          "Newark, NJ",
          "• Coordinated",
        ),
      ),
    ).toEqual(both);
    expect(
      heads(
        L(
          "Atlantic Business Services | Operations Manager | 2023 – Present",
          "• Managed",
          "Wegmans | Cashier | 2020 – 2023",
          "• Rang up customers",
        ),
      ),
    ).toEqual([
      ["Operations Manager", "Atlantic Business Services", null, "2023", "Present"],
      ["Cashier", "Wegmans", null, "2020", "2023"],
    ]);
  });

  it("reads the employer when it comes before the title", () => {
    const roles = rolesFrom(
      L(
        "Atlantic Business Services | Edison, NJ",
        "Operations Manager | 2023 – Present",
        "• Managed a portfolio of accounts, improving",
        "operational efficiency.",
        "Garden State Logistics | Newark, NJ",
        "Account Manager | 2020 – 2023",
        "• Coordinated",
      ),
    );
    expect(roles.map((r) => [r.title, r.company, r.location, r.start_date, r.end_date])).toEqual(
      both,
    );
    // The next job's employer line is not the end of this job's work.
    expect(roles[0]!.details).toBe(
      "• Managed a portfolio of accounts, improving operational efficiency.",
    );
    expect(
      heads(
        L(
          "Atlantic Business Services — Operations Manager | 2023 – Present",
          "Edison, NJ",
          "• Managed",
        ),
      ),
    ).toEqual([both[0]]);
  });

  it("reads title, place and employer each on a line of their own above the dates, and a remote job", () => {
    expect(
      heads(
        L(
          "Operations Manager",
          "Edison, NJ",
          "Fictional Freight Co.",
          "Mar 2019 - Present",
          "Ran daily operations for a 40-person floor.",
        ),
      ),
    ).toEqual([
      ["Operations Manager", "Fictional Freight Co.", "Edison, NJ", "Mar 2019", "Present"],
    ]);
    expect(
      heads(
        L(
          "Software Engineer | Full-time | Jan 2021 – Present",
          "Example Apps Inc | Remote",
          "• Built the app",
        ),
      ),
    ).toEqual([["Software Engineer", "Example Apps Inc", "Remote", "Jan 2021", "Present"]]);
  });
});
