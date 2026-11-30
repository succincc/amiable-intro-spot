// ============================================================================
// assessments-read.ts — reading a person's assessments for the dashboard
// (assessments.functions.ts), with what each is for. assessments has two
// foreign keys to jobs (job_id, and queued_job_id from migration
// 20261130130000), so the posting is named by its constraint: PostgREST
// refuses an embed it cannot tell apart (PGRST201). A column a migration not
// yet applied adds is left out; a missing table is "not ready"; any other
// database error is raised, for the panel to show, never an empty list.
// ============================================================================
import type { AssessmentRow } from "./assessments.functions";

/** The posting the assessment is for: job_id, never queued_job_id. */
export const ASSESSMENT_JOB = "job:jobs!assessments_job_id_fkey(title,company)";
export const ASSESSMENT_COLS = `id,job_id,provider,kind,ai_stance,link,due_text,due_at,status,practice,ready,invited_at,completed_at,${ASSESSMENT_JOB}`;
const AGENT =
  "provider_key,test_kind,executor,executor_reason,permission_evidence,brief,page_status,completed_by,resumed_at,source";
const DEADLINES = "due_from,closed_reason,early_reminded_at,reminded_at,final_reminded_at,nudges";
/** Newest columns first; each next one leaves out what the next older migration adds. */
export const ASSESSMENT_SELECTS = [
  `${ASSESSMENT_COLS},delegation,${AGENT},${DEADLINES}`,
  `${ASSESSMENT_COLS},delegation,${AGENT}`,
  `${ASSESSMENT_COLS},delegation`,
  ASSESSMENT_COLS,
];

type DbError = { code?: string | null; message?: string | null } | null;
type Read = (select: string) => PromiseLike<{ data: unknown; error: DbError }>;

/** A column the database does not have yet (an older migration level). */
export const missingColumn = (e: DbError) =>
  !!e &&
  (e.code === "42703" ||
    e.code === "PGRST204" ||
    /column .* does not exist/i.test(String(e.message ?? "")));
/** The table itself is not there yet. */
export const missingTable = (e: DbError) =>
  !!e &&
  (e.code === "42P01" ||
    e.code === "PGRST205" ||
    /relation .* does not exist|could not find the table/i.test(String(e.message ?? "")));

const open = (r: AssessmentRow) => r.status === "invited" || r.status === "reminded";

/** Open ones first (soonest due first), then the rest, newest first; one row per assessment. */
export function orderAssessments(rows: AssessmentRow[]): AssessmentRow[] {
  const seen = new Set<string>();
  const out = rows.filter((r) => r && !seen.has(r.id) && seen.add(r.id));
  out.sort((a, b) => {
    if (open(a) !== open(b)) return open(a) ? -1 : 1;
    if (open(a))
      return (Date.parse(a.due_at ?? "") || Infinity) - (Date.parse(b.due_at ?? "") || Infinity);
    return Date.parse(b.invited_at) - Date.parse(a.invited_at);
  });
  return out;
}

/**
 * The person's assessments, with the posting each is for. Throws on a
 * database error other than a column or the table not being there yet.
 */
export async function readAssessments(
  read: Read,
): Promise<{ rows: AssessmentRow[]; ready: boolean }> {
  let last: DbError = null;
  for (const select of ASSESSMENT_SELECTS) {
    const { data, error } = await read(select);
    if (!error) return { rows: orderAssessments((data ?? []) as AssessmentRow[]), ready: true };
    last = error;
    if (missingTable(error)) return { rows: [], ready: false };
    // Only an older migration level is worth reading again without the newer columns.
    if (!missingColumn(error)) break;
  }
  throw new Error(
    `Could not read your assessments: ${String(last?.message ?? "database error").slice(0, 200)}${last?.code ? ` (${last.code})` : ""}`,
  );
}
