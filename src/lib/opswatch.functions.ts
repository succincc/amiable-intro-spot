import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { shapeQueueWatch, type QueueWatch } from "@/lib/opswatch";

// ============================================================================
// opswatch.functions.ts (fc/ops): why the person's eligible postings are not
// progressing, from one row (panel_summary, kept by the engine's
// watchdog.mjs and maintreg.mjs; docs/MAINTENANCE.md).
//
//   getQueueWatch   the watchdog's counts by class and reason, the switches,
//                   what an existing path would recover, the answer loops by
//                   kind, the day's figures; the maintenance registry for the
//                   owner only. One query, as the signed-in person.
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

export const getQueueWatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<QueueWatch> => {
    const sb = context.supabase as Sb;
    const { data: own, error: ownErr } = await sb.rpc("is_app_owner");
    const owner = !ownErr && own === true;
    const kept = await sb.from("panel_summary").select("body").maybeSingle();
    return shapeQueueWatch(kept.error ? null : (kept.data?.body ?? null), owner);
  });
