import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Stage } from "@/lib/mailstage";

// ============================================================================
// lifecycle-stage.functions.ts: where ONE of the signed-in person's
// applications stands after it was sent, from its own mail, and the one next
// step with who does it (mailstage.ts stageOf). On demand, one application at
// a time (at most 50 of its messages): read only, sends nothing.
// Read with the person's own session only (own_rows).
// ============================================================================

export const getApplicationStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string }) => ({ jobId: String(d?.jobId ?? "").slice(0, 64) }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; stage: Stage | null }> => {
    if (!/^[0-9a-f-]{36}$/i.test(data.jobId)) return { ok: false, stage: null };
    const sb = context.supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const { data: job } = await sb
      .from("jobs")
      .select("id, status, applied_at, submitted_at")
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) return { ok: false, stage: null };
    const { data: mail } = await sb
      .from("emails")
      .select("message_id, direction, subject, body, received_at")
      .eq("job_id", data.jobId)
      .order("received_at", { ascending: false })
      .limit(50);
    const { data: done } = await sb
      .from("assessments")
      .select("id")
      .eq("job_id", data.jobId)
      .not("completed_by", "is", null)
      .limit(1);
    const { stageOf } = await import("@/lib/mailstage");
    return {
      ok: true,
      stage: stageOf({
        app: job,
        mail: mail ?? [],
        now: new Date(),
        assessmentsDone: done?.length ?? 0,
      }),
    };
  });
