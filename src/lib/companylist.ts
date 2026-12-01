// ============================================================================
// companylist.ts: the Companies panel's counts and lists, without the
// 1,000-row cut (fc/dbeff, Workstream 22). Pure helpers, tested in
// companylist.test.ts; the server functions are in companies.functions.ts.
//
// The live panel counted the rows of one list request ("Companies (1000)",
// "Failed employers (1000)"), which the database cuts at 1,000. Counts now
// come from the precomputed summary (panel_summary, written by the engine's
// catsummary.mjs) or, until it exists, from exact counts; lists come 50 at a
// time, by name, with a cursor (the last name and id shown), so a page costs
// the same however long the list is.
// ============================================================================

export const PAGE_SIZE = 50;

export type Cursor = { name: string; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A cursor from the input, or null: a name of at most 300 characters and a uuid. */
export function cursorOf(d: unknown): Cursor | null {
  const c = d as { name?: unknown; id?: unknown } | null | undefined;
  if (!c || typeof c.name !== "string" || typeof c.id !== "string" || !UUID.test(c.id)) return null;
  return { name: c.name.slice(0, 300), id: c.id.toLowerCase() };
}

/** A search for a name: trimmed, at most 80 characters, its wildcards made literal; "" when none. */
export function searchOf(q: unknown): string {
  return String(q ?? "")
    .trim()
    .slice(0, 80)
    .replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** A value quoted for a PostgREST filter list (or=(...)): double quotes, with \ and " escaped. */
export function quoted(v: string): string {
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** The keyset filter after a cursor, ordered by name then id. */
export function afterFilter(c: Cursor): string {
  return `name.gt.${quoted(c.name)},and(name.eq.${quoted(c.name)},id.gt.${c.id})`;
}

/** The page the rows make: at most PAGE_SIZE rows, and the cursor for the next (null at the end). */
export function pageOf<T extends { name: string; id: string }>(rows: T[] | null | undefined): { rows: T[]; next: Cursor | null } {
  const list = (rows ?? []).slice(0, PAGE_SIZE + 1);
  const more = list.length > PAGE_SIZE;
  const shown = list.slice(0, PAGE_SIZE);
  const last = shown[shown.length - 1];
  return { rows: shown, next: more && last ? { name: last.name, id: last.id } : null };
}

/** "Showing 1–50 of 3,763" (the first shown is `from`, 1-based). */
export function showingLine(from: number, shown: number, total: number | null): string {
  const f = (n: number) => n.toLocaleString("en-US");
  if (!shown) return total ? `Showing none of ${f(total)}` : "None";
  const to = from + shown - 1;
  return total == null ? `Showing ${f(from)}–${f(to)}` : `Showing ${f(from)}–${f(to)} of ${f(total)}`;
}

export const COMPANY_FILTERS = ["all", "monitored", "hiring", "paused", "errors"] as const;
export type CompanyFilter = (typeof COMPANY_FILTERS)[number];
export const filterOf = (v: unknown): CompanyFilter => (COMPANY_FILTERS as readonly string[]).includes(String(v)) ? (v as CompanyFilter) : "all";

export const CANDIDATE_STATUSES = ["failed", "pending"] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];
export const statusOf = (v: unknown): CandidateStatus => (v === "pending" ? "pending" : "failed");

/** A failure class name as stored (fc/cov failclass.mjs: lower case words and underscores), or null. */
export const classOf = (v: unknown): string | null => (typeof v === "string" && /^[a-z_]{2,40}$/.test(v) ? v : null);

/** Plain JSON (what a server function may return). */
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

export type SummaryFigure = number | null;
export type MineSummary = {
  source: string;
  as_of: string | null;
  employer_records: SummaryFigure;
  monitored: SummaryFigure;
  hiring: SummaryFigure;
  with_errors: SummaryFigure;
  eligible_vacancies: SummaryFigure;
  applications_submitted: SummaryFigure;
};
export type CompanySummary = {
  ready: boolean;
  /** "summary" (kept by the engine) or "live" (counted now, the summary not there yet). */
  from: "summary" | "live";
  asOf: string | null;
  owner: boolean;
  mine: MineSummary | null;
  /** The shared catalogue: the owner and every active member (apx/perf); null for anyone else. */
  catalogue: { [k: string]: Json } | null;
};

/** What a person is shown of a kept summary: their own counts; the catalogue to whoever may read it (the owner and every active member). */
export function shapeSummary(body: unknown, asOf: string | null, owner: boolean, from: "summary" | "live" = "summary"): CompanySummary {
  const b = (body ?? {}) as { mine?: MineSummary; catalogue?: { [k: string]: Json } | null };
  return {
    ready: Boolean(b.mine),
    from,
    asOf,
    owner,
    mine: b.mine ?? null,
    catalogue: owner ? (b.catalogue ?? null) : null,
  };
}

/** Whether a database error says a table, column or function is not there (a feature to fall back from). */
export function isMissing(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  return ["42P01", "42703", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205"].includes(String(e.code ?? "")) || /does not exist|could not find/i.test(String(e.message ?? ""));
}
