import { describe, expect, it } from "vitest";

import { fakeDb } from "./fakedb.testkit";
import { buildFeed, type JobRow } from "./journey";
import {
  NEVER_SHOW_COPY,
  personalKindsFor,
  SET_ASIDE,
  SET_ASIDE_WHY,
  setAsideLine,
} from "./assesspolicy";
import { listSetAside, reopen, setAsideCount, setAsidePass } from "./assesspolicy.server";
import { composeSummary } from "./summary";

const job = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  user_id: "u1",
  title: "Store Manager",
  company: "Northwind Retail",
  status: "applied",
  help_reason: null,
  skip_reason: null,
  applied_at: null,
  confirm_state: null,
  confirmed_at: null,
  updated_at: "2026-12-03T10:00:00Z",
  url: "https://acme.wd5.myworkdayjobs.com/External/job/X",
  apply_url: null,
  submitted_at: null,
  send_hold: null,
  assess_reopened_at: null,
  ...over,
});
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  user_id: "u1",
  job_id: null,
  status: "invited",
  test_kind: "personality",
  source: "email",
  submission: null,
  executor_reason: null,
  reopened_at: null,
  link: "https://assessment.traitify.com/x",
  due_at: null,
  due_text: null,
  provider: "traitify",
  invited_at: "2026-12-02T10:00:00Z",
  updated_at: "2026-12-02T10:00:00Z",
  ...over,
});
const feedOf = (db: ReturnType<typeof fakeDb>) =>
  buildFeed({
    jobs: db.tables["jobs"] as JobRow[],
    emails: [],
    assessments: (db.tables["assessments"] ?? []).filter(
      (a) => a.status === "invited" || a.status === "reminded",
    ) as never,
    questions: { waiting: 0, postings: 0 },
    since: "2026-11-20T00:00:00Z",
  });

const world = () =>
  fakeDb({
    jobs: [
      job("j1", { status: "needs_help", help_reason: "assessment" }),
      job("j2", {
        status: "needs_help",
        help_reason: "assessment",
        submitted_at: "2026-12-01T00:00:00Z",
      }),
      job("j3", { status: "needs_help", help_reason: "captcha" }),
      job("j4", { status: "skipped", skip_reason: SET_ASIDE, help_reason: null }),
    ],
    assessments: [
      row("a1", { job_id: "j5" }),
      row("a2", { test_kind: "screening_questionnaire" }),
      row("a3", { test_kind: "unknown", source: "portal", job_id: "j1" }),
      row("a4", { submission: { by: "applynow_form" } }),
      row("a5", { test_kind: "cognitive", reopened_at: "2026-12-02T00:00:00Z" }),
      row("a6", { test_kind: "work_sample" }),
    ],
  });

/** "Complete assessments for me" switched off by the member (on by default: consentall.mjs assessAutoOn). */
const OFF = { standing_answers: { assess_auto: { value: "No", at: "2026-12-05T00:00:00Z" } } };

describe("Never show me assessments (cert/assess)", () => {
  it("after the pass, a set-aside item is counted nowhere in attention; nothing is submitted", async () => {
    const db = world();
    expect(feedOf(db).counts.assessment).toBeGreaterThan(0);
    // With "Complete assessments for me" switched off (it is on by default since 5 Dec 2026): a work sample is the member's too.
    expect(await setAsidePass(db, OFF)).toEqual({ applications: 1, invitations: 3 });
    const A = (id: string) => db.tables["assessments"]!.find((r) => r.id === id);
    const J = (id: string) => db.tables["jobs"]!.find((r) => r.id === id);
    expect([
      J("j1").status,
      J("j1").skip_reason,
      J("j1").help_reason,
      J("j2").status,
      J("j3").status,
    ]).toEqual(["skipped", SET_ASIDE, "assessment", "needs_help", "needs_help"]);
    expect(["a1", "a2", "a3", "a4", "a5", "a6"].map((id) => A(id).status)).toEqual([
      "expired",
      "invited",
      "expired",
      "invited",
      "invited",
      "expired",
    ]);
    expect(A("a1").executor_reason).toBe(SET_ASIDE_WHY);
    // The factual questionnaire stays open for the form engine; the reopened one is left alone; nothing pressed.
    const feed = feedOf(db);
    // (j2's Submit was pressed: never set aside.)
    expect(
      feed.items
        .filter((i) => i.kind === "assessment")
        .map((i) => i.assessmentId ?? i.jobId)
        .sort(),
    ).toEqual(["a2", "a4", "a5", "j2"]);
    expect(
      feed.items.some(
        (i) =>
          i.jobId === "j1" ||
          i.assessmentId === "a1" ||
          i.assessmentId === "a3" ||
          i.assessmentId === "a6",
      ),
    ).toBe(false);
    expect(db.tables["assessments"]!.filter((r) => r.submission).map((r) => r.id)).toEqual(["a4"]);
    expect(db.tables["jobs"]!.some((r) => r.status === "applying" || r.status === "applied")).toBe(
      false,
    );
  });

  it("a member who authorized delegation keeps work samples and written exercises open for the lane", async () => {
    expect(personalKindsFor({ assess_delegate: true })).not.toContain("work_sample");
    const db = world();
    await setAsidePass(db, { assess_delegate: true });
    expect(db.tables["assessments"]!.find((r) => r.id === "a6").status).toBe("invited");
  });

  it("Set aside lists each application once; reopen puts it back where it was and it stays", async () => {
    const db = world();
    await setAsidePass(db, OFF);
    const listed = await listSetAside(db);
    // j1 and its portal record a3 are one application; j4 was set aside before its form opened.
    expect(listed.items.map((i) => `${i.kind}:${i.jobId ?? i.assessmentId}`).sort()).toEqual(
      ["application:j1", "application:j4", "invitation:j5", "invitation:a6"].sort(),
    );
    expect(await setAsideCount(db, "2026-01-01T00:00:00Z")).toBe(4);

    expect(await reopen(db, { jobId: "j1" })).toEqual({ ok: true });
    expect(await reopen(db, { jobId: "j4" })).toEqual({ ok: true });
    expect(await reopen(db, { assessmentId: "a1" })).toEqual({ ok: true });
    const J = (id: string) => db.tables["jobs"]!.find((r) => r.id === id);
    const A = (id: string) => db.tables["assessments"]!.find((r) => r.id === id);
    expect([
      J("j1").status,
      J("j1").help_reason,
      J("j4").status,
      J("j4").help_reason,
      A("a1").status,
    ]).toEqual(["needs_help", "assessment", "queued", null, "invited"]);
    expect(Boolean(J("j1").assess_reopened_at && A("a1").reopened_at)).toBe(true);
    // Reopened by the member: the next pass leaves them alone.
    expect(await setAsidePass(db)).toEqual({ applications: 0, invitations: 0 });
    expect([J("j1").status, A("a1").status]).toEqual(["needs_help", "invited"]);
    expect(await reopen(db, { jobId: "j3" })).toEqual({ ok: false });
  });

  it("the summary's month line, counts only, and the settings copy", () => {
    const base = { sent: [], replies: [], stuck: [], ready: 0, review: 0, followUps: 0 };
    expect(composeSummary({ ...base, setAside30: 3 }).body).toContain(
      "LAST 30 DAYS: 3 applications set aside: personal assessment required.",
    );
    expect(composeSummary({ ...base, setAside30: 0 }).body).not.toContain("set aside");
    expect(setAsideLine(1)).toBe("1 application set aside: personal assessment required");
    expect(setAsideLine(0)).toBeNull();
    expect(NEVER_SHOW_COPY.label).toBe("Never show me assessments");
  });
});
