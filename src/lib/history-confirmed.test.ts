// Vanguard final release verification: the history confirmed once with its exceptions (history.mjs, the standing answer
// "employers not on your resume") settles the panel's questions as it settles the engine's, so the member is never asked
// again what they already said once.
import { describe, expect, it } from "vitest";
import * as A from "./answerpath";
import * as Q from "./questionnaire";

const job = (id: string, company: string, ...items: string[]) => ({
  id,
  company,
  last_error: `Filled 9 fields. Stopped before clicking: ${items.join("; ")}`,
  status: "needs_help",
  help_reason: "incomplete",
  applied_at: null,
  confirm_state: null,
});
const jobs = [
  job("1", "Acme Parts", "Have you ever been employed by Acme Parts or any of its companies?"),
  job("2", "Gamma Freight", "Have you ever worked for Gamma Freight?"),
];
const profileWith = (value: string | null) => ({
  resume_text: "EXPERIENCE\nCashier | Echo Retail | 2021 - Present\n",
  citizenship: "United States",
  standing_answers: value === null ? null : { unlisted_employers: { value, at: A.GROUP_WORDING_AT } },
});
const said = { resume_complete: "No" };
const priorItems = (q: ReturnType<typeof Q.buildQuestionnaire>) =>
  q.groups.filter((g) => g.key === "statement:resume_complete" || /employed|worked/.test(g.key)).reduce((n, g) => n + g.blocks, 0);

describe("the history confirmed once reaches the panel's question list", () => {
  it("reads the standing answer as the engine does: none, none with exceptions; not sure or a bare list confirms nothing", () => {
    expect(Q.confirmedHistory(profileWith("none"))).toEqual({ employers: [], at: A.GROUP_WORDING_AT });
    expect(Q.confirmedHistory(profileWith("none other: Gamma Freight; Beta Foods"))?.employers).toEqual(["Gamma Freight", "Beta Foods"]);
    expect(Q.confirmedHistory(profileWith("unsure"))).toBeNull();
    expect(Q.confirmedHistory(profileWith("Gamma Freight"))).toBeNull();
    // Nothing said (or said with no time): the owner's default of 5 Dec 2026, "none" from GROUP_WORDING_AT, unless the
    // person said their resume does NOT list every employer.
    const assumed = { employers: [], at: A.GROUP_WORDING_AT, assumed: true };
    expect(Q.confirmedHistory(profileWith(null))).toEqual(assumed);
    expect(Q.confirmedHistory({ standing_answers: { unlisted_employers: { value: "none" } } })).toEqual(assumed);
    expect(Q.confirmedHistory(profileWith(null), { resume_complete: "No" })).toBeNull();
    expect(Q.confirmedHistory(profileWith(null), { resume_complete: "Yes" })).toEqual(assumed);
    // The person's own answer wins over the default, whatever their statement.
    expect(Q.confirmedHistory(profileWith("unsure"), {})).toBeNull();
    expect(Q.confirmedHistory(profileWith("none"), { resume_complete: "No" })).toEqual({ employers: [], at: A.GROUP_WORDING_AT });
  });
  it("the default reaches the question list as the engine's deduce reads it; the person's No or unsure leave it theirs", () => {
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith(null) }))).toBe(0);
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith(null), statements: said }))).toBe(2);
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith("unsure") }))).toBe(2);
    // An older Yes (before the group wording) is widened by the default, as history.mjs withExceptions does.
    const older = { statements: { resume_complete: "Yes" }, statementTimes: { resume_complete: "2026-11-01T00:00:00Z" } };
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith(null), ...older }))).toBe(0);
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith("unsure"), ...older }))).toBe(1);
  });
  it("'none' settles every prior-employment question; an employer listed stays the person's; 'not sure' settles none", () => {
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith("unsure"), statements: said }))).toBe(2);
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith("none"), statements: said }))).toBe(0);
    expect(priorItems(Q.buildQuestionnaire({ jobs, answers: [], profile: profileWith("none other: Gamma Freight"), statements: said }))).toBe(1);
  });
});
