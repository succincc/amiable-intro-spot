import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { RejectionStats } from "@/lib/rejections";

// ============================================================================
// rejections.functions.ts: the signed-in person's rejections, for the
// dashboard and the inbox (rejections.ts): how many, how many after an
// interview, how many jobs the employer withdrew, by week, how long after
// applying, the most recent twenty, and the rejection messages filed under
// no application (several at that employer and the message names none).
//
// Read with the person's own session only (own_rows). Reads only.
// ============================================================================

export const getRejections = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RejectionStats> => {
    const { rejectionStats } = await import("@/lib/rejections");
    const sb = context.supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const [{ data: jobs }, { data: mail }, events] = await Promise.all([
      sb
        .from("jobs")
        .select("id, company, title, status, applied_at")
        .in("status", ["applied", "interview", "offer", "rejected", "needs_help"])
        .limit(5000),
      sb
        .from("emails")
        .select("job_id, kind, received_at, category")
        .eq("direction", "in")
        .eq("category", "rejection")
        .gte("received_at", since)
        .limit(5000),
      sb
        .from("job_events")
        .select("job_id, kind, at")
        .in("kind", ["interview", "rejected"])
        .gte("at", since)
        .limit(10000)
        .then(
          (r: { data: unknown[] | null }) => r.data ?? [],
          () => [],
        ),
    ]);
    return rejectionStats({
      jobs: jobs ?? [],
      mail: mail ?? [],
      events: (events ?? []) as never[],
    });
  });
