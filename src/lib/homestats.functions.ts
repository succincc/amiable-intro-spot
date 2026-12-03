import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bindUser } from "@/lib/sessionowner";
import type { HomeStats, Range } from "@/lib/homestats";
import type { JourneyDb } from "@/lib/journey.server";

// ============================================================================
// homestats.functions.ts: the Home dashboard's numbers (GENESIS, GEN-PANEL).
//
//   getHomeStats({ range: "today" | "7d" | "30d" | "all", tzOffsetMinutes? })
//       the signed-in member's own applications over time, employer-confirmed
//       submissions, interviews, offers, outcomes, rates (with intervals),
//       the trend, what needs them and whether ApplyNow is running.
//       Attempts and uncertain sends are never counted as applications.
//       homestats.ts defines each number. Read with the member's own session
//       (row-level security, app_uid); no person's id is taken from the caller.
// ============================================================================

export const getHomeStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { range?: string; tzOffsetMinutes?: number } | undefined) => ({
    range: (["today", "7d", "30d", "all"].includes(String(d?.range)) ? d?.range : "7d") as Range,
    tzOffsetMinutes: Number.isFinite(Number(d?.tzOffsetMinutes)) ? Math.max(-840, Math.min(840, Math.round(Number(d?.tzOffsetMinutes)))) : 0,
  }))
  .handler(async ({ context, data }): Promise<HomeStats> => {
    const { readHomeStats } = await import("@/lib/homestats.server");
    return readHomeStats(bindUser(context.supabase, context.userId) as unknown as JourneyDb, data.range, { tzOffsetMinutes: data.tzOffsetMinutes });
  });
