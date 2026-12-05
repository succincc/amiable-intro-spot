import { describe, expect, it } from "vitest";
import {
  availabilityComplete,
  normalizeAvailability,
  waitsOnAvailability,
} from "./workavailability";

describe("work availability", () => {
  it("keeps only the known parts, in their own order", () => {
    expect(
      normalizeAvailability({
        days: ["Friday", "mon", "xyz"],
        shifts: ["evening", "MORNING", "lunch"],
        hours: { min: 30, max: 40 },
        overtime: true,
        travel: "some",
        extra: 1,
      }),
    ).toEqual({
      days: ["mon", "fri"],
      shifts: ["morning", "evening"],
      hours: { min: 30, max: 40 },
      overtime: true,
      travel: "some",
    });
    expect(normalizeAvailability({ hours: { min: 50, max: 10 }, travel: "always" })).toEqual({});
  });
  it("keeps a start and end time only as a 24-hour HH:MM, and drops the same time twice", () => {
    expect(normalizeAvailability({ times: { earliest: "07:30", latest: "20:00" } })).toEqual({
      times: { earliest: "07:30", latest: "20:00" },
    });
    expect(normalizeAvailability({ times: { latest: "20:00", earliest: "7:30 AM" } })).toEqual({
      times: { latest: "20:00" },
    });
    expect(normalizeAvailability({ times: { earliest: "08:00", latest: "08:00" } })).toEqual({});
    expect(normalizeAvailability({ times: { earliest: "25:00" } })).toEqual({});
    expect(normalizeAvailability({ times: "7-8" })).toEqual({});
  });
  it("needs a day and a time of day to be complete", () => {
    expect(availabilityComplete({ days: ["mon"], shifts: ["morning"] })).toBe(true);
    expect(availabilityComplete({ days: ["mon"] })).toBe(false);
    expect(availabilityComplete(null)).toBe(false);
  });
  it("reads a parked posting's note for a question about when the person can work, not a start date", () => {
    expect(
      waitsOnAvailability(
        "Filled 7 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: what days are you available to work? any day monday tuesday ; what times are you available to work?",
      ),
    ).toBe(true);
    expect(
      waitsOnAvailability(
        "Filled 3 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: when are you available to start?",
      ),
    ).toBe(false);
    expect(
      waitsOnAvailability(
        "Filled 14 fields, then the portal refused to move past this screen over: Have you previously worked for Acme?",
      ),
    ).toBe(false);
  });
});

describe("saving work availability", () => {
  // A stand-in for the person's own profile row: what is read, and every update sent.
  function fakeDb(row: Record<string, unknown> | null, opts: { probeError?: boolean } = {}) {
    const updates: Record<string, unknown>[] = [];
    const db = {
      from: () => ({
        select: () => ({
          limit: async () =>
            opts.probeError
              ? { data: null, error: { message: "no column" } }
              : { data: row ? [row] : [], error: null },
        }),
        update: (v: Record<string, unknown>) => ({
          eq: async () => {
            updates.push(v);
            return { error: null };
          },
        }),
      }),
    };
    return { db, updates };
  }
  it("keeps a draft unconfirmed before the first Confirm, even before a day is picked", async () => {
    const { saveWorkAvailability } = await import("./workavailability.server");
    const { db, updates } = fakeDb({ work_availability: null, work_availability_at: null });
    const res = await saveWorkAvailability(db, {
      days: ["mon"],
      shifts: [],
      times: { earliest: "07:30" },
      draft: true,
    });
    expect(res).toEqual({ ok: true, confirmed: false });
    expect(updates).toEqual([
      { work_availability: { days: ["mon"], shifts: [], times: { earliest: "07:30" } } },
    ]);
  });
  it("confirms on Confirm, and once confirmed every change is confirmed (and needs a day and a time of day)", async () => {
    const { saveWorkAvailability } = await import("./workavailability.server");
    const first = fakeDb({ work_availability: null, work_availability_at: null });
    expect(await saveWorkAvailability(first.db, { days: ["mon"], shifts: ["morning"] })).toEqual({
      ok: true,
      confirmed: true,
    });
    expect(first.updates[0]).toMatchObject({
      work_availability: { days: ["mon"], shifts: ["morning"] },
      work_availability_at: expect.any(String),
    });
    const later = fakeDb({
      work_availability: { days: ["mon"], shifts: ["morning"] },
      work_availability_at: "2026-12-01T00:00:00Z",
    });
    expect(
      await saveWorkAvailability(later.db, {
        days: ["mon", "tue"],
        shifts: ["morning"],
        draft: true,
      }),
    ).toEqual({ ok: true, confirmed: true });
    expect(later.updates[0]).toHaveProperty("work_availability_at");
    const emptied = fakeDb({
      work_availability: { days: ["mon"], shifts: ["morning"] },
      work_availability_at: "2026-12-01T00:00:00Z",
    });
    expect(
      (await saveWorkAvailability(emptied.db, { days: [], shifts: ["morning"], draft: true })).ok,
    ).toBe(false);
    expect(emptied.updates).toEqual([]);
    const off = fakeDb(null, { probeError: true });
    expect(
      (await saveWorkAvailability(off.db, { days: ["mon"], shifts: ["morning"], draft: true })).ok,
    ).toBe(false);
  });
});
