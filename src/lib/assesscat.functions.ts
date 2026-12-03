import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// ============================================================================
// assesscat.functions.ts — gen/assess: the person's assessments in six
// categories (assesscat.ts): Automatically completed, Automatically
// processing, Waiting on employer, Personal participation required (with a
// short preparation brief and the direct link), Technical failure, Expired
// or duplicate. Own session only (RLS own rows): nobody sees another's.
// ============================================================================

export const listAssessmentCategories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { readAssessmentCategories } = await import("@/lib/assesscat.server");
    return readAssessmentCategories(context.supabase);
  });
