import { describe, expect, it } from "vitest";
import {
  checkTimes,
  checkWeeklyHours,
  clockLabel,
  defaultWeeklyHours,
  isClockValue,
  parseClockTime,
  parseWeeklyHours,
  timesLabel,
} from "./availability-input";

const ok = (input: string) => {
  const p = parseClockTime(input);
  return p.kind === "ok" ? `${p.value} ${p.label}` : p.kind;
};

describe("clock times typed any way", () => {
  it("reads the beta tester's own words and the common spellings", () => {
    expect(ok("730a")).toBe("07:30 7:30 AM");
    expect(ok("800p")).toBe("20:00 8:00 PM");
    expect(ok("7:30am")).toBe("07:30 7:30 AM");
    expect(ok("7.30 AM")).toBe("07:30 7:30 AM");
    expect(ok("0730")).toBe("07:30 7:30 AM");
    expect(ok("19:30")).toBe("19:30 7:30 PM");
    expect(ok("8p")).toBe("20:00 8:00 PM");
    expect(ok("8 P.M.")).toBe("20:00 8:00 PM");
    expect(ok("8:00 pm")).toBe("20:00 8:00 PM");
    expect(ok("noon")).toBe("12:00 12:00 PM");
    expect(ok("Midnight")).toBe("00:00 12:00 AM");
    expect(ok("12a")).toBe("00:00 12:00 AM");
    expect(ok("12p")).toBe("12:00 12:00 PM");
    expect(ok("1230p")).toBe("12:30 12:30 PM");
    expect(ok("1930")).toBe("19:30 7:30 PM");
    expect(ok("00:15")).toBe("00:15 12:15 AM");
    expect(ok("7 30 pm")).toBe("19:30 7:30 PM");
    expect(ok("19:30pm")).toBe("19:30 7:30 PM");
    expect(ok("9 o'clock pm")).toBe("21:00 9:00 PM");
  });
  it("never guesses morning or evening: a bare 1-12 offers both", () => {
    for (const s of ["7", "730", "7:30", "12"]) {
      const p = parseClockTime(s);
      expect(p.kind).toBe("ambiguous");
    }
    const p = parseClockTime("7:30");
    expect(p.kind === "ambiguous" ? p.options.map((o) => o.label) : null).toEqual([
      "7:30 AM",
      "7:30 PM",
    ]);
    const twelve = parseClockTime("12");
    expect(twelve.kind === "ambiguous" ? twelve.options.map((o) => o.value) : null).toEqual([
      "00:00",
      "12:00",
    ]);
  });
  it("gives a hint, not a value, for what is not a time", () => {
    for (const s of [
      "25:00",
      "7:60",
      "7:5",
      "13am",
      "0am",
      "abc",
      "a",
      "morning",
      "24:00",
      "123456",
    ]) {
      const p = parseClockTime(s);
      expect(p.kind, s).toBe("bad");
      expect(p.kind === "bad" ? p.hint : "").toMatch(/7:30 AM/);
    }
    expect(parseClockTime("   ").kind).toBe("empty");
  });
  it("shows a stored time in 12-hour words, and nothing for anything else", () => {
    expect(clockLabel("07:30")).toBe("7:30 AM");
    expect(clockLabel("00:00")).toBe("12:00 AM");
    expect(clockLabel("12:05")).toBe("12:05 PM");
    expect(clockLabel("23:59")).toBe("11:59 PM");
    expect(clockLabel("7:30")).toBe("");
    expect(clockLabel(undefined)).toBe("");
    expect(isClockValue("20:00")).toBe(true);
    expect(isClockValue("8:00 PM")).toBe(false);
  });
  it("checks the start and end pair: either may be empty; the same time twice stops saving", () => {
    expect(checkTimes("730a", "800p")).toMatchObject({
      valid: true,
      times: { earliest: "07:30", latest: "20:00" },
    });
    expect(checkTimes("", "8p")).toMatchObject({ valid: true, times: { latest: "20:00" } });
    expect(checkTimes("", "").valid).toBe(true);
    expect(checkTimes("", "").times).toBeUndefined();
    // An overnight window (start in the evening, end the next morning) is the person's to say.
    expect(checkTimes("10p", "6a")).toMatchObject({
      valid: true,
      times: { earliest: "22:00", latest: "06:00" },
    });
    expect(checkTimes("7", "8p").valid).toBe(false);
    expect(checkTimes("7a", "xyz").valid).toBe(false);
    const same = checkTimes("8a", "08:00");
    expect(same.valid).toBe(false);
    expect(same.hint).toMatch(/same time/);
    expect(timesLabel({ earliest: "07:30", latest: "20:00" })).toBe("7:30 AM to 8:00 PM");
    expect(timesLabel({ latest: "20:00" })).toBe("until 8:00 PM");
    expect(timesLabel(null)).toBe("");
  });
});

describe("hours a week", () => {
  it("reads 40, 40 hrs, 40h and friends", () => {
    for (const s of [
      "40",
      "40 hrs",
      "40h",
      "40 hours",
      "40hr",
      " 40 ",
      "40 hrs/week",
      "40 a week",
      "about 40",
      "40+",
    ])
      expect(parseWeeklyHours(s), s).toEqual({ kind: "ok", value: 40 });
    expect(parseWeeklyHours("").kind).toBe("empty");
  });
  it("brings a number inside 1-80 and says so, never silently", () => {
    expect(parseWeeklyHours("90")).toEqual({
      kind: "ok",
      value: 80,
      note: expect.stringMatching(/most.*80/),
    });
    expect(parseWeeklyHours("0")).toEqual({
      kind: "ok",
      value: 1,
      note: expect.stringMatching(/fewest.*1/),
    });
    expect(parseWeeklyHours("37.5")).toEqual({
      kind: "ok",
      value: 38,
      note: "Rounded to 38 hours.",
    });
  });
  it("points a time of day typed here to the time boxes", () => {
    for (const s of ["7:30", "730a", "8pm", "8 p.m.", "noon"]) {
      const p = parseWeeklyHours(s);
      expect(p.kind, s).toBe("bad");
      expect(p.kind === "bad" ? p.hint : "").toMatch(/not a time of day/);
    }
    expect(parseWeeklyHours("lots")).toEqual({
      kind: "bad",
      hint: "Type a number of hours, like 40.",
    });
  });
  it("reads the pair: a range in one box fills both; one box alone, or the wrong way round, stops saving", () => {
    expect(checkWeeklyHours("30", "40 hrs")).toMatchObject({
      valid: true,
      hours: { min: 30, max: 40 },
      minText: "30",
      maxText: "40",
    });
    expect(checkWeeklyHours("", "")).toMatchObject({ valid: true, minText: "", maxText: "" });
    expect(checkWeeklyHours("", "").hours).toBeUndefined();
    expect(checkWeeklyHours("30-40", "")).toMatchObject({
      valid: true,
      hours: { min: 30, max: 40 },
      minText: "30",
      maxText: "40",
    });
    expect(checkWeeklyHours("", "40 to 30 hours")).toMatchObject({
      valid: true,
      hours: { min: 30, max: 40 },
    });
    expect(checkWeeklyHours("30", "100")).toMatchObject({
      valid: true,
      hours: { min: 30, max: 80 },
      maxText: "80",
      maxNote: expect.stringMatching(/80/),
    });
    const one = checkWeeklyHours("30", "");
    expect(one.valid).toBe(false);
    expect(one.hint).toMatch(/both boxes/);
    const back = checkWeeklyHours("40", "30");
    expect(back.valid).toBe(false);
    expect(back.hint).toMatch(/more than/);
    const time = checkWeeklyHours("7:30", "40");
    expect(time.valid).toBe(false);
    expect(time.minNote).toMatch(/not a time of day/);
    expect(time.minText).toBe("7:30");
  });
  it("fills in full-time and part-time hours only from what the person said", () => {
    expect(defaultWeeklyHours({ full_time: true })).toEqual({ min: 40, max: 40 });
    expect(defaultWeeklyHours({ full_time: true, part_time: true })).toEqual({ min: 40, max: 40 });
    expect(defaultWeeklyHours({ full_time: false, part_time: true })).toEqual({ min: 20, max: 30 });
    expect(defaultWeeklyHours({ full_time: false, part_time: false })).toBeNull();
    expect(defaultWeeklyHours({})).toBeNull();
  });
});
