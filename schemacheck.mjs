// The database structure the panel's server code asks for, against what the
// migrations make and what the generated types (src/integrations/supabase/
// types.ts) say.
//
// The server code names tables and columns in strings — .from("jobs"),
// .select("id,title"), .eq("help_reason", …), .update({ send_hold: … }) —
// that no compiler checks: a column a migration never made, or one named
// wrong, fails only when the request is made, in production. This reads
// every such string in src/lib and src/routes/api and says, for each table
// and column, whether the structure has it:
//
//   error     a table or column no migration (nor the production baseline,
//             supabase/baseline/schema.json) makes
//   behind    made by a migration, missing from types.ts: the generated
//             types are older than the database (code reads it untyped)
//
//   node schemacheck.mjs                 the repository alone
//   node schemacheck.mjs --db <name>     also against a local database built
//                                        from the migrations (psql; PGHOST…)
//
// Exit 1 on any error. Counts and names of tables and columns only.
import "./quiet.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/** SQL without its comments. */
export function sqlWithoutComments(sql) {
  return String(sql).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
}

/** The text inside the parenthesis that opens at `at`, and where it closes. */
function group(text, at) {
  let depth = 0;
  let quote = null;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return { inner: text.slice(at + 1, i), end: i };
  }
  return { inner: text.slice(at + 1), end: text.length };
}

/** Split at commas outside parentheses and quotes. */
export function topLevel(text, sep = ",") {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (const c of String(text)) {
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") quote = c;
    if (c === "(" || c === "{" || c === "[") depth++;
    if (c === ")" || c === "}" || c === "]") depth--;
    if (c === sep && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

const ident = (s) => String(s ?? "").replace(/^"|"$/g, "").toLowerCase();
const NAME = `(?:"?(?:public|auth|storage)"?\\.)?("?[A-Za-z_][\\w$]*"?)`;

/**
 * What a set of migrations makes: tables (with their columns), views and
 * functions, by name. Every migration's additions are kept (a later drop is
 * not subtracted: the production baseline says what is there now).
 */
export function readMigrations(texts) {
  const tables = new Map();
  const views = new Set();
  const functions = new Set();
  const cols = (t) => {
    if (!tables.has(t)) tables.set(t, new Set());
    return tables.get(t);
  };
  for (const raw of texts) {
    const sql = sqlWithoutComments(raw);
    for (const m of sql.matchAll(new RegExp(`create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(`, "gi"))) {
      const t = ident(m[1]);
      const set = cols(t);
      const { inner } = group(sql, m.index + m[0].length - 1);
      for (const item of topLevel(inner)) {
        const first = item.split(/\s+/)[0] ?? "";
        if (/^(constraint|primary|unique|check|foreign|exclude|like)$/i.test(first)) continue;
        set.add(ident(first));
      }
    }
    for (const m of sql.matchAll(new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${NAME}\\s+([\\s\\S]*?);`, "gi"))) {
      const t = ident(m[1]);
      for (const action of topLevel(m[2])) {
        const add = action.match(/^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?("?[A-Za-z_][\w$]*"?)/i);
        if (add && !/^(constraint|primary|unique|check|foreign|exclude)$/i.test(ident(add[1]))) cols(t).add(ident(add[1]));
        const ren = action.match(/^rename\s+(?:column\s+)?("?[A-Za-z_][\w$]*"?)\s+to\s+("?[A-Za-z_][\w$]*"?)/i);
        if (ren) cols(t).add(ident(ren[2]));
      }
    }
    for (const m of sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?(?:materialized\\s+)?view\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}`, "gi"))) views.add(ident(m[1]));
    for (const m of sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${NAME}\\s*\\(`, "gi"))) functions.add(ident(m[1]));
  }
  return { tables, views, functions };
}

/** The production baseline (schema.json), in the same shape. */
export function readBaseline(json) {
  const tables = new Map();
  for (const [t, v] of Object.entries(json?.tables ?? {})) tables.set(ident(t), new Set((v.columns ?? []).map((c) => ident(c.name))));
  const views = new Set(Object.keys(json?.views ?? {}).map(ident));
  const functions = new Set(
    Object.entries(json?.functions ?? {}).map(([k, v]) => ident(v?.name ?? String(k).replace(/\(.*$/, ""))),
  );
  return { tables, views, functions };
}

/** The generated types: each table's and view's Row columns, and the functions. */
export function readTypes(ts) {
  const tables = new Map();
  const functions = new Set();
  const text = String(ts);
  const section = (name) => {
    const at = text.search(new RegExp(`\\n\\s{4}${name}: \\{`));
    if (at < 0) return "";
    const open = text.indexOf("{", at);
    let depth = 0;
    for (let i = open; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
    }
    return "";
  };
  for (const part of ["Tables", "Views"]) {
    const body = section(part);
    for (const m of body.matchAll(/\n\s{6}(\w+): \{\s*\n\s*Row: \{([\s\S]*?)\n\s{8}\}/g)) {
      tables.set(m[1], new Set([...m[2].matchAll(/\n\s{10}(\w+)\??:/g)].map((x) => x[1])));
    }
  }
  for (const m of section("Functions").matchAll(/\n\s{6}(\w+): \{/g)) functions.add(m[1]);
  return { tables, functions };
}

/** Merge structures: a table's columns are every column any of them names. */
export function merge(...parts) {
  const tables = new Map();
  const views = new Set();
  const functions = new Set();
  for (const p of parts) {
    for (const [t, set] of p.tables ?? []) {
      if (!tables.has(t)) tables.set(t, new Set());
      for (const c of set) tables.get(t).add(c);
    }
    for (const v of p.views ?? []) views.add(v);
    for (const f of p.functions ?? []) functions.add(f);
  }
  return { tables, views, functions };
}

// ---------------------------------------------------------------------------
// What the code asks for.
// ---------------------------------------------------------------------------

const FILTERS = "select|eq|neq|gt|gte|lt|lte|like|ilike|is|in|contains|containedBy|overlaps|order|not|textSearch";

/** The columns a select string names (embedded tables, counts and * are left out). */
export function selectColumns(s) {
  const out = [];
  for (const item of topLevel(String(s))) {
    if (item === "*" || item.includes("(")) continue;
    let c = item.includes(":") && !item.includes("::") ? item.split(":").pop() : item;
    c = c.split("::")[0].split("->")[0].trim();
    if (/^[A-Za-z_]\w*$/.test(c)) out.push(c);
  }
  return out;
}

/** Top-level keys of the object literal that opens at `at` ({), or null where it is not a plain literal. */
function literalKeys(text, at) {
  if (text[at] !== "{") return null;
  let depth = 0;
  let end = at;
  for (let i = at; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const keys = [];
  for (const item of topLevel(text.slice(at + 1, end))) {
    if (item.startsWith("...") || item.startsWith("[")) continue;
    const m = item.match(/^["']?([A-Za-z_]\w*)["']?\s*(?::|$)/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

/** Every (table, column) a source file's queries name, with the line. */
export function referencesIn(src, file = "") {
  const text = String(src);
  const out = [];
  const lineAt = (i) => text.slice(0, i).split("\n").length;
  for (const m of text.matchAll(/\.from\(\s*"([A-Za-z_]\w*)"\s*\)/g)) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (/(?:Array|Buffer|Uint8Array|storage\s*)\s*$/.test(before) || /storage\s*$/.test(before.replace(/\)\s*$/, ""))) continue;
    const table = m[1];
    out.push({ file, line: lineAt(m.index), table, column: null, how: "from" });
    // The chain: up to the end of the statement or the next .from(.
    let end = text.length;
    let depth = 0;
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const c = text[i];
      if (c === "(" || c === "{" || c === "[") depth++;
      else if (c === ")" || c === "}" || c === "]") {
        if (--depth < 0) {
          end = i;
          break;
        }
      } else if (depth === 0 && (c === ";" || (c === "," && !/^\s*\./.test(text.slice(i + 1, i + 40))))) {
        end = i;
        break;
      }
      if (text.startsWith(".from(", i) && i > m.index + m[0].length) {
        end = i;
        break;
      }
    }
    const chain = text.slice(m.index + m[0].length, end);
    const base = m.index + m[0].length;
    for (const f of chain.matchAll(new RegExp(`\\.(${FILTERS})\\(\\s*"([^"]+)"`, "g"))) {
      const cols = f[1] === "select" ? selectColumns(f[2]) : [f[2].split("->")[0].trim()];
      for (const c of cols) if (/^[A-Za-z_]\w*$/.test(c)) out.push({ file, line: lineAt(base + f.index), table, column: c, how: f[1] });
    }
    for (const w of chain.matchAll(/\.(update|insert|upsert)\(\s*(\[\s*)?\{/g)) {
      const at = base + w.index + w[0].length - 1;
      for (const k of literalKeys(text, at) ?? []) out.push({ file, line: lineAt(at), table, column: k, how: w[1] });
    }
  }
  for (const m of text.matchAll(/\.rpc\(\s*"([A-Za-z_]\w*)"/g)) out.push({ file, line: lineAt(m.index), table: null, column: null, fn: m[1], how: "rpc" });
  return out;
}

/** The checks: each reference against the structure the migrations make, and against the types. */
export function check(refs, made, typed) {
  const errors = [];
  const behind = [];
  const seen = new Set();
  for (const r of refs) {
    const key = `${r.how === "rpc" ? `rpc:${r.fn}` : `${r.table}.${r.column ?? ""}`}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (r.how === "rpc") {
      if (!made.functions.has(r.fn)) errors.push({ ...r, why: "no migration makes this function" });
      else if (!typed.functions.has(r.fn)) behind.push({ ...r, why: "function missing from types.ts" });
      continue;
    }
    const isView = made.views.has(r.table);
    if (!made.tables.has(r.table) && !isView) {
      if (r.column === null) errors.push({ ...r, why: "no migration makes this table" });
      continue;
    }
    if (r.column === null) {
      if (!typed.tables.has(r.table)) behind.push({ ...r, why: "table missing from types.ts" });
      continue;
    }
    if (isView) continue; // a view's columns are its query's; the types say them where they are generated
    // A function taking the table's row is a computed column (PostgREST).
    if (!made.tables.get(r.table).has(r.column) && made.functions.has(r.column)) continue;
    if (!made.tables.get(r.table).has(r.column)) errors.push({ ...r, why: "no migration makes this column" });
    else if (typed.tables.has(r.table) && !typed.tables.get(r.table).has(r.column)) behind.push({ ...r, why: "column missing from types.ts" });
  }
  return { errors, behind, references: refs.length, distinct: seen.size };
}

/** The structure as a local database has it (information_schema), through psql. */
export function fromDatabase(db) {
  const q = (sql) => execFileSync("psql", ["-d", db, "-qtAX", "-F", "|", "-c", sql], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  const tables = new Map();
  for (const l of q("select table_name, column_name from information_schema.columns where table_schema = 'public'")) {
    const [t, c] = l.split("|");
    if (!tables.has(t)) tables.set(t, new Set());
    tables.get(t).add(c);
  }
  const views = new Set(q("select table_name from information_schema.views where table_schema = 'public'"));
  const functions = new Set(q("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'"));
  return { tables, views, functions };
}

/** The files the check reads: the server code (src/lib, src/routes/api), tests left out. */
export function serverFiles(root = ROOT) {
  const walk = (d) =>
    fs.existsSync(path.join(root, d))
      ? fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
      : [];
  return [...walk("src/lib"), ...walk("src/routes/api")].filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
}

export function structureOf(root = ROOT) {
  const dir = path.join(root, "supabase/migrations");
  const texts = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
  const baselineFile = path.join(root, "supabase/baseline/schema.json");
  const baseline = fs.existsSync(baselineFile) ? readBaseline(JSON.parse(fs.readFileSync(baselineFile, "utf8"))) : merge();
  const typed = readTypes(fs.readFileSync(path.join(root, "src/integrations/supabase/types.ts"), "utf8"));
  return { made: merge(baseline, readMigrations(texts)), typed };
}

function main(argv) {
  const at = argv.indexOf("--db");
  const db = at >= 0 ? argv[at + 1] : null;
  const { made, typed } = structureOf();
  const refs = serverFiles().flatMap((f) => referencesIn(fs.readFileSync(path.join(ROOT, f), "utf8"), f));
  const r = check(refs, made, typed);
  console.log(`schema check: ${r.references} references in the server code, ${r.distinct} distinct tables, columns and functions`);
  for (const e of r.errors) console.log(`  error: ${e.file}:${e.line} ${e.fn ? `function ${e.fn}` : `${e.table}${e.column ? `.${e.column}` : ""}`}: ${e.why}`);
  const byTable = new Map();
  for (const b of r.behind) byTable.set(b.table ?? "functions", [...(byTable.get(b.table ?? "functions") ?? []), b.column ?? b.fn ?? "(the table)"]);
  for (const [t, cs] of byTable) console.log(`  behind: ${t}: ${[...new Set(cs)].join(", ")} (made by migrations, missing from types.ts)`);
  let dbErrors = 0;
  if (db) {
    const live = fromDatabase(db);
    const d = check(refs, live, typed);
    dbErrors = d.errors.length;
    for (const e of d.errors) console.log(`  error (database ${db}): ${e.file}:${e.line} ${e.fn ? `function ${e.fn}` : `${e.table}${e.column ? `.${e.column}` : ""}`}: not in the database built from the migrations`);
    console.log(`schema check against the database: ${d.errors.length} missing`);
  }
  console.log(`schema check: ${r.errors.length} error(s), ${r.behind.length} behind in types.ts`);
  return r.errors.length || dbErrors ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
