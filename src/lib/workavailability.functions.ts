import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { WorkAvailabilityState } from "@/lib/workavailability.server";

// ============================================================================
// workavailability.functions.ts: the signed-in person's work availability,
// confirmed once by them (decision 1 of 1 Dec 2026; workavailability.ts,
// availprofile.mjs).
//
//   getWorkAvailability()        what is saved (null until they say), when
//                                they confirmed it, how many parked
//                                applications wait on a question about when
//                                they can work, and what it does and never does
//   setWorkAvailability({...})   save and confirm: days (mon..sun) and shifts
//                                (morning, afternoon, evening, overnight) are
//                                required; hours {min,max}, full_time,
//                                part_time, overtime, rotating, travel
//                                (none | some | frequent) and times
//                                {earliest, latest} ("HH:MM") are optional;
//                                draft: true keeps it unconfirmed (the card's
//                                autosave before the first Confirm)
//
// Own session only (row-level security on profile). Until it is confirmed,
// the applier assumes nothing: a form that asks waits for the person. Once
// it is, the next round sends back the parked applications it settles.
// ============================================================================

export const getWorkAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<WorkAvailabilityState> => {
    const { readWorkAvailability } = await import("@/lib/workavailability.server");
    return readWorkAvailability(context.supabase);
  });

export const setWorkAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => d)
  .handler(
    async ({ context, data }): Promise<{ ok: boolean; error?: string; confirmed?: boolean }> => {
      const { saveWorkAvailability } = await import("@/lib/workavailability.server");
      return saveWorkAvailability(context.supabase, data);
    },
  );
