import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Db } from "@/lib/review.server";
import type { KnowledgeResult } from "@/lib/knowledge.server";

// ============================================================================
// knowledge.functions.ts: the signed-in person's own knowledge summary
// (knowledge.server.ts): what the record says about them that they said
// (verified), what is worked out from it and on what (derived), what nobody
// knows yet (unknown), and the few facts their waiting applications come
// down to, each one item of the onboarding review, answered there once
// (saveReview). Read with their own session; nobody sees another's.
// ============================================================================

export const getKnowledge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<KnowledgeResult> => {
    const { loadKnowledge } = await import("@/lib/knowledge.server");
    return loadKnowledge(context.supabase as unknown as Db);
  });
