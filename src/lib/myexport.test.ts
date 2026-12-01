import fs from "node:fs";

import { describe, expect, it } from "vitest";

import { buildExport, EXPORT_TABLES, NEVER_EXPORTED, redactRow, ROW_CAP } from "./myexport";
import { OWN_TABLES } from "./scope.server";

describe("Download my data", () => {
  it("never puts a secret column in the file", () => {
    const row = redactRow({
      host: "jobs.example.test",
      email: "a@example.test",
      password: "x",
      refresh_token: "y",
      api_key: "z",
      sealed_value: "s",
      session_state: "q",
      cookie_jar: "c",
      ssn: "000",
      title: "Store Associate",
    });
    expect(row).toEqual({
      host: "jobs.example.test",
      email: "a@example.test",
      title: "Store Associate",
    });
    expect(redactRow(null)).toEqual({});
    expect(redactRow([1])).toEqual({});
  });

  it("reads only the person's own tables, never the secret-only ones", () => {
    for (const t of EXPORT_TABLES) expect(OWN_TABLES.has(t), t).toBe(true);
    for (const t of NEVER_EXPORTED)
      expect((EXPORT_TABLES as readonly string[]).includes(t)).toBe(false);
  });

  it("names a table it could not read and one cut short; never invents rows", () => {
    const f = buildExport(
      [
        { table: "jobs", rows: Array.from({ length: ROW_CAP }, (_, i) => ({ id: i })) },
        { table: "emails", rows: null, error: { message: "relation does not exist" } },
        { table: "google_tokens", rows: [{ refresh_token: "nope" }] },
        { table: "profile", rows: [{ full_name: "Fictional", password: "x" }] },
      ],
      new Date("2026-12-01T00:00:00Z"),
    );
    expect(f.cut_short).toEqual(["jobs"]);
    expect(f.not_read).toEqual(["emails"]);
    expect(Object.keys(f.tables)).toEqual(["jobs", "profile"]);
    expect(f.tables["profile"]).toEqual([{ full_name: "Fictional" }]);
    expect(JSON.stringify(f)).not.toMatch(/nope|"password"/);
  });

  it("reads with the person's own session and never writes", () => {
    const src = fs.readFileSync(new URL("./myexport.functions.ts", import.meta.url), "utf8");
    expect(src).toMatch(/requireSupabaseAuth/);
    expect(src).not.toMatch(/service_role|supabaseAdmin|SUPABASE_SERVICE/);
    expect(src).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });
});
