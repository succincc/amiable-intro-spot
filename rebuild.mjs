// The database rebuilt from the repository.
//
// The migrations in supabase/migrations do not replay into the production
// database: part of it was made outside them (measured 28 Nov: 26 of 51
// fail on an empty database). So the structure is taken from the database
// itself (schema_export(), owner only, structure and never data) and kept in
// supabase/baseline/: schema.json as the database states it, schema.sql to
// rebuild it. A rebuild is then checked by exporting the rebuilt database
// and comparing the two, part by part.
//
//   node rebuild.mjs export          live structure -> EXPORT_FILE (JSON)
//                                    and SQL_FILE (the rebuild), struck clean
//   node rebuild.mjs sql <json> <sql> the SQL that rebuilds a structure, to a file
//   node rebuild.mjs compare <a> <b> what differs between two structures
//
// Addresses and anything shaped like a credential are struck out of what is
// kept; a rebuild needing one says so in the comparison, never guesses it.
import "./quiet.mjs";
import fs from "node:fs";

const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Anything shaped like a credential, should a function carry one (a key in
// a scheduled request, say): a signed token, a provider key, a long token.
const SECRET = /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|\bsb_(?:secret|publishable)_[\w-]+|\b(?:sk|rk|pk)_(?:live|test)_[\w]+|\bAIza[\w-]{30,}|\bgsk_[\w]{20,}|\bgh[pousr]_[\w]{20,}|\bxox[abps]-[\w-]{10,}|(?<=['"])[A-Za-z0-9+/_-]{40,}={0,2}(?=['"])/g;
export const hush = (text) => String(text ?? "").replace(ADDRESS, "[an address]").replace(SECRET, "[a secret]");
/** Extensions only the hosted platform has; a rebuild elsewhere goes on without them. */
export const PLATFORM_ONLY = new Set(["pg_cron", "pg_net", "pg_graphql", "pgsodium", "supabase_vault", "pg_stat_statements", "pgjwt", "pg_jsonschema", "wrappers", "index_advisor", "hypopg"]);

const CMD = { r: "select", a: "insert", w: "update", d: "delete", "*": "all" };
const q = (name) => (/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${String(name).replace(/"/g, '""')}"`);

/** One policy as SQL. */
export function policySql(table, p) {
  const roles = (p.roles ?? []).length ? p.roles.map((r) => (r === "public" ? "public" : q(r))).join(", ") : "public";
  return (
    `create policy ${q(p.name)} on ${table} as ${p.permissive === false ? "restrictive" : "permissive"} for ${CMD[p.cmd] ?? "all"} to ${roles}` +
    (p.using ? ` using (${p.using})` : "") +
    (p.check ? ` with check (${p.check})` : "") +
    ";"
  );
}

/** Views in an order in which each comes after the views it reads. */
export function viewOrder(views) {
  const names = Object.keys(views);
  const done = [];
  const left = new Set(names);
  while (left.size) {
    const ready = [...left].filter((v) => ![...left].some((o) => o !== v && new RegExp(`\\b${o}\\b`).test(views[v].def)));
    const take = ready.length ? ready.sort() : [...left].sort().slice(0, 1);
    for (const v of take) {
      done.push(v);
      left.delete(v);
    }
  }
  return done;
}

/** The SQL that rebuilds a structure exported by schema_export(). */
export function toSql(x) {
  const out = ["-- Rebuilt from supabase/baseline/schema.json by rebuild.mjs. Structure only.", "set check_function_bodies = off;", ""];
  for (const e of x.extensions ?? []) {
    if (e === "plpgsql") continue;
    // One the platform alone has is tried, and passed over where it is missing.
    if (PLATFORM_ONLY.has(e)) out.push(`create schema if not exists extensions;`, `do $$ begin create extension if not exists ${q(e)} with schema extensions; exception when others then raise notice 'extension ${e} is not available here'; end $$;`);
    // In their own schema, as the platform keeps them (indexes name them there).
    else out.push(`create schema if not exists extensions;`, `create extension if not exists ${q(e)} with schema extensions;`);
  }
  for (const [t, labels] of Object.entries(x.enums ?? {})) out.push(`create type public.${q(t)} as enum (${labels.map((l) => `'${l.replace(/'/g, "''")}'`).join(", ")});`);
  for (const s of x.sequences ?? []) out.push(`create sequence if not exists public.${q(s)};`);
  const tables = Object.entries(x.tables ?? {}).sort(([a], [b]) => a.localeCompare(b));
  // Tables first, without defaults (a default may call a function that takes
  // a table's row: neither could be made first otherwise).
  for (const [t, d] of tables) {
    const cols = (d.columns ?? []).map((c) => {
      let s = `  ${q(c.name)} ${c.type}`;
      if (c.identity) s += ` generated ${c.identity === "a" ? "always" : "by default"} as identity`;
      if (c.generated === "s" && c.default) s += ` generated always as (${c.default}) stored`;
      if (c.not_null && !c.identity) s += " not null";
      return s;
    });
    out.push(`create table public.${q(t)} (\n${cols.join(",\n")}\n);`);
  }
  out.push("");
  for (const [, f] of Object.entries(x.functions ?? {}).sort(([a], [b]) => a.localeCompare(b))) out.push(`${hush(f.def).trim()};`, "");
  for (const [t, d] of tables)
    for (const c of d.columns ?? []) if (c.default && c.generated !== "s" && !c.identity) out.push(`alter table public.${q(t)} alter column ${q(c.name)} set default ${c.default};`);
  // Keys and checks before the foreign keys that lean on them.
  for (const kinds of [["p", "u", "c", "x"], ["f"]])
    for (const [t, d] of tables)
      for (const k of d.constraints ?? []) if (kinds.includes(k.type) && !(k.type === "c" && /NOT NULL/.test(k.def) && /^\w+_not_null$/.test(k.name))) out.push(`alter table public.${q(t)} add constraint ${q(k.name)} ${k.def};`);
  for (const [, d] of tables) for (const i of d.indexes ?? []) out.push(`${i};`);
  for (const v of viewOrder(x.views ?? {})) {
    const opts = x.views[v].options?.length ? ` with (${x.views[v].options.join(", ")})` : "";
    out.push(`create view public.${q(v)}${opts} as ${x.views[v].def.trim().replace(/;$/, "")};`);
  }
  for (const [, d] of tables) for (const tr of d.triggers ?? []) out.push(`${tr};`);
  for (const [t, d] of tables) {
    if (d.rls) out.push(`alter table public.${q(t)} enable row level security;`);
    if (d.force_rls) out.push(`alter table public.${q(t)} force row level security;`);
    for (const p of d.policies ?? []) out.push(policySql(`public.${q(t)}`, p));
  }
  // Who may do what: exactly what the database says, nothing by default.
  for (const [t, d] of [...tables, ...Object.entries(x.views ?? {})]) {
    out.push(`revoke all on public.${q(t)} from anon, authenticated, service_role;`);
    for (const g of d.grants ?? []) {
      const [role, priv] = g.split(":");
      out.push(`grant ${priv.toLowerCase()} on public.${q(t)} to ${q(role)};`);
    }
  }
  for (const [sig, f] of Object.entries(x.functions ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    out.push(`revoke all on function public.${sig} from public, anon, authenticated, service_role;`);
    for (const r of f.execute ?? []) out.push(`grant execute on function public.${sig} to ${r === "public" ? "public" : q(r)};`);
  }
  for (const t of x.publication ?? []) out.push(`alter publication supabase_realtime add table public.${q(t)};`);
  for (const b of x.storage_buckets ?? []) out.push(`insert into storage.buckets (id, name, public) values ('${b.id}', '${b.id}', ${b.public ? "true" : "false"}) on conflict (id) do nothing;`);
  for (const p of x.storage_policies ?? []) out.push(policySql("storage.objects", p));
  return `${out.join("\n")}\n`;
}

/** What differs between two exported structures, by part and name. */
export function compare(a, b) {
  const diffs = [];
  const keys = (o) => new Set(Object.keys(o ?? {}));
  for (const part of ["tables", "views", "functions"]) {
    const ka = keys(a[part]);
    const kb = keys(b[part]);
    for (const k of ka) if (!kb.has(k)) diffs.push(`${part}: ${k} missing from the rebuild`);
    for (const k of kb) if (!ka.has(k)) diffs.push(`${part}: ${k} only in the rebuild`);
  }
  const norm = (v) => JSON.stringify(v ?? null);
  for (const [t, d] of Object.entries(a.tables ?? {})) {
    const r = b.tables?.[t];
    if (!r) continue;
    for (const field of ["rls", "force_rls", "columns", "triggers", "policies", "grants"]) if (norm(d[field]) !== norm(r[field])) diffs.push(`table ${t}: ${field} differ`);
    const cons = (x) => (x ?? []).map((k) => `${k.type} ${k.def}`).sort();
    if (norm(cons(d.constraints)) !== norm(cons(r.constraints))) diffs.push(`table ${t}: constraints differ`);
    if (norm([...(d.indexes ?? [])].sort()) !== norm([...(r.indexes ?? [])].sort())) diffs.push(`table ${t}: indexes differ`);
  }
  for (const [f, d] of Object.entries(a.functions ?? {})) {
    const r = b.functions?.[f];
    if (!r) continue;
    if (hush(d.def).trim() !== hush(r.def).trim()) diffs.push(`function ${f}: definition differs`);
    if (norm(d.execute) !== norm(r.execute)) diffs.push(`function ${f}: who may run it differs`);
  }
  for (const [v, d] of Object.entries(a.views ?? {})) if (b.views?.[v] && norm(d.def) !== norm(b.views[v].def)) diffs.push(`view ${v}: definition differs`);
  // Extensions: a platform-only one missing from a rebuild elsewhere is the
  // place, not the rebuild; it is said apart, not counted.
  const extA = (a.extensions ?? []).filter((e) => !PLATFORM_ONLY.has(e));
  const extB = (b.extensions ?? []).filter((e) => !PLATFORM_ONLY.has(e));
  if (norm(extA) !== norm(extB)) diffs.push("extensions differ");
  for (const part of ["enums", "publication", "storage_buckets", "storage_policies"]) if (norm(a[part]) !== norm(b[part])) diffs.push(`${part} differ`);
  return diffs;
}

async function exportLive() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/schema_export`, {
    method: "POST",
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!res.ok) throw new Error(`schema_export: ${res.status} ${(await res.text()).slice(0, 160)}`);
  const raw = await res.text();
  const x = JSON.parse(hush(raw));
  const struck = (raw.match(SECRET) ?? []).length;
  console.log(`structure: ${Object.keys(x.tables ?? {}).length} tables, ${Object.keys(x.functions ?? {}).length} functions, ${Object.keys(x.views ?? {}).length} views; platform-only extensions: ${(x.extensions ?? []).filter((e) => PLATFORM_ONLY.has(e)).join(", ") || "none"}; secret-shaped strings struck out: ${struck}`);
  if (process.env.EXPORT_FILE) fs.writeFileSync(process.env.EXPORT_FILE, `${JSON.stringify(x, null, 1)}\n`);
  if (process.env.SQL_FILE) fs.writeFileSync(process.env.SQL_FILE, toSql(x));
}

if (process.env.REBUILD_IMPORT_ONLY !== "1" && import.meta.url === `file://${process.argv[1]}`) {
  const [mode, a, b] = process.argv.slice(2);
  if (mode === "export") await exportLive();
  // To a file, not the screen: the screen's privacy nets would rewrite words
  // in the SQL that look like names or keys (pg_trgm came out as pg_[…]).
  else if (mode === "sql") fs.writeFileSync(b, toSql(JSON.parse(fs.readFileSync(a, "utf8"))));
  else if (mode === "compare") {
    const diffs = compare(JSON.parse(fs.readFileSync(a, "utf8")), JSON.parse(fs.readFileSync(b, "utf8")));
    console.log(diffs.length ? diffs.join("\n") : "the rebuild matches, part by part");
    console.log(`differences: ${diffs.length}`);
    process.exit(diffs.length ? 1 : 0);
  } else {
    console.error("usage: node rebuild.mjs export | sql <json> <out.sql> | compare <a.json> <b.json>");
    process.exit(2);
  }
}
