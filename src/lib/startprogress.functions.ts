import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bindUser } from "@/lib/sessionowner";
import type { JourneyDb } from "@/lib/journey.server";
import type { ProgressCounts } from "@/lib/startprogress";

// ============================================================================
// startprogress.functions.ts — Home's "what ApplyNow is doing" stages.
//
//   getStartProgress({ tzOffsetMinutes? })
//       counts only: the latest catch-up reading (boards read, of how many,
//       postings saved), the latest application round, and the member's
//       postings found, checked, held, set aside, lined up, in progress, sent
//       and waiting on them, since the catch-up began (within a day) or since
//       their midnight (startprogress.ts says which). Read with the member's
//       own session (row-level security); no person's id is taken from the
//       caller.
// ============================================================================

export const getStartProgress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { tzOffsetMinutes?: number } | undefined) => ({
    tzOffsetMinutes: Number.isFinite(Number(d?.tzOffsetMinutes))
      ? Math.max(-840, Math.min(840, Math.round(Number(d?.tzOffsetMinutes))))
      : 0,
  }))
  .handler(async ({ context, data }): Promise<ProgressCounts> => {
    const { readStartProgress } = await import("@/lib/startprogress.server");
    return readStartProgress(bindUser(context.supabase, context.userId) as unknown as JourneyDb, {
      tzOffsetMinutes: data.tzOffsetMinutes,
    });
  });
