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
    expect([...made.tables.get("things")].sort()).toEqual([
      "colour",
      "id",
      "label",
      "title",
      "user_id",
    ]);
    expect(made.views.has("v_things")).toBe(true);
    expect(made.functions.has("thing_count")).toBe(true);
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
    expect(r.errors.map((e: { column?: string; fn?: string }) => e.column ?? e.fn).sort()).toEqual([
      "ghost",
      "missing_col",
      "no_such_fn",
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
