// The panel's side of the candidate knowledge held to the engine's
// (knowledge.mjs): which one question a wording comes down to, and what each
// wording is answered with once the person has given that one answer
// (loadtest/knowledge-keys.json), and the same over every question of the
// option corpus.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerFromGiven, askableOf, rangeOf } from "./knowledge";
// @ts-expect-error -- the engine's plain-JS copy
const engine = await import("../../knowledge.mjs");
// @ts-expect-error -- the engine's plain-JS copy
const options = await import("../../options.mjs");

type Case = {
  question: string;
  company: string;
  askable: { meaning: string; label: string; question: string; kind: string } | null;
  given: string;
  answer: string | null;
};
const keys = JSON.parse(
  readFileSync(new URL("../../loadtest/knowledge-keys.json", import.meta.url), "utf8"),
) as { cases: Case[] };
const corpus = JSON.parse(
  readFileSync(new URL("../../loadtest/option-corpus.json", import.meta.url), "utf8"),
) as { cases: Array<{ question: string; posting?: { company?: string } }> };

describe("asked once: the panel reads a wording as the engine does", () => {
  it("comes down to the same one question, and answers each wording the same from it", () => {
    expect(keys.cases.length).toBeGreaterThanOrEqual(30);
    for (const c of keys.cases) {
      expect([c.question, askableOf(c.question, c.company)]).toEqual([c.question, c.askable]);
      expect([c.question, answerFromGiven(c.question, c.given, c.company)]).toEqual([
        c.question,
        c.answer,
      ]);
      expect([c.question, engine.askableOf(c.question, c.company)]).toEqual([
        c.question,
        c.askable,
      ]);
      expect([c.question, engine.answerFromGiven(c.question, c.given, c.company)]).toEqual([
        c.question,
        c.answer,
      ]);
    }
  });

  it("agrees with the engine over every question of the option corpus, for several answers", () => {
    let askable = 0;
    for (const c of corpus.cases) {
      const company = c.posting?.company ?? "";
      const mine = askableOf(c.question, company);
      expect([c.question, mine]).toEqual([c.question, engine.askableOf(c.question, company)]);
      if (!mine) continue;
      askable++;
      for (const given of ["0", "2", "4", "7", "3-5", "10+", "less than 1", "Yes", "No"])
        expect([c.question, given, answerFromGiven(c.question, given, company)]).toEqual([
          c.question,
          given,
          engine.answerFromGiven(c.question, given, company),
        ]);
    }
    expect(askable).toBeGreaterThan(20);
  });

  it("never merges a question about the employer, a judgment, another country or two conditions", () => {
    for (const q of [
      "Have you ever worked for this company?",
      "Do you have at least 3 years of relevant experience?",
      "How many years of experience do you have with our products?",
      "Do you have at least 3 years of experience with SQL in Canada?",
      "Do you have a valid driver's license and reliable transportation?",
      "What is your date of birth?",
    ])
      expect([q, askableOf(q)]).toEqual([q, null]);
    // Two skills are two meanings, never one.
    expect(askableOf("Do you have 3 years of SQL experience?")?.meaning).not.toBe(
      askableOf("Do you have 3 years of Python experience?")?.meaning,
    );
  });

  it("reads a range as the engine's option reader does", () => {
    for (const t of [
      "3-5",
      "10+",
      "less than 1",
      "None",
      "more than 10",
      "up to 2",
      "6 years",
      "between 2 and 4",
    ])
      expect([t, rangeOf(t)]).toEqual([t, options.rangeOf(t)]);
  });
});
