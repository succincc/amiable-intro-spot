import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ResolveState, StandingState } from "@/lib/resolveall.server";

// ============================================================================
// resolveall.functions.ts: "Resolve All & Resume Applying" and the standing
// answers it reuses (resolveall.server.ts, standing.ts; the engine's pass is
// resolveall.mjs). Own session only: the owner and every approved member,
// each their own rows.
//
//   resolveAll()          starts the pass now (answers.yml, event `resolve`)
//                         and returns the latest result: { resolved,
//                         released, remaining } with `pending` true until the
//                         new pass lands (refresh with getResolveStatus)
//   getResolveStatus()    the latest pass, the button's or a round's
//   getStanding()         the one-time standing questions, with what the
//                         person authorized and when
//   setStanding({ answers: { key: value | null } })   authorize (or remove)
//
// A standing answer exists only once the person gives it here; nothing is
// assumed, and no other setting changes.
// ============================================================================

export const resolveAll = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ResolveState & { started: boolean }> => {
    const { readResolve, markRequested } = await import("@/lib/resolveall.server");
    const before = await readResolve(context.supabase);
    if (!before.ready) return { ...before, started: false };
    const { testClaims } = await import("@/lib/testfence");
    const token = process.env["GITHUB_TOKEN"];
    const repo = process.env["GITHUB_REPO"];
    let started = false;
    if (token && repo && !testClaims((context as { claims?: unknown }).claims)) {
      try {
        const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            "User-Agent": "ApplyNow",
          },
          body: JSON.stringify({ event_type: "resolve" }),
          signal: AbortSignal.timeout(15_000),
        });
        started = res.status === 204;
        // Marked only once the pass is on its way, so the page never waits on one that never started.
        if (started) await markRequested(context.supabase);
      } catch {
        started = false;
      }
    }
    const after = await readResolve(context.supabase);
    return { ...after, started };
  });

export const getResolveStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ResolveState> => {
    const { readResolve } = await import("@/lib/resolveall.server");
    return readResolve(context.supabase);
  });

export const getStanding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StandingState> => {
    const { readStanding } = await import("@/lib/resolveall.server");
    return readStanding(context.supabase);
  });

export const setStanding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { saveStanding } = await import("@/lib/resolveall.server");
    return saveStanding(context.supabase, data);
  });
