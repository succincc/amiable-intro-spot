// ============================================================================
// pastaudit.server.ts: the person's private audit of applications already
// sent (pastaudit.ts, migration 20261129172000), rebuilt from their own rows
// and read with their own session: row-level security keeps every read and
// the one write (reviewed_at) to that person. Nothing is resent or changed
// on any application.
// ============================================================================

import { auditItems, type AuditCounts, type AuditItem, type AuditRow } from "@/lib/pastaudit";
import { notThereYet } from "@/lib/review.server";

type Err = { message: string; code?: string } | null;
// The person's own session: tables by name, and the database's functions.
export type AuditDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Err }>;
};

export type AuditResult =
  | { ready: true; counts: AuditCounts; items: AuditItem[] }
  | { ready: false; counts: null; items: [] };

const COLUMNS = "job_id,company,title,sent_at,sent_state,evidence,basis,facts,answers,reviewed_at";

/** Rebuild the person's audit from their own rows, then read it. */
export async function loadAudit(db: AuditDb): Promise<AuditResult> {
  const built = await db.rpc("audit_past_applications");
  if (
    notThereYet(built.error) ||
    /function .*does not exist|PGRST202/i.test(
      String(built.error?.message ?? built.error?.code ?? ""),
    )
  )
    return { ready: false, counts: null, items: [] };
  if (built.error) throw new Error(built.error.message);
  const counts = (built.data ?? {}) as AuditCounts;
  const rows: AuditRow[] = [];
  for (let from = 0; from < 10_000; from += 1000) {
    const { data, error } = await db
      .from("past_application_audit")
      .select(COLUMNS)
      .order("sent_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as AuditRow[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return { ready: true, counts, items: auditItems(rows) };
}

/** Mark one row looked at (or not). The only thing a person changes on it. */
export async function markReviewed(
  db: AuditDb,
  jobId: string,
  reviewed: boolean,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await db
    .from("past_application_audit")
    .update({ reviewed_at: reviewed ? new Date().toISOString() : null })
    .eq("job_id", jobId);
  return error ? { ok: false, message: error.message } : { ok: true };
}
