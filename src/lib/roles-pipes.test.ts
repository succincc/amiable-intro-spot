import { describe, expect, it } from "vitest";

import { rolesFrom, unpipe } from "@/lib/roles";

// 6 Dec 2026: a beta tester's résumé, as the PDF reader gave it (every run of text between bars), read no job at all.
const RESUME = `JANE SAMPLE
Founder & Business Operations Strategist
Analytics | Performance Optimization | Digital Marketing
555-010-0000 | jane@example.test
SUMMARY
Founder-turned-operator | with | 4 + | years | building
systems, leading teams, and driving measurable growth.
PROFESSIONAL EXPERIENCE
Founder & Director of Operations | 08/2021 | - | Present
Example Digital Marketing | Remote
Built and scaled a digital marketing agency from the ground
up, serving creators and brands.
Marketing Coordinator | 06/2019 | - | 07/2021
Sample Retail Co | Springfield, NJ
Ran email campaigns and weekly analytics reports.
EDUCATION
B.S. Business | Sample University | 2019`;

describe("rolesFrom on a résumé read with bars", () => {
  it("joins dates split by bars", () => {
    expect(unpipe("Founder | 08/2021 | - | Present")).toBe("Founder | 08/2021 - Present");
  });
  it("reads both jobs, with their employers and dates", () => {
    const got = rolesFrom(RESUME).map((r) => [r.title, r.company, r.start_date, r.end_date]);
    expect(got).toEqual([
      ["Founder & Director of Operations", "Example Digital Marketing", "08/2021", "Present"],
      ["Marketing Coordinator", "Sample Retail Co", "06/2019", "07/2021"],
    ]);
  });
});
