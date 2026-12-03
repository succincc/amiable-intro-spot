import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { QuestionsPage, Section } from "@/lib/questionspage.server";

// ============================================================================
// questionspage.functions.ts: the Questions page's one read, with the
// signed-in, active person's own session (questionspage.server.ts).
//
// Input: { section?: "A" | "B" | "C", offset?: number, limit?: number (1..50, default 20) }
// Output: { counts, section, page: { items, total, offset, next } }
//   counts (null when only B is asked for): uniqueQuestions, facts, questions,
//   items, applications { waiting, sentWhenShownAnswered, partlyResolvedByShown,
//   waitingOnReadBack, waitingOnOther, answeredStillWaiting }, handling, confirmed.
//   Each item: key, question, kind, options (12 at most), moreOptions, value,
//   version (send as `seen` to saveStructuredAnswer), explicit, skippable,
//   blocks, frees, employer, group, and work (C only).
// ============================================================================

async function mine(context: { supabase: unknown; userId: string }) {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}

const SECTIONS = new Set(["A", "B", "C"]);

export const listQuestionsPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { section?: string; offset?: number; limit?: number } | undefined) => ({
    section: (SECTIONS.has(String(d?.section)) ? String(d?.section) : "A") as Section,
    offset: Math.max(0, Math.min(Number(d?.offset) || 0, 100_000)),
    limit: Math.max(1, Math.min(Number(d?.limit) || 20, 50)),
  }))
  .handler(async ({ context, data }): Promise<QuestionsPage> => {
    const db = await mine(context);
    const { questionsPage } = await import("@/lib/questionspage.server");
    return questionsPage(db as never, data);
  });
