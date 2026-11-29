import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Communication } from "@/lib/communication.server";

// ============================================================================
// communication.functions.ts: the signed-in person's "Communication"
// settings: which kinds of low-risk reply the engine may send in their name
// without asking (replykind.ts), each with what it will and will never do,
// what it still needs, and how often it was used.
//
// Read and written with the person's own session only (own_rows): nobody
// sees or changes another's switches. Every switch starts off; none works
// unless the person's autopilot and auto-reply are on as well.
// ============================================================================

/** The person's switches, what each does and never does, and what each still needs. */
export const getCommunication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Communication> => {
    const { readCommunication } = await import("@/lib/communication.server");
    return readCommunication(context.supabase);
  });

/** Switch one kind of automatic reply on or off for the signed-in person. */
export const setCommunication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kind: string; on: boolean }) => ({
    kind: String(d?.kind ?? "").slice(0, 40),
    on: d?.on === true,
  }))
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { setReplyKind } = await import("@/lib/communication.server");
    return setReplyKind(context.supabase, data);
  });
