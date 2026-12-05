// ============================================================================
// questionsbadge.server.ts: the Questions badge, as the number of things the
// Questions page actually asks the person now (Operation Assurance, agent
// REC3; owner, 3 Dec 2026: the badge showed 454 while the page asked a few).
//
// It counted review.ts requiredToUnblock: every questionnaire group not on
// file, i.e. every distinct wording of every question on every parked
// posting, answered or settled by the engine or not, the engine's own work
// included. The page (src/routes/_authenticated/review.tsx, "Needs your
// attention") asks, once each, by key:
//   - the two U.S. facts not confirmed (fact:work_authorized, fact:needs_sponsorship),
//   - the weekly availability not confirmed (availability:profile),
//   - each standing answer not given (standing:<key>, relatives included),
//   - each fact or statement the review lists for confirmation (fact:<f>, statement:<s>; the
//     relatives statement is asked through its standing answer),
//   - each item the last resolve pass left for the person (layer "yours"), not answered since that
//     pass (readResolve's answeredSincePass): the pass already puts every wording of one fact under
//     one ask.
// The badge is the number of distinct keys in that set: unique, actionable,
// the person's. Nothing historical, nothing the engine handles, no wording
// twice. A part that cannot be read counts nothing (the page shows its own
// error for it). Read only.
// ============================================================================

import { confirmedFact } from "@/lib/provenance";
import { profileFieldFor } from "@/lib/questionnaire";
import type { Review } from "@/lib/review";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const yesNo = (v: unknown): "Yes" | "No" | null => {
  const t = String(v ?? "")
    .trim()
    .toLowerCase();
  return t === "yes" ? "Yes" : t === "no" ? "No" : null;
};

/** The keys the Questions page asks now, from what each part of it reads. Pure. */
export function actionableKeys(input: {
  workAuth: { authorized: "Yes" | "No" | null; sponsorship: "Yes" | "No" | null } | null;
  availabilityConfirmedAt: string | null | undefined;
  availabilityRead: boolean;
  standing: Array<{ key: string; value: unknown; askable?: boolean }> | null;
  reviewEntries: Array<{ key: string; source: string }> | null;
  remaining: Array<{ ask: string; layer?: string; answeredSincePass?: boolean }> | null;
}): string[] {
  const keys = new Set<string>();
  if (input.workAuth) {
    if (input.workAuth.authorized === null) keys.add("fact:work_authorized");
    if (input.workAuth.sponsorship === null) keys.add("fact:needs_sponsorship");
  }
  if (input.availabilityRead && !input.availabilityConfirmedAt) keys.add("availability:profile");
  // Owner's decisions of 5 Dec 2026: a standing answer the owner's default gives, or the age with a date of birth on
  // file, is never asked (readStanding's `askable`), so it is never counted.
  const unasked = new Set((input.standing ?? []).filter((q) => q.askable === false).map((q) => `standing:${q.key}`));
  for (const q of input.standing ?? []) {
    const v = q.value;
    if (q.askable === false) continue;
    if (v === null || v === undefined || String(v).trim() === "") keys.add(`standing:${q.key}`);
  }
  for (const e of input.reviewEntries ?? [])
    if ((e.source === "fact" || e.source === "statement") && e.key !== "statement:relatives")
      keys.add(e.key);
  for (const r of input.remaining ?? [])
    if ((r.layer ?? "yours") === "yours" && r.answeredSincePass !== true && r.ask && !unasked.has(r.ask))
      keys.add(r.ask);
  return [...keys].sort();
}

/** The badge: { count, keys } of what the Questions page asks the person now. `review`: loadReview's, where already read. */
export async function actionableQuestions(
  db: Db,
  review: Review | null = null,
): Promise<{ count: number; keys: string[] }> {
  const [workAuth, availability, standing, resolve, rev] = await Promise.all([
    (async () => {
      const { data: profile, error } = await db
        .from("profile")
        .select("work_authorized,needs_sponsorship")
        .eq("id", 1)
        .maybeSingle();
      if (error) return null;
      const { data: marks } = await db
        .from("review_marks")
        .select("item,state,value")
        .in("item", ["fact:work_authorized", "fact:needs_sponsorship"])
        .limit(10);
      const { data: answers } = await db
        .from("answers")
        .select("q_key,answer,provenance")
        .eq("provenance", "person")
        .limit(2000);
      const pick = (f: string) =>
        yesNo(
          confirmedFact(f, profile ?? {}, marks ?? [], answers ?? [], (q: string) =>
            profileFieldFor(q),
          ),
        );
      return { authorized: pick("work_authorized"), sponsorship: pick("needs_sponsorship") };
    })().catch(() => null),
    import("@/lib/workavailability.server")
      .then(({ readWorkAvailability }) => readWorkAvailability(db))
      .catch(() => null),
    import("@/lib/resolveall.server")
      .then(({ readStanding }) => readStanding(db))
      .catch(() => null),
    import("@/lib/resolveall.server").then(({ readResolve }) => readResolve(db)).catch(() => null),
    review
      ? Promise.resolve(review)
      : import("@/lib/review.server")
          .then(({ loadReview }) => loadReview(db))
          .then((r) => r.review)
          .catch(() => null),
  ]);
  const keys = actionableKeys({
    workAuth,
    availabilityRead: Boolean(availability?.ready),
    availabilityConfirmedAt: availability?.confirmedAt ?? null,
    standing: standing?.ready ? standing.questions : null,
    reviewEntries: rev?.entries ?? null,
    remaining: resolve?.ready ? (resolve.last?.remaining ?? []) : null,
  });
  return { count: keys.length, keys };
}
