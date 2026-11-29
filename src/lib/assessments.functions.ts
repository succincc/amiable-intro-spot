import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// assessments.functions.ts — a person's assessments for the dashboard: what
// is open and by when, what was completed, practice material and how to get
// ready. Read with the person's own session (own_rows): nobody sees another's.
// ============================================================================

export type AssessmentRow = {
  id: string;
  job_id: string | null;
  provider: string | null;
  kind: string;
  ai_stance: string;
  /** Whether anyone but the candidate may complete it: absent before migration 060000. */
  delegation?: "permitted" | "prohibited" | "not stated";
  link: string | null;
  due_text: string | null;
  due_at: string | null;
  status: "invited" | "reminded" | "completed" | "expired";
  practice: Array<{ q: string; a: string }>;
  ready: string[];
  invited_at: string;
  completed_at: string | null;
  job?: { title: string | null; company: string | null } | null;
  /** The assessment agent's (migration 20261130130000); absent before it is applied. */
  provider_key?: string | null;
  test_kind?: "screening_questionnaire" | "skills_test" | "cognitive" | "personality" | "video_interview" | "coding" | "work_sample" | "written_questions" | "background_check" | "reference_check" | "unknown";
  /** person (the default), form_engine (a factual questionnaire filled from verified facts), agent (never without both permissions in writing). */
  executor?: "person" | "form_engine" | "agent";
  executor_reason?: string | null;
  /** Each statement read on AI help or on someone else completing it, and where: the employer's words, for this person only. */
  permission_evidence?: Array<{ about: "ai" | "delegation"; stance: "permitted" | "prohibited"; where: "invitation" | "provider_page"; host: string | null; hash: string; quote: string; at: string }>;
  brief?: import("@/lib/assessagent").Brief | null;
  page_status?: "completed" | "expired" | "login" | "open" | "unreadable" | null;
  completed_by?: "employer_email" | "provider_email" | "provider_page" | "form_engine" | "person" | null;
  resumed_at?: string | null;
  source?: "email" | "portal";
  /** Deadline keeping (migration 20261130222000); absent before it is applied. */
  due_from?: "stated" | null;
  closed_reason?: "past_due" | "page_expired" | "rejected" | "not_needed" | null;
  early_reminded_at?: string | null;
  reminded_at?: string | null;
  final_reminded_at?: string | null;
  nudges?: number;
};

/** Open ones first (soonest due first), then the rest, newest first. */
export const listAssessments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const cols =
      "id,job_id,provider,kind,ai_stance,link,due_text,due_at,status,practice,ready,invited_at,completed_at,job:jobs(title,company)";
    const read = (select: string) =>
      context.supabase
        .from("assessments" as never)
        .select(select)
        .order("invited_at", { ascending: false })
        .limit(100);
    const agent = "provider_key,test_kind,executor,executor_reason,permission_evidence,brief,page_status,completed_by,resumed_at,source";
    let { data, error } = await read(`${cols},delegation,${agent},due_from,closed_reason,early_reminded_at,reminded_at,final_reminded_at,nudges`);
    // Before the deadline columns' migration is applied, the rest still shows.
    if (error) ({ data, error } = await read(`${cols},delegation,${agent}`));
    // Before the assessment agent's migration is applied, the rest still shows.
    if (error) ({ data, error } = await read(`${cols},delegation`));
    // Before the delegation column's migration is applied, the rest still shows.
    if (error) ({ data, error } = await read(cols));
    // Before the table exists, there is nothing to show rather than an error.
    if (error) return { rows: [] as AssessmentRow[], ready: false };
    const rows = (data ?? []) as unknown as AssessmentRow[];
    const open = (r: AssessmentRow) => r.status === "invited" || r.status === "reminded";
    rows.sort((a, b) => {
      if (open(a) !== open(b)) return open(a) ? -1 : 1;
      if (open(a))
        return (Date.parse(a.due_at ?? "") || Infinity) - (Date.parse(b.due_at ?? "") || Infinity);
      return Date.parse(b.invited_at) - Date.parse(a.invited_at);
    });
    return { rows, ready: true };
  });

/**
 * The person says of one of their own assessments that they did it ("done"),
 * or that it is not needed ("not_needed"). Done stops its reminders and puts
 * the application that was waiting on it back in the queue (never one whose
 * Submit was pressed, or that is held). Own session only.
 */
export const setAssessmentDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; what?: "done" | "not_needed" }) => ({
    id: String(d?.id ?? "").slice(0, 64),
    what: d?.what === "not_needed" ? ("not_needed" as const) : ("done" as const),
  }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; said: string; resumed?: boolean }> => {
    if (!/^[0-9a-f-]{36}$/i.test(data.id)) return { ok: false, said: "Not one of your assessments." };
    const { markAssessment } = await import("@/lib/assessagent.server");
    return markAssessment(context.supabase, data.id, data.what);
  });
