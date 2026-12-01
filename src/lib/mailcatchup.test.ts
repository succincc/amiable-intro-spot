// The mailbox catch-up (fc-resilience): idempotent by message id, the cursor moved only past messages
// durably recorded, oldest first, a failed write stops it there, never further back than seven days.
// SYNTHETIC: an in-memory table and mailbox; nothing real is read.
import { describe, expect, it } from "vitest";
import { CATCHUP, advanceCursor, catchUpQuery } from "./mailcatchup";
import { catchUp } from "./mailcatchup.server";

const H = 3_600_000;
const NOW = Date.parse("2026-12-01T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** A tiny stand-in for the scoped Supabase client: email_sync and emails, with failures on demand. */
function fakeDb({ column = true, cursor = null as string | null, failWrites = new Set<string>(), syncRow = true } = {}) {
  const emails = new Map<string, { message_id: string; received_at: string }>();
  const sync = syncRow ? [{ id: 7, catchup_cursor: cursor, catchup_at: null as string | null }] : [];
  const writes: string[] = [];
  const q = (table: string) => {
    const st: any = { table, filters: [] as Array<[string, string, unknown]>, order: null, lim: null };
    const run = () => {
      if (table === "email_sync") {
        if (!column) return { data: null, error: { code: "42703" } };
        return { data: sync.map((r) => ({ id: r.id, catchup_cursor: r.catchup_cursor })), error: null };
      }
      let rows = [...emails.values()];
      for (const [k, op, v] of st.filters) if (op === "in") rows = rows.filter((r: any) => (v as string[]).includes(r[k]));
      if (st.order) rows.sort((a, b) => b.received_at.localeCompare(a.received_at));
      if (st.lim) rows = rows.slice(0, st.lim);
      return { data: rows, error: null };
    };
    const chain: any = {
      select: () => chain,
      eq: (k: string, v: unknown) => { st.filters.push([k, "eq", v]); return chain; },
      in: (k: string, v: unknown) => { st.filters.push([k, "in", v]); return chain; },
      order: () => { st.order = true; return chain; },
      limit: (n: number) => { st.lim = n; return Promise.resolve(run()); },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
      update: (v: any) => ({
        eq: (_k: string, id: number) => {
          writes.push(String(v.catchup_cursor));
          const r = sync.find((x) => x.id === id);
          if (r) Object.assign(r, v);
          return Promise.resolve({ error: null });
        },
      }),
    };
    return chain;
  };
  const ingest = async (_s: any, msgs: Array<{ message_id: string; received_at: string }>, opts: { handled?: string[] }) => {
    let errors = 0;
    for (const m of msgs) {
      if (failWrites.has(m.message_id)) { errors++; continue; }
      if (m.message_id.startsWith("personal")) { opts.handled?.push(m.message_id); continue; } // left out on purpose
      emails.set(m.message_id, { message_id: m.message_id, received_at: m.received_at });
      opts.handled?.push(m.message_id);
    }
    return { errors };
  };
  return { supabase: { from: q }, emails, sync, writes, ingest };
}

/** A mailbox: ids newest first, as Gmail lists them. */
function fakeGmail(msgs: Array<{ id: string; at: number }>, unreadable = new Set<string>()) {
  const listed: string[] = [];
  return {
    listed,
    list: async (_s: any, query: string) => {
      listed.push(query);
      const after = /after:(\d+)/.exec(query);
      const since = after ? Number(after[1]) * 1000 : NOW - 6 * H;
      return { ids: msgs.filter((m) => m.at >= since).sort((a, b) => b.at - a.at).map((m) => m.id), more: false };
    },
    fetchById: async (_s: any, ids: string[]) => ids.filter((id) => !unreadable.has(id)).map((id) => ({ message_id: id, received_at: iso(msgs.find((m) => m.id === id)!.at) })),
  };
}

describe("mail catch-up rules", () => {
  it("reads from the cursor less the overlap, clamped to seven days; no cursor: the ordinary window", () => {
    expect(catchUpQuery(null, NOW).query).toBe("in:inbox newer_than:6h");
    const q = catchUpQuery(iso(NOW - 10 * H), NOW);
    expect(q.query).toBe(`in:inbox after:${Math.floor((NOW - 10 * H - 30 * 60_000) / 1000)}`);
    expect(q.behindH).toBe(10);
    const far = catchUpQuery(iso(NOW - 30 * 24 * H), NOW);
    expect(far.clamped).toBe(true);
    expect(far.from).toBe(iso(NOW - CATCHUP.maxDays * 24 * H));
  });
  it("moves the cursor only over an unbroken run of recorded messages, never backwards", () => {
    const ordered = [{ message_id: "a", received_at: iso(NOW - 3 * H) }, { message_id: "b", received_at: iso(NOW - 2 * H) }, { message_id: "c", received_at: iso(NOW - H) }];
    expect(advanceCursor(null, ordered, new Set(["a", "b", "c"]))).toEqual({ cursor: iso(NOW - H), moved: 3, stoppedAt: null });
    expect(advanceCursor(null, ordered, new Set(["a", "c"]))).toEqual({ cursor: iso(NOW - 3 * H), moved: 1, stoppedAt: 1 });
    expect(advanceCursor(iso(NOW), ordered, new Set(["a", "b", "c"])).cursor).toBe(iso(NOW));
    expect(advanceCursor(iso(NOW - 5 * H), ordered, new Set()).cursor).toBe(iso(NOW - 5 * H));
  });
});

describe("mail catch-up after an outage", () => {
  // A 10-hour outage: 40 messages arrived, more than the ordinary reading's 30 in 6 hours would ever see.
  const mail = Array.from({ length: 40 }, (_, i) => ({ id: `m${String(i).padStart(2, "0")}`, at: NOW - 10 * H + i * 15 * 60_000 }));

  it("files every message once, oldest first, and moves the cursor to the newest", async () => {
    const db = fakeDb({ cursor: iso(NOW - 10 * H - 60_000) });
    const gm = fakeGmail(mail);
    const r = await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest });
    expect(r.ok).toBe(true);
    expect(db.emails.size).toBe(40);
    expect(r).toMatchObject({ listed: 40, read: 40, filed: 40, already: 0, persisted: true, stopped_at_unrecorded: false });
    expect(db.sync[0]?.catchup_cursor).toBe(iso(mail[39]!.at));
    // Saved after each batch of 25, never past what was filed.
    expect(db.writes).toEqual([iso(mail[24]!.at), iso(mail[39]!.at)]);
    // Again: idempotent, nothing read twice, nothing filed twice.
    const again = await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest });
    expect(again).toMatchObject({ read: 0, already: 3, filed: 0 }); // the 30-minute overlap: three on file, none read again
    expect(db.emails.size).toBe(40);
  });

  it("a write that fails stops the cursor before it, and the next pass files it", async () => {
    const fail = new Set(["m10"]);
    const db = fakeDb({ cursor: iso(NOW - 10 * H - 60_000), failWrites: fail });
    const gm = fakeGmail(mail);
    const r = await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest });
    expect(r.stopped_at_unrecorded).toBe(true);
    expect(db.sync[0]?.catchup_cursor).toBe(iso(mail[9]!.at));
    expect(db.emails.has("m10")).toBe(false);
    fail.clear();
    const r2 = await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest });
    expect(r2.ok).toBe(true);
    expect(db.emails.has("m10")).toBe(true);
    expect(db.emails.size).toBe(40);
    expect(db.sync[0]?.catchup_cursor).toBe(iso(mail[39]!.at));
  });

  it("a message that cannot be read is not passed over; mail left out on purpose is", async () => {
    const mixed = [...mail.slice(0, 5), { id: "personal-1", at: NOW - 8 * H + 60_000 }];
    const db = fakeDb({ cursor: iso(NOW - 10 * H - 60_000) });
    const gm = fakeGmail(mixed, new Set(["m02"]));
    await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest });
    expect(db.sync[0]?.catchup_cursor).toBe(iso(mail[1]!.at));
    const gm2 = fakeGmail(mixed);
    await catchUp(db.supabase, { now: NOW, list: gm2.list, fetchById: gm2.fetchById, ingest: db.ingest });
    expect(db.sync[0]?.catchup_cursor).toBe(iso(NOW - 8 * H + 60_000));
    expect(db.emails.has("personal-1")).toBe(false);
  });

  it("takes the oldest first when there are more than one pass reads", async () => {
    const db = fakeDb({ cursor: iso(NOW - 10 * H - 60_000) });
    const gm = fakeGmail(mail);
    const r = await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest, opts: { ...CATCHUP, cap: 10, batch: 5 } });
    expect(r.more).toBe(true);
    expect([...db.emails.keys()].sort()).toEqual(mail.slice(0, 10).map((m) => m.id));
    expect(db.sync[0]?.catchup_cursor).toBe(iso(mail[9]!.at));
  });

  it("without the migration: files what it finds from the newest on file, keeps no cursor, says so", async () => {
    const db = fakeDb({ column: false });
    db.emails.set("old", { message_id: "old", received_at: iso(NOW - 10 * H) });
    const gm = fakeGmail(mail);
    const r = await catchUp(db.supabase, { now: NOW, list: gm.list, fetchById: gm.fetchById, ingest: db.ingest });
    expect(r).toMatchObject({ ok: true, persisted: false, saved: 0 });
    expect(gm.listed[0]).toBe(`in:inbox after:${Math.floor((NOW - 10 * H - 30 * 60_000) / 1000)}`);
    expect(db.emails.size).toBe(41);
  });
});
