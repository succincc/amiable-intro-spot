// Reading a person's assessments (assessments-read.ts) and showing each once
// in the activity feed (journey.ts buildFeed). Made-up rows only.
import { describe, expect, it } from "vitest";
import { ASSESSMENT_JOB, ASSESSMENT_SELECTS, readAssessments } from "./assessments-read";
import type { AssessmentRow } from "./assessments.functions";
import { buildFeed } from "./journey";

const row = (id: string, extra: Partial<AssessmentRow> = {}): AssessmentRow => ({
  id,
  job_id: null,
  provider: null,
  kind: "test",
  ai_stance: "not stated",
  link: null,
  due_text: null,
  due_at: null,
  status: "invited",
  practice: [],
  ready: [],
  invited_at: "2026-11-30T10:00:00Z",
  completed_at: null,
  ...extra,
});

describe("reading the assessments", () => {
  it("names the posting by its constraint, never the ambiguous embed", () => {
    expect(ASSESSMENT_JOB).toBe("job:jobs!assessments_job_id_fkey(title,company)");
    for (const s of ASSESSMENT_SELECTS) {
      expect(s).toContain("jobs!assessments_job_id_fkey(");
      expect(s).not.toMatch(/job:jobs\(/);
    }
  });
  it("raises a database error for the panel to show, never an empty list", async () => {
    const asked: string[] = [];
    await expect(
      readAssessments(async (s) => {
        asked.push(s);
        return {
          data: null,
          error: {
            code: "PGRST201",
            message:
              "Could not embed because more than one relationship was found for 'assessments' and 'jobs'",
          },
        };
      }),
    ).rejects.toThrow(/PGRST201/);
    // Not read again with fewer columns: that would not help.
    expect(asked).toHaveLength(1);
  });
  it("reads again without the columns a migration not yet applied adds", async () => {
    const asked: string[] = [];
    const r = await readAssessments(async (s) => {
      asked.push(s);
      return asked.length < 3
        ? {
            data: null,
            error: { code: "42703", message: "column assessments.nudges does not exist" },
          }
        : { data: [row("a1")], error: null };
    });
    expect(asked).toEqual(ASSESSMENT_SELECTS.slice(0, 3));
    expect(r).toEqual({ rows: [row("a1")], ready: true });
  });
  it("is not ready, without an error, only while the table is not there", async () => {
    expect(
      await readAssessments(async () => ({
        data: null,
        error: {
          code: "PGRST205",
          message: "Could not find the table 'public.assessments' in the schema cache",
        },
      })),
    ).toEqual({ rows: [], ready: false });
  });
  it("raises when every older level fails too", async () => {
    await expect(
      readAssessments(async () => ({
        data: null,
        error: { code: "42703", message: "column assessments.link does not exist" },
      })),
    ).rejects.toThrow(/Could not read your assessments/);
  });
  it("orders open ones first, soonest due first, and keeps one row per assessment", async () => {
    const rows = [
      row("done", { status: "completed", invited_at: "2026-11-30T11:00:00Z" }),
      row("late", { due_at: "2026-12-05T00:00:00Z" }),
      row("soon", { due_at: "2026-12-01T00:00:00Z" }),
      row("soon", { due_at: "2026-12-01T00:00:00Z" }),
      row("none"),
    ];
    const r = await readAssessments(async () => ({ data: rows, error: null }));
    expect(r.rows.map((x) => x.id)).toEqual(["soon", "late", "none", "done"]);
  });
});

describe("the activity feed shows each assessment once", () => {
  const a = (id: string, job_id: string | null) => ({
    id,
    status: "invited",
    due_at: null,
    due_text: "Friday",
    invited_at: "2026-11-30T10:00:00Z",
    link: "https://assess.example.test/x",
    job_id,
    provider: null,
  });
  const base = {
    jobs: [],
    emails: [],
    questions: { waiting: 0, postings: 0 },
    since: "2026-11-29T00:00:00Z",
  };
  it("one item per assessment id, each carrying it", () => {
    const feed = buildFeed({
      ...base,
      assessments: [a("as-1", "j1"), a("as-1", "j1"), a("as-2", "j1")],
    });
    const items = feed.items.filter((i) => i.kind === "assessment");
    expect(items.map((i) => i.assessmentId).sort()).toEqual(["as-1", "as-2"]);
    expect(feed.counts.assessment).toBe(2);
  });
  it("the posting held on it is not shown again beside its invitation", () => {
    const feed = buildFeed({
      ...base,
      jobs: [
        {
          id: "j1",
          title: "Engineer",
          company: "Example Co",
          status: "needs_help",
          help_reason: "assessment",
          applied_at: null,
        } as never,
      ],
      assessments: [a("as-1", "j1"), a("as-1", "j1")],
    });
    expect(feed.items.filter((i) => i.kind === "assessment")).toHaveLength(1);
  });
});
