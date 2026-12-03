import { describe, expect, it } from "vitest";

import { buildQuestionnaire } from "./questionnaire";
import {
  conditionOf,
  factOf,
  groupQuestionnaire,
  groupQuestions,
  plainLabel,
  wholeWording,
  type QItem,
} from "./questiongroups";

// Fictional employers only (Zzyzx Holdings, Quillon Parts, Vexbridge Bank): never a real one.
const item = (
  id: string,
  label: string,
  company: string,
  jobIds: string[],
  extra: Partial<QItem> = {},
): QItem => ({
  id,
  label,
  company,
  jobIds,
  ...extra,
});

describe("plainLabel: the form's machinery taken off", () => {
  it("drops machine names, a numeric suffix, the field's message and a placeholder", () => {
    expect(plainLabel("Are you at least 18 years of age? question_35522267003")).toBe(
      "Are you at least 18 years of age?",
    );
    expect(
      plainLabel(
        "Will you require sponsorship? The field Will you require sponsorship? is required",
      ),
    ).toBe("Will you require sponsorship?");
    expect(plainLabel("Are you willing to relocate? (2)")).toBe("Are you willing to relocate?");
    expect(plainLabel("Are you willing to relocate? Select...")).toBe(
      "Are you willing to relocate?",
    );
    expect(plainLabel("Do you have a CDL? Do you have a CDL?")).toBe("Do you have a CDL?");
  });
  it("keeps a number the question asks about", () => {
    expect(plainLabel("Are you at least 18")).toBe("Are you at least 18");
    expect(plainLabel("Years of experience with Java 8")).toBe("Years of experience with Java 8");
    expect(plainLabel("Are you vaccinated against COVID-19?")).toBe(
      "Are you vaccinated against COVID-19?",
    );
    expect(plainLabel("years_of_experience_3")).not.toMatch(/3$/);
    expect(plainLabel("Have you lived abroad in the last 12")).toBe(
      "Have you lived abroad in the last 12",
    );
  });
});

describe("factOf: one question per fact, employer, jurisdiction and scope", () => {
  it("prior employment: the same employer and scope in other words is one; another employer never", () => {
    const a = factOf("Have you ever been employed by Zzyzx Holdings?", "Zzyzx Holdings");
    const b = factOf("Have you previously worked for Zzyzx?", "Zzyzx Holdings");
    const c = factOf("Have you ever been employed by Quillon Parts?", "Quillon Parts");
    expect(a.fact).toBe("prior");
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
  });
  it("prior employment: the employer alone and the employer with its companies are two", () => {
    const own = factOf("Have you ever been employed by Zzyzx?", "Zzyzx Holdings");
    const group = factOf(
      "Have you ever been employed by Zzyzx or any of its subsidiaries?",
      "Zzyzx Holdings",
    );
    expect(own.key).not.toBe(group.key);
  });
  it("relatives: per employer", () => {
    const a = factOf("Do you have any relatives who work for Zzyzx?", "Zzyzx Holdings");
    const b = factOf("Do you have any relatives who work for Quillon?", "Quillon Parts");
    expect(a.fact).toBe("relatives");
    expect(a.key).not.toBe(b.key);
  });
  it("sponsorship: now and now-or-in-the-future are two; another country is its own; the opposite way round is its own", () => {
    const now = factOf("Do you require visa sponsorship?", "Zzyzx Holdings");
    const fut = factOf(
      "Will you now or in the future require sponsorship for employment visa status?",
      "Quillon Parts",
    );
    const fut2 = factOf(
      "Will you, now or in the future, require visa sponsorship?",
      "Zzyzx Holdings",
    );
    const ca = factOf(
      "Will you now or in the future require sponsorship to work in Canada?",
      "Zzyzx Holdings",
    );
    const neg = factOf(
      "Can you work in the US without sponsorship now or in the future?",
      "Zzyzx Holdings",
    );
    expect(now.key).not.toBe(fut.key);
    expect(fut.key).toBe(fut2.key);
    expect(fut.employer).toBeNull();
    expect(ca.key).not.toBe(fut.key);
    expect(neg.key).not.toBe(fut.key);
  });
  it("age: 18 and 21 are two; a question with a second condition is its own", () => {
    const a = factOf("Are you at least 18 years of age?", "Zzyzx Holdings");
    const b = factOf("Are you 18 years of age or older?", "Quillon Parts");
    const c = factOf("Are you at least 21 years of age?", "Zzyzx Holdings");
    const d = factOf("Are you at least 18 and able to lift 50 pounds?", "Zzyzx Holdings");
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
    expect(d.key).not.toBe(a.key);
  });
  it("a question asked of 'here' or 'us' stays with its employer", () => {
    const a = factOf("Have you applied here before?", "Zzyzx Holdings");
    const b = factOf("Have you applied here before?", "Quillon Parts");
    expect(a.key).not.toBe(b.key);
    // A question about the person alone is one, whoever asks.
    expect(factOf("Are you willing to relocate?", "Zzyzx Holdings").key).toBe(
      factOf("Are you willing to relocate?", "Quillon Parts").key,
    );
  });
  it("citizenship is never folded into one fact (a yes or no, a country, a list of statuses)", () => {
    expect(factOf("Are you a US citizen?", "Zzyzx Holdings").key).not.toBe(
      factOf("Are you a US citizen or permanent resident?", "Zzyzx Holdings").key,
    );
  });
});

describe("wholeWording: a cut-short label completed only where one occurrence gives it", () => {
  const whole = item(
    "w",
    "Have you ever been employed by Zzyzx or any of its subsidiaries?",
    "Zzyzx Holdings",
    ["j1"],
  );
  it("'Ha' on the same posting takes the one whole wording there", () => {
    expect(wholeWording(item("c", "Ha", "Zzyzx Holdings", ["j1"], { cut: true }), [whole])).toBe(
      whole.label,
    );
  });
  it("a short stem on another posting is left cut", () => {
    expect(
      wholeWording(item("c", "Ha", "Zzyzx Holdings", ["j2"], { cut: true }), [whole]),
    ).toBeNull();
  });
  it("two candidates: left cut, never guessed", () => {
    const other = item("o", "Have you ever been convicted of a felony?", "Zzyzx Holdings", ["j1"]);
    expect(
      wholeWording(item("c", "Have you ever been", "Zzyzx Holdings", ["j1"], { cut: true }), [
        whole,
        other,
      ]),
    ).toBeNull();
  });
  it("a long stem completes across postings of the same employer only", () => {
    const stem = item(
      "c",
      "Have you ever been employed by Zzyzx or any of its…",
      "Zzyzx Holdings",
      ["j9"],
      { cut: true },
    );
    expect(wholeWording(stem, [whole])).toBe(whole.label);
    const elsewhere = item(
      "c2",
      "Have you ever been employed by Zzyzx or any of its…",
      "Quillon Parts",
      ["j9"],
      { cut: true },
    );
    expect(wholeWording(elsewhere, [whole])).toBeNull();
  });
});

describe("conditions", () => {
  it("reads the answer a conditional question waits for", () => {
    expect(conditionOf("If yes, please list the dates")).toEqual({ when: "yes" });
    expect(conditionOf("If you answered No above, please explain")).toEqual({ when: "no" });
    expect(conditionOf("If so, when?")).toEqual({ when: "yes" });
    expect(conditionOf("If other, please specify")).toEqual({ when: "other" });
    expect(conditionOf("Have you worked here?")).toBeNull();
  });
});

describe("groupQuestions", () => {
  it("one group per fact across employers' wordings where the fact is the person's alone; never across employers otherwise", () => {
    const items = [
      item(
        "a",
        "Will you now or in the future require sponsorship for employment visa status? question_1234567",
        "Zzyzx Holdings",
        ["j1"],
      ),
      item("b", "Will you, now or in the future, require visa sponsorship?", "Quillon Parts", [
        "j2",
      ]),
      item("c", "Have you ever been employed by Zzyzx?", "Zzyzx Holdings", ["j1"]),
      item("d", "Have you ever been employed by Quillon Parts?", "Quillon Parts", ["j2"]),
      item("e", "Have you previously worked for Zzyzx Holdings? 2", "Zzyzx Holdings", ["j3"]),
    ];
    const { groups, skipped } = groupQuestions(items);
    expect(skipped).toEqual([]);
    const spons = groups.find((g) => g.fact === "fact:needs_sponsorship");
    expect(spons?.members.map((m) => m.id).sort()).toEqual(["a", "b"]);
    expect(spons?.jobIds.sort()).toEqual(["j1", "j2"]);
    const prior = groups.filter((g) => g.fact === "prior");
    expect(prior.length).toBe(2);
    expect(
      prior
        .find((g) => g.employer === "zzyzx")
        ?.members.map((m) => m.id)
        .sort(),
    ).toEqual(["c", "e"]);
  });
  it("a cut-short label joins its whole wording's group and the whole wording is shown", () => {
    const items = [
      item(
        "w",
        "Have you ever been employed by Zzyzx or any of its subsidiaries?",
        "Zzyzx Holdings",
        ["j1"],
      ),
      item("c", "Ha", "Zzyzx Holdings", ["j1"], { cut: true }),
    ];
    const { groups } = groupQuestions(items);
    expect(groups.length).toBe(1);
    expect(groups[0]?.label).toBe(items[0]?.label);
    expect(groups[0]?.recovered).toEqual(["c"]);
  });
  it("a conditional question is set aside where its condition is known not to apply, kept where unknown", () => {
    const items = [
      item("p", "Have you ever been employed by Zzyzx?", "Zzyzx Holdings", ["j1"], { order: 1 }),
      item("f", "If yes, please give your dates of employment", "Zzyzx Holdings", ["j1"], {
        order: 2,
      }),
      item("p2", "Have you ever been employed by Quillon Parts?", "Quillon Parts", ["j2"], {
        order: 1,
      }),
      item("f2", "If yes, please give your dates of employment", "Quillon Parts", ["j2"], {
        order: 2,
      }),
    ];
    const { groups, skipped } = groupQuestions(items, { p: "No" });
    expect(skipped.map((s) => s.item.id)).toEqual(["f"]);
    expect(groups.some((g) => g.members.some((m) => m.id === "f2"))).toBe(true);
    // Answered Yes: the follow-up is asked.
    expect(groupQuestions(items, { p: "Yes" }).skipped).toEqual([]);
  });
});

describe("groupQuestionnaire: the panel's questionnaire put together", () => {
  const job = (id: string, company: string, items: string[]) => ({
    id,
    company,
    status: "needs_help",
    help_reason: "incomplete",
    applied_at: null,
    confirm_state: null,
    last_error: `Each item is named whole. Stopped before clicking: ${items.join("; ")}`,
  });
  const build = (jobs: ReturnType<typeof job>[]) =>
    buildQuestionnaire({
      jobs,
      answers: [],
      profile: { full_name: "T" },
      statements: {},
      held: [],
    });

  it("one question asked twice by a form's machinery is one group; its keys and postings are kept", () => {
    const q = build([
      job("j1", "Zzyzx Holdings", ["Are you comfortable working in a cold warehouse?"]),
      job("j2", "Quillon Parts", [
        "Are you comfortable working in a cold warehouse? Are you comfortable working in a cold warehouse?",
      ]),
    ]);
    expect(q.groups.length).toBe(2);
    const g = groupQuestionnaire(q);
    expect(g.groups.length).toBe(1);
    const one = g.groups[0];
    expect(one?.jobIds.sort()).toEqual(["j1", "j2"]);
    expect(one?.blocks).toBe(2);
    expect(one?.frees).toBe(2);
    expect(one?.absorbed?.length).toBe(1);
    expect([one?.key, ...(one?.absorbed ?? [])].sort()).toEqual(q.groups.map((x) => x.key).sort());
    // Every posting's blocking keys now name the group that stayed.
    expect(g.blocking.every((b) => b.keys.every((k) => k === one?.key))).toBe(true);
  });

  it("two employers' questions about themselves stay two", () => {
    const q = build([
      job("j1", "Zzyzx Holdings", ["Have you applied to Zzyzx before?"]),
      job("j2", "Quillon Parts", ["Have you applied to Quillon Parts before?"]),
    ]);
    expect(groupQuestionnaire(q).groups.length).toBe(q.groups.length);
  });

  it("nothing to put together: the questionnaire exactly as built", () => {
    const q = build([
      job("j1", "Zzyzx Holdings", [
        "Are you comfortable working in a cold warehouse?",
        "Do you have a forklift certification?",
      ]),
    ]);
    expect(groupQuestionnaire(q)).toBe(q);
  });
});
