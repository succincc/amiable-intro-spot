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
    let { data, error } = await read(`${cols},delegation`);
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
