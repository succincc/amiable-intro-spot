import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { essentials, SELF_ID } from "@/lib/onboarding";

// ============================================================================
// onboarding.functions.ts — the dashboard's view of how complete a person's
// record is: answers on file, settled by rule, or blank; self-ID left blank;
// saved answers; postings waiting on an answer from them. Read with the
// person's own session (own_rows): nobody sees another's. Names and counts
// only; no value is returned.
// ============================================================================

export type OnboardingStatus = {
  ready: boolean;
  total: number;
  complete: number;
  blank: string[];
  byRule: string[];
  selfIdBlank: string[];
  savedAnswers: number;
  confirmedAnswers: number;
  waitingOnAnswer: number;
};

export const onboardingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OnboardingStatus> => {
    const empty: OnboardingStatus = {
      ready: false,
      total: 0,
      complete: 0,
      blank: [],
      byRule: [],
      selfIdBlank: [],
      savedAnswers: 0,
      confirmedAnswers: 0,
      waitingOnAnswer: 0,
    };
    const { data: p } = await context.supabase
      .from("profile")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (!p) return empty;
    const profile = p as unknown as Record<string, unknown>;
    const e = essentials(profile);
    const entries = Object.entries(e);
    const blank = entries.filter(([, v]) => v === "blank").map(([k]) => k);
    const byRule = entries.filter(([, v]) => v === "settled by rule").map(([k]) => k);
    const { data: answers } = await context.supabase
      .from("answers")
      .select("confirmed")
      .limit(5000);
    const { count } = await context.supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "needs_help")
      .eq("help_reason", "incomplete");
    const rows = (answers ?? []) as Array<{ confirmed: boolean | null }>;
    return {
      ready: true,
      total: entries.length,
      complete: entries.length - blank.length,
      blank,
      byRule,
      selfIdBlank: SELF_ID.filter((k) => {
        const v = profile[k];
        return v === null || v === undefined || String(v).trim() === "";
      }),
      savedAnswers: rows.length,
      confirmedAnswers: rows.filter((a) => a.confirmed).length,
      waitingOnAnswer: count ?? 0,
    };
  });
