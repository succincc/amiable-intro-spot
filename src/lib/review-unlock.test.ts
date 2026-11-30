// What answering the review's items shown unlocks (review.ts): each posting
// waiting on the person is counted once, by whether every question it waits
// on is shown (unlockedByShown), some are (partlyResolvedByShown), it waits
// only on questions the form cut short (waitingOnCut), or nothing it waits
// on is shown (otherBlockers). An item's frees: the postings it alone fully
// unlocks. Made-up rows only.
import { describe, expect, it } from "vitest";
import * as Q from "./questionnaire";
import * as R from "./review";
import { buildFeed } from "./journey";

let n = 0;
const note = (...qs: string[]) =>
  `Filled 9 fields, but ${qs.length} required item(s) are still empty — submitting would be rejected. Stopped before clicking: ${qs.join("; ")}`;
const job = (...qs: string[]): Q.WaitingJob => ({
  id: `u${++n}`,
  company: "Example Co",
  last_error: note(...qs),
  status: "needs_help",
  help_reason: "incomplete",
});
const NOW = new Date("2026-11-30T12:00:00Z");

const A = "Describe a project you are proud of";
const B = "What motivates you in your work";
const X = "Tell us about a mentor who shaped you";
// A label the form kept to 60 characters: cut short, re-read whole by the applier.
const CUT = "Walk us through the most difficult production incident you ha";
const PASSWORD = "Password";

describe("what answering the items shown unlocks", () => {
  expect(CUT.length).toBe(61);
  const cut = CUT.slice(0, 60);
  const jobs = [
    job(A, B), // every blocker shown: unlocked
    job(A), // unlocked
    job(A, cut), // shown and cut short: partly
    job(cut), // only cut short: waiting on the cut
    job(X), // only a skipped question: other
    job(A, X), // shown and skipped: partly
    job(B, PASSWORD), // shown, but an account no answer settles: partly
    job(X, PASSWORD), // nothing shown: other
    job(cut, X), // cut short and skipped, nothing shown: other
  ];
  const marks: R.Mark[] = [
    { item: `q:${Q.questionKey(X)}`, state: "skipped", value: null } as R.Mark,
  ];
  const r = R.buildReview({ profile: null, answers: [], jobs, marks, now: NOW });
  const item = (q: string) =>
    r.entries.find((e) => e.source === "question" && e.question.startsWith(q.slice(0, 30)));

  it("shows the questions, the cut-short one apart, and never the skipped one", () => {
    expect(item(A)).toBeTruthy();
    expect(item(B)).toBeTruthy();
    expect(item(cut)?.cut).toBe(true);
    expect(item(X)).toBeUndefined();
  });
  it("counts each waiting posting once, by what the items shown do for it", () => {
    expect(r.waitingPostings).toBe(9);
    expect(r.unlockedByShown).toBe(2);
    expect(r.partlyResolvedByShown).toBe(3);
    expect(r.waitingOnCut).toBe(1);
    expect(r.otherBlockers).toBe(3);
    expect(r.unlockedByShown + r.partlyResolvedByShown + r.waitingOnCut + r.otherBlockers).toBe(
      r.waitingPostings - r.answeredStillWaiting,
    );
  });
  it("an item frees only the postings its answer alone fully unlocks", () => {
    expect(item(A)?.blocks).toBe(4);
    expect(item(A)?.frees).toBe(1);
    // Waited on by two postings: one also needs A, the other a sign-in.
    expect(item(B)?.blocks).toBe(2);
    expect(item(B)?.frees).toBe(0);
    expect(item(cut)?.frees).toBe(1);
  });
  it("answering what is shown leaves only what was not shown", () => {
    const answers = [A, B].map((q, i) => ({
      id: `r${i}`,
      q_key: Q.engineQKey(q),
      question: q,
      answer: "Something I said",
      confirmed: true,
      options: [],
      field_type: "text",
      generated: false,
      provenance: "person",
    })) as unknown as R.ReviewAnswerRow[];
    const after = R.buildReview({ profile: null, answers, jobs, marks, now: NOW });
    // j1, j2 and j7 have no question left: waiting for the applier to go back
    // (j7 then meets its sign-in again, which is the person's, not a question).
    expect(after.answeredStillWaiting).toBe(3);
    expect(after.unlockedByShown).toBe(0);
    expect(after.partlyResolvedByShown).toBe(0);
    // j3 and j4: only the cut-short question; j5, j6, j8, j9: the skipped one.
    expect(after.waitingOnCut).toBe(2);
    expect(after.otherBlockers).toBe(4);
    expect(
      after.unlockedByShown +
        after.partlyResolvedByShown +
        after.waitingOnCut +
        after.otherBlockers,
    ).toBe(after.waitingPostings - after.answeredStillWaiting);
  });
  it("with nothing skipped, a posting waiting only on shown items is unlocked", () => {
    const all = R.buildReview({
      profile: null,
      answers: [],
      jobs: [job(X), job(X, A)],
      marks: [],
      now: NOW,
    });
    expect(all.unlockedByShown).toBe(2);
    expect(all.otherBlockers).toBe(0);
    expect(all.entries.find((e) => e.question === X)?.frees).toBe(1);
  });
});

describe("the feed's questions item promises only what answering sends now", () => {
  const base = { jobs: [], emails: [], assessments: [], since: "2026-11-29T00:00:00Z" };
  const action = (postings: number) =>
    buildFeed({ ...base, questions: { waiting: 3, postings } }).items.find(
      (i) => i.kind === "question",
    )?.action;
  it("names the applications answering the questions shown sends", () => {
    expect(action(2)).toBe("Answer once; 2 applications then go out");
  });
  it("promises no number where none goes out on these answers alone", () => {
    expect(action(0)).toBe(
      "Answer once; each application waiting on them goes out when all its questions are answered",
    );
  });
});
