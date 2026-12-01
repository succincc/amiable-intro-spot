import { describe, expect, it } from "vitest";
import { rejectionStats } from "./rejections";

describe("the person's rejections, counted", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const jobs = [
    {
      id: "a",
      company: "Acme",
      title: "Analyst",
      status: "rejected",
      applied_at: "2026-11-01T00:00:00Z",
    },
    {
      id: "b",
      company: "Bluefin",
      title: "Engineer",
      status: "rejected",
      applied_at: "2026-11-10T00:00:00Z",
    },
    {
      id: "c",
      company: "Cobalt",
      title: "Nurse",
      status: "offer",
      applied_at: "2026-11-10T00:00:00Z",
    },
    {
      id: "d",
      company: "Driftwood",
      title: "Planner",
      status: "rejected",
      applied_at: "2026-11-15T00:00:00Z",
    },
  ];
  const mail = [
    { job_id: "a", kind: "rejection", received_at: "2026-11-21T00:00:00Z", category: "rejection" },
    {
      job_id: "b",
      kind: "position_closed",
      received_at: "2026-11-28T00:00:00Z",
      category: "rejection",
    },
    { job_id: "c", kind: "rejection", received_at: "2026-11-20T00:00:00Z", category: "rejection" },
    { job_id: null, kind: "rejection", received_at: "2026-11-29T00:00:00Z", category: "rejection" },
  ];
  const events = [
    { job_id: "a", kind: "interview", at: "2026-11-12T00:00:00Z" },
    { job_id: "d", kind: "rejected", at: "2026-11-30T00:00:00Z" },
  ];
  const s = rejectionStats({ jobs, mail, events, now });

  it("counts each rejected application once, at the employer's message, an offer never", () => {
    expect(s.total).toBe(3);
    expect(s.recent.map((r) => r.job_id)).toEqual(["d", "b", "a"]);
    expect(s.recent.find((r) => r.job_id === "a")?.at).toBe("2026-11-21T00:00:00Z");
  });
  it("tells a rejection after interview and a withdrawn job apart", () => {
    expect(s.afterInterview).toBe(1);
    expect(s.positionsClosed).toBe(1);
  });
  it("counts the messages filed under no application, and the days after applying", () => {
    expect(s.unplaced).toBe(1);
    expect(s.medianDaysAfterApplying).toBe(18);
    expect(s.last7).toBe(2);
    expect(s.byWeek.reduce((a, w) => a + w.n, 0)).toBe(3);
  });
});
