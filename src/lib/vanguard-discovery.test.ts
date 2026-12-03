import { describe, it, expect } from "vitest";

const importEngine = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);

describe("Vanguard Discovery Expansion: MIT catalogs & new ATS adapters", () => {
  it("expands data/seedboards.json to >2x baseline with zero duplicate boardIds and valid ATS URLs", async () => {
    const sb = await importEngine("../../seedboards.mjs");
    const list = sb.loadSeed();
    // Before Vanguard: 8,690 boards (only 27 Workday). Target: >= 2x baseline.
    expect(list.length).toBeGreaterThanOrEqual(8690 * 2);
    const ids = new Set<string>();
    let workdayCount = 0;
    for (const b of list) {
      const id = sb.boardId(b);
      expect(ids.has(id)).toBe(false);
      ids.add(id);
      if (b.ats === "workday") workdayCount++;
    }
    expect(workdayCount).toBeGreaterThan(5000);
    expect(sb.boardUrl(list.find((b: any) => b.ats === "workday"))).toMatch(/^https:\/\/.+\.myworkdayjobs\.com\/.+/);
  });

  it("parses Rippling, Breezy HR, and Personio public ATS feeds cleanly", async () => {
    process.env["BOARDS_IMPORT_ONLY"] = "1";
    const boards = await importEngine("../../boards.mjs");

    expect(boards.boardOf("acme.breezy.hr")).toEqual({ ats: "breezy", sub: "acme", host: "acme.breezy.hr" });
    expect(boards.boardOf("acme.jobs.personio.de")).toEqual({ ats: "personio", sub: "acme", host: "acme.jobs.personio.de" });
    expect(boards.pathBoardOf("https://ats.rippling.com/acme-inc/jobs")).toEqual({
      ats: "rippling",
      sub: "acme-inc",
      host: "ats.rippling.com/acme-inc",
    });

    const breezy = boards.readBreezy(
      [{ id: "b1", name: "Operations Lead", location: { name: "Austin, TX", is_remote: false }, published_date: "2026-12-01T00:00:00Z" }],
      "acme.breezy.hr",
    );
    expect(breezy[0]).toMatchObject({ id: "b1", title: "Operations Lead", location: "Austin, TX", url: "https://acme.breezy.hr/p/b1" });

    const personio = boards.readPersonio(
      `<workzag-jobs><position><id>901</id><name>Support Specialist (Remote)</name><office>Remote US</office><createdAt>2026-12-02T10:00:00Z</createdAt></position></workzag-jobs>`,
      "acme.jobs.personio.com",
    );
    expect(personio[0]).toMatchObject({ id: "901", title: "Support Specialist (Remote)", remote: true, url: "https://acme.jobs.personio.com/job/901" });

    const rippling = boards.readRippling(
      { items: [{ id: "r1", name: "Data Analyst", workLocation: { label: "Remote", type: "REMOTE" }, createdAt: "2026-12-02T00:00:00Z" }] },
      "acme-inc",
    );
    expect(rippling[0]).toMatchObject({ id: "r1", title: "Data Analyst", remote: true, url: "https://ats.rippling.com/acme-inc/jobs/r1" });
  });
});