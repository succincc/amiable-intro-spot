// ============================================================================
// myexport.ts: "Download my data", a person's own rows as one JSON file
// (apx/ux, 1 Dec 2026; COMPETITIVE-MATRIX row 23). Pure: the server function
// (myexport.functions.ts) reads each table with the person's own session, so
// row-level security gives their rows only, and hands them here.
//
// Never in the file: passwords, tokens, keys, sealed values, sessions or
// cookies, whatever table they sit in. Tables that hold nothing but those
// (sign-in tokens, saved keys) are not read at all. Each table is capped, and
// the file says which were cut short.
// ============================================================================

import type { Json } from "@/integrations/supabase/types";

/** The tables read, in the order they appear in the file. Secret-only tables are not on it. */
export const EXPORT_TABLES = [
  "profile",
  "search_config",
  "experience",
  "answers",
  "jobs",
  "application_evidence",
  "resume_submissions",
  "emails",
  "assessments",
  "booking_requests",
  "employer_addresses",
  "companies",
  "candidate_knowledge",
  "scheduling_prefs",
  "notice_prefs",
  "reply_switches",
  "recruiter_visibility",
  "member_setup",
  "recruiter_intro_auth",
  "posting_reconsiderations",
  "past_application_audit",
  "resolve_passes",
  "site_accounts",
] as const;

/** Never read: they hold only secrets (OAuth tokens, the person's own API keys, call keys). */
export const NEVER_EXPORTED = ["google_tokens", "user_keys", "call_keys"] as const;

/** A column name that may hold a secret: dropped from every row. */
export const SECRET_COLUMN =
  /(password|passcode|secret|token|api_?key|private_?key|sealed|cookie|session|refresh|credential|otp|one_?time|ssn|social_security|date_of_birth|\bdob\b)/i;

export const ROW_CAP = 2000;

type Row = { [key: string]: Json };

/** One row without any column whose name may hold a secret. Pure. */
export function redactRow(row: unknown): Row {
  if (!row || typeof row !== "object" || Array.isArray(row)) return {};
  const out: Row = {};
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
    if (SECRET_COLUMN.test(k)) continue;
    out[k] = (v ?? null) as Json;
  }
  return out;
}

export type ExportFile = {
  made_at: string;
  note: string;
  tables: Record<string, Row[]>;
  cut_short: string[];
  not_read: string[];
};

/** The file, from what each table answered. A table that could not be read is named, never invented. Pure. */
export function buildExport(
  answers: { table: string; rows: unknown; error?: unknown }[],
  now: Date = new Date(),
): ExportFile {
  const tables: Record<string, Row[]> = {};
  const cut: string[] = [];
  const notRead: string[] = [];
  for (const a of answers) {
    if (!(EXPORT_TABLES as readonly string[]).includes(a.table)) continue;
    if (a.error || !Array.isArray(a.rows)) {
      notRead.push(a.table);
      continue;
    }
    const rows = (a.rows as unknown[]).slice(0, ROW_CAP).map(redactRow);
    if ((a.rows as unknown[]).length >= ROW_CAP) cut.push(a.table);
    tables[a.table] = rows;
  }
  return {
    made_at: now.toISOString(),
    note: "Your own ApplyNow records. Passwords, tokens, keys and sign-in sessions are never included.",
    tables,
    cut_short: cut,
    not_read: notRead,
  };
}
