import { describe, expect, it } from "vitest";

import {
  categorize,
  categoryLines,
  invitationLink,
  natureOf,
  providerFor,
  workdayTaskUrl,
  CATEGORY_LABEL,
} from "@/lib/assesscat";

const NOW = Date.parse("2026-12-03T14:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

// The production record's shape on 3 Dec (verify run 47056921297, counts only): 18 rows; 9 Workday portal
// "Take Assessment" stops, 6 Traitify personality invitations (4 closed: rejected), 3 screening questionnaires
// (1 closed: rejected; 1 a Qualtrics survey). Synthetic ids and links; nothing of anybody's.
const wd = (n: number) => ({
  id: `p${n}`,
  job_id: `j${n}`,
  source: "portal" as const,
  test_kind: "unknown",
  status: "invited",
  executor: "person",
  executor_reason: "inside_their_account",
  link: `https://acme${n}.wd5.myworkdayjobs.com/en-US/External/job/Town/Role_R${n}`,
  invited_at: ago(n),
});
const tr = (n: number, closed: boolean) => ({
  id: `t${n}`,
  job_id: `k${n}`,
  source: "email" as const,
  provider_key: "traitify",
  test_kind: "personality",
  status: closed ? "expired" : "invited",
  closed_reason: closed ? "rejected" : null,
  executor: "person",
  executor_reason: "measures_the_person",
  link: `https://assessment.traitify.com/x/${n}`,
  invited_at: ago(n),
});
const RECORD = [
  ...Array.from({ length: 9 }, (_, i) => wd(i + 1)),
  ...[1, 2, 3, 4, 5, 6].map((n) => tr(n, n > 2)),
  {
    id: "q1",
    job_id: "m1",
    source: "email" as const,
    test_kind: "screening_questionnaire",
    status: "invited",
    executor: "form_engine",
    executor_reason: "factual_form",
    link: "https://forms.example.test/q1",
    queued_job_id: "task1",
    invited_at: ago(1),
  },
  {
    id: "q2",
    job_id: "m2",
    source: "email" as const,
    provider: "Qualtrics candidate experience survey",
    test_kind: "screening_questionnaire",
    status: "invited",
    executor: "form_engine",
    executor_reason: "factual_form",
    link: "https://acme.qualtrics.com/jfe/form/SV_1",
    invited_at: ago(2),
  },
  {
    id: "q3",
    job_id: "m3",
    source: "email" as const,
    test_kind: "screening_questionnaire",
    status: "expired",
    closed_reason: "rejected",
    link: "https://forms.example.test/q3",
    invited_at: ago(9),
  },
];

describe("assesscat: six categories", () => {
  it("reconciles the production-shaped record: each row in exactly one category", () => {
    const { items, counts } = categorize({
      assessments: RECORD,
      tasks: [{ id: "task1", status: "queued" }],
      now: NOW,
    });
    expect(items).toHaveLength(18);
    expect(counts).toEqual({
      auto_completed: 0,
      auto_processing: 1,
      waiting_employer: 1,
      personal: 11,
      technical_failure: 0,
      expired_duplicate: 5,
    });
    const p1 = items.find((i) => i.ref === "p1")!;
    expect(p1.destination).toEqual({
      url: "https://acme1.wd5.myworkdayjobs.com/en-US/External/userHome",
      from: "portal_task",
    });
    expect(items.find((i) => i.ref === "t1")!.destination.from).toBe("invitation");
    expect(items.find((i) => i.ref === "t1")!.prep.length).toBeGreaterThan(0);
    expect(items.find((i) => i.ref === "q2")!).toMatchObject({
      nature: "survey",
      category: "waiting_employer",
      why: "optional_survey",
      provider: "qualtrics",
    });
  });

  it("a personality, cognitive or skills test is never automatic, whatever is permitted", () => {
    for (const k of ["personality", "cognitive", "skills_test", "coding", "video_interview"]) {
      const { items } = categorize({
        assessments: [
          {
            id: "a",
            status: "invited",
            test_kind: k,
            link: "https://x.test/a",
            executor: "person",
          },
        ],
        now: NOW,
      });
      expect(items[0]!.category).toBe("personal");
    }
  });

  it("completed by ApplyNow vs by the person; sent and unconfirmed is processing, never resent", () => {
    const { items } = categorize({
      assessments: [
        {
          id: "a",
          status: "completed",
          completed_by: "form_engine",
          test_kind: "screening_questionnaire",
          link: "https://x.test/a",
        },
        {
          id: "b",
          status: "completed",
          completed_by: "person",
          test_kind: "personality",
          link: "https://x.test/b",
        },
        {
          id: "c",
          status: "invited",
          test_kind: "screening_questionnaire",
          link: "https://x.test/c",
          submission: { by: "applynow_form", submitted_at: ago(0), confirmed_at: null },
        },
      ],
      now: NOW,
    });
    expect(Object.fromEntries(items.map((i) => [i.ref, i.category]))).toEqual({
      a: "auto_completed",
      b: "waiting_employer",
      c: "auto_processing",
    });
  });

  it("duplicates, expiry, technical failures and mislabelled application stops", () => {
    const { items } = categorize({
      assessments: [
        {
          id: "a",
          status: "invited",
          job_id: "j",
          test_kind: "personality",
          link: "https://assessment.traitify.com/x/1",
          invited_at: ago(1),
        },
        {
          id: "b",
          status: "invited",
          job_id: "j",
          test_kind: "personality",
          link: "https://assessment.traitify.com/x/1",
          invited_at: ago(3),
        },
        {
          id: "c",
          status: "invited",
          test_kind: "screening_questionnaire",
          link: "https://x.test/c",
          due_at: ago(4),
        },
        {
          id: "d",
          status: "invited",
          test_kind: "screening_questionnaire",
          link: "https://x.test/d",
          executor_reason: "would_not_open",
        },
      ],
      mails: [
        {
          id: "m1",
          subject: "Please complete your application",
          body: "Continue your application here https://jobs.example.test/apply/1",
          received_at: ago(1),
        },
        {
          id: "m2",
          subject: "Your Traitify assessment",
          body: "Start: https://assessment.traitify.com/x/1",
          received_at: ago(1),
        },
      ],
      now: NOW,
    });
    const by = Object.fromEntries(items.map((i) => [i.ref, `${i.category}/${i.why}`]));
    expect(by).toEqual({
      a: "personal/measures_the_person",
      b: "expired_duplicate/duplicate",
      c: "expired_duplicate/past_due",
      d: "technical_failure/would_not_open",
      "mail:m1": "technical_failure/misclassified_application_stop",
      "mail:m2": "expired_duplicate/duplicate",
    });
  });

  it("a portal stop with no record of its own is the person's, at the portal's task page", () => {
    const { items } = categorize({
      parked: [
        {
          id: "j9",
          help_reason: "assessment",
          apply_url: "https://acme.wd1.myworkdayjobs.com/Careers/job/X/apply",
        },
      ],
      now: NOW,
    });
    expect(items[0]).toMatchObject({
      ref: "job:j9",
      category: "personal",
      provider: "workday",
      destination: {
        url: "https://acme.wd1.myworkdayjobs.com/Careers/userHome",
        from: "portal_task",
      },
    });
  });

  it("a closed record never hides a new invitation or a new portal stop for the same posting", () => {
    const { items } = categorize({
      assessments: [
        {
          id: "old",
          status: "completed",
          completed_by: "form_engine",
          job_id: "j1",
          test_kind: "screening_questionnaire",
          link: "https://x.test/q",
        },
      ],
      parked: [
        {
          id: "j1",
          help_reason: "assessment",
          apply_url: "https://acme.wd1.myworkdayjobs.com/Careers/job/X",
        },
      ],
      mails: [
        {
          id: "m9",
          job_id: "j1",
          subject: "Your SHL assessment",
          body: "Complete it by Friday: https://talentcentral.shl.com/a/1",
          received_at: ago(0),
          due_text: "Friday",
        },
      ],
      now: NOW,
    });
    expect(Object.fromEntries(items.map((i) => [i.ref, i.category]))).toEqual({
      old: "auto_completed",
      "job:j1": "personal",
      "mail:m9": "personal",
    });
    expect(items.find((i) => i.ref === "mail:m9")!.due_text).toBe("Friday");
    expect(categoryLines(items).join("\n")).toContain("due Friday");
  });

  it("providers, natures, links and labels", () => {
    expect(providerFor("https://app.hirevue.com/i/1", null, null)).toBe("hirevue");
    expect(providerFor(null, "noreply@wonderlic.com", null)).toBe("wonderlic");
    expect(providerFor(null, null, "your Predictive Index behavioral assessment")).toBe(
      "predictive_index",
    );
    expect(
      natureOf({ kind: "unknown", text: "Please sign the background check authorization form" }),
    ).toBe("administrative_form");
    expect(
      natureOf({
        kind: "screening_questionnaire",
        text: "Tell us about your candidate experience survey",
      }),
    ).toBe("survey");
    expect(
      natureOf({ kind: "screening_questionnaire", text: "Pre-screening questionnaire survey" }),
    ).toBe("factual_questionnaire");
    expect(
      invitationLink(
        "Hi\nhttps://x.example/logo.png https://assessment.traitify.com/a/1 https://x.example/unsubscribe",
      ),
    ).toBe("https://assessment.traitify.com/a/1");
    expect(workdayTaskUrl("https://example.com/careers")).toBeNull();
    expect(Object.values(CATEGORY_LABEL)).toEqual([
      "Automatically completed",
      "Automatically processing",
      "Waiting on employer",
      "Personal participation required",
      "Technical failure",
      "Expired or duplicate",
    ]);
    const lines = categoryLines(categorize({ assessments: RECORD, now: NOW }).items);
    expect(lines.some((l) => l.startsWith("  Personal participation required: 11"))).toBe(true);
  });

  it("the daily summary prints the six categories instead of a generic list to take", async () => {
    const { composeSummary } = await import("@/lib/summary");
    const groups = categoryLines(categorize({ assessments: RECORD, tasks: [{ id: "task1", status: "queued" }], now: NOW }).items);
    const body = composeSummary({ sent: [], replies: [], stuck: [], ready: 0, review: 0, followUps: 0, assessments: [{ what: "x" }], assessmentGroups: groups }).body;
    expect(body).toContain("ASSESSMENTS\n");
    expect(body).not.toContain("ASSESSMENTS TO TAKE");
    expect(body).toContain("Personal participation required: 11");
    expect(body).toContain("Expired or duplicate: 5");
  });
});
