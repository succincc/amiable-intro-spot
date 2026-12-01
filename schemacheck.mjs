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
// The structure is the production baseline with the migrations replayed over
// it in order, by the database's own rules: a "create table" of a table that
// is already there changes nothing (it carries "if not exists", or it is
// older than the baseline, whose word on that table stands), an "alter table
// add column" adds, and a drop or a rename takes the old name away.
//
// A computed column is a column too. The database API (PostgREST) answers
// jobs?select=full_description from public.full_description(public.jobs): a
// function whose one argument is the table's row. Such a function, in a
// migration, the baseline, the generated types or the database, is read as a
// column of that table: selectable, filterable, never "missing" for want of
// a real column of the name, and "behind" only where types.ts lacks the
// function. A function that merely shares a column's name is not one.
//
// An embedded table (select("id, board_routes!fk(board)")) is checked as the
// API would resolve it: the embedded table exists, a foreign key joins the
// two (the named one where a hint is given, exactly one where none is), and
// each column asked of it is its own.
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
/** A type as written ("public.jobs", "jobs", `"public"."jobs"`), as a bare lower-case name. */
const typeName = (t) => ident(String(t ?? "").trim().replace(/^"?(?:public)"?\./i, ""));

/** An empty structure, or a copy of one (so a replay never changes what it started from). */
export function structure(from = null) {
  const tables = new Map();
  for (const [t, set] of from?.tables ?? []) tables.set(t, new Set(set));
  const computed = new Map();
  for (const [t, set] of from?.computed ?? []) computed.set(t, new Set(set));
  return {
    tables,
    views: new Set(from?.views ?? []),
    functions: new Set(from?.functions ?? []),
    /** table -> the functions that take its row as their one argument (computed columns). */
    computed,
    /** Foreign keys: { table, columns, ref, name }. */
    fks: [...(from?.fks ?? [])].map((k) => ({ ...k, columns: [...k.columns] })),
    /** Tables whose changes the database publishes to a page that listens (supabase_realtime). */
    published: new Set(from?.published ?? []),
  };
}

/** The arguments of a function as written between its parentheses: each one's type, defaults and modes left off. */
export function argTypes(inner) {
  return topLevel(String(inner ?? "")).map((arg) => {
    const words = arg.replace(/\s+(default\b|=)[\s\S]*$/i, "").trim().split(/\s+/).filter((w) => !/^(in|out|inout|variadic)$/i.test(w));
    // "j public.jobs" or "public.jobs": the type is the last word (types of several words, "double precision", are no table's name).
    return typeName(words[words.length - 1]);
  });
}

/** The foreign keys a "create table" body or an "alter table" action declares. */
function foreignKeys(table, item) {
  const out = [];
  const text = String(item);
  const tableLevel = text.match(/^(?:constraint\s+("?[\w$]+"?)\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+(?:"?\w+"?\.)?("?[\w$]+"?)/i);
  if (tableLevel) {
    const columns = tableLevel[2].split(",").map((c) => ident(c.trim()));
    out.push({ table, columns, ref: ident(tableLevel[3]), name: tableLevel[1] ? ident(tableLevel[1]) : `${table}_${columns.join("_")}_fkey` });
    return out;
  }
  const inline = text.match(/^("?[A-Za-z_][\w$]*"?)\s[\s\S]*?\breferences\s+(?:"?\w+"?\.)?("?[\w$]+"?)/i);
  if (inline && !/^(constraint|primary|unique|check|foreign|exclude|like)$/i.test(ident(inline[1]))) {
    const column = ident(inline[1]);
    const named = text.match(/\bconstraint\s+("?[\w$]+"?)\s+references\b/i);
    out.push({ table, columns: [column], ref: ident(inline[2]), name: named ? ident(named[1]) : `${table}_${column}_fkey` });
  }
  return out;
}

/**
 * What a set of migrations makes, replayed in order over `start` (the
 * production baseline, or nothing): tables with their columns, views,
 * functions, computed columns and foreign keys. A "create table" of a table
 * already there changes nothing; drops and renames take the old name away.
 *
 * A migration that could not run on top of the baseline (it creates, with
 * no "if not exists", a table the baseline already has and nothing dropped;
 * or it alters, with no "if exists", a table that only such an older
 * migration made and the baseline no longer has) is older than the
 * baseline, and so is every migration before it: what they did is the
 * baseline's to say, and they are not replayed. `olderThanBaseline` says
 * how many were left to it.
 */
export function readMigrations(texts, start = null) {
  let from = 0;
  let got = replay(texts, start, from);
  // Leaving the older ones out can show another to be older still (it alters
  // a table only they made): until none is.
  for (let turn = 0; start && got.conflictAt >= from && turn <= texts.length; turn++) {
    from = got.conflictAt + 1;
    got = replay(texts, start, from);
  }
  return Object.assign(got.st, { olderThanBaseline: from });
}

function replay(texts, start, from) {
  const st = structure(start);
  // Tables as the baseline left them: neither dropped nor made anew in this replay.
  const untouched = new Set(st.tables.keys());
  let conflictAt = -1;
  let index = -1;
  const { tables, views, functions, computed, fks, published } = st;
  // Functions by how many arguments they take, so dropping one overload leaves the others.
  const arity = new Map([...functions].map((f) => [f, new Set(["?"])]));
  // A foreign key is one thing however often a migration states it.
  const addFks = (list) => {
    for (const k of list) if (!fks.some((x) => x.table === k.table && x.name === k.name)) fks.push(k);
  };
  const dropTable = (t) => {
    tables.delete(t);
    untouched.delete(t);
    published.delete(t);
    computed.delete(t);
    for (let i = fks.length - 1; i >= 0; i--) if (fks[i].table === t || fks[i].ref === t) fks.splice(i, 1);
  };
  // Tables only a migration older than the baseline made (and the baseline does not have).
  const olderMade = new Set();
  for (const raw of texts) {
    index++;
    if (index < from) {
      for (const m of sqlWithoutComments(raw).matchAll(new RegExp(`create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(`, "gi"))) if (!tables.has(ident(m[1]))) olderMade.add(ident(m[1]));
      continue;
    }
    const sql = sqlWithoutComments(raw);
    const events = [];
    for (const m of sql.matchAll(new RegExp(`create\\s+(?:unlogged\\s+)?table\\s+(if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(`, "gi"))) events.push({ at: m.index, kind: "create table", m: Object.assign([m[0], m[2]], { index: m.index }), guarded: Boolean(m[1]) });
    for (const m of sql.matchAll(new RegExp(`alter\\s+table\\s+(if\\s+exists\\s+)?(?:only\\s+)?${NAME}\\s+([\\s\\S]*?);`, "gi"))) events.push({ at: m.index, kind: "alter table", m: Object.assign([m[0], m[2], m[3]], { index: m.index }), guarded: Boolean(m[1]), elsewhere: /^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?"?(?:auth|storage)"?\./i.test(m[0]) });
    for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?([^;]+);/gi)) events.push({ at: m.index, kind: "drop table", m });
    for (const m of sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?(?:materialized\\s+)?view\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}`, "gi"))) events.push({ at: m.index, kind: "create view", m });
    for (const m of sql.matchAll(new RegExp(`drop\\s+(?:materialized\\s+)?view\\s+(?:if\\s+exists\\s+)?${NAME}`, "gi"))) events.push({ at: m.index, kind: "drop view", m });
    for (const m of sql.matchAll(new RegExp(`create\\s+(?:or\\s+replace\\s+)?function\\s+${NAME}\\s*\\(`, "gi"))) events.push({ at: m.index, kind: "create function", m });
    for (const m of sql.matchAll(new RegExp(`drop\\s+function\\s+(?:if\\s+exists\\s+)?${NAME}\\s*(\\()?`, "gi"))) events.push({ at: m.index, kind: "drop function", m });
    for (const m of sql.matchAll(/alter\s+publication\s+supabase_realtime\s+(add|drop|set)\s+table\s+([^;]+);/gi)) events.push({ at: m.index, kind: "publish", m });
    events.sort((x, y) => x.at - y.at);
    for (const { kind, m, guarded, elsewhere } of events) {
      if (kind === "publish") {
        const named = topLevel(m[2]).map((t) => typeName(t.replace(/^only\s+/i, ""))).filter((t) => /^[a-z_][\w$]*$/.test(t));
        if (/^set$/i.test(m[1])) published.clear();
        // Only a table that is there can be published: one a skipped or dropped migration named is not.
        for (const t of named) (/^drop$/i.test(m[1]) ? published.delete(t) : tables.has(t) && published.add(t));
        continue;
      }
      if (kind === "create table") {
        const t = ident(m[1]);
        // Already there: "if not exists" leaves it alone. Without it, on a
        // table still as the baseline left it, this migration could not
        // have run after the baseline: it is older than it.
        if (tables.has(t)) {
          if (!guarded && untouched.has(t)) conflictAt = Math.max(conflictAt, index);
          continue;
        }
        const set = new Set();
        tables.set(t, set);
        const { inner } = group(sql, m.index + m[0].length - 1);
        for (const item of topLevel(inner)) {
          const first = item.split(/\s+/)[0] ?? "";
          addFks(foreignKeys(t, item));
          if (/^(constraint|primary|unique|check|foreign|exclude|like)$/i.test(first)) continue;
          set.add(ident(first));
        }
      } else if (kind === "alter table") {
        let t = ident(m[1]);
        // A table of another schema (auth, storage) is not one this keeps.
        if (elsewhere) continue;
        // Not there, and made only by a migration older than the baseline
        // (so dropped before it): this one could not have run after the
        // baseline either. (A table this cannot place at all is left as it
        // always was: taken as there, with what is added to it.)
        if (start && !tables.has(t) && !views.has(t) && olderMade.has(t)) {
          if (!guarded) conflictAt = Math.max(conflictAt, index);
          continue;
        }
        const cols = () => {
          if (!tables.has(t)) tables.set(t, new Set());
          return tables.get(t);
        };
        for (const action of topLevel(m[2])) {
          const add = action.match(/^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?("?[A-Za-z_][\w$]*"?)/i);
          if (add && !/^(constraint|primary|unique|check|foreign|exclude)$/i.test(ident(add[1]))) {
            cols().add(ident(add[1]));
            addFks(foreignKeys(t, action.replace(/^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?/i, "")));
          }
          const con = action.match(/^add\s+(constraint\s+[\s\S]+|foreign\s+key[\s\S]+)$/i);
          if (con) addFks(foreignKeys(t, con[1]));
          const dropCon = action.match(/^drop\s+constraint\s+(?:if\s+exists\s+)?("?[\w$]+"?)/i);
          if (dropCon) for (let i = fks.length - 1; i >= 0; i--) if (fks[i].table === t && fks[i].name === ident(dropCon[1])) fks.splice(i, 1);
          const drop = action.match(/^drop\s+(?:column\s+)?(?:if\s+exists\s+)?("?[A-Za-z_][\w$]*"?)/i);
          if (drop && !/^(constraint|not|default|identity|expression)$/i.test(ident(drop[1]))) tables.get(t)?.delete(ident(drop[1]));
          const ren = action.match(/^rename\s+(?:column\s+)?("?[A-Za-z_][\w$]*"?)\s+to\s+("?[A-Za-z_][\w$]*"?)/i);
          if (ren && !/^(constraint)$/i.test(ident(ren[1]))) {
            tables.get(t)?.delete(ident(ren[1]));
            cols().add(ident(ren[2]));
            for (const k of fks) if (k.table === t) k.columns = k.columns.map((c) => (c === ident(ren[1]) ? ident(ren[2]) : c));
          }
          const moved = action.match(/^rename\s+to\s+("?[A-Za-z_][\w$]*"?)/i);
          if (moved && tables.has(t)) {
            const to = ident(moved[1]);
            tables.set(to, tables.get(t));
            tables.delete(t);
            if (computed.has(t)) { computed.set(to, computed.get(t)); computed.delete(t); }
            for (const k of fks) { if (k.table === t) k.table = to; if (k.ref === t) k.ref = to; }
            t = to;
          }
        }
      } else if (kind === "drop table") {
        for (const one of topLevel(m[1].replace(/\b(cascade|restrict)\b/gi, ""))) dropTable(typeName(one.replace(/^"?(?:auth|storage)"?\./i, "")));
      } else if (kind === "create view") views.add(ident(m[1]));
      else if (kind === "drop view") views.delete(ident(m[1]));
      else if (kind === "create function") {
        const fn = ident(m[1]);
        const args = argTypes(group(sql, m.index + m[0].length - 1).inner);
        functions.add(fn);
        if (!arity.has(fn)) arity.set(fn, new Set());
        arity.get(fn).add(args.length);
        // One argument, and it is a table's row: a computed column of that table.
        if (args.length === 1 && tables.has(args[0])) {
          if (!computed.has(args[0])) computed.set(args[0], new Set());
          computed.get(args[0]).add(fn);
        }
      } else if (kind === "drop function") {
        const fn = ident(m[1]);
        const args = m[2] ? argTypes(group(sql, m.index + m[0].length - 1).inner) : null;
        const left = arity.get(fn);
        if (!left) continue;
        if (args) left.delete(args.length), left.delete("?");
        else left.clear();
        if (args?.length === 1) computed.get(args[0])?.delete(fn);
        if (!args) for (const set of computed.values()) set.delete(fn);
        if (!left.size) { functions.delete(fn); arity.delete(fn); }
      }
    }
  }
  return { st, conflictAt };
}

/** The production baseline (schema.json), in the same shape. */
export function readBaseline(json) {
  const st = structure();
  for (const [t, v] of Object.entries(json?.tables ?? {})) {
    const name = ident(t);
    st.tables.set(name, new Set((v.columns ?? []).map((c) => ident(c.name))));
    for (const k of v.constraints ?? []) {
      const fk = k.type === "f" ? String(k.def ?? "").match(/foreign\s+key\s*\(([^)]*)\)\s*references\s+(?:"?\w+"?\.)?("?[\w$]+"?)/i) : null;
      if (fk) st.fks.push({ table: name, columns: fk[1].split(",").map((c) => ident(c.trim())), ref: ident(fk[2]), name: ident(k.name) });
    }
  }
  for (const v of Object.keys(json?.views ?? {})) st.views.add(ident(v));
  for (const t of json?.publication ?? []) st.published.add(ident(t));
  for (const [k, v] of Object.entries(json?.functions ?? {})) {
    const fn = ident(v?.name ?? String(k).replace(/\(.*$/, ""));
    st.functions.add(fn);
    // The key carries the arguments as the database identifies them: "full_description(j jobs)".
    const args = argTypes((String(k).match(/\(([\s\S]*)\)\s*$/) ?? [])[1] ?? "");
    if (args.length === 1 && st.tables.has(args[0])) {
      if (!st.computed.has(args[0])) st.computed.set(args[0], new Set());
      st.computed.get(args[0]).add(fn);
    }
  }
  return st;
}

/** The generated types: each table's and view's Row columns, the functions, and the computed columns among them. */
export function readTypes(ts) {
  const tables = new Map();
  const functions = new Set();
  const computed = new Map();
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
  const fns = section("Functions");
  for (const m of fns.matchAll(/\n\s{6}(\w+): \{/g)) functions.add(m[1]);
  // Args: { j: Database["public"]["Tables"]["jobs"]["Row"] }: one argument, a table's row.
  for (const m of fns.matchAll(/\n\s{6}(\w+): \{\s*\n\s*Args: \{\s*\w+\??: Database\["public"\]\["(?:Tables|Views)"\]\["(\w+)"\]\["Row"\]\s*\}/g)) {
    if (!computed.has(m[2])) computed.set(m[2], new Set());
    computed.get(m[2]).add(m[1]);
  }
  // The generator's newer writing of the same thing (seen 2 Dec 2026): the
  // one argument is the row without its computed fields,
  //   Args: { j: Omit<Database["public"]["Tables"]["jobs"]["Row"], Database["public"]["Tables"]["jobs"]["ComputedFields"]> }
  // and the table itself lists them, `ComputedFields: "a" | "b"`, with each
  // also written into its Row. Read both: the function is a computed column
  // of that table, and a computed field is not one of the table's own columns.
  for (const m of fns.matchAll(/\n\s{6}(\w+): \{\s*\n\s*Args: \{\s*\w+\??: Omit<\s*Database\["public"\]\["(?:Tables|Views)"\]\["(\w+)"\]\["Row"\],\s*Database\["public"\]\["(?:Tables|Views)"\]\["\2"\]\["ComputedFields"\]\s*>\s*\}/g)) {
    if (!computed.has(m[2])) computed.set(m[2], new Set());
    computed.get(m[2]).add(m[1]);
  }
  for (const part of ["Tables", "Views"]) {
    for (const m of section(part).matchAll(/\n\s{6}(\w+): \{\s*\n\s*Row: \{[\s\S]*?\n\s{8}\}\s*\n\s{8}ComputedFields: ([^\n]+)/g)) {
      for (const f of m[2].matchAll(/"(\w+)"/g)) {
        tables.get(m[1])?.delete(f[1]);
        if (functions.has(f[1])) { if (!computed.has(m[1])) computed.set(m[1], new Set()); computed.get(m[1]).add(f[1]); }
      }
    }
  }
  return { tables, functions, computed };
}

/** Merge structures: a table's columns are every column any of them names. */
export function merge(...parts) {
  const st = structure();
  for (const p of parts) {
    for (const [t, set] of p.tables ?? []) {
      if (!st.tables.has(t)) st.tables.set(t, new Set());
      for (const c of set) st.tables.get(t).add(c);
    }
    for (const v of p.views ?? []) st.views.add(v);
    for (const f of p.functions ?? []) st.functions.add(f);
    for (const [t, set] of p.computed ?? []) {
      if (!st.computed.has(t)) st.computed.set(t, new Set());
      for (const c of set) st.computed.get(t).add(c);
    }
    for (const k of p.fks ?? []) if (!st.fks.some((x) => x.table === k.table && x.name === k.name)) st.fks.push({ ...k, columns: [...k.columns] });
    for (const t of p.published ?? []) st.published.add(t);
  }
  return st;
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

/**
 * The tables a select string embeds: "alias:child!hint(cols)", "child(cols)",
 * "...child(cols)". Each as { table, hint, columns, embeds } (an aggregate
 * such as count() or col.sum() is not one; !inner and !left say how to join,
 * not which relationship).
 */
export function selectEmbeds(s) {
  const out = [];
  for (const item of topLevel(String(s))) {
    const m = item.match(/^(?:\.\.\.)?(?:[A-Za-z_]\w*\s*:\s*)?([A-Za-z_]\w*)((?:![A-Za-z_]\w*)*)\s*\(([\s\S]*)\)$/);
    if (!m || /^(count|sum|avg|min|max)$/i.test(m[1])) continue;
    const hint = m[2].split("!").filter((h) => h && !/^(inner|left)$/i.test(h))[0] ?? null;
    out.push({ table: m[1], hint, columns: selectColumns(m[3]), embeds: selectEmbeds(m[3]) });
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
      // Embedded tables, each with the relationship it is reached by, however deep.
      if (f[1] === "select") {
        const walk = (parent, embeds) => {
          for (const e of embeds) {
            out.push({ file, line: lineAt(base + f.index), table: parent, column: null, embed: e.table, hint: e.hint, how: "embed" });
            for (const c of e.columns) out.push({ file, line: lineAt(base + f.index), table: e.table, column: c, how: "select" });
            walk(e.table, e.embeds);
          }
        };
        walk(table, selectEmbeds(f[2]));
      }
    }
    for (const w of chain.matchAll(/\.(update|insert|upsert)\(\s*(\[\s*)?\{/g)) {
      const at = base + w.index + w[0].length - 1;
      for (const k of literalKeys(text, at) ?? []) out.push({ file, line: lineAt(at), table, column: k, how: w[1] });
    }
  }
  for (const m of text.matchAll(/\.rpc\(\s*"([A-Za-z_]\w*)"/g)) out.push({ file, line: lineAt(m.index), table: null, column: null, fn: m[1], how: "rpc" });
  return out;
}

/** The foreign keys that join two tables, either way round. */
export function relationships(made, a, b) {
  return (made.fks ?? []).filter((k) => (k.table === a && k.ref === b) || (k.table === b && k.ref === a));
}

/** The checks: each reference against the structure the migrations make, and against the types. */
export function check(refs, made, typed) {
  const errors = [];
  const behind = [];
  const seen = new Set();
  const computedOf = (st, table) => st?.computed?.get(table) ?? new Set();
  for (const r of refs) {
    const key = r.how === "rpc" ? `rpc:${r.fn}` : r.how === "embed" ? `embed:${r.table}>${r.embed}!${r.hint ?? ""}` : `${r.table}.${r.column ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (r.how === "rpc") {
      if (!made.functions.has(r.fn)) errors.push({ ...r, why: "no migration makes this function" });
      else if (!typed.functions.has(r.fn)) behind.push({ ...r, why: "function missing from types.ts" });
      continue;
    }
    if (r.how === "embed") {
      // As the API resolves it: the embedded table is there, and a foreign key joins the two.
      const known = (t) => made.tables.has(t) || made.views.has(t);
      if (!known(r.table)) continue; // said once, where the table itself is named
      if (!known(r.embed)) {
        errors.push({ ...r, column: `${r.embed}(…)`, why: "no migration makes the embedded table" });
        continue;
      }
      // A view's relationships are its tables'; they are not worked out here.
      if (made.views.has(r.table) || made.views.has(r.embed)) continue;
      const joins = relationships(made, r.table, r.embed);
      if (r.hint) {
        const named = joins.some((k) => k.name === r.hint.toLowerCase() || k.columns.includes(r.hint.toLowerCase()));
        if (!named) errors.push({ ...r, column: `${r.embed}!${r.hint}`, why: joins.length ? `no foreign key of that name joins them (there: ${joins.map((k) => k.name).join(", ")})` : "no foreign key joins the two tables" });
      } else if (!joins.length) errors.push({ ...r, column: `${r.embed}(…)`, why: "no foreign key joins the two tables" });
      else if (joins.length > 1) errors.push({ ...r, column: `${r.embed}(…)`, why: `more than one foreign key joins them: name one (${joins.map((k) => `${r.embed}!${k.name}`).join(" or ")})` });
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
    if (made.tables.get(r.table).has(r.column)) {
      if (typed.tables.has(r.table) && !typed.tables.get(r.table).has(r.column)) behind.push({ ...r, why: "column missing from types.ts" });
      continue;
    }
    // A computed column: a function whose one argument is this table's row
    // (PostgREST). The generated types list it under Functions, not in the
    // table's Row, so it is behind only where the function is not typed.
    if (computedOf(made, r.table).has(r.column)) {
      if (!typed.functions.has(r.column)) behind.push({ ...r, computed: true, why: "computed column's function missing from types.ts" });
      continue;
    }
    errors.push({ ...r, why: made.functions.has(r.column) ? "no migration makes this column (a function of that name exists, but it does not take this table's row, so it is not a computed column)" : "no migration makes this column" });
  }
  return { errors, behind, references: refs.length, distinct: seen.size };
}

/** The structure as a local database has it (the catalogs), through psql. */
export function fromDatabase(db) {
  const q = (sql) => execFileSync("psql", ["-d", db, "-qtAX", "-F", "|", "-c", sql], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  const st = structure();
  for (const l of q("select table_name, column_name from information_schema.columns where table_schema = 'public'")) {
    const [t, c] = l.split("|");
    if (!st.tables.has(t)) st.tables.set(t, new Set());
    st.tables.get(t).add(c);
  }
  for (const v of q("select table_name from information_schema.views where table_schema = 'public'")) {
    st.views.add(v);
    st.tables.delete(v);
  }
  for (const f of q("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'")) st.functions.add(f);
  // Computed columns: one argument, a table's (or view's) row type.
  for (const l of q("select c.relname, p.proname from pg_proc p join pg_class c on c.reltype = p.proargtypes[0] where p.pronamespace = 'public'::regnamespace and p.pronargs = 1 and c.relnamespace = 'public'::regnamespace")) {
    const [t, f] = l.split("|");
    if (!st.computed.has(t)) st.computed.set(t, new Set());
    st.computed.get(t).add(f);
  }
  for (const l of q("select k.conrelid::regclass::text, k.conname, k.confrelid::regclass::text, (select string_agg(a.attname, ',' order by x.n) from unnest(k.conkey) with ordinality x(attnum, n) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = x.attnum) from pg_constraint k where k.contype = 'f' and k.connamespace = 'public'::regnamespace")) {
    const [t, name, ref, cols] = l.split("|");
    st.fks.push({ table: typeName(t), name, ref: typeName(ref), columns: String(cols ?? "").split(",").filter(Boolean) });
  }
  for (const t of q("select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'")) st.published.add(t);
  return st;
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
  // The baseline, with the migrations replayed over it in order.
  return { made: readMigrations(texts, baseline), typed };
}

function main(argv) {
  const at = argv.indexOf("--db");
  const db = at >= 0 ? argv[at + 1] : null;
  const { made, typed } = structureOf();
  const refs = serverFiles().flatMap((f) => referencesIn(fs.readFileSync(path.join(ROOT, f), "utf8"), f));
  const r = check(refs, made, typed);
  console.log(`schema check: ${r.references} references in the server code, ${r.distinct} distinct tables, columns and functions`);
  if (made.olderThanBaseline) console.log(`  ${made.olderThanBaseline} migration(s) are older than the production baseline (they could not run on top of it) and are left to it`);
  for (const e of r.errors) console.log(`  error: ${e.file}:${e.line} ${e.fn ? `function ${e.fn}` : `${e.table}${e.column ? `.${e.column}` : ""}`}: ${e.why}`);
  const byTable = new Map();
  for (const b of r.behind) byTable.set(b.table ?? "functions", [...(byTable.get(b.table ?? "functions") ?? []), b.column ?? b.fn ?? "(the table)"]);
  for (const [t, cs] of byTable) console.log(`  behind: ${t}: ${[...new Set(cs)].join(", ")} (made by migrations, missing from types.ts)`);
  // The computed columns the code reads, said so that what was checked is plain.
  const read = new Map();
  for (const x of refs) if (x.column && !made.tables.get(x.table)?.has(x.column) && made.computed.get(x.table)?.has(x.column)) read.set(`${x.table}.${x.column}`, (read.get(`${x.table}.${x.column}`) ?? 0) + 1);
  for (const [name, n] of read) console.log(`  computed column: ${name} (a function of the table's row), read in ${n} place(s)${typed.computed?.get(name.split(".")[0])?.has(name.split(".")[1]) ? "" : "; not typed as taking that row in types.ts"}`);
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
