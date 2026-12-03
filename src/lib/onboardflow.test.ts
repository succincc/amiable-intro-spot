import { describe, expect, it } from "vitest";

import {
  alreadySetUp,
  move,
  patchFor,
  prefill,
  STEP_IDS,
  STEPS,
  stepsFor,
  type FlowState,
} from "@/lib/onboardflow";
import { getFlow, saveStep, setIntro } from "@/lib/onboardflow.server";
// @ts-expect-error plain JavaScript fixtures
import { fakeDb } from "../../loadtest/roles/fakedb.mjs";

const start: FlowState = {
  path: "full",
  step: "welcome",
  done: [],
  skipped: [],
  completedAt: null,
};

describe("the 18-step onboarding", () => {
  it("has the owner's 18 steps in order, the optional ones marked", () => {
    expect(STEP_IDS).toHaveLength(18);
    expect(STEP_IDS[0]).toBe("welcome");
    expect(STEP_IDS[17]).toBe("enter");
    expect(STEPS.filter((s) => s.optional).map((s) => s.id)).toEqual(["boards", "ai", "calendar"]);
  });
  it("Continue, Back, Skip (optional only), Save and Exit, and a jump back", () => {
    let s = start;
    const steps = STEP_IDS;
    const go = (a: Parameters<typeof move>[1], t?: string) => {
      const m = move(s, a, steps, t);
      if (!m.ok) throw new Error(m.message);
      s = m.state;
    };
    go("continue");
    expect(s.step).toBe("contact");
    expect(move(s, "skip", steps).ok).toBe(false);
    go("back");
    expect(s.step).toBe("welcome");
    expect(move(s, "goto", steps, "pay").ok).toBe(false);
    while (s.step !== "boards") go("continue");
    go("skip");
    expect(s.skipped).toEqual(["boards"]);
    expect(s.step).toBe("ai");
    go("exit");
    expect(s.step).toBe("ai");
    go("goto", "contact");
    expect(s.step).toBe("contact");
    while ((s.step as string) !== "enter") go("continue");
    expect(s.completedAt).toBeNull();
    go("continue");
    expect(s.completedAt).not.toBeNull();
  });
  it("an existing member's path: only the new things, never the whole flow", () => {
    expect(alreadySetUp({ resume: true, titles: 3, name: true })).toBe(true);
    expect(alreadySetUp({ resume: false, titles: 3, name: true })).toBe(false);
    expect(stepsFor("new_things")).toEqual(["search_mode", "enter"]);
    expect(stepsFor("new_things", { foundationOpen: 2 })).toEqual([
      "search_mode",
      "foundation",
      "enter",
    ]);
  });
  it("writes only a step's own fields; protected answers are refused, blanks are never written", () => {
    expect(patchFor("contact", { full_name: "  Alex  Example ", phone: "" })).toEqual({
      ok: true,
      patch: { profile: { full_name: "Alex Example" }, search: {} },
    });
    expect(patchFor("foundation", { work_authorized: "Yes" }).ok).toBe(false);
    expect(patchFor("contact", { needs_sponsorship: "No" }).ok).toBe(false);
    expect(patchFor("contact", { salary_min: 1 }).ok).toBe(false);
    expect(patchFor("pay", { salary_min: "$70,000" })).toEqual({
      ok: true,
      patch: { profile: { salary_min: 70000 }, search: {} },
    });
    expect(patchFor("employment_types", { employment_types: ["Full time", "bogus"] })).toEqual({
      ok: true,
      patch: { profile: {}, search: { employment_types: ["full_time"] } },
    });
    expect(patchFor("distance", { remote_only: "yes" }).ok).toBe(false);
  });
  it("prefills from the record, never a protected answer", () => {
    const p = prefill(
      { full_name: "Alex", work_authorized: "Yes", salary_min: 50000, city: "" },
      { radius_miles: 25 },
    );
    expect(p.contact).toEqual({ full_name: "Alex" });
    expect(p.pay).toEqual({ salary_min: 50000 });
    expect(p.distance).toEqual({ radius_miles: 25 });
    expect(JSON.stringify(p)).not.toMatch(/work_authorized/);
  });
});

describe("progress saved on every step (resumes on another device)", () => {
  it("a new member starts at welcome; each step is saved before answering", async () => {
    const db = fakeDb({ profile: {}, search: {} });
    const f = await getFlow(db);
    expect(f.ready).toBe(true);
    expect(f.path).toBe("full");
    expect(f.current).toBe("welcome");
    const r = await saveStep(db, { step: "welcome", action: "continue" });
    expect(r.ok).toBe(true);
    expect(db.tables.member_setup.onboarding_step).toBe("contact");
    const r2 = await saveStep(db, {
      step: "contact",
      action: "exit",
      values: { full_name: "Alex Example" },
    });
    expect(r2.ok).toBe(true);
    expect(db.tables.profile.full_name).toBe("Alex Example");
    // "Another device": a fresh read lands on the same step.
    expect((await getFlow(db)).current).toBe("contact");
    // A stale device cannot move a step already moved on from.
    expect((await saveStep(db, { step: "welcome", action: "continue" })).ok).toBe(false);
  });
  it("the resume step needs a resume; the review step needs the authorization", async () => {
    const db = fakeDb({
      row: {
        onboarding_path: "full",
        onboarding_step: "resume",
        onboarding_done: ["welcome", "contact", "home"],
      },
    });
    expect((await saveStep(db, { step: "resume", action: "continue" })).ok).toBe(false);
    db.tables.member_setup.onboarding_step = "review";
    expect((await saveStep(db, { step: "review", action: "continue", values: {} })).ok).toBe(false);
  });
  it("an existing member gets the short path; the introduction is a one-time flag that can be shown again", async () => {
    const db = fakeDb({
      profile: { full_name: "Alex", resume_text: "x".repeat(300) },
      search: { titles: ["Analyst"] },
    });
    const f = await getFlow(db);
    expect(f.path).toBe("new_things");
    expect(f.steps.map((s) => s.id)).toEqual(["search_mode", "enter"]);
    const r = await saveStep(db, {
      step: "search_mode",
      action: "continue",
      values: { mode: "targeted" },
    });
    expect(r.ok).toBe(true);
    expect(db.tables.search_config.titles).toEqual(["Analyst"]);
    expect(db.tables.member_setup.onboarding_path).toBe("new_things");
    await setIntro(db, true);
    expect((await getFlow(db)).introSeen).toBe(true);
    await setIntro(db, false);
    expect((await getFlow(db)).introSeen).toBe(false);
  });
  it("without migration 20261213140000: not set up, nothing written", async () => {
    const db = fakeDb({ setup: false });
    expect((await getFlow(db)).ready).toBe(false);
    expect((await saveStep(db, { step: "welcome", action: "continue" })).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });
});

describe("the short path keeps the foundation step once reached", () => {
  it("answering the last open item on the foundation step does not bounce the member back", async () => {
    const db = fakeDb({
      profile: { full_name: "Alex", resume_text: "x".repeat(300) },
      search: { titles: ["Analyst"] },
      row: {
        onboarding_path: "new_things",
        onboarding_step: "foundation",
        onboarding_done: ["search_mode"],
      },
    });
    // No review client here: no open items are read, as after the last is answered.
    const f = await getFlow(db);
    expect(f.steps.map((s) => s.id)).toEqual(["search_mode", "foundation", "enter"]);
    expect(f.current).toBe("foundation");
    const r = await saveStep(db, { step: "foundation", action: "continue" });
    expect(r.ok).toBe(true);
    expect(db.tables.member_setup.onboarding_step).toBe("enter");
  });
});
