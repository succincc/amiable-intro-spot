// asr/disc: the panel's copy of the title synonyms (titlesyn.ts) answers as the engine's (titlesyn.mjs) does.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import * as panel from "./titlesyn";

// @ts-expect-error -- the engine's own JavaScript, read as it is
const engine = await import("../../titlesyn.mjs");
const fx = JSON.parse(
  fs.readFileSync(new URL("../../loadtest/discover/titles-fixture.json", import.meta.url), "utf8"),
);

describe("titlesyn: panel and engine", () => {
  it("hold the same tables", () => {
    expect(panel.PHRASES).toEqual(engine.PHRASES);
    expect(panel.ACRONYMS).toEqual(engine.ACRONYMS);
    expect(panel.WORDS).toEqual(engine.WORDS);
  });
  it("spell every recorded title the same way and give the same answers for every person", () => {
    for (const t of fx.postings) expect(panel.canonical(t)).toBe(engine.canonical(t));
    for (const p of Object.values(fx.people) as { titles: string[]; excludes: string[] }[]) {
      for (const t of fx.postings) {
        expect(panel.synonymWanted(t, p.titles, p.excludes)).toBe(
          engine.synonymWanted(t, p.titles, p.excludes),
        );
        expect(panel.synonymWanted(t, p.titles, p.excludes, { every: true })).toBe(
          engine.synonymWanted(t, p.titles, p.excludes, { every: true }),
        );
        expect(panel.excludedSpelling(t, p.excludes)).toBe(engine.excludedSpelling(t, p.excludes));
        expect(panel.excludedSpelling(t, p.excludes, { whole: true })).toBe(
          engine.excludedSpelling(t, p.excludes, { whole: true }),
        );
        expect(panel.synonymWanted(t, p.titles, p.excludes, { whole: true })).toBe(
          engine.synonymWanted(t, p.titles, p.excludes, { whole: true }),
        );
      }
    }
  });
  it("adds the person's own titles under another spelling, and nothing for an unrelated title", () => {
    expect(panel.synonymWanted("Cust Svc Rep II", ["Customer Service Representative"], [])).toBe(
      true,
    );
    expect(panel.synonymWanted("Warehouse Associate", ["Front Desk Associate"], [])).toBe(false);
    expect(panel.excludedSpelling("Sr. Analyst", ["Senior"])).toBe(true);
    // The sweep's exclusions are whole words: "Intern" does not set aside "Internal Auditor".
    expect(panel.excludedSpelling("Internal Auditor", ["Intern"], { whole: true })).toBe(false);
    expect(panel.excludedSpelling("Sr Internal Auditor", ["Senior"], { whole: true })).toBe(true);
  });
});
