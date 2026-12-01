import { beforeEach, describe, expect, it, vi } from "vitest";

// Mail received while the database was down (Operation Absolute Autonomy,
// 1 Dec 2026: unreachable 02:02-02:57 UTC). What this pins down:
//
// - There is no stored cursor that a failed reading could move past mail.
//   Each reading asks Gmail for a rolling window (the cron tick
//   "in:inbox newer_than:6h", 30 at most; the sync route 2 days; the panel 3
//   days) and files by message id. email_sync.last_seen_at is written after
//   a reading but read by nothing, and gmail_history_id is never written.
// - A reading during the outage files nothing and records nothing that
//   would stop the next reading from filing the same messages.
// - The first reading after recovery files each message once; a reading
//   that sees the same messages again (the windows overlap) adds no second
//   row and drafts nothing twice.
//
// Mail is recovered only if a reading succeeds within the window of its
// arrival (6 hours for the cron tick, 30 messages at most): an outage longer
// than that, or more than 30 inbox messages in 6 hours, needs a wider
// reading (the sync route's 2 days) — reported to orchestration, not changed
// here.

const draftReply = vi.fn(async () => "drafted body");
vi.mock("@/lib/classify.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/classify.server")>()),
  draftReply,
}));

const { ingestMessages } = await import("./email.server");

type Row = Record<string, unknown>;

/** A database that can be down: every read fails and every write is refused, as PostgREST answers a 522. */
function flakyDatabase(jobs: Row[]) {
  const state = { up: true, jobsUp: true };
  const emails = new Map<string, Row>();
  const syncWrites: Row[] = [];
  const down = { data: null, error: { message: "upstream 522: database unreachable" } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a query builder stand-in, as email-ingest.test.ts
  const chain = (result: () => unknown): any => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = {
      maybeSingle: async () => result(),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(ok, bad),
    };
    for (const m of [
      "select",
      "in",
      "order",
      "limit",
      "eq",
      "not",
      "gte",
      "lte",
      "is",
      "or",
      "neq",
      "lt",
      "gt",
    ])
      self[m] = () => self;
    return self;
  };
  const supabase = {
    from(table: string) {
      if (table === "profile")
        return chain(() =>
          state.up
            ? { data: { auto_reply: false, autopilot: true, full_name: "Sam Rivera" }, error: null }
            : down,
        );
      if (table === "jobs")
        return chain(() => (state.up && state.jobsUp ? { data: jobs, error: null } : down));
      if (table === "email_sync") {
        const c = chain(() => (state.up ? { data: null, error: null } : down));
        c.update = (patch: Row) => {
          if (state.up) syncWrites.push(patch);
          return c;
        };
        return c;
      }
      if (table === "emails") {
        const c = chain(() => (state.up ? { data: [...emails.values()], error: null } : down));
        c.update = () => c;
        c.upsert = async (row: Row | Row[]) => {
          if (!state.up) return down;
          for (const r of Array.isArray(row) ? row : [row])
            emails.set(String(r["message_id"]), {
              ...(emails.get(String(r["message_id"])) ?? {}),
              ...r,
            });
          return { error: null };
        };
        c.delete = () => ({
          in: async (_c: string, ids: string[]) => {
            if (!state.up) return down;
            for (const id of ids) emails.delete(id);
            return { error: null };
          },
        });
        return c;
      }
      return chain(() => (state.up ? { data: null, error: null } : down));
    },
    rpc: async () => (state.up ? { data: null, error: null } : down),
  };
  return { supabase, state, emails, syncWrites };
}

const jobs = [
  {
    id: "job-ramp",
    company: "Ramp",
    title: "Operations Analyst",
    status: "applied",
    applied_at: "2026-11-20T10:00:00Z",
  },
];
const during = [
  {
    message_id: "m-receipt",
    thread_id: "t-receipt",
    from_addr: "recruiting@ramp.com",
    to_addr: "owner@example.com",
    subject: "Thank you for applying to Ramp",
    body: "Thank you for applying to Ramp. We have received your application for the Operations Analyst role.",
    received_at: "2026-12-01T02:20:00Z",
  },
  {
    message_id: "m-reject",
    thread_id: "t-reject",
    from_addr: "recruiting@ramp.com",
    to_addr: "owner@example.com",
    subject: "Your application to Ramp",
    body: "Thank you for applying for the Operations Analyst role. We have decided not to move forward with your application.",
    received_at: "2026-12-01T02:40:00Z",
  },
];

const rejection = during[1]!;

describe("mail received while the database is down", () => {
  beforeEach(() => {
    draftReply.mockClear();
    process.env["GEMINI_API_KEY"] = "";
  });

  it("a reading during the outage files nothing and records no sync point", async () => {
    const db = flakyDatabase(jobs);
    db.state.up = false;
    const r = await ingestMessages(db.supabase, during);
    expect(r.stored).toBe(0);
    expect(r.errors).toBe(during.length);
    expect(db.emails.size).toBe(0);
    expect(db.syncWrites).toEqual([]);
  });

  it("the first reading after recovery files each message once; the overlapping next reading adds nothing", async () => {
    const db = flakyDatabase(jobs);
    db.state.up = false;
    await ingestMessages(db.supabase, during);
    db.state.up = true;
    // The next reading's window (6 hours) still holds both messages.
    const first = await ingestMessages(db.supabase, during);
    expect(first.errors).toBe(0);
    expect(db.emails.size).toBe(2);
    expect(db.emails.get("m-reject")?.["category"]).toBe("rejection");
    expect(db.emails.get("m-reject")?.["job_id"]).toBe("job-ramp");
    expect(db.emails.get("m-receipt")?.["category"]).toBe("confirmation");
    const drafts = draftReply.mock.calls.length;
    // Read again by an overlapping window: still one row each, nothing drafted again.
    await ingestMessages(db.supabase, during);
    expect(db.emails.size).toBe(2);
    expect(draftReply.mock.calls.length).toBe(drafts);
  });

  it("a partial outage (the applications unreadable, the mail writable) files a rejection with no application; the next good reading gives it its application", async () => {
    const db = flakyDatabase(jobs);
    db.state.jobsUp = false;
    await ingestMessages(db.supabase, [rejection]);
    expect(db.emails.get("m-reject")?.["job_id"] ?? null).toBeNull();
    db.state.jobsUp = true;
    await ingestMessages(db.supabase, [rejection]);
    expect(db.emails.size).toBe(1);
    expect(db.emails.get("m-reject")?.["job_id"]).toBe("job-ramp");
  });
});
