import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { bindUser } from "@/lib/sessionowner";
import { testClaims } from "@/lib/testfence";
import type {
  ActivityResult,
  HandledResult,
  JourneyDb,
  JourneyResult,
  SwitchResult,
} from "@/lib/journey.server";

// ============================================================================
// journey.functions.ts — the simplified panel's default journey (journey.ts):
//
//   getJourney()                    the six onboarding steps, what START is
//                                   held to and why, and whether it is on
//   setAutopilotRunning({ on })     the one START / STOP
//   getActivity({ days })           the essential feed after START
//   recordHandledMyself({ jobId, outcome })
//                                   a posting that waited on a human check, a
//                                   sign-in, or the "Apply yourself" list of
//                                   job-board postings, done by the person in
//                                   their own browser on any device (no
//                                   extension). "applied" is recorded as the
//                                   person's own (jobs.apply_mode by_hand),
//                                   never as one ApplyNow sent
//
// Each is read and written with the signed-in person's own session (row-level
// security, own_rows): nobody sees or switches another's. No person's id is
// taken from the caller.
// ============================================================================

// Bound to the verified person (sessionowner.ts): the journey and the
// activity, asked together, share one load of the review.
const session = (context: { supabase: unknown; userId?: unknown }) =>
  bindUser(context.supabase, context.userId) as unknown as JourneyDb;

/** The first full reading START asks for (watch.yml's `backfill`), as the dashboard's START did. */
async function wakeBackfill(): Promise<boolean> {
  const token = process.env["GITHUB_TOKEN"];
  const repo = process.env["GITHUB_REPO"];
  if (!token || !repo) return false;
  const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "ApplyNow",
    },
    body: JSON.stringify({ event_type: "backfill" }),
    signal: AbortSignal.timeout(15_000),
  });
  return res.status === 204;
}

export const getJourney = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<JourneyResult> => {
    const { readJourney } = await import("@/lib/journey.server");
    return readJourney(session(context));
  });

export const setAutopilotRunning = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { on: boolean }) => ({ on: d?.on === true }))
  .handler(async ({ context, data }): Promise<SwitchResult> => {
    const { setRunning } = await import("@/lib/journey.server");
    // A test account never starts a real workflow (testfence.ts): its START is recorded, nothing is woken.
    return setRunning(
      session(context),
      data.on,
      testClaims((context as { claims?: unknown }).claims) ? async () => false : wakeBackfill,
    );
  });

export const getActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { days?: number; limit?: number } | undefined) => ({
    days: Number.isFinite(Number(d?.days)) ? Number(d?.days) : 14,
    limit: Math.min(100, Math.max(1, Number.isFinite(Number(d?.limit)) ? Number(d?.limit) : 50)),
  }))
  .handler(async ({ context, data }): Promise<ActivityResult> => {
    const { readActivity } = await import("@/lib/journey.server");
    return readActivity(session(context), data.days, data.limit);
  });

export const recordHandledMyself = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { jobId: string; outcome: "applied" | "not_applying" }) => ({
    jobId: String(d?.jobId ?? "").slice(0, 64),
    outcome: d?.outcome === "applied" || d?.outcome === "not_applying" ? d.outcome : null,
  }))
  .handler(async ({ context, data }): Promise<HandledResult> => {
    if (!/^[0-9a-f-]{36}$/i.test(data.jobId))
      return { ok: false, state: "not_waiting", said: "Not one of your postings." };
    if (!data.outcome)
      return {
        ok: false,
        state: "not_waiting",
        said: "Say whether you applied or chose not to; nothing was changed.",
      };
    const { recordHandled } = await import("@/lib/journey.server");
    return recordHandled(session(context), data.jobId, data.outcome);
  });
