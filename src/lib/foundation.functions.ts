import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { FoundationState } from "@/lib/foundation.server";

// ============================================================================
// foundation.functions.ts: "Confirm these once" (foundation.server.ts). Own session only: the owner and every approved
// member, each their own rows. Reads only; answers are saved through the existing save functions (setStanding, the
// review marks, the profile), each with its own confirm step.
//
//   getFoundation()   { ready, at, items: [{ ask, label, postings, releases, measured, answeredSincePass }] }
// ============================================================================

export const getFoundation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FoundationState> => {
    const { readFoundation } = await import("@/lib/foundation.server");
    return readFoundation(context.supabase);
  });
