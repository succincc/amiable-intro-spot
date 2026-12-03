// The Home dashboard's numbers (homestats.ts), on fixtures: what counts as an
// application and what never does, the employer's answers, rates with
// intervals, the ranges, and the reads made with the member's own session.
import { describe, expect, it } from "vitest";

import { fakeDb } from "./fakedb.testkit";
import { computeHomeStats, rangeStart, wilson } from "./homestats";
import { readHomeStats } from "./homestats.server";
import type { JourneyDb } from "./journey.server";

const NOW = Date.parse("2026-12-03T15:00:00Z");
const day = (d: number, h = 12) => new Date(Date.parse("2026-12-03T00:00:00Z") - d * 86_400_000 + h * 3_600_000).toISOString();

const JOBS = [
  // Sent by ApplyNow, today, confirmed by the employer's receipt.
  { id: "a1", status: "applied", apply_mode: null, applied_at: day(0, 9), confirm_state: "confirmed", confirmed_at: day(0, 10) },
  // Sent 2 days ago; the employer asked for an interview.
  { id: "a2", status: "interview", apply_mode: null, applied_at: day(2), confirm_state: null, confirmed_at: null },
  // Sent 3 days ago; rejected.
  { id: "a3", status: "rejected", apply_mode: "", applied_at: day(3), confirm_state: "confirmed", confirmed_at: day(3, 13) },
  // Sent 5 days ago; an offer.
  { id: "a4", status: "offer", apply_mode: "assisted", applied_at: day(5), confirm_state: null, confirmed_at: null },
  // Sent 20 days ago, confirmed only yesterday.
  { id: "a5", status: "applied", apply_mode: null, applied_at: day(20), confirm_state: "confirmed", confirmed_at: day(1) },
  // The person's own; found already there: never "submitted".
  { id: "y1", status: "applied", apply_mode: "by_hand", applied_at: day(1), confirm_state: null, confirmed_at: null },
  { id: "f1", status: "applied", apply_mode: "found_applied", applied_at: day(1), confirm_state: null, confirmed_at: null },
  // Uncertain sends and an attempt: NEVER applications.
  { id: "u1", status: "needs_help", help_reason: "unconfirmed", applied_at: null, confirm_state: null, confirmed_at: null },
  { id: "u2", status: "needs_help", help_reason: "interrupted", applied_at: null, confirm_state: null, confirmed_at: null },
  { id: "u3", status: "needs_help", help_reason: "incomplete", send_hold: "uncertain", applied_at: null, confirm_state: null, confirmed_at: null },
  { id: "q1", status: "queued", applied_at: null, confirm_state: null, confirmed_at: null },
  { id: "h1", status: "needs_help", help_reason: "login", applied_at: null, confirm_state: null, confirmed_at: null },
  { id: "h2", status: "needs_help", help_reason: "captcha", applied_at: null, confirm_state: null, confirmed_at: null },
];
const EVENTS = [
  { id: 1, job_id: "a2", kind: "interview", at: day(1) },
  { id: 2, job_id: "a2", kind: "interview", at: day(1, 14) }, // the same posting again: one interview
  { id: 3, job_id: "a3", kind: "rejected", at: day(2) },
  { id: 4, job_id: "a4", kind: "offer", at: day(0, 8) },
  { id: 5, job_id: "q1", kind: "attempted", at: day(0, 7) },
  { id: 6, job_id: "u1", kind: "attempted", at: day(0, 7) },
  { id: 7, job_id: "old", kind: "interview", at: day(40) },
];

describe("the Home dashboard's numbers", () => {
  it("counts only sent applications; attempts and uncertain sends are labelled on their own", () => {
    const s = computeHomeStats({ range: "7d", now: NOW, jobs: JOBS, events: EVENTS.filter((e) => e.kind !== "attempted"), attempts: 2, running: true, needs: { questions: 3, assessments: 1, signIns: 1, humanChecks: 1 } });
    expect(s.applications).toEqual({ submitted: 4, confirmed: 3, byYou: 1, alreadyThere: 1, moreInfo: 0 });
    expect(s.notApplications).toEqual({ attempts: 2, uncertainNow: 3 });
    expect(s.employer).toEqual({ interviews: 1, offers: 1, rejections: 1 });
    expect(s.outcomes).toEqual({ submitted: 4, confirmed: 2, interview: 1, offer: 1, rejected: 1, noResponse: 1 });
    expect(s.needsYou).toEqual({ total: 9, questions: 3, assessments: 1, signIns: 1, humanChecks: 1, uncertain: 3 });
    expect(s.running).toBe(true);
    expect(s.rates.confirmed).toMatchObject({ of: 4, count: 2, rate: 0.5, tooFewToTell: true });
    expect(s.trend).toEqual({ previousSubmitted: 0, change: null, tooFewToTell: true });
    expect(s.series.map((p) => [p.day, p.submitted, p.confirmed, p.interviews, p.offers, p.rejections])).toEqual([
      ["2026-11-28", 1, 0, 0, 0, 0],
      ["2026-11-30", 1, 1, 0, 0, 0],
      ["2026-12-01", 1, 0, 0, 0, 1],
      ["2026-12-02", 0, 1, 1, 0, 0],
      ["2026-12-03", 1, 1, 0, 1, 0],
    ]);
  });
  it("today, 30 days and all; the member's own day", () => {
    const today = computeHomeStats({ range: "today", now: NOW, jobs: JOBS, events: EVENTS, attempts: 2, running: false, needs: { questions: 0, assessments: 0, signIns: 0, humanChecks: 0 } });
    expect(today.applications.submitted).toBe(1);
    expect(today.since).toBe("2026-12-03T00:00:00.000Z");
    const all = computeHomeStats({ range: "all", now: NOW, jobs: JOBS, events: EVENTS, attempts: null, running: null, needs: { questions: 0, assessments: 0, signIns: 0, humanChecks: 0 } });
    expect(all.applications.submitted).toBe(5);
    expect(all.employer.interviews).toBe(2);
    expect(all.trend).toBeNull();
    // New York (UTC-5): at 15:00 UTC the member's day began at 05:00 UTC.
    expect(new Date(rangeStart("today", NOW, 300) as number).toISOString()).toBe("2026-12-03T05:00:00.000Z");
    expect(new Date(rangeStart("30d", NOW, 0) as number).toISOString()).toBe("2026-11-04T00:00:00.000Z");
  });
  it("without a readable history, the employer's answers are the postings' current status", () => {
    const s = computeHomeStats({ range: "7d", now: NOW, jobs: JOBS, events: null, attempts: null, running: true, needs: { questions: 0, assessments: 0, signIns: 0, humanChecks: 0 } });
    expect(s.employer).toEqual({ interviews: 1, offers: 1, rejections: 1 });
  });
  it("rates carry a 95% interval and say too few to tell under 20", () => {
    expect(wilson(0, 0)).toBeNull();
    expect(wilson(10, 100)).toEqual({ low: 0.055, high: 0.174 });
    const jobs = Array.from({ length: 25 }, (_, i) => ({ id: `j${i}`, status: i < 5 ? "interview" : "applied", applied_at: day(1), confirm_state: null, confirmed_at: null }));
    const s = computeHomeStats({ range: "7d", now: NOW, jobs, events: [], attempts: 0, running: true, needs: { questions: 0, assessments: 0, signIns: 0, humanChecks: 0 } });
    expect(s.rates.interview).toMatchObject({ of: 25, count: 5, rate: 0.2, tooFewToTell: false });
    expect(s.trend).toEqual({ previousSubmitted: 0, change: 25, tooFewToTell: false });
  });
  it("reads the member's own rows through their session, and works without job_events", async () => {
    const mk = (missing: string[] = []) => {
      const db = fakeDb({ jobs: JOBS.map((j) => ({ ...j })), job_events: EVENTS.map((e) => ({ ...e })), assessments: [{ id: "s1", status: "invited" }, { id: "s2", status: "done" }], profile: [{ id: 1, autopilot: true }] }, { missing });
      const from = db.from;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (db as any).from = (t: string) => {
        const q = from(t);
        q.range = (a: number, b: number) => q.limit(b - a + 1);
        return q;
      };
      return db as unknown as JourneyDb;
    };
    const s = await readHomeStats(mk(), "7d", { now: NOW, questions: async () => 2 });
    expect(s.applications.submitted).toBe(4);
    expect(s.notApplications).toEqual({ attempts: 2, uncertainNow: 3 });
    expect(s.needsYou).toMatchObject({ questions: 2, assessments: 1, signIns: 1, humanChecks: 1, uncertain: 3 });
    expect(s.running).toBe(true);
    const old = await readHomeStats(mk(["job_events"]), "7d", { now: NOW, questions: async () => 0 });
    expect(old.notApplications.attempts).toBeNull();
    expect(old.employer).toEqual({ interviews: 1, offers: 1, rejections: 1 });
    expect(old.notes.join(" ")).toMatch(/status history is not readable/);
  });
});
