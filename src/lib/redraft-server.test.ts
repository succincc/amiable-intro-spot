// The retry of replies never written, against a made-up mailbox: messages a
// model must answer do not hold back the ones behind them, and why each
// waits is said. Nothing is ever approved for sending here.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/gemini.server", () => ({
  callGemini: vi.fn(async () => {
    throw Object.assign(new Error("quota"), { kind: "rate_limit", status: 429 });
  }),
}));
vi.mock("@/lib/sealed", () => ({ openOrNull: async () => null }));
vi.mock("@/lib/allowance", () => ({ keyFor: (_p: unknown, own: string, shared: string) => own || shared }));

import { redraftHeld } from "./redraft.server";

const now = new Date("2026-11-28T22:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

function fakeDb(rows: any[]) {
  const updates: Array<{ id: string; set: any }> = [];
  const from = (table: string) => {
    const q: any = { filters: [] as Array<[string, string, unknown]>, table };
    const chain = new Proxy(q, {
      get(target, prop) {
        if (prop === "then") {
          const result = () => {
            if (target.table === "emails" && target.update) {
              const id = target.filters.find((f: any) => f[1] === "message_id")?.[2];
              updates.push({ id, set: target.update });
              const row = rows.find((r) => r.message_id === id);
              if (row) Object.assign(row, target.update);
              return { data: null, error: null };
            }
            if (target.table === "emails") {
              const held = rows.filter((r) => r.reply_error === "no draft was written" && r.reply_draft == null);
              if (target.filters.some((f: any) => f[1] === "thread_id")) return { data: [], error: null };
              return { data: held.sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at)), error: null };
            }
            if (target.table === "profile") return { data: { full_name: "Pat Example", phone: "555-201-7788", autopilot: true }, error: null };
            return { data: null, error: null };
          };
          return (res: any) => Promise.resolve(result()).then(res);
        }
        if (prop === "update") return (set: any) => { target.update = set; return chain; };
        if (["eq", "is"].includes(String(prop))) return (k: string, v: unknown) => { target.filters.push([String(prop), k, v]); return chain; };
        if (prop === "maybeSingle") return () => chain;
        return () => chain;
      },
    });
    return chain;
  };
  return { db: { from }, updates };
}

describe("replies tried again", () => {
  it("a spent model holds only what needs it: the rest get plain drafts, never approved", async () => {
    process.env["GEMINI_API_KEY"] = "shared-test-key";
    const mail = (id: string, category: string, h: number) => ({
      message_id: id, thread_id: null, from_addr: `recruiter@employer-${id}.test`, subject: "About your application",
      body: "Please let us know.", category, job_id: null, received_at: ago(h), reply_error: "no draft was written", reply_draft: null,
    });
    const rows = [mail("o1", "other", 1), mail("o2", "other", 2), mail("a1", "action_needed", 3), mail("f1", "offer", 4)];
    const { db } = fakeDb(rows);
    const out = await redraftHeld(db, { deadline: Date.now() + 20_000, most: 4, now });
    expect(out.looked).toBe(4);
    expect(out.drafted).toBe(2);
    expect(out.plain).toBe(2);
    expect(out.waiting).toBe(2);
    expect(out.whyWaiting).toEqual({ quota: 2 });
    for (const id of ["a1", "f1"]) {
      const r = rows.find((x) => x.message_id === id) as any;
      expect(r.reply_state).toBe("draft");
      expect(r.reply_draft).toMatch(/Pat Example/);
    }
    // The ones only a model can answer stay held, for the next reading.
    for (const id of ["o1", "o2"]) expect((rows.find((x) => x.message_id === id) as any).reply_error).toBe("no draft was written");
    expect(rows.some((r: any) => r.reply_state === "approved")).toBe(false);
    delete process.env["GEMINI_API_KEY"];
  });
});
