// The questionnaire: the panel's reading of a question held to the engine's
// and the database's (loadtest/question-keys.json), and what one person is
// asked from their parked postings: once each, never two questions merged
// that could be answered differently, with the right kind of answer.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
// @ts-expect-error -- the engine's plain-JS copy
const engine = await import("../../normalize.mjs");
// @ts-expect-error -- the engine's plain-JS copy
const screening = await import("../../screening.mjs");
// @ts-expect-error -- the engine's plain-JS copy
const engineFacts = await import("../../factgate.mjs");

type Corpus = {
  keys: Array<{ q: string; company: string; key: string }>;
  stops: Array<{ note: string; items: Q.Stop[] }>;
  person: Array<{ item: string; forPerson: boolean }>;
  fields: Array<{ key: string; field: string | null }>;
  matches: Array<{ stop: string; cut: boolean; key: string; same: boolean }>;
  screening: Array<{ key: string; compound: boolean; otherCountry: boolean }>;
  facts: Array<{ field: string; item: string }>;
  statements: Array<{ q: string; company: string; statement: string | null }>;
  topics: Array<{ key: string; person: boolean }>;
};
const corpus = JSON.parse(
  readFileSync(new URL("../../loadtest/question-keys.json", import.meta.url), "utf8"),
) as Corpus;

describe("one reading of a question, in the engine, the panel and the database", () => {
  it.each(corpus.keys.map((e) => [e.q, e.company, e.key] as const))(
    "%j (employer %j) reads as %j",
    (q, company, key) => {
      expect(Q.questionKey(q, company)).toBe(key);
      expect(engine.questionKey(q, company)).toBe(key);
    },
  );
  it.each(corpus.stops.map((e) => [e.note.slice(0, 50), e] as const))(
    "the note %j names its questions",
    (_n, e) => {
      expect(Q.stopItems(e.note)).toEqual(e.items);
    },
  );
  it("tells the person's questions from the program's own items", () => {
    for (const e of corpus.person)
      expect([e.item, Q.forPerson(e.item)]).toEqual([e.item, e.forPerson]);
  });
  it("names the profile field a question comes from, and only where the applier answers it from that field", () => {
    for (const e of corpus.fields)
      expect([e.key, Q.profileFieldFor(e.key)]).toEqual([e.key, e.field]);
  });
  it("reads a held fact's own question, as the applier writes it on a parked posting, as that fact", () => {
    for (const e of corpus.facts) {
      expect([e.item, Q.profileFieldFor(Q.questionKey(e.item))]).toEqual([e.item, e.field]);
      expect(Q.forPerson(e.item)).toBe(true);
      expect(engineFacts.FACT_ITEM[e.field as keyof typeof engineFacts.FACT_ITEM]).toBe(e.item);
    }
    expect(corpus.facts.map((e) => e.field)).toEqual(Object.keys(engineFacts.FACT_ITEM));
  });
  it("tells the statement a question is a wording of, as the engine does", () => {
    for (const e of corpus.statements) {
      expect([e.q, Q.statementFor(Q.questionKey(e.q, e.company))]).toEqual([e.q, e.statement]);
      expect([e.q, engineFacts.statementFor(e.q, e.company)]).toEqual([e.q, e.statement]);
    }
    expect(Object.keys(Q.STATEMENT_LABELS)).toEqual(Object.keys(engineFacts.STATEMENTS));
    for (const [id, label] of Object.entries(Q.STATEMENT_LABELS))
      expect(engineFacts.STATEMENTS[id as keyof typeof engineFacts.STATEMENTS].label).toBe(label);
    expect(corpus.statements.filter((e) => e.statement).length).toBeGreaterThanOrEqual(15);
  });
  it("tells a question only the person answers", () => {
    for (const e of corpus.topics) {
      expect([e.key, Q.PERSON_TOPIC.test(e.key)]).toEqual([e.key, e.person]);
      expect([e.key, engineFacts.PERSON_TOPIC.test(e.key)]).toEqual([e.key, e.person]);
    }
  });
  it("tells a question about another country, and one that sets two conditions, as the engine does", () => {
    for (const e of corpus.screening) {
      expect([e.key, Q.conditionsOf(e.key) !== null, Q.OTHER_COUNTRY.test(e.key)]).toEqual([
        e.key,
        e.compound,
        e.otherCountry,
      ]);
      expect([
        e.key,
        screening.conditionsOf(e.key) !== null,
        screening.OTHER_COUNTRY.test(e.key),
      ]).toEqual([e.key, e.compound, e.otherCountry]);
    }
    expect(corpus.screening.length).toBeGreaterThanOrEqual(20);
  });
  it("matches a stop cut short only on the words it kept", () => {
    for (const e of corpus.matches)
      expect([e.stop, Q.keyMatches(e.stop, e.cut, e.key)]).toEqual([e.stop, e.same]);
  });
});

const note = (...qs: string[]) =>
  `Filled 9 fields, but ${qs.length} required items are still empty — submitting would be rejected. Stopped before clicking: ${qs.join("; ")}`;
let n = 0;
const job = (company: string, ...qs: string[]): Q.WaitingJob => ({
  id: `j${++n}`,
  company,
  last_error: note(...qs),
  status: "needs_help",
  help_reason: "incomplete",
});
const waiting = (question: string, options: string[] = [], field_type = "text"): Q.AnswerRow => ({
  id: `a${++n}`,
  q_key: Q.engineQKey(question),
  question,
  answer: "",
  confirmed: false,
  options,
  field_type,
});
const given = (question: string, answer: string): Q.AnswerRow => ({
  id: `a${++n}`,
  q_key: Q.engineQKey(question),
  question,
  answer,
  confirmed: true,
});
// Not sure the resume lists every employer (said once): the owner's default of 5 Dec 2026 ("none") does not stand, so
// prior employment is asked as its statement here; the default itself is tested below.
const profile = {
  over_18: "Yes",
  work_authorized: "Yes",
  needs_sponsorship: "No",
  citizenship: null,
  date_of_birth: null,
  years_experience: null,
  standing_answers: { unlisted_employers: { value: "unsure", at: "2026-12-03T00:00:00Z" } },
};

describe("the questionnaire", () => {
  const jobs = [
    job("Example Co", "Desired hours (per week)", "What is your cumulative GPA?"),
    job("Other Co", "Desired hours (per week)*"),
    job("Third Co", "desired hours (per week) (required)"),
    job("Example Co", "How many years of retail experience do you have?"),
    job("Example Co", "How many years of management experience do you have?"),
    job("Example Co", "Are you 21 years of age or older?"),
    job("Other Co", "Are you at least twenty-one years old?"),
    job("Example Co", "Are you a U.S. citizen?"),
    job(
      "Other Co",
      "Are you currently in F-1 status or J-1 status to attend a university in the U.S.?",
    ),
    job("Acme Parts", "Have you ever worked for this company?"),
    job("Beta Foods", "Have you ever worked for this company?"),
    job("Example Co", "Which shift do you prefer?", "Resume"),
    job("Example Co", "Are you able to lift 50 pounds?"),
    job("Example Co", "Can you work weekends?"),
    { ...job("Example Co", "Desired hours (per week)"), help_reason: "unconfirmed" },
    {
      ...job("Example Co", "Desired hours (per week)"),
      status: "applied",
      help_reason: null,
      applied_at: "2026-11-01",
    },
    { ...job("Example Co", "Desired hours (per week)"), help_reason: "interrupted" },
  ];
  const answers = [
    waiting("Desired hours (per week)"),
    waiting("Which shift do you prefer?", ["Morning", "Afternoon", "Night"], "select"),
    waiting("Are you able to lift 50 pounds?", ["Yes", "No"], "radio"),
    given("Can you work weekends?", "Yes"),
  ];
  const q = Q.buildQuestionnaire({ jobs, answers, profile });
  const by = (key: string) => q.groups.find((g) => g.key === key);

  it("asks each question once, most blocking first, counting only postings never sent", () => {
    const hours = by("desired hours per week");
    expect(hours?.blocks).toBe(3);
    expect(hours?.wordings).toBe(1);
    expect(hours?.question).toBe("Desired hours (per week)");
    expect(hours?.kind).toBe("number");
    expect(q.groups[0]?.key).toBe("desired hours per week");
    // The first posting also waits on its GPA: answering the hours alone frees two of three.
    expect(hours?.frees).toBe(2);
    expect(by("what is your cumulative gpa")?.kind).toBe("number");
  });

  it("never merges questions whose answers could differ", () => {
    expect(by("how many years of retail experience do you have")?.blocks).toBe(1);
    expect(by("how many years of management experience do you have")?.blocks).toBe(1);
    // Once the person has said their resume does not list every employer,
    // "have you worked for this employer" is each employer's own question.
    const apart = Q.buildQuestionnaire({
      jobs,
      answers,
      profile,
      statements: { resume_complete: "No" },
    });
    const acme = apart.groups.filter((g) =>
      g.key.startsWith("have you ever worked for this employer"),
    );
    expect(acme.map((g) => g.employer).sort()).toEqual(["Acme Parts", "Beta Foods"]);
    expect(acme.every((g) => g.blocks === 1)).toBe(true);
  });

  it("asks a statement once for every wording and employer it settles, until the person answers it", () => {
    const st = by("statement:resume_complete");
    expect(st).toMatchObject({
      saveTo: "statement",
      statement: "resume_complete",
      blocks: 2,
      kind: "yesno",
      employer: null,
    });
    expect(st?.question).toBe(Q.STATEMENT_LABELS["resume_complete"]);
    expect(q.groups.some((g) => g.key.startsWith("have you ever worked for this employer"))).toBe(
      false,
    );
    // Said: every employer is on the resume, and neither is named on it.
    const said = Q.buildQuestionnaire({
      jobs,
      answers,
      profile: { ...profile, resume_text: "Clerk, Gamma Stores, 2020 - Present" },
      statements: { resume_complete: "Yes" },
    });
    expect(said.groups.some((g) => /worked for this employer|resume_complete/.test(g.key))).toBe(
      false,
    );
    // One the resume names is the person's to say.
    const named = Q.buildQuestionnaire({
      jobs,
      answers,
      profile: { ...profile, resume_text: "Clerk, Acme Parts, 2020 - Present" },
      statements: { resume_complete: "Yes" },
    });
    expect(
      named.groups
        .filter((g) => g.key.startsWith("have you ever worked for this employer"))
        .map((g) => g.employer),
    ).toEqual(["Acme Parts"]);
  });

  it("with nothing said, the owner's default (the resume lists every employer) settles prior employment; a No of the person's does not", () => {
    const { standing_answers: _unsure, ...nothingSaid } = profile;
    const d = Q.buildQuestionnaire({ jobs, answers, profile: nothingSaid });
    expect(d.groups.some((g) => /worked for this employer|resume_complete/.test(g.key))).toBe(false);
    const no = Q.buildQuestionnaire({ jobs, answers, profile: nothingSaid, statements: { resume_complete: "No" } });
    expect(no.groups.filter((g) => g.key.startsWith("have you ever worked for this employer")).map((g) => g.employer).sort()).toEqual(["Acme Parts", "Beta Foods"]);
    expect(Q.confirmedHistory(nothingSaid)).toEqual({ employers: [], at: "2026-11-30T14:00:00Z", assumed: true });
    expect(Q.confirmedHistory(nothingSaid, { resume_complete: "No" })).toBeNull();
  });

  it("puts one age question's writings together, and never another age", () => {
    const at21 = by("age:atleast:21");
    expect(at21?.blocks).toBe(2);
    expect(at21?.wordings).toBe(2);
    expect(at21?.kind).toBe("yesno");
    expect(at21?.saveTo).toBe("answer");
    expect(at21?.settledBy).toBe("date_of_birth");
    expect(at21?.sensitive).toBe(true);
    expect(by("age:atleast:18")).toBeUndefined();
  });

  it("asks for a blank profile fact once, as that fact", () => {
    const c = by("profile:citizenship");
    expect(c?.saveTo).toBe("profile");
    expect(c?.profileField).toBe("citizenship");
    expect(c?.blocks).toBe(2);
    expect(c?.kind).toBe("choice");
    expect(c?.options).toContain("United States only");
    expect(c?.sensitive).toBe(true);
  });

  it("offers the form's own choices, and yes or no where that is what they are", () => {
    expect(by("which shift do you prefer")?.kind).toBe("choice");
    expect(by("which shift do you prefer")?.options).toEqual(["Morning", "Afternoon", "Night"]);
    expect(by("are you able to lift 50 pounds")?.kind).toBe("yesno");
  });

  it("leaves out what is answered, what is the program's own, and postings that may have gone", () => {
    expect(by("can you work weekends")).toBeUndefined();
    // The resume's upload box is the program's own, never a question.
    expect(q.groups.some((g) => g.members.some((m) => /^resume$/i.test(m.question)))).toBe(false);
    expect(q.answeredStillWaiting).toBe(1);
    expect(q.waitingPostings).toBe(14);
  });

  it("with the facts on file: another citizenship leaves F-1 status to the person; a citizenship of the United States settles it", () => {
    const other = Q.buildQuestionnaire({
      jobs,
      answers,
      profile: { ...profile, citizenship: "Another country" },
    });
    const f1 = other.groups.find((g) => g.key.includes("f 1 status"));
    expect(f1?.saveTo).toBe("answer");
    expect(f1?.onFile).toBe(false);
    expect(f1?.kind).toBe("yesno");
    const us = Q.buildQuestionnaire({
      jobs,
      answers,
      profile: { ...profile, citizenship: "United States only" },
    });
    expect(us.groups.find((g) => g.key.includes("f 1 status"))?.onFile).toBe(true);
  });

  it("with no answer on over 18 and no date of birth, asks over 18 as the profile's fact", () => {
    const x = Q.buildQuestionnaire({
      jobs: [job("Example Co", "Are you 18 or older?")],
      answers: [],
      profile: { over_18: null, date_of_birth: null },
    });
    expect(x.groups[0]?.key).toBe("profile:over_18");
    expect(x.groups[0]?.kind).toBe("yesno");
  });

  it("reads a question cut short in the note by its full writing where the applier recorded one", () => {
    const full = "How many years of experience do you have working in a high-volume store?";
    const x = Q.buildQuestionnaire({
      jobs: [job("Example Co", full.slice(0, 60))],
      answers: [waiting(full)],
      profile,
    });
    expect(x.groups[0]?.question).toBe(full);
    expect(x.groups[0]?.cut).toBe(false);
    expect(x.groups[0]?.members[0]?.waitingIds.length).toBe(1);
  });
});

describe("a fact on file answers only the question it is about", () => {
  // The profile's work authorisation, sponsorship and citizenship are about
  // the United States; a question that sets two conditions is never one
  // profile fact. Neither is shown as settled by the profile, nor saved
  // into a profile field, because the applier does not answer either from
  // it (screening.mjs).
  const facts = {
    over_18: "Yes",
    work_authorized: "Yes",
    needs_sponsorship: "No",
    citizenship: "United States only",
    can_background_check: "Yes",
  };
  const blankFacts = {
    over_18: null,
    work_authorized: null,
    needs_sponsorship: null,
    citizenship: null,
    can_background_check: null,
    date_of_birth: null,
  };
  const others = [
    "Are you legally authorized to work in Canada?",
    "Do you have the right to work in the UK?",
    "Will you require sponsorship for a UK visa?",
    "Are you a Canadian citizen?",
    "Are you eligible to work outside of the U.S.?",
  ];
  const twoInOne = [
    "Are you 18 or older and able to lift 50 lbs?",
    "Are you at least 18 and do you have a valid driver's licence?",
    "Are you authorized to work in the US and available to work weekends?",
    "Are you at least 18 years of age and authorized to work in the U.S.?",
  ];
  // asr/rec3 (owner's P0 of 3 Dec 2026): a question whose every condition is one of the two U.S. work facts is
  // settled by the record once the person has confirmed both, as the engine settles it (each condition on its own);
  // with either fact not on the record it is the person's own question, as before.
  const workFactsTwoInOne = [
    "Are you legally authorized to work in the United States and will you require sponsorship?",
    "Are you authorized to work in the U.S. and will you not require sponsorship now or in the future?",
  ];
  it.each(workFactsTwoInOne)("%j is settled by the two confirmed U.S. facts", (asked) => {
    const x = Q.buildQuestionnaire({
      jobs: [job("Example Co", asked)],
      answers: [],
      profile: facts,
    });
    expect(x.groups.find((h) => h.question === asked)).toBeUndefined();
    expect(x.answeredStillWaiting).toBe(1);
  });
  it.each(workFactsTwoInOne)(
    "%j is the person's own question with a U.S. fact not on the record",
    (asked) => {
      const x = Q.buildQuestionnaire({
        jobs: [job("Example Co", asked)],
        answers: [],
        profile: { ...facts, needs_sponsorship: null },
      });
      const g = x.groups.find((h) => h.question === asked);
      expect(g?.saveTo).toBe("answer");
      expect(g?.profileField).toBeNull();
    },
  );

  it.each([...others, ...twoInOne])(
    "%j is the person's own question, with the US facts on file",
    (asked) => {
      const x = Q.buildQuestionnaire({
        jobs: [job("Example Co", asked, "Desired hours (per week)")],
        answers: [],
        profile: facts,
      });
      const g = x.groups.find((h) => h.question === asked);
      expect(g?.saveTo).toBe("answer");
      expect(g?.profileField).toBeNull();
      expect(g?.onFile).toBe(false);
      expect(g?.key.startsWith("age:")).toBe(false);
      expect(g?.kind).toBe("yesno");
      // Answering the hours alone does not free the posting: this still waits.
      expect(x.groups.find((h) => h.key === "desired hours per week")?.frees).toBe(0);
      expect(x.answeredStillWaiting).toBe(0);
    },
  );

  it.each([...others, ...twoInOne])(
    "%j is never saved into a profile field, with those facts blank",
    (asked) => {
      const x = Q.buildQuestionnaire({
        jobs: [job("Example Co", asked)],
        answers: [],
        profile: blankFacts,
      });
      expect(x.groups.map((g) => [g.saveTo, g.profileField])).toEqual([["answer", null]]);
      expect(x.groups[0]?.key.startsWith("profile:")).toBe(false);
    },
  );

  it("a question about the United States alone is still settled by the facts on file, and asked as that fact where it is blank", () => {
    const us = [
      "Are you legally authorized to work in the United States?",
      "Will you now or in the future require sponsorship?",
      "Are you 18 years of age or older?",
      "Are you a U.S. citizen?",
      "Are you willing to undergo a background check and drug screen?",
    ];
    const settled = Q.buildQuestionnaire({
      jobs: [job("Example Co", ...us)],
      answers: [],
      profile: facts,
    });
    expect(settled.groups.every((g) => g.onFile)).toBe(true);
    expect(settled.answeredStillWaiting).toBe(1);
    const blank = Q.buildQuestionnaire({
      jobs: [job("Example Co", ...us)],
      answers: [],
      profile: blankFacts,
    });
    expect(blank.groups.map((g) => g.key).sort()).toEqual([
      "profile:can_background_check",
      "profile:citizenship",
      "profile:needs_sponsorship",
      "profile:over_18",
      "profile:work_authorized",
    ]);
  });

  it("an age question and the same age with something else after it are never one group", () => {
    const x = Q.buildQuestionnaire({
      jobs: [
        job("Example Co", "Are you 18 or older?"),
        job("Other Co", "Are you 18 or older and able to lift 50 lbs?"),
      ],
      answers: [],
      profile: blankFacts,
    });
    expect(x.groups.map((g) => g.key).sort()).toEqual([
      "are you 18 or older and able to lift 50 lbs",
      "profile:over_18",
    ]);
  });

  it("a number of hours is not an age", () => {
    expect(Q.ageThreshold("are you available to work at least 20 hours per week")).toBeNull();
    expect(Q.ageThreshold("are you at least 20 years of age")).toEqual({ n: 20, under: false });
  });
});

describe("the kind of answer a question wants", () => {
  it.each([
    ["desired hours per week", [], null, "number"],
    ["what is your total preferred hours per week", [], null, "number"],
    ["what is your cumulative gpa", [], null, "number"],
    ["how many years of retail experience do you have", [], null, "number"],
    ["do you have at least 2 years of cashier experience", [], null, "yesno"],
    ["are you a first generation professional", [], null, "yesno"],
    [
      "which shifts are you available to work",
      ["Morning", "Evening", "Overnight"],
      "select",
      "choice",
    ],
    ["are you able to lift 50 pounds", ["Yes, I can", "No, I cannot"], "radio", "yesno"],
    ["i agree to the terms", ["I agree"], "checkbox", "yesno"],
    ["what date are you available to start", [], null, "date"],
    ["tell us about your availability", [], null, "text"],
  ] as Array<[string, string[], string | null, Q.Kind]>)(
    "%j is answered as %s",
    (key, options, ft, want) => {
      expect(Q.kindOf(key, options, ft)).toBe(want);
    },
  );
});

describe("an answer as it is saved", () => {
  it.each([
    ["yesno", [], "yes", "Yes"],
    ["yesno", [], "No", "No"],
    ["yesno", ["Yes, I can", "No, I cannot"], "No, I cannot", "No"],
    ["choice", ["Morning", "Night"], "night", "Night"],
    ["number", [], "3.6", "3.6"],
    ["number", [], "40", "40"],
    ["date", [], "1990-02-01", "02/01/1990"],
    ["date", [], "2/1/1990", "02/01/1990"],
    ["text", [], "  Any shift ", "Any shift"],
  ] as Array<[Q.Kind, string[], string, string]>)(
    "%s %j: %j is saved as %j",
    (kind, options, raw, want) => {
      expect(Q.cleanAnswer(kind, options, raw)).toEqual({ ok: true, value: want });
    },
  );
  it.each([
    ["yesno", [], "maybe"],
    ["yesno", [], "None of these"],
    ["choice", ["Morning", "Night"], "Evening"],
    ["number", [], "about 30"],
    ["date", [], "02/30/1990"],
    ["text", [], "   "],
  ] as Array<[Q.Kind, string[], string]>)("%s %j: %j is refused", (kind, options, raw) => {
    expect(Q.cleanAnswer(kind, options, raw).ok).toBe(false);
  });
  it("names the employer in a question about 'this company', so the answer is that employer's alone", () => {
    const m: Q.Member = {
      question: "Have you ever worked for this company?",
      company: "Acme Parts",
      waitingIds: [],
      options: [],
      fieldType: null,
      cut: false,
    };
    expect(Q.savedWording(m)).toBe("Have you ever worked for Acme Parts?");
    expect(Q.questionKey(Q.savedWording(m), "Acme Parts")).toBe(
      Q.questionKey(m.question, "Acme Parts"),
    );
    expect(Q.questionKey(Q.savedWording(m), "Beta Foods")).not.toBe(
      Q.questionKey(m.question, "Beta Foods"),
    );
  });
});
