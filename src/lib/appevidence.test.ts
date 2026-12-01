import fs from "node:fs";

import { describe, expect, it } from "vitest";

// @ts-expect-error plain JavaScript modules, no declarations
import * as engine from "../../formstate.mjs";
import {
  CARD_RUN,
  NEVER_SHOWN,
  redactInside,
  shapeEvidence,
  shapePress,
  SSN_INSIDE,
} from "./appevidence";

describe("application evidence, as the application's detail shows it", () => {
  it("uses the engine's own rule for what is never kept", () => {
    expect(NEVER_SHOWN.source).toBe(engine.NEVER_KEPT.source);
    expect(NEVER_SHOWN.flags).toBe(engine.NEVER_KEPT.flags);
  });

  it("replaces an SSN or card number inside a longer answer exactly as the engine does (QA-D3)", () => {
    expect([SSN_INSIDE.source, SSN_INSIDE.flags]).toEqual([
      engine.SSN_INSIDE.source,
      engine.SSN_INSIDE.flags,
    ]);
    expect([CARD_RUN.source, CARD_RUN.flags]).toEqual([
      engine.CARD_RUN.source,
      engine.CARD_RUN.flags,
    ]);
    const samples = [
      "My SSN is 123-45-6789, thanks",
      "SSN #123 45 6789 / 123456789",
      "pay with 4111 1111 1111 1111 exp 2027; or 4111111111111111.",
      "amex 3782 822463 10005 ok",
      "Phone (555) 010-2345 or 555-010-2345 or 5550102345 or +1 555 010 2345",
      "zip 07102 and 07102-1234",
      "2019 to 2024, salary $120,000 or 120000 or 85,000.50",
      "id 4111111111111112",
      "two phones 555 010 2345 555 010 9999",
      "",
    ];
    for (const s of samples) expect(redactInside(s)).toBe(engine.redactInside(s));
    expect(samples.slice(0, 4).map(redactInside)).toEqual([
      "My SSN is [not kept], thanks",
      "SSN #[not kept] / [not kept]",
      "pay with [not kept] exp 2027; or [not kept].",
      "amex [not kept] ok",
    ]);
    expect(samples.slice(4).map(redactInside)).toEqual(samples.slice(4));
    // A row written before this rule (or by hand) is shown with the identifier replaced.
    const p = shapePress({
      at: "x",
      fields: [{ q: "Anything else?", a: "my number is 123-45-6789", t: "textarea" }],
    });
    expect(p.fields[0]?.value).toBe("my number is [not kept]");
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
