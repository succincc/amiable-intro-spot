// A minimal stand-in for the person's own Supabase client, for the Eligible
// Roles and onboarding unit checks (no database, no network): one row each of
// profile and search_config, and member_setup (absent when `setup` is false,
// answering as a database without migration 20261213140000 does).
export function fakeDb({ profile = {}, search = {}, setup = true, row = null } = {}) {
  const tables = { profile: { ...profile }, search_config: { ...search }, member_setup: row ? { ...row } : null };
  const writes = [];
  const from = (t) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => {
        if (t === "member_setup" && !setup) return { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.member_setup'" } };
        return { data: tables[t] ? { ...tables[t] } : null, error: null };
      },
      update: (v) => ({
        eq: async () => {
          writes.push({ t, op: "update", v });
          tables[t] = { ...(tables[t] ?? {}), ...v };
          return { error: null };
        },
      }),
      upsert: async (v) => {
        if (t === "member_setup" && !setup) return { error: { code: "PGRST205", message: "no table" } };
        writes.push({ t, op: "upsert", v });
        tables[t] = { ...(tables[t] ?? {}), ...v };
        return { error: null };
      },
    };
    return q;
  };
  return { from, tables, writes };
}
