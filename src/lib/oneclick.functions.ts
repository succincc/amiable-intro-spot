import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { OneClickResult } from "@/lib/oneclick";

// ============================================================================
// oneclick.functions.ts: save one structured answer on click (oneclick.ts,
// oneclick.server.ts), with the signed-in, active person's own session.
//
// Input: { key, answer, seen?, confirm? }
//   key      an item's key from listQuestionsPage (section A or B)
//   answer   the option pressed (or the value typed)
//   seen     the item's `version` as listQuestionsPage (or the last save) gave it
//   confirm  true only on the second step of a sensitive or consent item
// Output, exactly one state (oneclick.ts OneClickResult):
//   saved     { unchanged, value, version, reconsidered }: written (or already so)
//   confirm   { reason, value, version }: sensitive or consent; nothing written yet
//   conflict  { current, version, message }: changed elsewhere; nothing written
//   settled   { message }: no longer waiting; nothing written
//   failed    { message }: nothing written, or the database refused it
// ============================================================================

async function mine(context: { supabase: unknown; userId: string }) {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}

export const saveStructuredAnswer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { key: string; answer: string; seen?: string | null; confirm?: boolean }) => ({
      key: String(d?.key ?? "").slice(0, 600),
      answer: String(d?.answer ?? "").slice(0, 1000),
      seen: d?.seen ? String(d.seen).slice(0, 40) : null,
      confirm: d?.confirm === true,
    }),
  )
  .handler(async ({ context, data }): Promise<OneClickResult> => {
    try {
      const db = await mine(context);
      const { saveOneClick } = await import("@/lib/oneclick.server");
      return await saveOneClick(db as never, data);
    } catch (e) {
      // Said as it is: nothing is reported saved unless it was.
      return {
        state: "failed",
        message: e instanceof Error ? e.message.slice(0, 300) : "The save did not go through.",
      };
    }
  });
