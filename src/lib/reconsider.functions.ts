import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ReconsiderResult } from "@/lib/reconsider";
import type { ReconsiderDb } from "@/lib/reconsider.server";

// ============================================================================
// reconsider.functions.ts: the signed-in person offers one of their own
// postings to the applier again (reconsider.ts). Every panel button that
// sends a posting back to the queue goes through this ("queue" on the jobs
// page, "done" on the dashboard's "needs you"): a posting never pressed goes
// back at once; one that may already be with the employer comes back first
// as a warning (state "warning", with `warning` and `confirmLabel` to show),
// and goes back only when called again with confirm: true.
// ============================================================================

export const reconsiderPosting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string; confirm?: boolean }) => ({
    jobId: String(d?.jobId ?? "").slice(0, 64),
    confirm: d?.confirm === true,
  }))
  .handler(async ({ context, data }): Promise<ReconsiderResult> => {
    const { resultOf } = await import("@/lib/reconsider");
    if (!/^[0-9a-f-]{36}$/i.test(data.jobId)) return resultOf({ state: "gone" });
    const { reconsiderPosting: run } = await import("@/lib/reconsider.server");
    return run(context.supabase as unknown as ReconsiderDb, data.jobId, data.confirm);
  });
