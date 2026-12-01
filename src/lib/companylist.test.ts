import { describe, expect, it } from "vitest";

import {
  PAGE_SIZE,
  afterFilter,
  classOf,
  cursorOf,
  filterOf,
  isMissing,
  pageOf,
  searchOf,
  shapeSummary,
  showingLine,
  statusOf,
} from "./companylist";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("the Companies panel without the 1,000-row cut (companylist.ts)", () => {
  it("pages 50 at a time by name and id, and says where the next page starts", () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: id(i), name: `Employer ${String(i).padStart(3, "0")}` }));
    const p = pageOf(rows);
    expect(p.rows).toHaveLength(PAGE_SIZE);
    expect(p.next).toEqual({ name: "Employer 049", id: id(49) });
    expect(pageOf(rows.slice(0, 50)).next).toBeNull();
    expect(pageOf(null)).toEqual({ rows: [], next: null });
  });

  it("keyset filter: names with commas, quotes, brackets and backslashes stay one value", () => {
    expect(afterFilter({ name: 'Acme, "Inc" (NJ)\\', id: id(7) })).toBe(`name.gt."Acme, \\"Inc\\" (NJ)\\\\",and(name.eq."Acme, \\"Inc\\" (NJ)\\\\",id.gt.${id(7)})`);
  });

  it("accepts only a well-formed cursor, a bounded search with literal wildcards, and known filters", () => {
    expect(cursorOf({ name: "A", id: id(1) })).toEqual({ name: "A", id: id(1) });
    expect(cursorOf({ name: "A", id: "1; drop" })).toBeNull();
    expect(cursorOf(null)).toBeNull();
    expect(searchOf("  50%_off\\ ")).toBe("50\\%\\_off\\\\");
    expect(searchOf("x".repeat(200))).toHaveLength(80);
    expect(filterOf("hiring")).toBe("hiring");
    expect(filterOf("drop table")).toBe("all");
    expect(statusOf("pending")).toBe("pending");
    expect(statusOf("ok")).toBe("failed");
    expect(classOf("dns_failure")).toBe("dns_failure");
    expect(classOf("dns failure); --")).toBeNull();
  });

  it("says the true range and total: 'Showing 1–50 of 3,763'", () => {
    expect(showingLine(1, 50, 3763)).toBe("Showing 1–50 of 3,763");
    expect(showingLine(51, 50, 3763)).toBe("Showing 51–100 of 3,763");
    expect(showingLine(3751, 13, 3763)).toBe("Showing 3,751–3,763 of 3,763");
    expect(showingLine(1, 0, 0)).toBe("None");
    expect(showingLine(1, 10, null)).toBe("Showing 1–10");
  });

  it("shows a member their own counts only; the shared catalogue to the owner alone", () => {
    const body = { mine: { source: "production measurement", as_of: "t", employer_records: 1861, monitored: 1500, hiring: 900, with_errors: 3, eligible_vacancies: 4300, applications_submitted: 245 }, catalogue: { cold: { all: { employers: 3305552 } } } };
    const owner = shapeSummary(body, "t", true);
    const member = shapeSummary(body, "t", false);
    expect(owner.catalogue).toEqual(body.catalogue);
    expect(member.catalogue).toBeNull();
    expect(member.mine?.employer_records).toBe(1861);
    expect(shapeSummary(null, null, true).ready).toBe(false);
  });

  it("tells a missing table, column or function (fall back) from any other error (fail)", () => {
    expect(isMissing({ code: "42703", message: "column company_candidates.discovery does not exist" })).toBe(true);
    expect(isMissing({ code: "PGRST205", message: "Could not find the table" })).toBe(true);
    expect(isMissing({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(false);
    expect(isMissing(null)).toBe(false);
  });
});
