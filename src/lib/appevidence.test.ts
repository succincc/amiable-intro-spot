import fs from "node:fs";

import { describe, expect, it } from "vitest";

// @ts-expect-error plain JavaScript modules, no declarations
import { NEVER_KEPT } from "../../formstate.mjs";
import { NEVER_SHOWN, shapeEvidence, shapePress } from "./appevidence";

describe("application evidence, as the application's detail shows it", () => {
  it("uses the engine's own rule for what is never kept", () => {
    expect(NEVER_SHOWN.source).toBe(NEVER_KEPT.source);
    expect(NEVER_SHOWN.flags).toBe(NEVER_KEPT.flags);
  });

  it("shows each kept field by its label and value, and drops any secret again", () => {
    const p = shapePress({
      at: "2026-12-01T15:00:00Z",
      stage: "form",
      fields: [
        { q: "First name", a: "Alex", t: "text" },
        { q: "Will you require sponsorship?", a: "No", t: "choice" },
        { q: "Social Security Number", a: "000-00-0000", t: "text" },
        { q: "Date of birth", a: "1990-01-01", t: "date" },
        { q: "Account password", a: "x", t: "password" },
        { q: "Resume", a: "C:\\fakepath\\r.pdf", t: "file" },
        { q: "", a: "", t: "text" },
        { q: "", a: "orphan value", t: "textarea" },
      ],
    });
    expect(p.fields).toEqual([
      { label: "First name", value: "Alex", kind: "typed" },
      { label: "Will you require sponsorship?", value: "No", kind: "choice" },
      { label: "(no label on the form)", value: "orphan value", kind: "written answer" },
    ]);
    expect(p.withheld).toBe(4);
    expect(p.fieldCount).toBe(3);
    expect(JSON.stringify(p)).not.toMatch(/000-00-0000|1990-01-01|fakepath/);
  });

  it("caps what it shows, and never takes a bad row as a field", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({
      q: `Q${i}`,
      a: "y".repeat(9000),
      t: "text",
    }));
    const p = shapePress({ at: "x", fields: [null, 7, "s", ...many] });
    expect(p.fields.length).toBeLessThanOrEqual(150);
    expect(Math.max(...p.fields.map((f) => f.value.length))).toBe(4000);
    expect(shapePress({ at: "x", fields: "not a list" }).fields).toEqual([]);
  });

  it("says plainly when nothing was kept, the table is not there yet, or the read failed", () => {
    expect(shapeEvidence([], null)).toEqual({ ok: true, recorded: false, presses: [] });
    expect(
      shapeEvidence(null, {
        message: "PGRST205: Could not find the table public.application_evidence",
      }),
    ).toEqual({ ok: true, recorded: false, presses: [] });
    // A missing column is not a missing table: it is a failed read, not "nothing kept".
    expect(
      shapeEvidence(null, { message: "column application_evidence.field_count does not exist" }).ok,
    ).toBe(false);
    expect(
      shapeEvidence(null, { message: 'relation "public.application_evidence" does not exist' }),
    ).toEqual({ ok: true, recorded: false, presses: [] });
    expect(
      shapePress({ at: "x", fields: [{ q: "Q", a: "A", t: "constructor" }] }).fields[0]?.kind,
    ).toBe("typed");
    const failed = shapeEvidence(null, { message: "connection reset; secret=abc" });
    expect(failed).toEqual({ ok: false, message: "The submission evidence could not be read." });
    const one = shapeEvidence(
      [
        {
          at: "2026-12-01T15:00:00Z",
          stage: "form",
          fields: [{ q: "Email", a: "a@example.com", t: "email" }],
        },
      ],
      null,
    );
    expect(one.ok && one.recorded && one.presses[0]?.fields[0]).toEqual({
      label: "Email",
      value: "a@example.com",
      kind: "email",
    });
  });

  it("reads the person's own rows only, and never writes", () => {
    const src = fs.readFileSync(new URL("./appevidence.functions.ts", import.meta.url), "utf8");
    expect(src).toMatch(/requireSupabaseAuth/);
    expect(src).not.toMatch(/service_role|supabaseAdmin|SUPABASE_SERVICE/);
    expect(src).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });
});
