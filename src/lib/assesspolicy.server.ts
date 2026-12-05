// ============================================================================
// assesspolicy.server.ts — cert/assess: "Never show me assessments", on the
// person's own rows. The caller passes a client scoped to the one person that
// may write the engine's record (forUser over the service client, after the
// person's own sign-in): assessments_trusted_guard keeps executor and
// reopening to trusted writers.
//
//   setAsidePass   with the switch on: applications parked at a personal
//                  assessment (never pressed) and open invitations to one are
//                  set aside; one the member reopened is never set aside again
//   listSetAside   what was set aside, for Applications' "Set aside" filter
//   reopen         puts one back where it was, for the member
// ============================================================================
import { personalKindsFor, SET_ASIDE, SET_ASIDE_WHY } from "./assesspolicy";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a supabase client or forUser's scoped proxy
type Db = any;
type Profile = { assess_delegate?: unknown; standing_answers?: unknown } | null | undefined;

export async function setAsidePass(
  db: Db,
  profile: Profile = null,
): Promise<{ applications: number; invitations: number }> {
  const now = new Date().toISOString();
  // Candidates read first, the member's reopened ones dropped here (null-safe), then each written under the same guards.
  const parked: Array<{ id: string; assess_reopened_at?: string | null }> =
    (
      await db
        .from("jobs")
        .select("id,assess_reopened_at")
        .eq("status", "needs_help")
        .eq("help_reason", "assessment")
        .is("submitted_at", null)
        .is("send_hold", null)
        .limit(500)
    )?.data ?? [];
  const jobIds = parked.filter((j) => !j.assess_reopened_at).map((j) => j.id);
  const open = [
    ...((
      await db
        .from("assessments")
        .select("id,reopened_at")
        .in("status", ["invited", "reminded"])
        .is("submission", null)
        .in("test_kind", personalKindsFor(profile))
        .limit(500)
    )?.data ?? []),
    ...((
      await db
        .from("assessments")
        .select("id,reopened_at")
        .in("status", ["invited", "reminded"])
        .is("submission", null)
        .eq("source", "portal")
        .limit(500)
    )?.data ?? []),
  ] as Array<{ id: string; reopened_at?: string | null }>;
  const inviteIds = [...new Set(open.filter((a) => !a.reopened_at).map((a) => a.id))];
  const jobs = jobIds.length
    ? await db
        .from("jobs")
        .update({ status: "skipped", skip_reason: SET_ASIDE, updated_at: now })
        .in("id", jobIds)
        .eq("status", "needs_help")
        .eq("help_reason", "assessment")
        .is("submitted_at", null)
        .is("send_hold", null)
        .select("id")
    : { data: [] };
  const invites = inviteIds.length
    ? await db
        .from("assessments")
        .update({
          status: "expired",
          closed_reason: "not_needed",
          executor: "person",
          executor_reason: SET_ASIDE_WHY,
          updated_at: now,
        })
        .in("id", inviteIds)
        .in("status", ["invited", "reminded"])
        .is("submission", null)
        .select("id")
    : { data: [] };
  return { applications: jobs?.data?.length ?? 0, invitations: invites?.data?.length ?? 0 };
}

export type SetAsideItem = {
  kind: "application" | "invitation";
  jobId: string | null;
  assessmentId: string | null;
  title: string | null;
  company: string | null;
  at: string | null;
};

/** One row per application: an invitation whose application is itself set aside is not listed twice. */
export async function listSetAside(db: Db): Promise<{ ready: boolean; items: SetAsideItem[] }> {
  const [jobs, invites] = await Promise.all([
    db
      .from("jobs")
      .select("id,title,company,updated_at")
      .eq("status", "skipped")
      .eq("skip_reason", SET_ASIDE)
      .order("updated_at", { ascending: false })
      .limit(200),
    db
      .from("assessments")
      .select("id,job_id,updated_at")
      .eq("executor_reason", SET_ASIDE_WHY)
      .eq("status", "expired")
      .order("updated_at", { ascending: false })
      .limit(200),
  ]);
  const items: SetAsideItem[] = (jobs?.data ?? []).map(
    (j: {
      id: string;
      title: string | null;
      company: string | null;
      updated_at: string | null;
    }) => ({
      kind: "application" as const,
      jobId: j.id,
      assessmentId: null,
      title: j.title,
      company: j.company,
      at: j.updated_at,
    }),
  );
  const asideJobs = new Set(items.map((i) => i.jobId));
  const rows: Array<{ id: string; job_id: string | null; updated_at: string | null }> = (
    invites?.data ?? []
  ).filter((r: { job_id: string | null }) => !r.job_id || !asideJobs.has(r.job_id));
  const ids = [...new Set(rows.map((r) => r.job_id).filter(Boolean) as string[])];
  const named = ids.length
    ? ((await db.from("jobs").select("id,title,company").in("id", ids.slice(0, 200)))?.data ?? [])
    : [];
  const byId = new Map<string, { title: string | null; company: string | null }>(
    named.map((j: { id: string; title: string | null; company: string | null }) => [j.id, j]),
  );
  for (const r of rows) {
    const j = r.job_id ? byId.get(r.job_id) : undefined;
    items.push({
      kind: "invitation",
      jobId: r.job_id,
      assessmentId: r.id,
      title: j?.title ?? null,
      company: j?.company ?? null,
      at: r.updated_at,
    });
  }
  return { ready: !jobs?.error, items };
}

/**
 * Back where it was, never set aside again: one stopped at a portal's
 * assessment step to the person (needs_help/assessment); one set aside
 * before its form opened (no help_reason) back to the queue; an invitation
 * open again.
 */
export async function reopen(
  db: Db,
  target: { jobId?: string | null; assessmentId?: string | null },
): Promise<{ ok: boolean }> {
  const now = new Date().toISOString();
  let ok = false;
  if (target.jobId) {
    const { data: was } = await db
      .from("jobs")
      .select("id,help_reason")
      .eq("id", target.jobId)
      .eq("status", "skipped")
      .eq("skip_reason", SET_ASIDE)
      .is("submitted_at", null)
      .maybeSingle();
    if (was) {
      const atStep = was.help_reason === "assessment";
      const r = await db
        .from("jobs")
        .update({
          status: atStep ? "needs_help" : "queued",
          help_reason: atStep ? "assessment" : null,
          skip_reason: null,
          assess_reopened_at: now,
          updated_at: now,
        })
        .eq("id", target.jobId)
        .eq("status", "skipped")
        .eq("skip_reason", SET_ASIDE)
        .is("submitted_at", null)
        .select("id");
      ok = ok || Boolean(r?.data?.length);
    }
  }
  if (target.assessmentId) {
    const r = await db
      .from("assessments")
      .update({
        status: "invited",
        closed_reason: null,
        executor_reason: null,
        reopened_at: now,
        updated_at: now,
      })
      .eq("id", target.assessmentId)
      .eq("executor_reason", SET_ASIDE_WHY)
      .select("id");
    ok = ok || Boolean(r?.data?.length);
  }
  return { ok };
}

/** The month's count for the summary: distinct applications set aside (an invitation and its application once). */
export async function setAsideCount(db: Db, since: string): Promise<number> {
  const [jobs, invites] = await Promise.all([
    db.from("jobs").select("id").eq("skip_reason", SET_ASIDE).gte("updated_at", since).limit(1000),
    db
      .from("assessments")
      .select("id,job_id")
      .eq("executor_reason", SET_ASIDE_WHY)
      .gte("updated_at", since)
      .limit(1000),
  ]);
  const keys = new Set<string>((jobs?.data ?? []).map((j: { id: string }) => `job:${j.id}`));
  for (const a of (invites?.data ?? []) as Array<{ id: string; job_id: string | null }>)
    keys.add(a.job_id ? `job:${a.job_id}` : `assessment:${a.id}`);
  return keys.size;
}
