import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { FlowAction } from "@/lib/onboardflow";

// ============================================================================
// onboardflow.functions.ts — the 17-step onboarding's server side
// (docs/genesis/roles-lovable.md). Own session only:
//
//   getOnboardingFlow()                 path ("full" | "new_things"), the steps
//                                       with done/skipped, the current step,
//                                       prefill from the record, open
//                                       foundational items, intro seen
//   saveOnboardingStep({ step, action, values?, target? })
//                                       action: continue | back | skip
//                                       (optional steps only) | exit (Save
//                                       and Exit) | goto (a step reached);
//                                       writes that step's own fields, then
//                                       the progress
//   setIntroSeen({ seen })              the one-time introduction; false
//                                       shows it again (Settings)
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function clients(context: {
  supabase: unknown;
  userId: string;
}): Promise<{ db: Any; review: Any }> {
  const { forUser } = await import("@/lib/scope.server");
  const { bindUser } = await import("@/lib/sessionowner");
  return {
    db: forUser(context.supabase, context.userId),
    review: bindUser(context.supabase, context.userId),
  };
}

const ACTIONS: FlowAction[] = ["continue", "back", "skip", "exit", "goto"];

export const getOnboardingFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getFlow } = await import("@/lib/onboardflow.server");
    const c = await clients(context);
    return getFlow(c.db, c.review);
  });

export const saveOnboardingStep = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      step: string;
      action: FlowAction;
      values?: Record<string, unknown>;
      target?: string;
    }) => ({
      step: String(d?.step ?? "").slice(0, 40),
      action: (ACTIONS.includes(d?.action) ? d.action : "exit") as FlowAction,
      values:
        d?.values && typeof d.values === "object" && !Array.isArray(d.values) ? d.values : null,
      target: d?.target ? String(d.target).slice(0, 40) : "",
    }),
  )
  .handler(async ({ context, data }) => {
    const { saveStep } = await import("@/lib/onboardflow.server");
    const c = await clients(context);
    return saveStep(c.db, data, c.review);
  });

export const setIntroSeen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { seen: boolean }) => ({ seen: d?.seen !== false }))
  .handler(async ({ context, data }) => {
    const { setIntro } = await import("@/lib/onboardflow.server");
    const c = await clients(context);
    return setIntro(c.db, data.seen);
  });
