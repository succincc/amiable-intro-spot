import { describe, expect, it } from "vitest";

import { shapeQueueWatch } from "./opswatch";

describe("shapeQueueWatch", () => {
  const body = {
    v: 1,
    mine: { employer_records: 3 },
    watchdog: {
      eligible: 30,
      headline: "requeue_loop: 6 of 30",
      by_class: { requeue_loop: 6 },
      ids: { "left-in-hand": ["x"] },
    },
    daily: { totals: { sent: 1 } },
    maintenance: { entries: [{ id: "scheduler:health.yml", severity: "high" }] },
  };

  it("gives the watchdog and the day's figures to the person, the registry to the owner only, never ids", () => {
    const member = shapeQueueWatch(structuredClone(body), false);
    expect(member.ready).toBe(true);
    expect(member.watchdog?.["headline"]).toBe("requeue_loop: 6 of 30");
    expect(member.watchdog && "ids" in member.watchdog).toBe(false);
    expect(member.daily).toEqual({ totals: { sent: 1 } });
    expect(member.maintenance).toBeNull();
    expect(shapeQueueWatch(structuredClone(body), true).maintenance).toEqual(body.maintenance);
  });

  it("says when nothing is kept yet, without inventing a count", () => {
    for (const b of [null, {}, { mine: {} }, [], "x"]) {
      const r = shapeQueueWatch(b, true);
      expect(r.ready).toBe(false);
      expect(r.watchdog).toBeNull();
      expect(r.note).toMatch(/Not counted yet/);
    }
  });
});
