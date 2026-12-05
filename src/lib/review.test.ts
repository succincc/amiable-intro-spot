// The onboarding review (review.ts): what the record says that the person
// never said is asked once, most consequential first; what they said is
// never asked again; sensitive items are theirs to skip and never offered
// pre-chosen; one question is one item however many rows and writings it
// has, and never merged across employers. Made-up rows only.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
import * as R from "./review";

let n = 0;
const note = (...qs: string[]) =>
  `Filled 9 fields, but ${qs.length} required item(s) are still empty — submitting would be rejected. Stopped before clicking: ${qs.join("; ")}`;
const job = (company: string, ...qs: string[]): Q.WaitingJob => ({
  id: `j${++n}`,
  company,
  last_error: note(...qs),
  status: "needs_help",
  help_reason: "incomplete",
});
const row = (
  question: string,
  answer: string,
  extra: Partial<R.ReviewAnswerRow> = {},
): R.ReviewAnswerRow => ({
  id: `a${++n}`,
  q_key: Q.engineQKey(question),
  question,
  answer,
  confirmed: answer !== "",
  options: [],
  field_type: "text",
  generated: false,
  ...extra,
});
const defaults = () => {
  const p: Record<string, unknown> = { full_name: "Test Person", email: "t@example.test" };
  for (const [f, s] of Object.entries(R.FACTS)) p[f] = s.default;
  return p;
};
const NOW = new Date("2026-11-29T12:00:00Z");

describe("the profile's defaults, as the database has them", () => {
  const schema = JSON.parse(readFileSync("supabase/baseline/schema.json", "utf8")) as {
    tables: Record<string, { columns: Array<{ name: string; default: string | null }> }>;
  };
  const cols = schema.tables["profile"]?.columns ?? [];
  it("each fact's default is the column's own", () => {
    for (const [f, s] of Object.entries(R.FACTS)) {
      const c = cols.find((x) => x.name === f);
      expect(c, f).toBeTruthy();
      const d = c?.default?.match(/^'(.*)'::text$/)?.[1] ?? null;
      expect(d, f).toBe(s.default);
    }
    for (const f of R.OWN_FACTS)
      expect(cols.find((x) => x.name === f)?.default ?? null, f).toBe(null);
  });
  it("every word a profile column says by default is a fact the review knows", () => {
    const worded = cols.filter((c) => /^'.*'::text$/.test(c.default ?? "")).map((c) => c.name);
    expect(worded.filter((f) => !(f in R.FACTS))).toEqual([]);
  });
});

describe("how far a fact on file can be trusted", () => {
  it("at its default and never confirmed is an assumption; another value, or confirmed at this value, is the person's", () => {
    const p = defaults();
    expect(R.factClass("work_authorized", p, [], NOW).cls).toBe("unverified");
    expect(R.factClass("work_authorized", { ...p, work_authorized: "No" }, [], NOW).cls).toBe(
      "verified",
    );
    const mark = { item: "fact:work_authorized", state: "confirmed", value: "Yes" };
    expect(R.factClass("work_authorized", p, [mark], NOW).cls).toBe("verified");
    // Confirmed at another value, now back at the default: asked again.
    expect(R.factClass("work_authorized", p, [{ ...mark, value: "No" }], NOW).cls).toBe(
      "unverified",
    );
    // Skipping is not confirming.
    expect(R.factClass("work_authorized", p, [{ ...mark, state: "skipped" }], NOW).cls).toBe(
      "unverified",
    );
    expect(R.factClass("work_authorized", { ...p, work_authorized: "" }, [], NOW).cls).toBe(
      "missing",
    );
    expect(R.factClass("citizenship", { ...p, citizenship: "Another country" }, [], NOW).cls).toBe(
      "verified",
    );
    expect(R.factClass("citizenship", p, [], NOW).cls).toBe("missing");
  });
  it("derives over 18 from a date of birth; never derives work rights from a citizenship (decision 4b)", () => {
    const p = defaults();
    expect(R.factClass("over_18", { ...p, date_of_birth: "01/02/1990" }, [], NOW)).toEqual({
      cls: "derived",
      conflict: false,
    });
    expect(R.factClass("over_18", { ...p, date_of_birth: "01/02/2015" }, [], NOW)).toEqual({
      cls: "unverified",
      conflict: true,
    });
    expect(
      R.factClass("work_authorized", { ...p, citizenship: "United States only" }, [], NOW).cls,
    ).toBe("unverified");
    expect(
      R.factClass("needs_sponsorship", { ...p, citizenship: "United States only" }, [], NOW).cls,
    ).toBe("unverified");
    expect(
      R.factClass("work_authorized", { ...p, citizenship: "Another country" }, [], NOW).cls,
    ).toBe("unverified");
  });
});

describe("who said an answer", () => {
  it("is what the row says, or as the migration backfills it where the row cannot say", () => {
    expect(R.provenanceOf(row("Q?", "Yes", { provenance: "person" }))).toBe("person");
    expect(R.provenanceOf(row("Q?", "Yes", { generated: true }))).toBe("assumed");
    expect(R.provenanceOf(row("Q?", "Yes"))).toBe("legacy");
    expect(R.provenanceOf(row("About you: do you have real experience with SQL?", "Yes"))).toBe(
      "person",
    );
    expect(R.provenanceOf(row("Q?", ""))).toBe(null);
  });
});

describe("the review", () => {
  const jobs = [
    job("Example Co", "Desired hours (per week)", "What is your cumulative GPA?"),
    job("Other Co", "Desired hours (per week)"),
    job("Third Co", "Desired hours (per week)"),
    job("Example Co", "What is your cumulative GPA?"),
    job("Example Co", "Which shift do you prefer?"),
    job("Example Co", "Are you a protected veteran?"),
    // Answered from the default "Yes", which nobody confirmed: the applier
    // holds it (factgate.mjs), so the posting waits on the fact.
    job("Example Co", "Are you legally authorized to work in the United States?"),
  ];
  const answers = [
    row("Desired hours (per week)", ""),
    row("Which shift do you prefer?", "", { options: ["Morning", "Night"], field_type: "select" }),
    // A rule's answer from the default "Yes": settled with the fact.
    row("Are you legally authorized to work in the United States?", "Yes", { times_used: 9 }),
    // Saved before anything said who said it: asked, once, both writings and both rows as one.
    row("Can you work weekends?", "Yes", { times_used: 4 }),
    row("Can you work weekends ?", "No", { times_used: 2 }),
    // Assumed by the rules.
    row("Do you have reliable transportation?", "Yes", { generated: true, times_used: 5 }),
    // The person's own: never asked again.
    row("Do you have a forklift certification?", "No", { provenance: "person", times_used: 30 }),
    // Said by nobody, and wordings of a statement (resume_complete): asked once, as the statement.
    row("Have you ever worked for Acme Parts?", "No"),
    row("Have you ever worked for Beta Foods?", "No"),
    // One employer's own, each apart.
    row("Do you have relatives working at Acme Parts?", "No"),
    row("Do you have relatives working at Beta Foods?", "No"),
    // Declined in the form's words, and never asked at all.
    row("What is your gender?", "I decline to self-identify"),
    row("Last four digits of your social security number", "1234"),
    // The model's, kept for reuse and never confirmed: counted, not asked.
    row("Why do you want this job?", "Because.", { confirmed: false, generated: true }),
  ];
  const r = R.buildReview({
    profile: defaults(),
    jobs,
    answers,
    marks: [],
    employers: ["Acme Parts", "Beta Foods"],
    now: NOW,
  });
  const keys = r.entries.map((e) => e.key);
  const by = (k: string) => r.entries.find((e) => e.key === k);

  it("asks the default facts nobody confirmed first, those that claim something before those that decline", () => {
    const facts = r.entries.filter((e) => e.source === "fact").map((e) => e.profileField);
    expect(facts).toEqual(Object.keys(R.FACTS));
    expect(keys.slice(0, facts.length)).toEqual(facts.map((f) => `fact:${f}`));
    expect(r.unverifiedFacts.asserting).toEqual([
      "work_authorized",
      "needs_sponsorship",
      "over_18",
      "can_background_check",
      "veteran_status",
      "willing_to_relocate",
      "earliest_start",
      "country",
    ]);
    expect(r.unverifiedFacts.declining).toEqual(["disability_status", "gender", "race_ethnicity"]);
    expect(by("fact:work_authorized")).toMatchObject({
      onFile: "Yes",
      uses: 1,
      skippable: false,
      provenance: "unverified",
      // The one posting that waits on it, and goes once it is confirmed.
      blocks: 1,
      frees: 1,
    });
    expect(by("fact:needs_sponsorship")).toMatchObject({ blocks: 0, frees: 0 });
    expect(by("fact:veteran_status")).toMatchObject({
      sensitive: true,
      skippable: true,
      kind: "choice",
    });
    expect(r.answersOnUnverifiedFacts).toBe(1);
  });

  it("then the parked postings' questions, the one that frees the most first, never one the record answers", () => {
    const qs = r.entries.filter((e) => e.source === "question");
    expect(qs.map((e) => e.key)).toEqual([
      "q:desired hours per week",
      "q:what is your cumulative gpa",
      "q:are you a protected veteran",
      "q:which shift do you prefer",
    ]);
    expect(qs[0]).toMatchObject({ blocks: 3, frees: 2 });
    expect(qs[1]).toMatchObject({ blocks: 2, frees: 1 });
    expect(by("q:are you a protected veteran")).toMatchObject({
      sensitive: true,
      skippable: true,
      onFile: null,
    });
    expect(keys.some((k) => k.includes("authorized to work in the us"))).toBe(false);
    expect(r.waitingPostings).toBe(
      Q.buildQuestionnaire({ jobs, answers, profile: defaults() }).waitingPostings,
    );
    // The four questions, and the held fact.
    expect(r.requiredToUnblock).toBe(5);
  });

  it("then the statements, once each, after the facts and before the questions", () => {
    const st = r.entries.filter((e) => e.source === "statement");
    // Owner's decision of 5 Dec 2026: whether the resume lists every employer is assumed until the person says
    // otherwise in Profile, so it is not asked here; where they said they are not sure, it is.
    expect(st.map((e) => e.statement)).toEqual(
      Object.keys(Q.STATEMENT_LABELS).filter((k) => k !== "resume_complete"),
    );
    const unsure = R.buildReview({
      profile: { ...defaults(), standing_answers: { unlisted_employers: { value: "unsure", at: "2026-12-03T00:00:00Z" } } },
      jobs,
      answers,
      marks: [],
      employers: ["Acme Parts", "Beta Foods"],
      now: NOW,
    });
    expect(unsure.entries.filter((e) => e.source === "statement").map((e) => e.statement)).toEqual(
      Object.keys(Q.STATEMENT_LABELS),
    );
    expect(st.every((e) => e.kind === "yesno" && !e.skippable && e.onFile === null)).toBe(true);
    const first = keys.indexOf(st[0]?.key ?? "");
    expect(first).toBe(r.entries.filter((e) => e.source === "fact").length);
    expect(keys.indexOf(st[st.length - 1]?.key ?? "")).toBeLessThan(
      keys.findIndex((k) => k.startsWith("q:")),
    );
  });

  it("then unverified answers on file, one item per question, most used first; the person's never", () => {
    const as = r.entries.filter((e) => e.source === "answer");
    expect(as.map((e) => e.question)).toEqual([
      "Can you work weekends?",
      "Do you have reliable transportation?",
      "Do you have relatives working at Acme Parts?",
      "Do you have relatives working at Beta Foods?",
    ]);
    expect(as[0]).toMatchObject({
      uses: 6,
      conflicting: true,
      wordings: 2,
      kind: "yesno",
      onFile: "Yes",
    });
    expect(as[0]?.rowIds.length).toBe(2);
    expect(as[2]?.employer).toBe("Acme Parts");
    expect(as[3]?.employer).toBe("Beta Foods");
    expect(as.some((e) => /forklift|gender|social security|why do you want/i.test(e.key))).toBe(
      false,
    );
  });

  it("counts what is on file by who said it", () => {
    expect(r.counts.answers).toEqual({
      verified: 1,
      derived: 0,
      unverified: 6,
      employerSpecific: 4,
      modelKept: 1,
    });
    expect(r.counts.facts).toMatchObject({ unverified: 11, missing: R.OWN_FACTS.length });
  });

  it("never asks again what the person has said, nor what they skipped", () => {
    const p: Record<string, unknown> = {
      ...defaults(),
      work_authorized: "Yes",
      citizenship: "United States only",
      date_of_birth: "01/02/1990",
    };
    const marks: R.Mark[] = [
      ...Object.keys(R.FACTS)
        .filter((f) => f !== "over_18")
        .map((f) => ({ item: `fact:${f}`, state: "confirmed", value: String(p[f]) })),
      { item: "q:are you a protected veteran", state: "skipped", value: null },
    ];
    const mine = answers.map((a) =>
      a.confirmed && !/acme|beta/i.test(String(a.question)) ? { ...a, provenance: "person" } : a,
    );
    for (const id of Object.keys(Q.STATEMENT_LABELS))
      marks.push({ item: `statement:${id}`, state: "confirmed", value: "No" });
    const again = R.buildReview({
      profile: p,
      jobs,
      answers: mine,
      marks,
      employers: ["Acme Parts", "Beta Foods"],
      now: NOW,
    });
    expect(again.entries.filter((e) => e.source === "fact")).toEqual([]);
    expect(again.entries.filter((e) => e.source === "statement")).toEqual([]);
    // Work rights are the person's word, confirmed, never derived from the citizenship (decision 4b).
    expect(again.facts).toMatchObject({
      work_authorized: "verified",
      needs_sponsorship: "verified",
      over_18: "derived",
      country: "verified",
    });
    expect(again.entries.some((e) => e.key === "q:are you a protected veteran")).toBe(false);
    expect(again.entries.filter((e) => e.source === "answer").map((e) => e.employer)).toEqual([
      "Acme Parts",
      "Beta Foods",
    ]);
    expect(again.unverifiedFacts).toEqual({ asserting: [], declining: [] });
  });

  it("a saved answer that says otherwise than a confirmed fact is asked; one that agrees is derived", () => {
    const p = { ...defaults(), work_authorized: "No" };
    const two = R.buildReview({
      profile: p,
      jobs: [],
      answers: [
        row("Are you legally authorized to work in the United States?", "Yes"),
        row("Will you now or in the future require sponsorship?", "No"),
      ],
      marks: [{ item: "fact:needs_sponsorship", state: "confirmed", value: "No" }],
      now: NOW,
    });
    expect(two.entries.filter((e) => e.source === "answer").map((e) => e.question)).toEqual([
      "Are you legally authorized to work in the United States?",
    ]);
    expect(two.counts.answers.derived).toBe(1);
  });
});

describe("what an item is saved with", () => {
  it("keeps what is on file exactly as it is, else an answer of the item's kind", () => {
    const veteran = R.FACTS["veteran_status"];
    const item = {
      kind: veteran?.kind ?? "choice",
      options: veteran?.options ?? [],
      onFile: "I am not a protected veteran",
    };
    expect(R.reviewValue(item, "I am not a protected veteran")).toEqual({
      ok: true,
      value: "I am not a protected veteran",
      same: true,
    });
    expect(R.reviewValue(item, "I do not wish to answer")).toEqual({
      ok: true,
      value: "I do not wish to answer",
      same: false,
    });
    expect(R.reviewValue(item, "Something else").ok).toBe(false);
    expect(R.reviewValue({ kind: "yesno", options: ["Yes", "No"], onFile: "Yes" }, "no")).toEqual({
      ok: true,
      value: "No",
      same: false,
    });
    expect(R.reviewValue({ kind: "text", options: [], onFile: null }, "").ok).toBe(false);
  });
});
