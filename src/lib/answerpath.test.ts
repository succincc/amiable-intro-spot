// The panel's copy of the answer path, held to the engine's (answerpath.mjs)
// on one list of examples (loadtest/answer-path.json), and the review's one
// item for every wording and employer one answer settles.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as A from "./answerpath";
import * as Q from "./questionnaire";
import * as R from "./review";

// @ts-expect-error -- the engine's own JavaScript, read as it is
const engine = await import("../../answerpath.mjs");

type Ex = {
  prior: Array<{ q: string; company: string; prior: { group: boolean; variant: string } | null }>;
  relatives: Array<{ q: string; company: string; relatives: boolean }>;
  citizenship: Array<{ q: string; countries: string[] | null }>;
  licences: Array<{ q: string; terms: string[] | null }>;
  deduce: Array<{
    q: string;
    company: string;
    resume: string;
    citizenship?: string;
    statements: Record<string, string>;
    standing?: Record<string, string>;
    at: string | null;
    answer: string | null;
  }>;
};
const ex: Ex = JSON.parse(
  readFileSync(new URL("../../loadtest/answer-path.json", import.meta.url), "utf8"),
);
const data = JSON.parse(
  readFileSync(new URL("../../data/answer-path.json", import.meta.url), "utf8"),
) as { families: string[][]; countries: Record<string, string> };

describe("the answer path, the panel's copy against the engine's", () => {
  it("reads prior employment as the engine does", () => {
    for (const e of ex.prior) {
      const r = A.priorEmployment(e.q, e.company);
      expect([e.q, r ? { group: r.group, variant: r.variant } : null]).toEqual([e.q, e.prior]);
      const g = engine.priorEmployment(e.q, e.company);
      expect([e.q, g ? { group: g.group, variant: g.variant } : null]).toEqual([e.q, e.prior]);
    }
  });
  it("reads a relative at this employer and the countries a citizenship question lists as the engine does", () => {
    for (const e of ex.relatives) expect([e.q, A.asksRelatives(e.q, e.company)]).toEqual([e.q, e.relatives]);
    for (const e of ex.citizenship) expect([e.q, A.citizenshipAsked(e.q)]).toEqual([e.q, e.countries]);
    for (const e of ex.licences) {
      expect([e.q, A.licenceAsked(e.q)?.terms ?? null]).toEqual([e.q, e.terms]);
      expect([e.q, engine.licenceAsked(e.q)?.terms ?? null]).toEqual([e.q, e.terms]);
    }
  });
  it("knows the same employers by the same names, and the same countries", () => {
    expect(A.EMPLOYER_FAMILIES).toEqual(data.families);
    expect(engine.EMPLOYER_FAMILIES).toEqual(data.families);
    expect(A.COUNTRY).toEqual(data.countries);
  });
  it("settles a wording by the person's statement exactly where the engine answers it No", () => {
    for (const e of ex.deduce) {
      // An example's own standing answers; without, the owner's defaults of 5 Dec 2026 on both sides.
      const standing_answers = Object.fromEntries(
        Object.entries(e.standing ?? {}).map(([k, v]) => [k, { value: v, at: "2026-12-03T00:00:00Z" }]),
      );
      const p = { citizenship: e.citizenship ?? "", resume_text: e.resume, standing_answers };
      const st = A.moreStatementFor(e.q, e.company, p);
      if (!st) continue;
      // The record as deduce reads it: the history (the person's or the default) stands for resume_complete.
      const h = Q.withHistory(p, e.statements, e.at ? { resume_complete: e.at } : {});
      const settles =
        st === "relatives"
          ? Q.relativesSettled(p, e.statements)
          : A.moreSettles(st, e.q, e.company, h.statements[st], h.profile?.["resume_text"], h.statementTimes[st]);
      const got = engine.deduce(
        e.q,
        { posting_company: e.company, resume_text: e.resume, citizenship: e.citizenship ?? "", statements: e.statements, standing_answers },
        [],
        { resume_complete: e.at },
      );
      // A No from a statement is the review's "settled"; what the engine reads
      // off the work history (a Yes, or a job there that ended) is its alone.
      if (/work history/.test(got?.why ?? "")) continue;
      expect([e.q, e.statements, settles]).toEqual([e.q, e.statements, got?.answer === "No"]);
    }
  });
});

describe("the review asks one item for every wording and employer one answer settles", () => {
  const job = (id: string, company: string, ...items: string[]) => ({
    id,
    company,
    last_error: `Filled 9 fields. Stopped before clicking: ${items.join("; ")}`,
    status: "needs_help",
    help_reason: "incomplete",
    applied_at: null,
    confirm_state: null,
  });
  const jobs = [
    job("1", "Acme Parts", "Have you ever been employed by Acme Parts or any of its companies?"),
    job("2", "Beta Foods", "Were you previously employed with us as a Former Employee, Contingent Worker, Temporary Worker, and/ or Consultant?"),
    job("3", "Gamma Freight", "Have you ever worked for Gamma Freight?", "Do you have relatives working at Gamma Freight?"),
    job("4", "Delta Corp", "Do you have a family member who currently works for Delta Corp?", "Are you a citizen of Cuba, Iran, North Korea or Syria?"),
  ];
  const profile0 = { resume_text: "EXPERIENCE\nCashier | Echo Retail | 2021 - Present\n", citizenship: "United States" };
  // A person not sure their resume lists every employer: the owner's default of 5 Dec 2026 ("none") does not stand.
  const profile = { ...profile0, standing_answers: { unlisted_employers: { value: "unsure", at: "2026-12-03T00:00:00Z" } } };
  const relativesKeys = [
    "do you have relatives working at this employer @gamma freight",
    "do you have a family member who currently works for this employer @delta",
  ];
  it("one statement each, however many employers and wordings", () => {
    const q = Q.buildQuestionnaire({ jobs, answers: [], profile });
    const keys = q.groups.map((g) => [g.key, g.blocks]);
    expect(keys).toContainEqual(["statement:resume_complete", 3]);
    expect(keys).toContainEqual(["statement:other_citizenship", 1]);
    // A relative here is each employer's own question ("unsure" by the owner's default), never the statement.
    expect(keys.filter(([k]) => k === "statement:relatives")).toEqual([]);
    expect(q.groups.map((g) => g.key).filter((k) => relativesKeys.includes(k)).sort()).toEqual([...relativesKeys].sort());
    expect(q.groups.length).toBe(4);
    expect(q.groups.find((g) => g.key === "statement:resume_complete")?.question).toBe(
      Q.STATEMENT_LABELS["resume_complete"],
    );
  });
  it("with nothing said, the owner's defaults: no prior-employment question waits, and the relatives questions are each employer's", () => {
    const q = Q.buildQuestionnaire({ jobs, answers: [], profile: profile0 });
    expect(q.groups.map((g) => g.key).sort()).toEqual([...relativesKeys, "statement:other_citizenship"].sort());
    for (const j of jobs.slice(0, 2)) expect(engine.planPosting(j, { profile: profile0 }).answerable).toBe(true);
    expect(engine.planPosting(jobs[2], { profile: profile0 }).asks).toEqual([
      "q:do you have relatives working at this employer @gamma freight",
    ]);
  });
  it("and every posting goes once the statements are answered the way that settles, the larger company only after the widened wording", () => {
    const before = Q.buildQuestionnaire({
      jobs,
      answers: [],
      profile,
      statements: { resume_complete: "Yes", relatives: "No", other_citizenship: "No" },
      statementTimes: { resume_complete: "2026-11-29T00:00:00Z" },
    });
    // Only "employed by Acme Parts or any of its companies" still waits: the old wording did not ask of the larger company.
    expect(before.groups.map((g) => g.key)).toEqual([
      "have you ever been employed by this employer or any of its companies @acme parts",
    ]);
    const after = Q.buildQuestionnaire({
      jobs,
      answers: [],
      profile,
      statements: { resume_complete: "Yes", relatives: "No", other_citizenship: "No" },
      statementTimes: { resume_complete: A.GROUP_WORDING_AT },
    });
    expect(after.groups).toEqual([]);
  });
  it("the review offers the answer path's statements only while a posting waits on one", () => {
    const r = R.buildReview({ profile, jobs, answers: [], marks: [], employers: [] });
    const st = r.entries.filter((e) => e.source === "statement").map((e) => [e.key, e.blocks]);
    // The relatives statement is never offered: "unsure" by the owner's default, each employer's question instead.
    expect(st.some(([k]) => k === "statement:relatives")).toBe(false);
    expect(st).toContainEqual(["statement:other_citizenship", 1]);
    const none = R.buildReview({ profile, jobs: jobs.slice(0, 2), answers: [], marks: [], employers: [] });
    expect(none.entries.some((e) => e.key === "statement:other_citizenship")).toBe(false);
    const said = R.buildReview({
      profile,
      jobs,
      answers: [],
      marks: [{ item: "statement:relatives", state: "confirmed", value: "No", at: A.GROUP_WORDING_AT }],
      employers: [],
    });
    expect(said.entries.some((e) => e.key === "statement:relatives")).toBe(false);
  });
});

describe("a stop the note kept only the start of, and Workday's box id", () => {
  const cutJob = (id: string, company: string, item: string) => ({
    id,
    company,
    last_error: `Filled 9 fields. refused to move past this screen over: ${item}`,
    status: "needs_help",
    help_reason: "incomplete",
    applied_at: null,
    confirm_state: null,
  });
  // 60 characters: the note's own cut.
  const stem = "Are you a former employee (including as a co-op/intern but n";
  const jobs = [cutJob("a", "Delta Corp", stem), cutJob("b", "Echo Co", "candidateispreviousworker")];
  const profile0 = { resume_text: "EXPERIENCE\nCashier | Gamma Retail | 2021 - Present\n" };
  // Not sure of the complete history (the owner's default otherwise settles both, below).
  const profile = { ...profile0, standing_answers: { unlisted_employers: { value: "unsure", at: "2026-12-03T00:00:00Z" } } };
  it("with nothing said, the owner's default settles both, in the panel and the engine alike", () => {
    expect(Q.buildQuestionnaire({ jobs, answers: [], profile: profile0 }).groups).toEqual([]);
    for (const j of jobs) expect(engine.planPosting(j, { profile: profile0 }).answerable).toBe(true);
  });
  it("is asked as the statement, once, and settled by it as the engine offers it again", () => {
    expect(stem.length).toBe(60);
    const q = Q.buildQuestionnaire({ jobs, answers: [], profile });
    expect(q.groups.map((g) => [g.key, g.blocks])).toEqual([["statement:resume_complete", 2]]);
    const said = Q.buildQuestionnaire({
      jobs,
      answers: [],
      profile,
      statements: { resume_complete: "Yes" },
      statementTimes: { resume_complete: A.GROUP_WORDING_AT },
    });
    expect(said.groups).toEqual([]);
    for (const j of jobs)
      expect(
        engine.planPosting(j, {
          profile: { ...profile, statements: { resume_complete: "Yes" } },
          at: { resume_complete: A.GROUP_WORDING_AT },
        }).answerable,
      ).toBe(true);
  });
});

// apx/ans (QA-D2): the panel's review settles "Have you ever worked for X?" from resume_complete only where the resume
// may name no form of X (as the engine, answerpath.mjs / factgate.mjs; the same cases in unit.mjs).
import { moreSettles as apxMoreSettles } from "./answerpath.ts";
describe("apx/ans QA-D2: a resume that may name the employer another way never settles a prior-employment No", () => {
  const at = "2026-12-01T00:00:00Z";
  it.each([
    ["International Business Machines", "Software Engineer, IBM, 2018-2021"],
    ["Meta Platforms", "Engineer at Facebook, 2015-2019"],
    ["PricewaterhouseCoopers", "Associate, PwC, 2016-2018"],
    ["Walmart Inc.", "Sales Associate, Wal-Mart Stores, 2008-2010"],
    ["Hewlett-Packard", "Technician, HP Inc., 2015-2018"],
    ["Bank of America", "Teller, BofA, 2010-2012"],
    ["Procter & Gamble", "Brand intern, P&G, 2014"],
  ])("%s / %s", (company, resume) => {
    expect(apxMoreSettles("resume_complete", `Have you ever worked for ${company}?`, company, "Yes", resume, at)).toBe(false);
  });
  it("a resume that plainly names no form of it still settles", () => {
    expect(apxMoreSettles("resume_complete", "Have you ever worked for Acme Parts?", "Acme Parts", "Yes", "Cashier, Example Mart, 2018-2020", at)).toBe(true);
  });
});

