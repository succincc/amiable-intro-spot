/* eslint-disable @typescript-eslint/no-explicit-any */
// A small in-memory database that answers as the database API does, for the
// tests of the communication passes (urgent, booking, scheduling, notices).
// Tables are plain arrays the test can read back. `missing` names tables the
// "database" does not have yet (before their migration); `rules` are checks
// a write must pass, standing in for the database's own constraints.
// `defaults` are the tables' own column defaults. Not a test itself, and never
// loaded by the app.

type Row = Record<string, any>;

/** The column defaults of the communication tables (migrations 20261130220000 to 222000). */
export const COMMS_DEFAULTS: Record<string, Row> = {
  urgent_notices: { user_id: "u1", state: "open", mode: "recorded", email_state: "none", reminders: 0, noticed_at: null, noticed_by: null, last_reminded_at: null, acted_at: null, acted_how: null },
  notice_prefs: { user_id: "u1", immediate: true, reminders: 2, quiet_from: null, quiet_to: null, assessment_reminders: true },
  scheduling_prefs: { user_id: "u1", earliest_min: 540, latest_min: 1020, days: ["mon", "tue", "wed", "thu", "fri"], min_notice_hours: 18, buffer_min: 15, max_per_day: 2, timezone: null, book_from_links: false },
  booking_requests: { user_id: "u1", state: "requested", minutes: 60, acceptable: [], slot_start: null, slot_end: null, pressed_at: null, evidence: null, stop_reason: null },
};

export type FakeDb = {
  from: (table: string) => any;
  rpc: (fn: string, args?: Row) => Promise<{ data: any; error: { message: string } | null }>;
  /** The rows as they stand, for a test to read back (untyped, as rows are). */
  tables: Record<string, any[]>;
  writes: Array<{ table: string; op: string; patch?: Row }>;
};

export function fakeDb(
  tables: Record<string, Row[]>,
  opts: {
    missing?: string[];
    rpcs?: Record<string, (args?: Row) => any>;
    rules?: Record<string, (next: Row, was: Row | null) => string | null>;
    /** What a new row holds where the write does not say: the tables' own column defaults. */
    defaults?: Record<string, Row>;
  } = {},
): FakeDb {
  let seq = 0;
  const writes: FakeDb["writes"] = [];
  const gone = new Set(opts.missing ?? []);
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let removing = false;
    let cap = Infinity;
    let order: { col: string; asc: boolean } | null = null;
    let head = false;
    const missing = () => ({ data: null, count: null, error: { message: `relation "public.${name}" does not exist`, code: "42P01" } });
    const rule = opts.rules?.[name];
    const run = () => {
      if (gone.has(name)) return missing();
      let hit = rows.filter((r) => filters.every((f) => f(r)));
      if (removing) {
        for (const r of hit) rows.splice(rows.indexOf(r), 1);
        writes.push({ table: name, op: "delete" });
        return { data: hit.map((r) => structuredClone(r)), error: null };
      }
      if (patch) {
        for (const r of hit) {
          const next = { ...r, ...structuredClone(patch) };
          const bad = rule?.(next, r);
          if (bad) return { data: null, error: { message: bad } };
        }
        for (const r of hit) Object.assign(r, structuredClone(patch));
        writes.push({ table: name, op: "update", patch });
        return { data: hit.map((r) => structuredClone(r)), error: null };
      }
      if (order) {
        const { col, asc } = order;
        hit = [...hit].sort((a, b) => (String(a[col] ?? "") < String(b[col] ?? "") ? -1 : String(a[col] ?? "") > String(b[col] ?? "") ? 1 : 0) * (asc ? 1 : -1));
      }
      if (head) return { data: null, count: hit.length, error: null };
      return { data: hit.slice(0, cap).map((r) => structuredClone(r)), count: hit.length, error: null };
    };
    const put = (given: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }, upsert = false) => {
      if (gone.has(name)) return missing();
      const list = Array.isArray(given) ? given : [given];
      const keys = String(o?.onConflict ?? "id").split(",").map((k) => k.trim()).filter((k) => k !== "user_id");
      const made: Row[] = [];
      for (const row of list) {
        const was = upsert ? rows.find((r) => keys.every((k) => r[k] === row[k])) : undefined;
        if (was) {
          if (!o?.ignoreDuplicates) Object.assign(was, structuredClone(row));
          continue;
        }
        const next = { id: row.id ?? `${name}-${++seq}`, ...structuredClone(opts.defaults?.[name] ?? {}), ...structuredClone(row) };
        const bad = rule?.(next, null);
        if (bad) return { data: null, error: { message: bad } };
        rows.push(next);
        made.push(next);
      }
      writes.push({ table: name, op: upsert ? "upsert" : "insert" });
      return { data: made.map((r) => structuredClone(r)), error: null };
    };
    const later = (result: () => any) => {
      const p: any = { select: () => p, then: (ok: any, bad: any) => Promise.resolve(result()).then(ok, bad) };
      return p;
    };
    const q: any = {
      select: (_cols?: string, o?: { count?: string; head?: boolean }) => {
        if (o?.head) head = true;
        return q;
      },
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
      not: (c: string, _op: string, v: unknown) => (filters.push((r) => (r[c] ?? null) !== v), q),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
      gte: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) >= v), q),
      gt: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) > v), q),
      lt: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) < v), q),
      lte: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) <= v), q),
      like: (c: string, v: string) => (filters.push((r) => String(r[c] ?? "").startsWith(v.replace(/%$/, ""))), q),
      or: () => q,
      order: (col: string, o?: { ascending?: boolean }) => ((order = { col, asc: o?.ascending !== false }), q),
      limit: (n: number) => ((cap = n), q),
      update: (p: Row) => ((patch = p), q),
      delete: () => ((removing = true), q),
      insert: (row: Row | Row[]) => later(() => put(row)),
      upsert: (row: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => later(() => put(row, o, true)),
      maybeSingle: async () => {
        const r = run();
        return r.error ? r : { data: (r.data ?? [])[0] ?? null, error: null };
      },
      single: async () => {
        const r = run();
        return r.error ? r : { data: (r.data ?? [])[0] ?? null, error: (r.data ?? []).length ? null : { message: "no rows" } };
      },
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  const rpc = async (fn: string, args?: Row) => {
    const f = opts.rpcs?.[fn];
    return f ? { data: f(args), error: null } : { data: null, error: { message: `function public.${fn} does not exist` } };
  };
  return { from, rpc, tables, writes };
}
