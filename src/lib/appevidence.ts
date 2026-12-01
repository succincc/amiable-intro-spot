// ============================================================================
// appevidence.ts: what an application form held when Submit was pressed, as
// the application's detail shows it (application_evidence, migration
// 20261205120000, written by the engine's formstate.mjs right before each
// press). Pure: the server function (appevidence.functions.ts) reads the
// person's own rows (row-level security) and hands them here.
//
// The engine never keeps passwords, files, hidden fields or any field whose
// label names a social security number, a date of birth, a bank or card
// number, or a one-time code. This shaping drops such a field again (a row
// written by an older engine, or by hand through the API, is not trusted to
// have been filtered), caps every string, and never invents a field: what is
// shown is what was kept, by its label and value.
// ============================================================================

/** The same rule as formstate.mjs NEVER_KEPT (src/lib/appevidence.test.ts keeps them equal). */
export const NEVER_SHOWN =
  /\b(ssn|social security|social insurance|sin number|date of birth|birth ?date|dob|bank account|routing number|account number|credit card|card number|cvv|cvc|iban|password|passcode|one[- ]time code|verification code)\b/i;

export type EvidenceField = { label: string; value: string; kind: string };
export type EvidencePress = {
  at: string;
  stage: string;
  fieldCount: number;
  fields: EvidenceField[];
  withheld: number;
};
export type EvidenceView =
  { ok: true; recorded: boolean; presses: EvidencePress[] } | { ok: false; message: string };

type Row = { at?: unknown; stage?: unknown; fields?: unknown; field_count?: unknown };

const KINDS: Record<string, string> = {
  choice: "choice",
  checkbox: "tick box",
  text: "typed",
  textarea: "written answer",
  select: "chosen from a list",
  email: "email",
  tel: "phone",
  url: "link",
  number: "number",
  date: "date",
};

/** One kept press, as shown. Pure. */
export function shapePress(row: Row): EvidencePress {
  const raw = Array.isArray(row?.fields) ? (row.fields as unknown[]) : [];
  const fields: EvidenceField[] = [];
  let withheld = 0;
  for (const f of raw.slice(0, 150)) {
    const o = f && typeof f === "object" ? (f as Record<string, unknown>) : {};
    const label = String(o["q"] ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    const value = String(o["a"] ?? "")
      .trim()
      .slice(0, 4000);
    const t = String(o["t"] ?? "")
      .toLowerCase()
      .slice(0, 12);
    if (!label && !value) continue;
    if (NEVER_SHOWN.test(label) || t === "password" || t === "file" || t === "hidden") {
      withheld++;
      continue;
    }
    fields.push({
      label: label || "(no label on the form)",
      value,
      kind: Object.hasOwn(KINDS, t) ? (KINDS[t] as string) : "typed",
    });
  }
  return {
    at: String(row?.at ?? ""),
    stage: String(row?.stage ?? "form").slice(0, 60),
    fieldCount: fields.length,
    fields,
    withheld,
  };
}

const MISSING =
  /PGRST205|42P01|Could not find the table|relation "?[\w.]*application_evidence"? does not exist/i;

/** The result of the read, as the drawer shows it. Pure. */
export function shapeEvidence(
  rows: unknown,
  error: { message?: unknown } | null | undefined,
): EvidenceView {
  if (error) {
    return MISSING.test(String(error.message ?? ""))
      ? { ok: true, recorded: false, presses: [] }
      : { ok: false, message: "The submission evidence could not be read." };
  }
  const list = Array.isArray(rows) ? (rows as Row[]) : [];
  const presses = list.map(shapePress);
  return { ok: true, recorded: presses.length > 0, presses };
}
