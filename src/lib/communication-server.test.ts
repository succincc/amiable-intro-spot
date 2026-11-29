/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/calendar.server", () => ({ busyBetween: async () => null }));
const { readCommunication, setReplyKind } = await import("./communication.server");

/** The person's own session, as row-level security leaves it: their rows only. */
function session(opts: { switches?: any; tableMissing?: boolean; profile?: any } = {}) {
  const calls: Array<{ op: string; patch?: any }> = [];
  let row = opts.switches ?? null;
  const chain = (result: () => any): any => {
    const self: any = {
      maybeSingle: async () => result(),
      then: (ok: any, bad: any) => Promise.resolve(result()).then(ok, bad),
    };
    for (const m of ["select", "eq", "in", "gte", "is", "not", "order", "limit"])
      self[m] = () => self;
    return self;
  };
  return {
    calls,
    supabase: {
      from(table: string) {
        if (table === "reply_switches")
          return {
            select: () =>
              chain(() =>
                opts.tableMissing
                  ? { data: null, error: { message: 'relation "reply_switches" does not exist' } }
                  : { data: row, error: null },
              ),
            update: (patch: any) => {
              calls.push({ op: "update", patch });
              const had = row;
              if (row) row = { ...row, ...patch };
              return chain(() => ({ data: had ? [{ user_id: "me" }] : [], error: null }));
            },
            insert: async (patch: any) => {
              calls.push({ op: "insert", patch });
              row = { ...patch };
              return { error: null };
            },
          };
        if (table === "profile")
          return {
            select: () =>
              chain(() => ({
                data: opts.profile ?? {
                  autopilot: true,
                  auto_reply: false,
                  availability: "Weekdays 9am to 5pm",
                },
              })),
          };
        return { select: () => chain(() => ({ data: [], error: null })) };
      },
    },
  };
}

describe("the person's Communication settings", () => {
  it("every kind is off until switched on, described in plain words, with what it still needs", async () => {
    const { supabase } = session();
    const c = await readCommunication(supabase);
    expect(c.ready).toBe(true);
    expect(c.kinds.map((k) => k.kind)).toEqual([
      "acknowledge",
      "scheduling",
      "verified_facts",
      "interview_details",
      "follow_up",
      "offer_details",
    ]);
    expect(c.kinds.every((k) => k.on === false && k.will.length && k.never.length)).toBe(true);
    expect([c.autopilot, c.autoReply, c.availabilityStated, c.calendarReadable]).toEqual([
      true,
      false,
      true,
      false,
    ]);
    expect(c.kinds.find((k) => k.kind === "scheduling")!.needs.join(" ")).toMatch(/calendar/i);
    expect(c.kinds.find((k) => k.kind === "verified_facts")!.needs.join(" ")).toMatch(
      /confirm your details/,
    );
  });

  it("before the migration says so, with everything off", async () => {
    const c = await readCommunication(session({ tableMissing: true }).supabase);
    expect(c.ready).toBe(false);
    expect(c.kinds.some((k) => k.on)).toBe(false);
  });

  it("switches one kind: the row made the first time, changed after; a kind that is not one of the six is refused", async () => {
    const s = session();
    expect(await setReplyKind(s.supabase, { kind: "scheduling", on: true })).toEqual({ ok: true });
    expect(s.calls.map((c) => c.op)).toEqual(["update", "insert"]);
    expect(s.calls[1]!.patch).toEqual({ scheduling: true });
    expect(await setReplyKind(s.supabase, { kind: "scheduling", on: false })).toEqual({ ok: true });
    expect(s.calls[2]).toEqual({ op: "update", patch: { scheduling: false } });
    expect((await setReplyKind(s.supabase, { kind: "accept_offers", on: true })).ok).toBe(false);
    expect(s.calls.length).toBe(3);
  });
});
