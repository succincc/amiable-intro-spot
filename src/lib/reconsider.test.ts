// Offering a posting again on the person's own say (reconsider.ts,
// reconsider.server.ts): the warning says how many confirmations are on
// file and when Submit was pressed; nothing uncertain goes back without
// confirm; on a database without reconsider_posting nothing uncertain goes
// back at all. Made-up rows only.
import { describe, expect, it } from "vitest";
import { CONFIRM_LABEL, resultOf, warningText } from "./reconsider";
import { reconsiderPosting, type ReconsiderDb } from "./reconsider.server";

type Row = Record<string, unknown>;

function fake(opts: {
  rpc: unknown;
  error?: { message: string; code?: string } | null;
  row?: Row | null;
}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> | undefined }> = [];
  const updates: Row[] = [];
  const db: ReconsiderDb = {
    rpc: (fn, args) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: opts.rpc, error: opts.error ?? null });
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        maybeSingle: () => Promise.resolve({ data: opts.row ?? null, error: null }),
        update: (v: Row) => {
          updates.push(v);
          return q;
        },
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(res),
      };
      return q;
    },
  };
  return { db, calls, updates };
}

describe("offering a posting again", () => {
  it("warns first, with the employer's confirmations and when Submit was pressed", () => {
    const r = resultOf({
      state: "warning",
      uncertain: true,
      helpReason: "unconfirmed",
      pressedAt: "2026-11-28T15:04:00Z",
      confirmationsForPosting: 1,
      confirmationsFromEmployer: 2,
    });
    expect(r.confirmLabel).toBe(CONFIRM_LABEL);
    expect(r.warning).toMatch(/may already be with the employer/);
    expect(r.warning).toMatch(/Submit was pressed on Nov 28, 2026/);
    expect(r.warning).toMatch(/sent 1 confirmation email for this application/);
    expect(r.warning).toMatch(/2 other confirmation emails from this employer are on file/);
    expect(r.warning).toMatch(/may send a second application/);
    expect(warningText({ state: "warning", helpReason: "interrupted" })).toMatch(
      /whether Submit was pressed is not known.*No confirmation email/,
    );
  });

  it("asks the database, passing confirm only when the person gave it", async () => {
    const f = fake({ rpc: { state: "warning", uncertain: true, confirmationsForPosting: 0 } });
    const r = await reconsiderPosting(f.db, "00000000-0000-4000-8000-000000000009", false);
    expect(r.state).toBe("warning");
    expect(f.calls).toEqual([
      {
        fn: "reconsider_posting",
        args: { p_job: "00000000-0000-4000-8000-000000000009", p_confirm: false },
      },
    ]);
    expect(f.updates).toEqual([]);
    const g = fake({ rpc: { state: "requeued", uncertain: true } });
    expect((await reconsiderPosting(g.db, "x", true)).message).toMatch(/Back in the queue/);
    expect(g.calls[0]?.args?.["p_confirm"]).toBe(true);
  });

  it("on a database without reconsider_posting, never puts back anything that may have been pressed", async () => {
    const missing = {
      message: "Could not find the function public.reconsider_posting",
      code: "PGRST202",
    };
    for (const row of [
      { id: "x", status: "needs_help", help_reason: "unconfirmed" },
      { id: "x", status: "needs_help", help_reason: "interrupted" },
      { id: "x", status: "needs_help", help_reason: "error", submitted_at: "2026-11-28T00:00:00Z" },
      {
        id: "x",
        status: "needs_help",
        help_reason: "error",
        last_error: "Filled 9 fields and the page is loaded again.",
      },
    ]) {
      const f = fake({ rpc: null, error: missing, row });
      const r = await reconsiderPosting(f.db, "x", true);
      expect([row.help_reason, r.state]).toEqual([row.help_reason, "unavailable"]);
      expect(f.updates).toEqual([]);
    }
    const sent = fake({
      rpc: null,
      error: missing,
      row: { id: "x", status: "applied", applied_at: "2026-11-01" },
    });
    expect((await reconsiderPosting(sent.db, "x", true)).state).toBe("refused");
    expect(sent.updates).toEqual([]);
    const plain = fake({
      rpc: null,
      error: missing,
      row: { id: "x", status: "needs_help", help_reason: "captcha" },
    });
    expect((await reconsiderPosting(plain.db, "x", false)).state).toBe("requeued");
    expect(plain.updates).toEqual([{ status: "queued", help_reason: null, attempts: 0 }]);
  });
});
