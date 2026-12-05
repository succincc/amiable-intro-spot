// The owner's decisions of 5 Dec 2026 (after the first beta tester), on the panel's side: the answers every member is
// taken to have given until they change them in Profile (standing.ts STANDING_DEFAULTS), held to the engine's
// (standingdefaults.mjs, standing.mjs, history.mjs, eligibility.mjs). Missing: the default; the person's own: theirs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { foundationAsked } from "./foundation.server";
import { actionableKeys } from "./questionsbadge.server";
import * as Q from "./questionnaire";
import { correctionEntry } from "./review";
import * as S from "./standing";

// @ts-expect-error -- the engine's own JavaScript, read as it is
const engineDefaults = await import("../../standingdefaults.mjs");
// @ts-expect-error -- the engine's own JavaScript, read as it is
const engineStanding = await import("../../standing.mjs");
// @ts-expect-error -- the engine's own JavaScript, read as it is
const engineHistory = await import("../../history.mjs");
// @ts-expect-error -- the engine's own JavaScript, read as it is
const eligibility = await import("../../eligibility.mjs");

const AT = "2026-12-05T00:00:00Z";
const own = (o: Record<string, string>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v, at: AT }]));
const ALL = Object.keys(S.STANDING_DEFAULTS) as S.StandingKey[];

describe("the owner's defaults, the panel's copy against the engine's", () => {
  it("are the same answers from the same time", () => {
    expect(S.STANDING_DEFAULTS).toEqual({ ...engineDefaults.STANDING_DEFAULTS });
    expect(S.STANDING_DEFAULT_AT).toBe(engineDefaults.STANDING_DEFAULT_AT);
    expect(S.DOB_DERIVED_KEYS).toEqual([...engineDefaults.DOB_DERIVED_KEYS]);
    expect(S.STANDING_DEFAULTS).toMatchObject({
      unlisted_employers: "none",
      relative_employers: "unsure",
      relative_former_employers: "unsure",
      contact_employers: "unsure",
      ai_screening: "Yes",
      future_roles: "Yes",
      interview_recording: "Yes",
      accuracy_attestation: "Yes",
      how_heard: "Company website",
    });
  });

  it("missing reads as the default; the person's own answer wins; both sides alike", () => {
    const cases: Array<{ standing_answers?: unknown; statements?: Record<string, string> }> = [
      {},
      { standing_answers: own({ unlisted_employers: "unsure", relative_employers: "none other: Acme" }) },
      { standing_answers: own({ ai_screening: "No", how_heard: "LinkedIn", future_roles: "No" }) },
      { statements: { resume_complete: "No" } },
      { standing_answers: { unlisted_employers: { value: "none" } } }, // no time: not an answer
    ];
    for (const p of cases) {
      const engine = engineStanding.standingWithDefaults(p);
      for (const key of ALL) {
        const panel = S.effectiveStanding(p.standing_answers, key, p.statements);
        expect([key, panel?.value ?? null, panel?.assumed ?? null]).toEqual([
          key,
          engine[key]?.value ?? null,
          engine[key] ? engine[key].assumed === true : null,
        ]);
      }
    }
    expect(S.effectiveStanding({}, "ai_screening")).toEqual({ value: "Yes", at: S.STANDING_DEFAULT_AT, assumed: true });
    expect(S.effectiveStanding(own({ ai_screening: "No" }), "ai_screening")).toEqual({ value: "No", at: AT, assumed: false });
    expect(S.effectiveStanding({}, "unlisted_employers", { resume_complete: "No" })).toBeNull();
    expect(S.effectiveStanding({}, "drug_screen")).toBeNull();
  });

  it("(a) none counts as the complete-history statement Yes from GROUP_WORDING_AT, as history.mjs reads it", () => {
    const p = { resume_text: "Clerk, Gamma Stores, 2020 - Present" };
    expect(Q.confirmedHistory(p)).toEqual({ employers: [], at: "2026-11-30T14:00:00Z", assumed: true });
    expect(engineHistory.historyWithExceptions(p)).toEqual({ employers: [], at: "2026-11-30T14:00:00Z", assumed: true });
    const h = Q.withHistory(p, {}, {});
    expect([h.statements["resume_complete"], h.statementTimes["resume_complete"]]).toEqual(["Yes", "2026-11-30T14:00:00Z"]);
    // Said otherwise: nothing assumed, on either side.
    expect(Q.withHistory(p, { resume_complete: "No" }, {}).statements).toEqual({ resume_complete: "No" });
    expect(engineHistory.historyWithExceptions({ ...p, statements: { resume_complete: "No" } })).toBeNull();
    const unsure = { ...p, standing_answers: own({ unlisted_employers: "unsure" }) };
    expect([Q.confirmedHistory(unsure), engineHistory.historyWithExceptions(unsure)]).toEqual([null, null]);
  });

  it("(b) relatives: unsure never settles a relatives question; the person's none, or the older statement No, does", () => {
    expect(Q.relativesSettled({}, {})).toBe(false);
    expect(Q.relativesSettled({ standing_answers: own({ relative_employers: "none" }) }, {})).toBe(true);
    expect(Q.relativesSettled({ standing_answers: own({ relative_employers: "unsure" }) }, { relatives: "No" })).toBe(false);
    expect(Q.relativesSettled({ standing_answers: own({ relative_employers: "none other: Acme" }) }, {})).toBe(false);
    expect(Q.relativesSettled({}, { relatives: "No" })).toBe(true);
  });

  it("is never asked: not in Confirm these once, not counted in the badge; the age only while no date of birth is on file", () => {
    for (const key of ALL) expect([key, S.standingAskable(key)]).toEqual([key, false]);
    expect(S.standingAskable("drug_screen")).toBe(true);
    expect([S.standingAskable("age_21"), S.standingAskable("age_21", { dobOnFile: true })]).toEqual([true, false]);
    expect(foundationAsked("standing:how_heard")).toBe(false);
    const keys = actionableKeys({
      workAuth: null,
      availabilityConfirmedAt: null,
      availabilityRead: false,
      standing: [
        { key: "ai_screening", value: null, askable: false },
        { key: "unlisted_employers", value: null, askable: false },
        { key: "drug_screen", value: null, askable: true },
      ],
      reviewEntries: null,
      remaining: [{ ask: "standing:ai_screening" }, { ask: "standing:drug_screen" }],
    });
    expect(keys).toEqual(["standing:drug_screen"]);
  });

  it("21 or older from the date of birth at the time of answering, as the engine's eligibility.mjs", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    expect(S.age21FromBirth("12/05/2005", now)).toBe("Yes");
    expect(S.age21FromBirth("12/06/2005", now)).toBe("No");
    expect(S.age21FromBirth("1990-01-02", now)).toBe("Yes");
    expect(S.age21FromBirth("", now)).toBeNull();
    expect(S.age21FromBirth("not a date", now)).toBeNull();
    for (const dob of ["12/05/2005", "12/06/2005", "1990-01-02", "2010-06-01", "02/29/2004"]) {
      const age = eligibility.ageFrom(dob, now);
      expect([dob, S.age21FromBirth(dob, now)]).toEqual([dob, age === null ? null : age >= 21 ? "Yes" : "No"]);
    }
  });

  it("is disclosed where a member asks for an account, in one line naming the four consents", () => {
    for (const w of ["automated tools", "other roles", "record your interviews", "true", "Profile"])
      expect(S.SIGNUP_CONSENT_LINE).toContain(w);
    const page = readFileSync(new URL("../routes/index.tsx", import.meta.url), "utf8");
    expect(page).toMatch(/\{mode === "up" \? <p className="text-xs text-muted-foreground">\{SIGNUP_CONSENT_LINE\}<\/p> : null\}/);
    expect(S.EMPLOYMENT_DEFAULTS_NOTE).toBe(
      "ApplyNow assumes your résumé lists every employer you have worked for, and answers 'unsure' about where relatives and contacts work. Change these if they are not right for you.",
    );
  });
});

describe("a confirm card's answer can be corrected on the page it was given", () => {
  it("a fact or a statement already answered is the item it was; anything else is not", () => {
    const fact = correctionEntry("fact:can_background_check", { can_background_check: "No" });
    expect(fact).toMatchObject({ source: "fact", profileField: "can_background_check", onFile: "No", options: ["Yes", "No"] });
    expect(correctionEntry("statement:terminated", null)).toMatchObject({ source: "statement", statement: "terminated", options: ["Yes", "No"] });
    expect(correctionEntry("statement:other_citizenship", null)?.sensitive).toBe(true);
    expect(correctionEntry("fact:no_such_fact", null)).toBeNull();
    expect(correctionEntry("q:have you worked here", null)).toBeNull();
  });
});
