import { describe, expect, it } from "vitest";

import {
  alreadySetUp,
  move,
  patchFor,
  prefill,
  RETIRED_STEPS,
  STEP_IDS,
  stepAfter,
  stepForMissing,
  STEPS,
  stepsFor,
  type FlowState,
} from "@/lib/onboardflow";
import { HOME_MISSING, WORK_AUTH_QUESTIONS } from "@/lib/journey";
import { setupFixFor } from "@/lib/setupfix";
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

describe("the 17-step onboarding", () => {
  it("has the owner's 17 steps in order, the optional ones marked", () => {
    expect(STEP_IDS).toHaveLength(17);
    expect(STEP_IDS[0]).toBe("welcome");
    expect(STEP_IDS[16]).toBe("enter");
    expect(STEPS.filter((s) => s.optional).map((s) => s.id)).toEqual(["boards", "ai"]);
  });
  it("the first beta tester's pass: no Calendar and calls, no introduction, the U.S. questions before the foundation", () => {
    expect(STEP_IDS as string[]).not.toContain("calendar");
    expect(STEP_IDS as string[]).not.toContain("intro");
    expect(STEP_IDS.indexOf("work_auth")).toBe(STEP_IDS.indexOf("foundation") - 1);
    expect(stepOfUses("work_auth")).toEqual(["workAuthState", "confirmWorkAuthorization"]);
    expect(stepAfter("gmail")).toBe("boards");
    expect(stepAfter("enter")).toBeNull();
    // A record saved on a retired step resumes where it was, never on the first step.
    expect(RETIRED_STEPS).toEqual({ calendar: "review", intro: "enter" });
  });
  it("the review offers the step that collects each thing START still needs", () => {
    expect(stepForMissing("resume", "a resume")).toBe("resume");
    expect(stepForMissing("email", "a connected Gmail account")).toBe("gmail");
    expect(stepForMissing("preferences", "at least one job title to look for")).toBe("search_mode");
    expect(stepForMissing("preferences", HOME_MISSING)).toBe("home");
    expect(stepForMissing("confirm", WORK_AUTH_QUESTIONS.work_authorized)).toBe("work_auth");
    expect(stepForMissing("confirm", WORK_AUTH_QUESTIONS.needs_sponsorship)).toBe("work_auth");
    for (const m of ["your full name", "your email address", "your phone number"])
      expect(stepForMissing("confirm", m)).toBe("contact");
    expect(stepForMissing("confirm", "2 facts we would otherwise assume for you")).toBe(
      "foundation",
    );
    expect(stepForMissing("account", "the owner's approval")).toBeNull();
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
    expect(stepsFor("new_things", { workAuthOpen: 1 })).toEqual([
      "search_mode",
      "work_auth",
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

const stepOfUses = (id: string) => STEPS.find((s) => s.id === id)?.uses;

/** fakeDb with the review's record of the two U.S. questions (review_marks), as START reads them. */
function withMarks(
  db: ReturnType<typeof fakeDb>,
  marks: Array<{ item: string; state: string; value: string }>,
) {
  return {
    ...db,
    from: (t: string) =>
      t === "review_marks"
        ? { select: () => ({ in: () => ({ limit: async () => ({ data: marks, error: null }) }) }) }
        : db.from(t),
  };
}

describe("the work authorization step (the first beta tester: asked on Home after onboarding)", () => {
  const row = {
    onboarding_path: "full",
    onboarding_step: "work_auth",
    onboarding_done: STEP_IDS.slice(0, STEP_IDS.indexOf("work_auth")),
  };
  it("Continue waits for both answers as the person's own; a former default is not one", async () => {
    const db = withMarks(
      fakeDb({ profile: { work_authorized: "Yes", needs_sponsorship: "No" }, row }),
      [{ item: "fact:work_authorized", state: "confirmed", value: "Yes" }],
    );
    const r = await saveStep(db, { step: "work_auth", action: "continue" });
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.message).toMatch(/Answer both questions/);
    // Nothing is written through the flow: the answers are saved by confirmWorkAuthorization.
    expect(
      await saveStep(db, {
        step: "work_auth",
        action: "continue",
        values: { work_authorized: "Yes" },
      }),
    ).toMatchObject({ ok: false });
    expect(db.tables.member_setup.onboarding_step).toBe("work_auth");
  });
  it("both answered: Continue moves on to the foundation questions", async () => {
    const db = withMarks(
      fakeDb({ profile: { work_authorized: "No", needs_sponsorship: "Yes" }, row }),
      [
        { item: "fact:work_authorized", state: "confirmed", value: "No" },
        { item: "fact:needs_sponsorship", state: "confirmed", value: "Yes" },
      ],
    );
    const r = await saveStep(db, { step: "work_auth", action: "continue" });
    expect(r.ok).toBe(true);
    expect(db.tables.member_setup.onboarding_step).toBe("foundation");
  });
  it("an existing member with either question open gets it on the short path", async () => {
    const db = withMarks(
      fakeDb({
        profile: { full_name: "Alex", resume_text: "x".repeat(300) },
        search: { titles: ["Analyst"] },
      }),
      [],
    );
    expect((await getFlow(db)).steps.map((s) => s.id)).toEqual([
      "search_mode",
      "work_auth",
      "enter",
    ]);
  });
  it("a record saved on a retired step resumes on the step that replaced it", async () => {
    for (const [saved, want] of [
      ["calendar", "review"],
      ["intro", "enter"],
    ] as const) {
      const db = fakeDb({
        row: { onboarding_path: "full", onboarding_step: saved, onboarding_done: [] },
      });
      expect((await getFlow(db)).current).toBe(want);
    }
  });
});

describe("Home's setup list: each item's exact fix, never a generic Settings page (setupfix.ts)", () => {
  it("answers on Home what can be answered there, and sends the rest to the one place that resolves it", () => {
    expect(setupFixFor("confirm", WORK_AUTH_QUESTIONS.work_authorized)).toMatchObject({
      kind: "dialog",
      what: "work_auth",
    });
    expect(setupFixFor("confirm", WORK_AUTH_QUESTIONS.needs_sponsorship)).toMatchObject({
      kind: "dialog",
      what: "work_auth",
    });
    expect(setupFixFor("confirm", "your phone number")).toMatchObject({
      kind: "dialog",
      what: "contact",
    });
    expect(setupFixFor("preferences", HOME_MISSING)).toMatchObject({
      kind: "dialog",
      what: "home",
    });
    expect(setupFixFor("resume", "a resume")).toMatchObject({ kind: "dialog", what: "resume" });
    expect(setupFixFor("email", "a connected Gmail account")).toMatchObject({ kind: "gmail" });
    expect(setupFixFor("email", "the mailbox applications are sent as")).toMatchObject({
      kind: "gmail",
    });
    expect(setupFixFor("preferences", "at least one job title to look for")).toMatchObject({
      kind: "link",
      to: "/roles",
    });
    expect(setupFixFor("confirm", "1 fact we would otherwise assume for you")).toMatchObject({
      kind: "link",
      to: "/review",
    });
    expect(setupFixFor("account", "the owner's approval")).toBeNull();
    for (const [k, m] of [
      ["confirm", "your full name"],
      ["preferences", HOME_MISSING],
      ["resume", "a resume"],
    ] as const) {
      const f = setupFixFor(k, m);
      expect(f && "to" in f ? f.to : "").not.toBe("/settings");
    }
  });
});

import { yearsFromHistory, prefill as prefillYears } from "./onboardflow";
describe("years of experience from the work history", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  it("counts from the first start year to now, whatever the roles", () => {
    expect(yearsFromHistory([{ start_date: "2022" }, { start_date: "Jul 2020" }, { start_date: "2024-03" }], now)).toBe(6);
    expect(yearsFromHistory([], now)).toBeNull();
    expect(yearsFromHistory([{ start_date: "" }, { start_date: "Present" }], now)).toBeNull();
  });
  it("prefills only where the person has not said", () => {
    expect(prefillYears({}, null, [{ start_date: "2020" }], now).background?.["years_experience"]).toBe(6);
    expect(prefillYears({ years_experience: 3 }, null, [{ start_date: "2020" }], now).background?.["years_experience"]).toBe(3);
  });
});
