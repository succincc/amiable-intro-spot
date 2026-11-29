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
  it("this repository: jobs.full_description is a computed column in the migrations and in the types, and nothing is behind", () => {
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
    expect(
      schema.check(refs, all, typed).behind.map(
        (b: { table?: string; column?: string; fn?: string }) => b.fn ?? `${b.table}.${b.column}`,
      ),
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
});
