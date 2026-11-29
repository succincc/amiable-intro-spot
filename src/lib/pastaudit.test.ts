// The private audit of applications already sent (pastaudit.ts,
// pastaudit.server.ts): each thing an application may have rested on said
// in plain words; looked-at rows last; a database without the migration
// says so and lists nothing. Made-up rows only.
import { describe, expect, it } from "vitest";
import { auditItems, describeBasis, type AuditRow } from "./pastaudit";
import { loadAudit, markReviewed, type AuditDb } from "./pastaudit.server";

const row = (extra: Partial<AuditRow>): AuditRow => ({
  job_id: "j",
  company: "Example Co",
  title: "Store Associate",
  sent_at: "2026-11-20T10:00:00Z",
  sent_state: "sent",
  evidence: "possible",
  basis: ["default_fact:work_authorized"],
  facts: ["work_authorized"],
  answers: [],
  reviewed_at: null,
  ...extra,
});

describe("the audit of past applications", () => {
  it("says what each application may have rested on, in plain words", () => {
    expect(describeBasis("default_fact:work_authorized")).toMatch(
      /authorized to work in the United States.*had not confirmed/,
    );
    expect(describeBasis("removed_rule:resume_complete")).toMatch(
      /never worked for this employer.*until 29 Nov/,
    );
    expect(describeBasis("removed_rule:person_topic")).toMatch(/relatives/);
    expect(describeBasis("assumed_answer")).toMatch(/made up/);
    expect(describeBasis("legacy_answer")).toMatch(/never confirmed/);
  });

  it("lists what was not looked at first, linked before possible, newest first", () => {
    const items = auditItems([
      row({ job_id: "a", reviewed_at: "2026-11-29T00:00:00Z", evidence: "linked" }),
      row({ job_id: "b", evidence: "possible", sent_at: "2026-11-25T00:00:00Z" }),
      row({ job_id: "c", evidence: "linked", sent_at: "2026-11-01T00:00:00Z" }),
      row({ job_id: "d", evidence: "possible", sent_at: "2026-11-27T00:00:00Z" }),
    ]);
    expect(items.map((i) => i.job_id)).toEqual(["c", "d", "b", "a"]);
    expect(items[0]?.reasons.length).toBe(1);
  });

  it("rebuilds with the person's own session, then reads their rows; says when the database cannot", async () => {
    const calls: string[] = [];
    const db = (rpcError: { message: string; code?: string } | null): AuditDb => ({
      rpc: (fn) => {
        calls.push(fn);
        return Promise.resolve({
          data: { sent: 2, rows: 1, linked: 1, possible: 0, reviewed: 0, byBasis: {} },
          error: rpcError,
        });
      },
      from: (t: string) => {
        calls.push(t);
        const q = {
          select: () => q,
          order: () => q,
          range: () => Promise.resolve({ data: [row({ evidence: "linked" })], error: null }),
          update: () => q,
          eq: () => Promise.resolve({ error: null }),
        };
        return q;
      },
    });
    const r = await loadAudit(db(null));
    expect(r.ready).toBe(true);
    expect(r.items.length).toBe(1);
    expect(calls).toEqual(["audit_past_applications", "past_application_audit"]);
    const old = await loadAudit(
      db({
        message: "Could not find the function public.audit_past_applications",
        code: "PGRST202",
      }),
    );
    expect(old).toEqual({ ready: false, counts: null, items: [] });
    expect(await markReviewed(db(null), "j", true)).toEqual({ ok: true });
  });
});
