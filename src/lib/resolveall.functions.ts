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
    const { readResolve, requestPass } = await import("@/lib/resolveall.server");
    const before = await readResolve(context.supabase);
    if (!before.ready) return { ...before, started: false };
    const started = await requestPass(context.supabase, (context as { claims?: unknown }).claims);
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
    const { saveStanding, requestPass } = await import("@/lib/resolveall.server");
    const r = await saveStanding(context.supabase, data);
    // A saved answer is applied without a press of Resolve All (P0, 3 Dec).
    // Best effort: the answer is saved; starting the pass that applies it may fail without undoing that.
    if (r.ok)
      await requestPass(context.supabase, (context as { claims?: unknown }).claims, {
        fromSave: true,
      }).catch(() => false);
    return r;
  });
