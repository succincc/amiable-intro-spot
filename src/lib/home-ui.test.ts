// GENESIS (GEN-PANEL): Home's pieces render from getHomeStats' shape, a period
// is drawn with every day in it, and activity reads as sentences that never call
// an unconfirmed send confirmed.
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { computeHomeStats } from "./homestats";
import { activitySentence } from "../components/mission-control/home-dashboard";
import { filledSeries, HomeCharts, HomeTiles } from "../components/mission-control/home-stats";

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
  it("renders the tiles and the charts with the attempts and the unconfirmed sends apart", () => {
    const tiles = renderToString(createElement(HomeTiles, { stats }));
    expect(tiles).toContain("Applications");
    expect(tiles).toContain("1 sent, awaiting confirmation");
    const charts = renderToString(createElement(HomeCharts, { stats }));
    expect(charts).toContain("Not counted as applications");
    expect(charts.replace(/<!-- -->/g, "")).toContain("May already be sent, not confirmed: 1");
    expect(charts).toContain("Too few to tell yet");
  });
  it("says activity as sentences", () => {
    const base = { needsYou: false, at: null, jobId: "j", action: null, link: null } as const;
    expect(activitySentence({ ...base, kind: "sent", by: "applynow", title: "Applied: Data Analyst", employer: "Acme" })).toBe("Applied to Data Analyst at Acme: sent, awaiting confirmation");
    expect(activitySentence({ ...base, kind: "confirmed", by: "applynow", title: "Confirmed by the employer: Data Analyst", employer: "Acme" })).toBe("Applied to Data Analyst at Acme: confirmed by the employer");
    expect(activitySentence({ ...base, kind: "sent", by: "you", title: "Applied by you: Clerk", employer: null })).toBe("You applied to Clerk");
  });
});
