import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript modules, no declarations
import { gateReady } from "../../noticecheck.mjs";

// The notices gate is judged again only after the daily catch-up (the first
// reading in the 07:00 UTC hour) has had its chance since the publish that
// carries it: a message past its 72 hours is recorded by that catch-up only.
describe("the notices gate after the catch-up", () => {
  const at = (s: string) => Date.parse(s);
  it("is too early before the first whole 07:00 UTC hour after the publish, and ready after it", () => {
    const g = (pub: string, now: string) => gateReady({ publishedAt: pub, now: at(now) });
    expect(g("2026-12-01T12:00:00Z", "2026-12-02T06:59:00Z")).toMatchObject({
      ready: false,
      after: "2026-12-02T08:00:00.000Z",
    });
    expect(g("2026-12-01T12:00:00Z", "2026-12-02T08:00:00Z")).toMatchObject({ ready: true });
    expect(g("2026-12-01T05:00:00Z", "2026-12-01T08:30:00Z")).toMatchObject({
      ready: true,
      after: "2026-12-01T08:00:00.000Z",
    });
    // Published inside the hour: that hour's reading may have run before it; the next day's counts.
    expect(g("2026-12-01T07:20:00Z", "2026-12-01T09:00:00Z")).toMatchObject({
      ready: false,
      after: "2026-12-02T08:00:00.000Z",
    });
  });
  it("counts the rows the catch-up recorded (over 72 hours after their message) and says so without a publish time", () => {
    const rows = [
      { received_at: "2026-11-20T00:00:00Z", recorded_at: "2026-12-01T07:10:00Z" },
      { received_at: "2026-12-01T01:00:00Z", recorded_at: "2026-12-01T01:30:00Z" },
    ];
    const r = gateReady({ rows, now: at("2026-12-01T09:00:00Z") });
    expect([r.known, r.ready, r.byCatchUp, new Date(r.lastCatchUp).toISOString()]).toEqual([
      false,
      null,
      1,
      "2026-12-01T07:10:00.000Z",
    ]);
  });
});
