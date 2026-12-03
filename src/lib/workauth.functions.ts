import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// The two one-time U.S. questions START asks (the owner's decision 4b of 1 Dec
// 2026), answered by the person, and who said each sensitive fact on their
// profile. Nothing is inferred: an answer is only what the person presses.
// Each answer is saved to its profile column and confirmed in the review's
// record (review_marks "fact:<column>"), which the database reads as the
// fact confirmed and sends back every posting that waited on it alone
// (trg_review_marks_confirmed -> questionnaire_reconsider). A U.S. answer
// answers no other country's question (screening.mjs aboutUS).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function mine(context: { supabase: unknown; userId: string }): Promise<Any> {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}

const yesNo = (v: unknown): "Yes" | "No" | null => {
  const t = String(v ?? "")
    .trim()
    .toLowerCase();
  return t === "yes" ? "Yes" : t === "no" ? "No" : null;
};

/** Answer one or both U.S. questions: { authorized?: "Yes" | "No", sponsorship?: "Yes" | "No" }. */
export const confirmWorkAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { authorized?: string; sponsorship?: string }) => ({
    authorized: yesNo(d?.authorized),
    sponsorship: yesNo(d?.sponsorship),
  }))
  .handler(async ({ context, data }) => {
    const pairs: Array<["work_authorized" | "needs_sponsorship", "Yes" | "No"]> = [];
    if (data.authorized) pairs.push(["work_authorized", data.authorized]);
    if (data.sponsorship) pairs.push(["needs_sponsorship", data.sponsorship]);
    if (!pairs.length) return { ok: false as const, message: "Answer Yes or No." };
    const sb = await mine(context);
    const { error } = await sb.from("profile").update(Object.fromEntries(pairs)).eq("id", 1);
    if (error) return { ok: false as const, message: String(error.message ?? error) };
    const at = new Date().toISOString();
    for (const [field, value] of pairs) {
      const { error: markErr } = await sb
        .from("review_marks")
        .upsert(
          { item: `fact:${field}`, state: "confirmed", value, at },
          { onConflict: "user_id,item" },
        );
      if (markErr) return { ok: false as const, message: String(markErr.message ?? markErr) };
    }
    // A saved answer is applied without a press of Resolve All (P0, 3 Dec).
    const { requestPass } = await import("@/lib/resolveall.server");
    await requestPass(sb, (context as { claims?: unknown }).claims, { fromSave: true }).catch(() => false);
    return { ok: true as const, saved: pairs.length };
  });

/**
 * Who said each sensitive fact on the person's profile, for Settings:
 * { field: "user_entered" | "user_confirmed" | "unknown" } (provenance.ts).
 */
export const sensitiveProvenance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = await mine(context);
    const { provenanceOf } = await import("@/lib/provenance");
    const { profileFieldFor } = await import("@/lib/questionnaire");
    const { SENSITIVE_FACTS } = await import("@/lib/provenance");
    // asr/life performance: the sensitive columns only (not the whole profile with its resume text), read at once.
    const [{ data: profile }, { data: marks }, { data: answers }] = await Promise.all([
      sb.from("profile").select(Object.keys(SENSITIVE_FACTS).join(",")).eq("id", 1).maybeSingle(),
      sb
        .from("review_marks")
        .select("item,state,value")
        .or("item.like.fact:*,item.like.selfid:*")
        .limit(500),
      sb.from("answers").select("q_key,answer,provenance").eq("provenance", "person").limit(2000),
    ]);
    return {
      provenance: provenanceOf(profile ?? {}, marks ?? [], answers ?? [], (q) =>
        profileFieldFor(q),
      ),
    };
  });

/**
 * What the person has confirmed for the two U.S. questions, so the buttons show the saved answer
 * (assurance, owner's live test 2 Dec: the page rendered the buttons with nothing selected after a save).
 * A value counts only where it is the person's own (provenance not "unknown"); otherwise null.
 * { authorized: "Yes" | "No" | null, sponsorship: "Yes" | "No" | null }.
 */
export const workAuthState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = await mine(context);
    const { confirmedFact } = await import("@/lib/provenance");
    const { profileFieldFor } = await import("@/lib/questionnaire");
    // asr/life performance: the three reads at once.
    const [{ data: profile }, { data: marks }, { data: answers }] = await Promise.all([
      sb.from("profile").select("work_authorized,needs_sponsorship").eq("id", 1).maybeSingle(),
      sb
        .from("review_marks")
        .select("item,state,value")
        .in("item", ["fact:work_authorized", "fact:needs_sponsorship"])
        .limit(10),
      sb.from("answers").select("q_key,answer,provenance").eq("provenance", "person").limit(2000),
    ]);
    const pick = (f: string) =>
      yesNo(confirmedFact(f, profile ?? {}, marks ?? [], answers ?? [], (q) => profileFieldFor(q)));
    return { authorized: pick("work_authorized"), sponsorship: pick("needs_sponsorship") };
  });
