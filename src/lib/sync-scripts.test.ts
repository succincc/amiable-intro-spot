import fs from "node:fs";

import { describe, expect, it } from "vitest";

// The engine's checks (plain scripts at the root, untyped), as CI runs them.
// @ts-expect-error: a plain script, untyped
const release = await import("../../release.mjs");
// @ts-expect-error: a plain script, untyped
const schema = await import("../../schemacheck.mjs");
// @ts-expect-error: a plain script, untyped
const wiring = await import("../../uiwiring.mjs");
// @ts-expect-error: a plain script, untyped
const autonomy = await import("../../autonomy.mjs");

describe("the release marker (release.mjs)", () => {
  it("a fingerprint is the files' paths and bytes, in any order, and nothing else", () => {
    const a = [
      { path: "src/a.ts", bytes: "one" },
      { path: "public/b.txt", bytes: "two" },
    ];
    expect(release.fingerprint(a)).toBe(release.fingerprint([...a].reverse()));
    expect(release.fingerprint(a)).not.toBe(
      release.fingerprint([{ ...a[0], bytes: "one!" }, a[1]]),
    );
    // A file moved is a different build even with the same bytes.
    expect(release.fingerprint(a)).not.toBe(
      release.fingerprint([{ ...a[0], path: "src/c.ts" }, a[1]]),
    );
    // Path and bytes cannot run into each other.
    expect(release.fingerprint([{ path: "src/ab", bytes: "c" }])).not.toBe(
      release.fingerprint([{ path: "src/a", bytes: "bc" }]),
    );
  });
  it("counts what the panel is built from, not tests, notes or the marker itself", () => {
    expect(
      [
        "src/lib/x.ts",
        "src/routes/a.tsx",
        "public/applypilot-extension.zip",
        "package.json",
        "bun.lock",
        "vite.config.ts",
      ].every(release.isPanelSource),
    ).toBe(true);
    expect(
      [
        "src/lib/x.test.ts",
        "src/lib/journey.e2e.test.ts",
        "src/routes/README.md",
        "public/version.json",
        "apply.mjs",
        ".github/workflows/apply.yml",
        "supabase/migrations/1.sql",
      ].some(release.isPanelSource),
    ).toBe(false);
  });
  it("tells published from behind, and waits where main is not stamped yet", () => {
    const m = (source: string, at: string) => ({
      release: `x-${source.slice(0, 12)}`,
      source,
      files: 1,
      stamped_at: at,
    });
    const main = m("a".repeat(64), "2026-11-29T10:00:00Z");
    expect(release.compareMarkers({ live: main, main }).state).toBe("published");
    expect(
      release.compareMarkers({ live: m("b".repeat(64), "2026-11-28T10:00:00Z"), main }),
    ).toMatchObject({ published: false, state: "behind: an older build is live" });
    expect(release.compareMarkers({ live: null, main }).published).toBe(false);
    expect(release.compareMarkers({ live: main, main, mainSource: "c".repeat(64) }).state).toBe(
      "main not stamped",
    );
    expect(release.compareMarkers({ live: main, main: null }).published).toBeNull();
  });
  it("the marker in this checkout is well formed", () => {
    const m = JSON.parse(
      fs.readFileSync(new URL("../../public/version.json", import.meta.url), "utf8"),
    );
    expect(m.source).toMatch(/^[0-9a-f]{64}$/);
    expect(m.release).toBe(`${m.stamped_at.slice(0, 10)}-${m.source.slice(0, 12)}`);
  });
});

describe("the schema check (schemacheck.mjs)", () => {
  const made = schema.readMigrations([
    `create table if not exists public.things (id uuid primary key, user_id uuid not null, "label" text, constraint c check (true));
     -- alter table public.things add column commented_out text;
     alter table public.things add column if not exists colour text, add constraint x check (true);
     alter table things rename column label to title;
     create or replace view public.v_things as select id from things;
     create or replace function public.thing_count() returns int language sql as $$ select 1 $$;`,
  ]);
  it("reads tables, added and renamed columns, views and functions; comments are not structure", () => {
    // A renamed column goes by its new name only.
    expect([...made.tables.get("things")].sort()).toEqual(["colour", "id", "title", "user_id"]);
    expect(made.views.has("v_things")).toBe(true);
    expect(made.functions.has("thing_count")).toBe(true);
  });
  it("replays drops in order: a dropped column, table, view or function is no longer there; one overload dropped leaves the other", () => {
    const st = schema.readMigrations([
      `create table public.a (id uuid, old_col text, kept text);
       create table public.b (id uuid);
       create view public.v_a as select id from a;
       create function public.f(x int) returns int language sql as $$ select 1 $$;
       create function public.f(x int, y int) returns int language sql as $$ select 1 $$;
       create function public.g() returns int language sql as $$ select 1 $$;`,
      `alter table public.a drop column if exists old_col, add column fresh text;
       drop table if exists public.b cascade;
       drop view if exists public.v_a;
       drop function if exists public.f(int);
       drop function public.g();`,
      // Made again after its drop: there.
      `create table public.b (id uuid, again text);`,
    ]);
    expect([...st.tables.get("a")].sort()).toEqual(["fresh", "id", "kept"]);
    expect([...st.tables.get("b")].sort()).toEqual(["again", "id"]);
    expect(st.views.has("v_a")).toBe(false);
    expect(st.functions.has("f")).toBe(true);
    expect(st.functions.has("g")).toBe(false);
  });
  it("a function whose one argument is a table's row is a computed column of that table, and only that", () => {
    const st = schema.readMigrations([
      `create table public.things (id uuid, title text, shout text);
       create table public.others (id uuid);
       create or replace function public.full_title(t public.things) returns text language sql stable as $$ select t.title $$;
       create or replace function public."loud"(things) returns text language sql as $$ select upper($1.title) $$;
       -- Two arguments, no argument, an argument that is no table's row: not computed columns.
       create or replace function public.two(t public.things, step text) returns boolean language sql as $$ select true $$;
       create or replace function public.none() returns int language sql as $$ select 1 $$;
       create or replace function public.by_id(job uuid) returns int language sql as $$ select 1 $$;
       -- The row of another table: a computed column of that one, not of things.
       create or replace function public.other_name(o public.others) returns text language sql as $$ select 'x' $$;
       -- Shares a real column's name and takes no row.
       create or replace function public.shout(q text) returns text language sql as $$ select q $$;`,
    ]);
    expect([...st.computed.get("things")].sort()).toEqual(["full_title", "loud"]);
    expect([...st.computed.get("others")]).toEqual(["other_name"]);
    const refs = schema.referencesIn(
      `sb.from("things").select("id, name:full_title, loud, two, none, by_id, other_name, shout").eq("full_title", "x").order("loud");
       sb.from("others").select("other_name, full_title");`,
      "x.ts",
    );
    // Typed as the generator writes them: the function under Functions, never in the table's Row.
    const typed = {
      tables: new Map([
        ["things", new Set(["id", "title", "shout"])],
        ["others", new Set(["id"])],
      ]),
      functions: new Set(["full_title", "other_name"]),
    };
    const r = schema.check(refs, st, typed);
    expect(
      r.errors.map((e: { table: string; column: string }) => `${e.table}.${e.column}`).sort(),
    ).toEqual(["others.full_title", "things.by_id", "things.none", "things.other_name", "things.two"]);
    expect(r.errors.find((e: { column: string }) => e.column === "two").why).toMatch(
      /does not take this table's row/,
    );
    // Not typed yet: behind, and said as the function it is.
    expect(
      r.behind.map((e: { table: string; column: string; why: string }) => `${e.table}.${e.column}: ${e.why}`),
    ).toEqual(["things.loud: computed column's function missing from types.ts"]);
    // Dropped, it is a column no longer.
    const gone = schema.readMigrations(
      [`drop function if exists public.full_title(public.things);`],
      st,
    );
    expect([...gone.computed.get("things")]).toEqual(["loud"]);
    expect(
      schema.check(schema.referencesIn(`sb.from("things").select("full_title")`, "y.ts"), gone, typed).errors,
    ).toHaveLength(1);
  });
  it("the migrations are replayed over the baseline: a table already there is the baseline's, and a migration that could not run on it is older than it", () => {
    const baseline = schema.readBaseline({
      tables: {
        jobs: {
          columns: [{ name: "id" }, { name: "url" }, { name: "description" }],
          constraints: [],
        },
        emails: {
          columns: [{ name: "id" }, { name: "job_id" }],
          constraints: [
            { name: "emails_job_id_fkey", type: "f", def: "FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL" },
            { name: "emails_pkey", type: "p", def: "PRIMARY KEY (id)" },
          ],
        },
      },
      views: {},
      functions: {
        "is_owner()": { def: "" },
        "kind_of(j jobs)": { def: "" },
        "eligible(j jobs, step text)": { def: "" },
      },
    });
    expect([...baseline.computed.get("jobs")]).toEqual(["kind_of"]);
    const texts = [
      // Older than the baseline: it creates jobs outright, with columns long gone, and a table since dropped.
      `create table public.jobs (id uuid, full_description text, site text); create table public.commands (id uuid);`,
      // Since the baseline: idempotent, and it adds.
      `create table if not exists public.jobs (id uuid, never_added text);
       alter table public.jobs add column if not exists submitted_at timestamptz;
       create table if not exists public.board_routes (job_id uuid not null references public.jobs(id), direct_job_id uuid references public.jobs(id), board text);
       create or replace function public.full_description(j public.jobs) returns text language sql as $$ select j.description $$;`,
    ];
    const st = schema.readMigrations(texts, baseline);
    expect(st.olderThanBaseline).toBe(1);
    expect([...st.tables.get("jobs")].sort()).toEqual(["description", "id", "submitted_at", "url"]);
    expect(st.tables.has("commands")).toBe(false);
    expect([...st.computed.get("jobs")].sort()).toEqual(["full_description", "kind_of"]);
    // The baseline itself is as it was.
    expect([...baseline.tables.get("jobs")].sort()).toEqual(["description", "id", "url"]);
    const typed = schema.readTypes(
      `export type Database = {\n  public: {\n    Tables: {\n      jobs: {\n        Row: {\n          id: string\n          url: string\n          description: string | null\n          submitted_at: string | null\n        }\n      }\n    }\n    Views: {\n    }\n    Functions: {\n      full_description: {\n        Args: { j: Database["public"]["Tables"]["jobs"]["Row"] }\n        Returns: string\n      }\n      is_owner: { Args: never; Returns: boolean }\n    }\n  }\n}`,
    );
    expect([...typed.computed.get("jobs")]).toEqual(["full_description"]);
    // The generator's newer writing (2 Dec 2026): Omit<Row, ComputedFields> as the argument, the computed fields listed on the table and in its Row.
    const newer = schema.readTypes(
      `export type Database = {\n  public: {\n    Tables: {\n      jobs: {\n        Row: {\n          id: string\n          url: string\n          full_description: string | null\n        }\n        ComputedFields: "compact_kind" | "full_description"\n        Insert: {\n          id?: string\n        }\n      }\n    }\n    Views: {\n    }\n    Functions: {\n      compact_kind: {\n        Args: {\n          j: Omit<\n            Database["public"]["Tables"]["jobs"]["Row"],\n            Database["public"]["Tables"]["jobs"]["ComputedFields"]\n          >\n        }\n        Returns: string\n      }\n      full_description: {\n        Args: {\n          j: Omit<\n            Database["public"]["Tables"]["jobs"]["Row"],\n            Database["public"]["Tables"]["jobs"]["ComputedFields"]\n          >\n        }\n        Returns: string\n      }\n      is_owner: { Args: never; Returns: boolean }\n    }\n  }\n}`,
    );
    expect([...newer.computed.get("jobs")].sort()).toEqual(["compact_kind", "full_description"]);
    expect([...newer.tables.get("jobs")].sort()).toEqual(["id", "url"]);
    const r = schema.check(
      schema.referencesIn(
        `sb.from("jobs").select("id, description:full_description, kind_of, site, never_added").eq("submitted_at", x);`,
        "z.ts",
      ),
      st,
      typed,
    );
    // The computed column is neither missing nor behind; the long-gone
    // column of the old table, and one a no-op "create table" names, are errors.
    expect(r.errors.map((e: { column: string }) => e.column).sort()).toEqual(["never_added", "site"]);
    expect(r.behind.map((e: { column: string }) => e.column)).toEqual(["kind_of"]);
    // With no baseline, the same migrations are simply what they say.
    expect(schema.readMigrations(texts).tables.get("jobs").has("site")).toBe(true);
    // One that alters a table only an older migration made (dropped before
    // the baseline) could not run on the baseline either: it and all before
    // it are the baseline's, with whatever else they added.
    const older = [
      texts[0],
      `alter table public.jobs add column long_gone text;`,
      `alter table public.commands add column note text; alter table public.jobs add column also_gone text;`,
      texts[1],
      // Guarded on one of those tables, and another schema's table: nothing, and no sign of age.
      `alter table if exists public.commands add column x text; alter table storage.objects enable row level security;`,
      // A table this cannot place (made in a way it does not read) is taken as there, as it always was: no sign of age.
      `alter table public.made_some_other_way add column y text;`,
    ];
    const st2 = schema.readMigrations(older, baseline);
    expect(st2.olderThanBaseline).toBe(3);
    expect([...st2.tables.get("jobs")].sort()).toEqual(["description", "id", "submitted_at", "url"]);
    expect(st2.tables.has("commands") || st2.tables.has("objects")).toBe(false);
    expect([...st2.tables.get("made_some_other_way")]).toEqual(["y"]);
  });
  it("this repository: the ten migrations older than the baseline are left to it, and nothing they made lingers", () => {
    const { made: all } = schema.structureOf(new URL("../..", import.meta.url).pathname);
    expect(all.olderThanBaseline).toBe(10);
    for (const gone of ["search_presets", "commands", "engine_status", "questions", "target_companies", "interview_prep", "followups", "board_credentials"])
      expect(all.tables.has(gone), gone).toBe(false);
    for (const gone of ["site", "fit_score", "attention_reason", "confirmation_status", "resume_pdf_path"])
      expect(all.tables.get("jobs").has(gone), gone).toBe(false);
    // What the engine's own migrations added since the baseline is there.
    for (const here of ["submitted_at", "send_hold", "employment_type", "apply_mode", "archive_ref"])
      expect(all.tables.get("jobs").has(here), here).toBe(true);
    for (const t of ["board_routes", "discovery_rounds", "candidate_knowledge", "reply_switches", "review_marks", "job_events"])
      expect(all.tables.has(t), t).toBe(true);
  });
  it("an embedded table is checked as the API resolves it: it exists, a foreign key joins the two, the named one where a hint is given", () => {
    const st = schema.readMigrations([
      `create table public.jobs (id uuid primary key, title text);
       create table public.emails (id uuid, job_id uuid references public.jobs(id), subject text);
       create table public.board_routes (job_id uuid not null references public.jobs(id), direct_job_id uuid references public.jobs(id), board text, opened_at timestamptz);
       create table public.notes (id uuid, job uuid, body text);
       alter table public.notes add constraint notes_job foreign key (job) references public.jobs (id);
       create table public.loose (id uuid);`,
    ]);
    expect(schema.selectEmbeds("id, r:board_routes!board_routes_job_id_fkey(board, opened_at), jobs!inner(title), count(), ...notes(body)")).toEqual([
      { table: "board_routes", hint: "board_routes_job_id_fkey", columns: ["board", "opened_at"], embeds: [] },
      { table: "jobs", hint: null, columns: ["title"], embeds: [] },
      { table: "notes", hint: null, columns: ["body"], embeds: [] },
    ]);
    const typed = { tables: new Map(), functions: new Set() };
    const errors = (src: string) =>
      schema
        .check(schema.referencesIn(src, "p.tsx"), st, typed)
        .errors.map((e: { column: string; why: string }) => `${e.column}: ${e.why}`);
    expect(
      errors(
        `sb.from("jobs").select("id,title,board_routes!board_routes_job_id_fkey(board,opened_at),notes(body),emails(subject)");
         sb.from("emails").select("*, jobs(title)");
         sb.from("jobs").select("id, board_routes!direct_job_id(board)");`,
      ),
    ).toEqual([]);
    expect(
      errors(
        `sb.from("jobs").select("id, board_routes(board), board_routes!nope(board), loose(id), ghost(x), emails(subject, nothere), notes!notes_job(body, emails(subject))");`,
      ),
    ).toEqual([
      "board_routes(…): more than one foreign key joins them: name one (board_routes!board_routes_job_id_fkey or board_routes!board_routes_direct_job_id_fkey)",
      "board_routes!nope: no foreign key of that name joins them (there: board_routes_job_id_fkey, board_routes_direct_job_id_fkey)",
      "loose(…): no foreign key joins the two tables",
      "ghost(…): no migration makes the embedded table",
      "nothere: no migration makes this column",
      "emails(…): no foreign key joins the two tables",
    ]);
  });
  it("this repository: jobs.full_description is a computed column in the migrations and in the types, and nothing is behind but what a migration not yet applied makes", () => {
    const root = new URL("../..", import.meta.url).pathname;
    const { made: all, typed } = schema.structureOf(root);
    expect(all.tables.get("jobs").has("full_description")).toBe(false);
    expect(all.computed.get("jobs").has("full_description")).toBe(true);
    expect(typed.computed.get("jobs").has("full_description")).toBe(true);
    const refs = schema
      .serverFiles(root)
      .flatMap((f: string) => schema.referencesIn(fs.readFileSync(`${root}/${f}`, "utf8"), f));
    expect(
      refs.some((r: { table: string; column: string }) => r.table === "jobs" && r.column === "full_description"),
    ).toBe(true);
    // types.ts is written by Lovable from the live database, so it may only be
    // behind in what a migration not applied there yet makes (one with no
    // mirror in drizzle/migrations): never in anything already applied.
    const mirrored = fs.readdirSync(`${root}/drizzle/migrations`);
    const pending = fs
      .readdirSync(`${root}/supabase/migrations`)
      .filter((f: string) => f.endsWith(".sql"))
      .filter((f: string) => !mirrored.some((m: string) => m.endsWith(`_${f}`) || m.endsWith(`_${f.replace(/^\d+_/, "")}`)))
      .map((f: string) => fs.readFileSync(`${root}/supabase/migrations/${f}`, "utf8"));
    const named = (word: string) => pending.some((sql: string) => new RegExp(`\\b${word}\\b`).test(sql));
    expect(
      schema
        .check(refs, all, typed)
        .behind.filter((b: { table?: string; column?: string; fn?: string }) =>
          b.fn ? !named(b.fn) : !(named(String(b.table)) && (!b.column || named(String(b.column)))),
        )
        .map((b: { table?: string; column?: string; fn?: string }) => b.fn ?? `${b.table}.${b.column}`),
    ).toEqual([]);
    // The page's own embeds resolve to real foreign keys.
    expect(
      schema.relationships(all, "jobs", "board_routes").map((k: { name: string }) => k.name).sort(),
    ).toEqual(["board_routes_direct_job_id_fkey", "board_routes_job_id_fkey"]);
    expect(schema.relationships(all, "emails", "jobs")).toHaveLength(1);
  });
  it("finds the columns a query chain names: select, filters, order, and literal writes", () => {
    const refs = schema.referencesIn(
      `
      const { data } = await sb.from("things").select("id, title, alias:colour, owner(name), count()").eq("user_id", me).order("missing_col", { ascending: false });
      await sb.from("things").update({ title: "x", ghost: 1, ...rest }).eq("id", 1);
      const b = Buffer.from("not a table");
      await sb.rpc("thing_count");
      await sb.rpc("no_such_fn");
    `,
      "x.ts",
    );
    const cols = refs
      .filter((r: { column: string | null }) => r.column)
      .map((r: { table: string; column: string }) => `${r.table}.${r.column}`);
    expect(cols).toEqual(
      expect.arrayContaining([
        "things.id",
        "things.title",
        "things.colour",
        "things.user_id",
        "things.missing_col",
        "things.ghost",
      ]),
    );
    expect(cols).not.toContain("things.count");
    expect(refs.some((r: { table: string }) => r.table === "not")).toBe(false);
    const typed = {
      tables: new Map([["things", new Set(["id", "user_id"])]]),
      functions: new Set(["thing_count"]),
    };
    const r = schema.check(refs, made, typed);
    // The embedded "owner" is no table of the migrations' either: said too.
    expect(r.errors.map((e: { column?: string; fn?: string }) => e.column ?? e.fn).sort()).toEqual([
      "ghost",
      "missing_col",
      "no_such_fn",
      "owner(…)",
    ]);
    expect(r.behind.map((e: { column: string }) => e.column).sort()).toEqual(["colour", "title"]);
  });
  it("reads the generated types' tables, columns and functions", () => {
    const t = schema.readTypes(
      fs.readFileSync(new URL("../integrations/supabase/types.ts", import.meta.url), "utf8"),
    );
    expect(t.tables.get("jobs")?.has("submitted_at")).toBe(true);
    expect(t.tables.get("v_stats")?.size).toBeGreaterThan(3);
    expect(t.functions.has("claim_next_job")).toBe(true);
  });
  it("the server code names no table, column or function the migrations and baseline do not make", () => {
    const { made: all, typed } = schema.structureOf(new URL("../..", import.meta.url).pathname);
    const root = new URL("../..", import.meta.url).pathname;
    const refs = schema
      .serverFiles(root)
      .flatMap((f: string) => schema.referencesIn(fs.readFileSync(`${root}/${f}`, "utf8"), f));
    const r = schema.check(refs, all, typed);
    expect(
      r.errors.map(
        (e: { file: string; table?: string; column?: string; fn?: string }) =>
          `${e.file} ${e.fn ?? `${e.table}.${e.column}`}`,
      ),
    ).toEqual([]);
  });
});

describe("the interface's wiring (uiwiring.mjs)", () => {
  const files = {
    "src/lib/x.functions.ts": `import { createServerFn } from "@tanstack/react-start";\nexport const realFn = createServerFn({ method: "POST" }).handler(async () => 1);\nexport const unusedFn = createServerFn({ method: "POST" }).handler(async () => 2);\nexport type Shape = { a: 1 };`,
    "src/lib/pure.ts": `export function helper() {}\nexport const PAGE = { to: "/nowhere" };\nexport { helper as other };`,
    "src/routes/_authenticated/settings.tsx": `import { realFn, type Shape } from "@/lib/x.functions";\nimport { goneFn } from "@/lib/x.functions";\nimport { helper, other } from "@/lib/pure";\nimport { Missing } from "@/lib/nope";\nexport const P = () => { fetch("/api/public/cron/tick"); fetch("/api/public/none"); fetch("/applypilot-extension.zip"); return <a to="/settings" />; };`,
    "src/routes/api/public/cron/tick.ts": `export const Route = 1;`,
    "src/components/card.tsx": `export const C = () => <div>coming soon: live numbers {Math.random() * 10}</div>; // a mock in a comment is fine\nconst id = Math.random().toString(36);\nconst x = supabase.from("ghost_table").select("id");`,
  };
  it("flags each dangling name, and only those", () => {
    const structure = {
      made: { tables: new Map(), views: new Set(), functions: new Set() },
      typed: { tables: new Map(), functions: new Set() },
    };
    const r = wiring.crossReference({
      files,
      publicFiles: ["applypilot-extension.zip"],
      structure,
    });
    const said = r.dangling.map((d: { what: string }) => d.what).sort();
    expect(said).toEqual(
      [
        "fetch /api/public/none",
        "ghost_table",
        "goneFn from @/lib/x.functions",
        "module @/lib/nope",
        "page /nowhere",
      ].sort(),
    );
    expect(r.mocks.map((m: { file: string; line: number }) => `${m.file}:${m.line}`)).toEqual([
      "src/components/card.tsx:1",
    ]);
    expect(r.unused).toEqual([{ file: "src/lib/x.functions.ts", fn: "unusedFn" }]);
  });
  it("says where a page listens for live changes to a table the database does not publish", () => {
    const st = schema.readMigrations([
      `create table public.jobs (id uuid); create table public.answers (id uuid); create table public.runs (id uuid);
       alter publication supabase_realtime add table public.jobs, public.runs;
       alter publication supabase_realtime add table public.never_made;
       alter publication supabase_realtime drop table public.runs;`,
    ]);
    expect([...st.published]).toEqual(["jobs"]);
    const r = wiring.crossReference({
      files: {
        "src/hooks/use-x.ts": `export function useX() { useRealtimeInvalidate("jobs", [["jobs"]]); useRealtimeInvalidate("answers", [["answers"]]); }`,
        "src/routes/_authenticated/p.tsx": `export const P = () => { supabase.channel("c").on("postgres_changes", { event: "*", schema: "public", table: "runs" }, f).subscribe(); return null; };`,
      },
      structure: { made: st, typed: { tables: new Map(), functions: new Set() } },
    });
    expect(r.deaf.map((d: { file: string; table: string }) => `${d.file} ${d.table}`)).toEqual([
      "src/hooks/use-x.ts answers",
      "src/routes/_authenticated/p.tsx runs",
    ]);
    // Said for a look; the page still works on its own timer, so it is not a dangling name.
    expect(r.dangling).toEqual([]);
  });
  it("the repository's interface has no dangling name today", () => {
    const root = new URL("../..", import.meta.url).pathname;
    const all: Record<string, string> = {};
    const walk = (d: string) => {
      for (const e of fs.readdirSync(`${root}/${d}`, { withFileTypes: true })) {
        const rel = `${d}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (/\.(tsx?|jsx?|mjs)$/.test(e.name))
          all[rel] = fs.readFileSync(`${root}/${rel}`, "utf8");
      }
    };
    walk("src");
    const r = wiring.crossReference({
      files: all,
      publicFiles: fs.readdirSync(`${root}/public`),
      structure: schema.structureOf(root),
    });
    // The invariant: nothing the interface reaches for is missing.
    expect(
      r.dangling.map(
        (d: { file: string; line: number; what: string; why: string }) =>
          `${d.file}:${d.line} ${d.what}: ${d.why}`,
      ),
    ).toEqual([]);

    // What no page calls yet is a list to read, not a failure: a function
    // gaining a page takes it off the list, and that is the list being right.
    // What is checked is that the list is true, both ways, against the
    // files themselves (worked out here without uiwiring's own reading).
    const ui = Object.entries(all).filter(
      ([f]) =>
        /^src\/(routes\/(?!api\/)|components\/|hooks\/)/.test(f) &&
        !/\.test\./.test(f) &&
        f !== "src/routeTree.gen.ts",
    );
    const named = (fn: string, file: string) => {
      const mod = file.replace(/^src\//, "@/").replace(/\.ts$/, "");
      return ui.some(([, text]) =>
        [...text.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g)].some(
          (m) => m[2] === mod && new RegExp(`\\b${fn}\\b`).test(m[1] ?? ""),
        ),
      );
    };
    const fns = Object.entries(all)
      .filter(([f]) => /^src\/lib\/[^/]+\.functions\.ts$/.test(f))
      .flatMap(([file, text]) =>
        [...text.matchAll(/export\s+const\s+(\w+)\s*=\s*createServerFn\(/g)].map((m) => ({
          file,
          fn: String(m[1]),
        })),
      );
    expect(fns.length).toBeGreaterThan(30);
    const uncalled = fns.filter((x) => !named(x.fn, x.file)).map((x) => `${x.file}#${x.fn}`);
    expect(r.unused.map((u: { file: string; fn: string }) => `${u.file}#${u.fn}`).sort()).toEqual(
      uncalled.sort(),
    );
    // Said, for whoever reads the run: the backend capabilities with no page yet.
    console.info(
      `server functions no page calls yet (${uncalled.length} of ${fns.length}): ${uncalled.join(", ") || "none"}`,
    );

    // The default journey is the product's one way in: its four functions
    // have a page (START and STOP, the steps, the feed, "I applied").
    const journey = ["getJourney", "setAutopilotRunning", "getActivity", "recordHandledMyself"];
    expect(journey.filter((fn) => !named(fn, "src/lib/journey.functions.ts"))).toEqual([]);
  });
});

describe("the extension-free audit (autonomy.mjs)", () => {
  it("every capability the extension answers is audited, and every server mechanism named exists and runs on a timer", () => {
    const root = new URL("../..", import.meta.url).pathname;
    const read = (rel: string) => {
      try {
        return fs.readFileSync(`${root}/${rel}`, "utf8");
      } catch {
        return null;
      }
    };
    const list = (rel: string) => fs.readdirSync(`${root}/${rel}`);
    expect(autonomy.audit(read, list).problems).toEqual([]);
  });
  it("a new extension message, a workflow off every timer, or a database timer left on is a problem", () => {
    const base: Record<string, string> = {
      "extension/background.js": `if (msg.type === "START") {} if (msg.type === "NEW_THING") {} chrome.alarms.create("hb", {});`,
      "extension/content.js": "",
      ".github/workflows/watch.yml": `on:\n  schedule:\n    - cron: "4 * * * *"\njobs_list="\n  apply.yml|1|-\n"\ncurl /api/public/cron/tick`,
      ".github/workflows/apply.yml": "on: workflow_dispatch",
      "src/routes/api/public/cron/tick.ts": `claim(supabase, "watch", 1); claim(everybody, "mail", 1); claim(everybody, "health", 1); claim(everybody, "calls", 1);`,
      "supabase/migrations/1.sql": `select cron.schedule('left-on', '* * * * *', $$ select 1 $$);`,
    };
    const read = (rel: string) =>
      base[rel] ?? (rel.startsWith(".github/workflows/") ? null : "present");
    const list = (rel: string) => (rel === "supabase/migrations" ? ["1.sql"] : []);
    const p = autonomy.audit(read, list).problems.join("\n");
    expect(p).toMatch(/NEW_THING, which is not audited/);
    expect(p).toMatch(/no workflow quick\.yml/);
    expect(p).toMatch(/a database timer is left scheduled: left-on/);
    expect(
      autonomy.databaseTimers([
        `select cron.schedule('t', '* * * * *', '');`,
        `select cron.unschedule(jobid) from cron.job where jobname = 't';`,
      ]),
    ).toEqual([]);
    expect(
      autonomy.databaseTimers([
        `perform cron.unschedule(jobid) from cron.job where jobname = 't'; perform cron.schedule('t', '*/5 * * * *', '');`,
      ]),
    ).toEqual(["t"]);
  });

  const root = new URL("../..", import.meta.url).pathname;
  const realRead = (rel: string) => {
    try {
      return fs.readFileSync(`${root}/${rel}`, "utf8");
    } catch {
      return null;
    }
  };
  const realList = (rel: string) => {
    try {
      return fs.readdirSync(`${root}/${rel}`);
    } catch {
      return null;
    }
  };

  it("the whole lifecycle is covered, stage by stage, and no step of ordinary autopilot is the extension's", () => {
    const stages = [...new Set(autonomy.LIFECYCLE.map((l: { stage: string }) => l.stage))];
    expect(stages).toEqual([
      "onboarding",
      "discovery",
      "scoring and resumes",
      "applications",
      "authentication",
      "communications",
      "assessments",
      "interview scheduling",
      "the clock",
    ]);
    for (const l of autonomy.LIFECYCLE as Array<{
      step: string;
      by: Array<Record<string, string>>;
      person: string | null;
    }>) {
      expect(l.by.length, l.step).toBeGreaterThan(0);
      expect(JSON.stringify(l.by), l.step).not.toMatch(/extension\//);
      // What is the person's is said with its reason, and never as something to install.
      if (l.person !== null) {
        expect(l.person.length, l.step).toBeGreaterThan(20);
        expect(l.person, l.step).not.toMatch(/extension|install/i);
      }
    }
    // The things only a person may do are the person's in the table.
    const theirs = (re: RegExp) =>
      (autonomy.LIFECYCLE as Array<{ step: string; person: string | null }>).filter((l) => re.test(l.step));
    for (const re of [/human check/, /take the assessment/, /may already have gone/, /connect the mailbox/, /confirm what is said/])
      expect(theirs(re).every((l) => l.person !== null) && theirs(re).length > 0, String(re)).toBe(true);
    // The hand-off is apart, and each way of it is recorded as not ApplyNow's own.
    expect(
      (autonomy.HANDOFFS as Array<{ recorded: string }>).map((h) => h.recorded),
    ).toEqual(["jobs.apply_mode by_hand", "jobs.apply_mode by_hand", "jobs.apply_mode assisted"]);
  });

  it("a lifecycle step off every timer, done by the extension, or naming what is not there is a problem", () => {
    const saved = [...autonomy.LIFECYCLE];
    try {
      autonomy.LIFECYCLE.push(
        { stage: "x", step: "by a workflow nobody starts", by: [{ workflow: "checks.yml" }], person: null },
        { stage: "x", step: "by the extension", by: [{ file: "extension/background.js" }], person: null },
        { stage: "x", step: "by nothing there", by: [{ fn: "src/lib/journey.functions.ts#noSuchFunction" }, { rpc: "no_such_function" }, { route: "src/routes/api/public/none.ts" }, { tick: "nope" }], person: null },
        { stage: "x", step: "nobody needed, nothing unattended", by: [{ fn: "src/lib/journey.functions.ts#getJourney" }], person: null },
      );
      const p = autonomy.audit(realRead, realList).problems.join("\n");
      expect(p).toMatch(/lifecycle: checks\.yml is started by no timer \(by a workflow nobody starts\)/);
      expect(p).toMatch(/lifecycle: "by the extension" is done by the extension/);
      expect(p).toMatch(/lifecycle: no server function src\/lib\/journey\.functions\.ts#noSuchFunction/);
      expect(p).toMatch(/lifecycle: no database function no_such_function/);
      expect(p).toMatch(/lifecycle: no file src\/routes\/api\/public\/none\.ts/);
      expect(p).toMatch(/lifecycle: the clock route takes no "nope" turn/);
      expect(p).toMatch(/lifecycle: "nobody needed, nothing unattended" needs nobody, yet nothing unattended does it/);
    } finally {
      autonomy.LIFECYCLE.length = 0;
      autonomy.LIFECYCLE.push(...saved);
    }
    expect(autonomy.audit(realRead, realList).problems).toEqual([]);
  });

  it("anything on the server that would wait on the extension is a problem", () => {
    expect(autonomy.independence(realRead, realList, autonomy.watchRounds(realRead(".github/workflows/watch.yml")))).toEqual([]);
    const files: Record<string, string> = {
      ".github/workflows/apply.yml": `on:\n  schedule:\n    - cron: "1 * * * *"\njobs:\n  a:\n    steps:\n      - run: node extension-test.mjs`,
      ".github/workflows/checks.yml": `on: push\njobs:\n  a:\n    steps:\n      - run: node extension-test.mjs`,
      "src/lib/journey.ts": `export const pre = (f) => [{ key: "agent", met: agentOnline(f.agent) }]; // extension in a comment is fine`,
      "src/lib/journey.server.ts": `export const x = 1;`,
      "src/lib/start.ts": `export const y = 1;`,
      "src/lib/score.server.ts": `const a = await supabase.from("agent").select("last_seen");`,
      "src/lib/moments.server.ts": `const b = await supabase.from("agent").select("last_seen"); const seen = agent.data?.last_seen;`,
      "apply.mjs": `const heartbeat = () => db("agent", { version: "extension" });`,
    };
    const read = (rel: string) => files[rel] ?? null;
    const list = (rel: string) =>
      rel === ".github/workflows"
        ? ["apply.yml", "checks.yml"]
        : rel === "src/lib"
          ? ["journey.ts", "journey.server.ts", "start.ts", "score.server.ts", "moments.server.ts"]
          : [];
    expect(autonomy.independence(read, list, new Set()).sort()).toEqual(
      [
        "apply.yml runs on a timer and reaches for the extension",
        "src/lib/journey.ts: START or the journey depends on the extension or its heartbeat",
        "src/lib/score.server.ts reads the heartbeat (agent): only the health check may",
        "the health check no longer takes the last server round as proof of life beside the heartbeat",
        "apply.mjs no longer writes its own heartbeat as cloud-agent",
      ].sort(),
    );
  });

  it("docs/EXTENSION-FREE.md carries the lifecycle and the hand-offs exactly as the code has them", () => {
    const doc = realRead("docs/EXTENSION-FREE.md") ?? "";
    const between = (name: string) =>
      (doc.match(new RegExp(`<!-- ${name}:begin -->\\n([\\s\\S]*?)\\n<!-- ${name}:end -->`)) ?? [])[1];
    expect(between("lifecycle")).toBe(autonomy.lifecycleMarkdown());
    expect(between("handoff")).toBe(autonomy.handoffMarkdown());
    const n = autonomy.LIFECYCLE.length;
    const nobody = autonomy.LIFECYCLE.filter((l: { person: string | null }) => l.person === null).length;
    const once = autonomy.LIFECYCLE.filter((l: { person: string | null; once?: boolean }) => l.person !== null && l.once).length;
    expect(doc).toContain(`${n} steps in 9 stages: ${nobody} need nobody, ${once} are the person's once, ${n - nobody - once} are theirs`);
  });

  it("production's record is read in counts: what started each run, and who sent each application", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    const h = (x: number) => new Date(now - x * 3_600_000).toISOString();
    const run = (event: string, ago: number, conclusion = "success", login = "someone") => ({
      event,
      conclusion,
      created_at: h(ago),
      updated_at: h(ago - 0.1),
      triggering_actor: { login },
    });
    expect(
      autonomy.runsSummary(
        [
          run("schedule", 1),
          run("repository_dispatch", 2),
          run("workflow_dispatch", 3, "success", "github-actions[bot]"),
          run("workflow_dispatch", 4, "failure", "someone"),
          run("schedule", 30),
        ],
        now,
      ),
    ).toEqual({
      runs: 4,
      succeeded: 3,
      failed: 1,
      by: { "GitHub's timer": 1, "the clock route": 1, "the watch job": 1, "a press": 1 },
      lastSuccessMin: 54,
      unattended: 3,
    });
    expect(autonomy.runsSummary([], now)).toMatchObject({ runs: 0, lastSuccessMin: null, unattended: 0 });

    const base = {
      runs: [
        { kind: "apply", started_at: h(5), ended_at: h(4.5) },
        { kind: "apply", started_at: h(2), ended_at: h(1.8) },
      ],
      sync: { last_run_at: h(0.3) },
      waiting: [{ help_reason: "captcha" }, { help_reason: "apply_yourself" }, { help_reason: "apply_yourself" }],
      now,
    };
    const cloud = autonomy.personEvidence({
      ...base,
      agent: { last_seen: h(0.5), version: "cloud-agent" },
      jobs: [
        { applied_at: h(4.7) },
        { applied_at: h(1.9) },
        { applied_at: h(3), apply_mode: "by_hand" },
        { applied_at: h(1.85), apply_mode: "found_applied" },
        { applied_at: h(1.82), apply_mode: "assisted" },
      ],
    });
    expect(cloud).toEqual([
      "heartbeat: last written 30 min ago by the cloud applier",
      "apply rounds on the server, 7 days: 2",
      "applications on record, 7 days: 5; sent by ApplyNow with nobody at the keyboard 2, of which inside a server round 2; with the person at a human check (extension) 1; applied by the person themselves 1; found already with the employer 1",
      "mailbox: last read on the server 18 min ago",
      "waiting on the person (theirs to do, in any browser): human check 1, sign-in 0, apply yourself 2, assessment 0",
      "ordinary autopilot without the extension, this person: every application ApplyNow sent alone went out inside a server round",
    ]);
    // One sent alone with no server round around it is said, not assumed away.
    const mixed = autonomy.personEvidence({
      ...base,
      agent: { last_seen: h(0.5), version: "1.4.2" },
      jobs: [{ applied_at: h(4.7) }, { applied_at: h(30) }],
    });
    expect(mixed[0]).toBe("heartbeat: last written 30 min ago by an extension");
    expect(mixed[5]).toMatch(/1 application\(s\) sent alone outside any server round on record/);
  });
});

describe("the interface brief (docs/UI-OVERHAUL.md)", () => {
  const root = new URL("../..", import.meta.url).pathname;
  const doc = fs.readFileSync(`${root}/docs/UI-OVERHAUL.md`, "utf8");
  const ticks = [...doc.matchAll(/`([^`\n]+)`/g)].map((m) => String(m[1]));
  const { made, typed } = schema.structureOf(root);

  it("names every server function there is, and no server function that is not there", () => {
    const exported = new Map<string, string>();
    for (const f of fs.readdirSync(`${root}/src/lib`).filter((x) => x.endsWith(".functions.ts"))) {
      const text = fs.readFileSync(`${root}/src/lib/${f}`, "utf8");
      for (const m of text.matchAll(/export\s+const\s+(\w+)\s*=\s*createServerFn\(/g)) exported.set(String(m[1]), f);
    }
    expect(exported.size).toBeGreaterThan(30);
    // Every one of them has its control, or its reason, in the brief.
    expect([...exported.keys()].filter((fn) => !new RegExp(`\\b${fn}\\b`).test(doc))).toEqual([]);
    // Every module the brief sends the interface to exists, with the functions it is said to hold.
    for (const m of doc.matchAll(/`@\/lib\/([\w.-]+)`/g)) {
      expect(fs.existsSync(`${root}/src/lib/${m[1]}.ts`), `@/lib/${m[1]}`).toBe(true);
    }
    const reference = doc.slice(doc.indexOf("### 15.1"), doc.indexOf("### 15.2"));
    expect(reference.length).toBeGreaterThan(1000);
    for (const row of reference.split("\n").filter((l) => /^\| `\w+`/.test(l) && /`@\/lib\/[\w.-]+\.functions`/.test(l))) {
      const file = `${String((row.match(/`@\/lib\/([\w.-]+\.functions)`/) ?? [])[1])}.ts`;
      const names = [...(row.split("|")[1] ?? "").matchAll(/`(\w+)`/g)].map((m) => String(m[1]));
      for (const fn of names) expect(exported.get(fn), `${fn} in ${file}`).toBe(file);
    }
    // A call written as a server function's (a camelCase name and its brackets) is one, or a helper that exists.
    const helpers = new Set(["extractResumeText", "looksScanned", "cleanResumeText", "normalizeEmploymentTypes", "reviewItemDisabled", "relTime", "navigate", "useStats", "useAgent", "useRuns", "useEmailStats", "useJobsByStatus", "useRealtimeInvalidate", "useAnswersNeedingCount", "standing", "set"]);
    // (A camelCase name called on its own; a method after a dot is the browser's or the client's.)
    const calls = new Set(ticks.flatMap((t) => [...t.matchAll(/(?<![.\w])([a-z]+[A-Z][a-zA-Z]*)\(/g)].map((m) => String(m[1]))));
    expect(calls.size).toBeGreaterThan(30);
    const all = fs.readdirSync(`${root}/src/lib`).concat(fs.readdirSync(`${root}/src/hooks`)).filter((x) => /\.tsx?$/.test(x) && !/\.test\./.test(x));
    const sources = all.map((f) => fs.readFileSync(fs.existsSync(`${root}/src/lib/${f}`) ? `${root}/src/lib/${f}` : `${root}/src/hooks/${f}`, "utf8")).join("\n");
    const unknown = [...calls].filter(
      (c) => !exported.has(c) && !made.functions.has(c) && !(helpers.has(c) && (new RegExp(`export (?:async )?(?:function|const) ${c}\\b`).test(sources) || ["navigate", "set"].includes(c))),
    );
    expect(unknown).toEqual([]);
  });

  it("names only tables, columns, views and database functions that exist", () => {
    const missing: string[] = [];
    for (const t of ticks) {
      if (t.startsWith("@/") || /\.(tsx?|mjs|json|md|zip)\b/.test(t)) continue; // a module or a file, not a column
      for (const m of t.matchAll(/\b([a-z_]+)\.([a-z_][a-z0-9_]*)\b/g)) {
        const table = String(m[1]);
        const column = String(m[2]);
        const isTable = made.tables.has(table);
        const isView = made.views.has(table);
        if (!isTable && !isView) continue; // not a table's column (a file name, an object's field)
        const has = isTable ? made.tables.get(table).has(column) || Boolean(made.computed.get(table)?.has(column)) : Boolean(typed.tables.get(table)?.has(column));
        if (!has) missing.push(`${table}.${column}`);
      }
    }
    expect([...new Set(missing)]).toEqual([]);
    // Each table and view named in the reference list is one.
    const list = String((doc.match(/### 15\.2[\s\S]*?\n\n([\s\S]*?)\n\n###/) ?? [])[1] ?? "");
    const named = [...list.matchAll(/`([a-z_]+)`/g)].map((m) => String(m[1]));
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((n) => !made.tables.has(n) && !made.views.has(n) && !made.functions.has(n) && n !== "artifacts")).toEqual([]);
    // What the page may listen to is what the database publishes.
    expect([...made.published].sort()).toEqual(["agent", "emails", "jobs", "runs"]);
  });

  it("names only components and pages that exist, and accounts for every one of today's", () => {
    const files = [...new Set(ticks.flatMap((t) => [...t.matchAll(/\b([\w-]+\.tsx)\b/g)].map((m) => String(m[1]))))];
    const here = (f: string) =>
      fs.existsSync(`${root}/src/components/mission-control/${f}`) || fs.existsSync(`${root}/src/routes/_authenticated/${f}`) || fs.existsSync(`${root}/src/routes/${f}`);
    expect(files.filter((f) => !here(f))).toEqual([]);
    // Every page under the signed-in layout, and every mission-control component that renders something, is in the inventory.
    const pages = fs.readdirSync(`${root}/src/routes/_authenticated`).filter((f) => f.endsWith(".tsx") && f !== "route.tsx").map((f) => `/${f.replace(/\.tsx$/, "")}`);
    expect(pages.filter((p) => !doc.includes(`\`${p}\``))).toEqual([]);
    const components = fs.readdirSync(`${root}/src/components/mission-control`).filter((f) => f.endsWith(".tsx"));
    const exportedNames = components.flatMap((f) =>
      [...fs.readFileSync(`${root}/src/components/mission-control/${f}`, "utf8").matchAll(/export function ([A-Z]\w+)\(/g)].map((m) => String(m[1])),
    );
    // Building blocks with no data of their own are not controls.
    const blocks = new Set(["Section", "Btn", "Cursor", "Empty", "ErrorLine", "Block", "Field", "SaveLine", "AppShell", "EmploymentTypeTags", "SettingsControls", "JourneyHome", "DashboardDiagnostics"]);
    expect(exportedNames.filter((n) => !blocks.has(n) && !new RegExp(`\\b${n}\\b`).test(doc))).toEqual([]);
  });

  it("gives every prompt the sections it rests on, and every defect a prompt", () => {
    const prompts = doc.slice(doc.indexOf("## 17."));
    const defects = [...doc.slice(doc.indexOf("## 13."), doc.indexOf("## 14.")).matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
    expect(defects).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    for (const d of defects) expect(new RegExp(`13\\.${d}\\b`).test(prompts), `defect 13.${d} has a prompt`).toBe(true);
    expect([...prompts.matchAll(/\*\*Prompt ([A-E])/g)].map((m) => m[1])).toEqual(["A", "B", "C", "D", "E"]);
  });
});
