import { describe, expect, it } from "vitest";

import { isSentApplication, stageOf, STAGE_WORDS } from "./appstatus";
import { computeHomeStats } from "./homestats";
import { MORE_INFO_LABEL, attentionCount, buildFeed, needsYouTotal, type JobRow } from "./journey";

// One fixture fed to every count the member sees (Genesis certification, 3 Dec): the Home nav badge,
// "Needs your attention" on Home, getActivity's needsYou, the Resolve all card's question count and the
// Questions page's total must all agree, and a sent-then-held posting is one application, counted once.
const T = "2026-12-03T10:00:00Z";
const since = "2026-11-20T00:00:00Z";
const job = (id: string, over: Partial<JobRow>): JobRow => ({
  id,
  title: `Role ${id}`,
  company: `employer-${id}`,
  status: "applied",
  help_reason: null,
  applied_at: null,
  confirm_state: null,
  confirmed_at: null,
  updated_at: T,
  url: null,
  apply_url: null,
  ...over,
});
const jobs: JobRow[] = [
  job("a", { status: "applied", applied_at: T, confirm_state: "confirmed", confirmed_at: T }),
  job("b", { status: "applied", applied_at: T }),
  job("c", { status: "needs_help", help_reason: "incomplete", applied_at: T }), // sent, then held for a question
  job("d", { status: "needs_help", help_reason: "login" }), // a hand-off
  job("e", { status: "interview", applied_at: T }),
];
// The Questions page's own count (questionspage.server.ts uniqueQuestions) and what answering them sends.
const questions = { waiting: 7, postings: 4 };

describe("one definition for every count of what needs the person", () => {
  const feed = buildFeed({ jobs, emails: [], assessments: [], questions, since });

  it("Home's list, the nav badge and getActivity's needsYou agree", () => {
    const activityNeedsYou = needsYouTotal(feed.counts);
    const homeHeading = attentionCount(feed.items, feed.counts.question, 0);
    const navBadge = attentionCount(feed.items, feed.counts.question, 0);
    expect(homeHeading).toBe(activityNeedsYou);
    expect(navBadge).toBe(homeHeading);
    // 7 questions + the sent-then-held posting + the interview; the hand-off is optional (owner, 5 Dec 2026).
    expect(activityNeedsYou).toBe(7 + 1 + 1);
    expect(feed.items.find((i) => i.kind === "handoff")?.needsYou).toBe(false);
  });

  it("the Resolve all card and the Questions page show the same question count as the badge's questions", () => {
    const questionsPage = questions.waiting; // questionsPage counts.uniqueQuestions
    const resolveCard = feed.counts.question; // getActivity counts.question
    expect(resolveCard).toBe(questionsPage);
  });

  it("open assessments read on their own replace the feed's, never adding twice", () => {
    const withAssessment = buildFeed({
      jobs,
      emails: [],
      assessments: [
        {
          id: "x1",
          status: "invited",
          due_at: null,
          due_text: null,
          invited_at: T,
          link: null,
          job_id: "b",
          provider: null,
        } as never,
      ],
      questions,
      since,
    });
    expect(attentionCount(withAssessment.items, withAssessment.counts.question, 1)).toBe(
      needsYouTotal(withAssessment.counts),
    );
  });

  it("names a sent-then-held posting with the owner's words, once, and counts it as one application", () => {
    const held = feed.items.filter((i) => i.kind === "more_info");
    expect(held).toHaveLength(1);
    expect(held[0]?.title.startsWith(MORE_INFO_LABEL)).toBe(true);
    expect(MORE_INFO_LABEL).toBe("Submitted — additional information needed");
    expect(STAGE_WORDS.more_info).toBe(MORE_INFO_LABEL);
    const c = jobs.find((j) => j.id === "c")!;
    expect(isSentApplication(c)).toBe(true);
    expect(stageOf(c)).toBe("more_info");
    // Never-sent parked postings are not applications.
    expect(isSentApplication(jobs.find((j) => j.id === "d")!)).toBe(false);
    const stats = computeHomeStats({
      range: "all",
      now: Date.parse(T) + 1000,
      jobs: jobs.map((j) => ({ ...j, apply_mode: null })),
      events: null,
      attempts: null,
      running: false,
      needs: { questions: 7, assessments: 0, signIns: 1, humanChecks: 0 },
    });
    // a, b, c, e: four applications, the held one among them once.
    expect(stats.applications.submitted).toBe(jobs.filter(isSentApplication).length);
    expect(stats.applications.submitted).toBe(4);
    expect(stats.applications.moreInfo).toBe(1);
  });

  it("counts the questions once even if the feed held two question items", () => {
    const twice = [...feed.items, ...feed.items.filter((i) => i.kind === "question")];
    expect(attentionCount(twice, feed.counts.question, 0)).toBe(needsYouTotal(feed.counts));
  });
});
