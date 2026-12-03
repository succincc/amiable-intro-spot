// A minimal stand-in for the person's own Supabase client, for the Eligible
// Roles and onboarding unit checks (no database, no network): one row each of
// profile and search_config, and member_setup (absent when `setup` is false,
// answering as a database without migration 20261213140000 does). Updates
// honour their filters (the compare-and-set on updated_at); "id" = 1 is the
// person's one row.
export function fakeDb({ profile = {}, search = {}, setup = true, row = null } = {}) {
  const tables = { profile: { ...profile }, search_config: { ...search }, member_setup: row ? { ...row } : null };
  const writes = [];
  const missing = (t) => t === "member_setup" && !setup;
  const NO_TABLE = { code: "PGRST205", message: "Could not find the table 'public.member_setup'" };
  const from = (t) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => (missing(t) ? { data: null, error: NO_TABLE } : { data: tables[t] ? { ...tables[t] } : null, error: null }),
      update: (v) => {
        const filters = [];
        const run = async (returning) => {
          if (missing(t)) return { data: null, error: NO_TABLE };
          const cur = tables[t];
          const hit = !!cur && filters.every(([c, x]) => c === "id" || (x === null ? cur[c] == null : cur[c] === x));
          if (hit) {
            writes.push({ t, op: "update", v });
            tables[t] = { ...cur, ...v };
          }
          return { data: returning ? (hit ? [{ user_id: "me" }] : []) : null, error: null };
        };
        const b = {
          eq: (c, x) => (filters.push([c, x]), b),
          is: (c, x) => (filters.push([c, x]), b),
          select: () => run(true),
          then: (res, rej) => run(false).then(res, rej),
        };
        return b;
      },
      insert: async (v) => {
        if (missing(t)) return { error: NO_TABLE };
        if (tables[t]) return { error: { code: "23505", message: "duplicate key" } };
        writes.push({ t, op: "insert", v });
        tables[t] = { ...v };
        return { error: null };
      },
      upsert: async (v) => {
        if (missing(t)) return { error: NO_TABLE };
        writes.push({ t, op: "upsert", v });
        tables[t] = { ...(tables[t] ?? {}), ...v };
        return { error: null };
      },
    };
    return q;
  };
  return { from, tables, writes };
}
