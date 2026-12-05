// GENESIS (GEN-PANEL): Home's pieces render from getHomeStats' shape, a period
// is drawn with every day in it, and activity reads as sentences that never call
// an unconfirmed send confirmed.
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { computeHomeStats } from "./homestats";
import { activitySentence } from "../components/mission-control/home-dashboard";
import { confirmedRateText, filledSeries, HomeTiles, progressLines, runningTotal, sentToday } from "../components/mission-control/home-stats";
import { attentionShortcuts, statusWords } from "../components/mission-control/home-dashboard";
import type { FoundationItem } from "./foundation.server";

const NOW = Date.parse("2026-12-03T15:00:00Z");
const stats = computeHomeStats({
  range: "7d",
  now: NOW,
  jobs: [
    { id: "a", status: "applied", applied_at: "2026-12-01T10:00:00Z", confirm_state: "confirmed", confirmed_at: "2026-12-01T11:00:00Z" },
    { id: "b", status: "interview", applied_at: "2026-12-02T10:00:00Z", confirm_state: null, confirmed_at: null },
    { id: "u", status: "needs_help", help_reason: "unconfirmed", applied_at: null, confirm_state: null, confirmed_at: null },
  ],
  events: [{ job_id: "b", kind: "interview", at: "2026-12-03T09:00:00Z" }],
  attempts: 4,
  running: true,
  needs: { questions: 1, assessments: 0, signIns: 0, humanChecks: 0 },
});

describe("Home", () => {
  it("draws every day of the period, zero where nothing happened", () => {
    const days = filledSeries(stats, 0);
    expect(days.map((d) => d.day)).toEqual(["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(days.map((d) => d.submitted)).toEqual([0, 0, 0, 0, 1, 1, 0]);
  });
  it("renders the tiles, keeps unconfirmed sends apart, and draws a running total", () => {
    const tiles = renderToString(createElement(HomeTiles, { stats })).replace(/<!-- -->/g, "");
    expect(tiles).toContain("Applications");
    expect(tiles).toContain("1 confirmed");
    expect(renderToString(createElement(HomeTiles, { stats: null }))).toContain("…");
    expect(progressLines(stats)).toEqual([
      "1 confirmed by the employer · 1 sent, awaiting confirmation · heard back on 1",
      "Not counted as applications: 1 may already be sent but were not confirmed; they are never sent twice.",
    ]);
    expect(runningTotal(filledSeries(stats, 0)).map((p) => p.total)).toEqual([0, 0, 0, 0, 1, 2, 2]);
    expect([statusWords({ running: true, canStart: true }), statusWords({ running: false, canStart: true }), statusWords({ running: false, canStart: false })]).toEqual([
      "Running: applying for you",
      "Ready to start",
      "Stopped: a few things are needed first",
    ]);
  });
  it("keeps what is happening now apart from history (acceptance: rates and current performance distinguishable)", () => {
    // Today is 3 Dec: nothing sent today in the 7-day period; the period's history is labelled with its rate.
    expect(sentToday(stats, 0)).toBe(0);
    const today = computeHomeStats({ ...{ jobs: [{ id: "t", status: "applied", applied_at: "2026-12-03T09:00:00Z", confirm_state: null, confirmed_at: null }] }, range: "30d", now: NOW, events: [], attempts: null, running: true, needs: { questions: 0, assessments: 0, signIns: 0, humanChecks: 0 } });
    expect(sentToday(today, 0)).toBe(1);
    expect(sentToday({ ...today, range: "today" }, 0)).toBe(1);
    expect(confirmedRateText(stats)).toBe("Confirmed: 1 of 2 (too few for a rate yet)");
    const many = computeHomeStats({
      range: "all",
      now: NOW,
      jobs: Array.from({ length: 20 }, (_, i) => ({ id: `j${i}`, status: "applied", applied_at: "2026-12-01T10:00:00Z", confirm_state: i < 15 ? "confirmed" : null, confirmed_at: i < 15 ? "2026-12-01T11:00:00Z" : null })),
      events: [],
      attempts: null,
      running: false,
      needs: { questions: 0, assessments: 0, signIns: 0, humanChecks: 0 },
    });
    expect(confirmedRateText(many)).toBe("Confirmed rate: 75% (15 of 20)");
    const labelled = renderToString(createElement(HomeTiles, { stats, range: "30d" })).replace(/<!-- -->/g, "");
    expect(labelled).toContain("History · Last 30 days");
  });
  it("shows the Resolve all and Confirm these once shortcuts only when something is behind them", () => {
    const item = (over: Partial<FoundationItem>): FoundationItem => ({ ask: "statement:resume_complete", label: "x", postings: 1, releases: 2, measured: true, atLeast: false, answeredSincePass: false, ...over });
    expect(attentionShortcuts(0, undefined)).toEqual({ resolveAll: false, confirmOnce: false });
    expect(attentionShortcuts(3, undefined)).toEqual({ resolveAll: true, confirmOnce: true });
    expect(attentionShortcuts(3, [])).toEqual({ resolveAll: true, confirmOnce: false });
    expect(attentionShortcuts(0, [item({})])).toEqual({ resolveAll: false, confirmOnce: true });
    expect(attentionShortcuts(0, [item({ answeredSincePass: true })]).confirmOnce).toBe(false);
    // Not shown on the card (nothing released, not asked everywhere): nothing to confirm.
    expect(attentionShortcuts(0, [item({ releases: 0 })]).confirmOnce).toBe(false);
    expect(attentionShortcuts(0, [item({ ask: "standing:relative_employers", releases: 0 })]).confirmOnce).toBe(true);
  });
  it("says activity as sentences", () => {
    const base = { needsYou: false, at: null, jobId: "j", action: null, link: null } as const;
    expect(activitySentence({ ...base, kind: "sent", by: "applynow", title: "Applied: Data Analyst", employer: "Acme" })).toBe("Applied to Data Analyst at Acme: sent, awaiting confirmation");
    expect(activitySentence({ ...base, kind: "confirmed", by: "applynow", title: "Confirmed by the employer: Data Analyst", employer: "Acme" })).toBe("Applied to Data Analyst at Acme: confirmed by the employer");
    expect(activitySentence({ ...base, kind: "sent", by: "you", title: "Applied by you: Clerk", employer: null })).toBe("You applied to Clerk");
  });
});
