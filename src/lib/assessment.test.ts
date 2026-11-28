import { describe, expect, it, vi } from "vitest";
import { assessmentDone, dueAt, practiceFor, reminderWanted, delegationPolicy } from "./assessment";
import { aiPolicy } from "./moments";

const sent: Array<{ subject: string; body: string }> = [];
vi.mock("@/lib/gmail.server", () => ({
  sendToSelf: async (_s: unknown, subject: string, body: string) => {
    sent.push({ subject, body });
    return { ok: true };
  },
}));
const { assessmentsMoveOn } = await import("./moments.server");

describe("an assessment from invitation to done", () => {
  it("knows a completion from a reminder", () => {
    expect(assessmentDone("Thank you for completing your assessment", "We will be in touch.")).toBe(
      true,
    );
    expect(
      assessmentDone(
        "Assessment received",
        "We have received your responses to the questionnaire.",
      ),
    ).toBe(true);
    expect(
      assessmentDone(
        "Reminder: complete your assessment",
        "You have not yet completed the assessment. It expires in 2 days.",
      ),
    ).toBe(false);
    expect(assessmentDone("Thank you for applying", "We have received your application.")).toBe(
      false,
    );
  });

  it("reads a deadline as a date, from when the invitation came", () => {
    const got = new Date("2026-11-28T15:00:00Z");
    expect(dueAt("72 hours", got)?.toISOString()).toBe("2026-12-01T15:00:00.000Z");
    expect(dueAt("within 5 days", got)?.toISOString()).toBe("2026-12-03T15:00:00.000Z");
    expect(dueAt("December 3", got)?.toISOString()).toBe("2026-12-03T23:59:00.000Z");
    expect(dueAt("12/3", got)?.toISOString()).toBe("2026-12-03T23:59:00.000Z");
    expect(dueAt("January 5", new Date("2026-12-28T00:00:00Z"))?.toISOString()).toBe(
      "2027-01-05T23:59:00.000Z",
    );
    expect(dueAt("soon", got)).toBeNull();
  });

  it("reminds once, inside the last day, never after", () => {
    const now = new Date("2026-12-02T20:00:00Z");
    expect(
      reminderWanted({ status: "invited", due_at: "2026-12-03T10:00:00Z", reminded_at: null }, now),
    ).toBe(true);
    expect(
      reminderWanted({ status: "invited", due_at: "2026-12-05T10:00:00Z", reminded_at: null }, now),
    ).toBe(false);
    expect(
      reminderWanted({ status: "reminded", due_at: "2026-12-03T10:00:00Z", reminded_at: "x" }, now),
    ).toBe(false);
    expect(
      reminderWanted({ status: "invited", due_at: "2026-12-01T10:00:00Z", reminded_at: null }, now),
    ).toBe(false);
  });

  it("practice for what has right answers, none for a personality questionnaire", () => {
    expect(practiceFor("skills_exam", "Criteria (CCAT)").length).toBeGreaterThan(3);
    expect(practiceFor("recorded_interview", "HireVue").length).toBe(3);
    expect(practiceFor("skills_exam", "a coding assessment")[0]?.q).toMatch(/numbers/);
    expect(practiceFor("personality", "Hogan")).toEqual([]);
  });

  it("an invitation told before records were kept gets its record, once", async () => {
    const upserts: Array<Record<string, unknown>> = [];
    const invited = {
      message_id: "inv-1",
      subject: "Next step: complete your assessment",
      body: "Please complete the Criteria CCAT assessment at https://www.ondemandassessment.com/link/abc by December 3.",
      category: "action_needed",
      job_id: "j9",
      received_at: "2026-11-28T15:00:00Z",
    };
    const chain = (data: unknown): any => {
      const self: any = {
        then: (ok: any, bad: any) => Promise.resolve({ data, error: null }).then(ok, bad),
        maybeSingle: async () => ({ data }),
      };
      for (const m of ["select", "in", "eq", "gte", "limit", "order"]) self[m] = () => self;
      return self;
    };
    const db = {
      from(t: string) {
        if (t === "emails") return chain([invited]);
        if (t === "assessments") {
          const c = chain([]);
          c.upsert = async (row: Record<string, unknown>, opts: { ignoreDuplicates?: boolean }) => {
            upserts.push({ ...row, ignore: opts?.ignoreDuplicates });
            return { error: null };
          };
          return c;
        }
        return chain(null);
      },
    };
    await assessmentsMoveOn(db, new Date("2026-11-28T16:00:00Z"));
    expect(upserts.length).toBe(1);
    expect(upserts[0]).toMatchObject({
      message_id: "inv-1",
      provider: "Criteria (CCAT)",
      kind: "skills_exam",
      due_text: "December 3",
      ignore: true,
    });
    expect(String(upserts[0]?.["due_at"])).toMatch(/^2026-12-03/);
  });

  it("moves each open one on: completed, reminded once, expired; nothing sent with notices off", async () => {
    const now = new Date("2026-12-02T20:00:00Z");
    const open = [
      {
        id: "a-done",
        job_id: "j1",
        status: "invited",
        due_at: "2026-12-04T00:00:00Z",
        reminded_at: null,
        invited_at: "2026-11-30T00:00:00Z",
        provider: "HireVue",
        link: "https://x.example/a",
      },
      {
        id: "a-soon",
        job_id: "j2",
        status: "invited",
        due_at: "2026-12-03T10:00:00Z",
        reminded_at: null,
        invited_at: "2026-11-30T00:00:00Z",
        provider: null,
        link: null,
      },
      {
        id: "a-late",
        job_id: "j3",
        status: "invited",
        due_at: "2026-12-01T00:00:00Z",
        reminded_at: null,
        invited_at: "2026-11-28T00:00:00Z",
        provider: null,
        link: null,
      },
    ];
    const mail = [
      {
        job_id: "j1",
        subject: "Thank you for completing your HireVue interview",
        body: "",
        received_at: "2026-12-01T00:00:00Z",
      },
    ];
    const fake = (notify: boolean) => {
      const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
      const chain = (data: unknown): any => {
        const self: any = {
          then: (ok: any, bad: any) => Promise.resolve({ data, error: null }).then(ok, bad),
          maybeSingle: async () => ({ data }),
        };
        for (const m of ["select", "in", "eq", "gte", "limit", "order"]) self[m] = () => self;
        return self;
      };
      return {
        updates,
        from(t: string) {
          if (t === "assessments") {
            const c = chain(open);
            c.update = (patch: Record<string, unknown>) => ({
              eq: async (_c: string, id: string) => (updates.push({ id, patch }), { error: null }),
            });
            return c;
          }
          if (t === "emails") return chain(mail);
          if (t === "profile") return chain({ notify_moments: notify });
          return chain(null);
        },
      };
    };
    sent.length = 0;
    const db = fake(true);
    const out = await assessmentsMoveOn(db, now);
    expect(out).toEqual({ completed: 1, reminded: 1, expired: 1 });
    // The status moves only (a provider filled in on an older record is another kind of change).
    expect(
      new Set(db.updates.filter((u) => u.patch["status"]).map((u) => `${u.id}:${u.patch["status"]}`)),
    ).toEqual(
      new Set(["a-done:completed", "a-soon:reminded", "a-late:expired"]),
    );
    expect(sent.length).toBe(1);
    expect(sent[0]?.subject).toMatch(/^ApplyNow: an assessment is due within a day/);
    sent.length = 0;
    const quiet = fake(false);
    const out2 = await assessmentsMoveOn(quiet, now);
    expect(out2.reminded).toBe(0);
    expect(sent.length).toBe(0);
  });
});

describe("delegationPolicy: leave to hand the assessment over, apart from leave to use AI", () => {
  it("leave to use AI is not leave to hand it over", () => {
    const t = "You may use AI tools such as ChatGPT to help with this exercise.";
    expect(aiPolicy(t).stance).toBe("permitted");
    expect(delegationPolicy(t).stance).toBe("not stated");
  });
  it("a statement that the candidate must do it personally is a prohibition", () => {
    expect(
      delegationPolicy("This assessment must be completed by you. AI tools are welcome.").stance,
    ).toBe("prohibited");
    expect(delegationPolicy("Please complete the assessment yourself.").stance).toBe("prohibited");
    expect(delegationPolicy("Do not share the link or have someone else take it.").stance).toBe(
      "prohibited",
    );
  });
  it("only words that someone else may complete it on the candidate's behalf permit it", () => {
    expect(
      delegationPolicy("The questionnaire may be completed on your behalf by a representative.")
        .stance,
    ).toBe("permitted");
    expect(delegationPolicy("The questionnaire may not be completed on your behalf.").stance).toBe(
      "prohibited",
    );
    expect(delegationPolicy("Nobody may submit it on your behalf.").stance).toBe("prohibited");
  });
  it("silence is not stated", () => {
    expect(delegationPolicy("Please complete the assessment by December 3.").stance).toBe(
      "not stated",
    );
    expect(delegationPolicy(null).stance).toBe("not stated");
  });
});
