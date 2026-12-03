import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { shapeQueueWatch, type QueueWatch } from "@/lib/opswatch";

// ============================================================================
// ownerdiag.functions.ts: the technical diagnostics, for the owner only
// (GENESIS, GEN-PANEL). The queue watchdog's counts by class and reason, the
// switches, the answer loops, the day's figures and the maintenance registry
// (opswatch.ts shapeQueueWatch) move from Home to owner administration; a
// member asking gets { ok: false } and nothing else, decided on the server
// (is_app_owner), not by hiding a card.
//
//   getOwnerDiagnostics()   owner only: the owner's own kept summary, whole
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

export const getOwnerDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ ok: true; diagnostics: QueueWatch } | { ok: false; message: string }> => {
    const sb = context.supabase as Sb;
    const { data: own, error } = await sb.rpc("is_app_owner");
    if (error || own !== true) return { ok: false, message: "For the owner only." };
    const kept = await sb.from("panel_summary").select("body").maybeSingle();
    return { ok: true, diagnostics: shapeQueueWatch(kept.error ? null : (kept.data?.body ?? null), true) };
  });
