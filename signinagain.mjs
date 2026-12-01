/**
 * A posting whose first pass ended at a sign-in wall the applier got past
 * (registered, or signed in with the saved account) goes on to the
 * application at once, in the same window, once.
 *
 * Twelve timed rounds of 30 Nov - 1 Dec (apply runs 46505434942 to
 * 46549321717): 50 Workday attempts ended "Signed in at a wall that had
 * rendered no fields. Requeued to apply." at 12 employers, one employer 13
 * times over 8 rounds. Each round's browser starts signed out, so the first
 * postings at an employer meet the wall, sign in, and were put back in the
 * queue; the postings after them in the same round, at the same employer,
 * reached the form. A requeued posting met the wall again next round and
 * spent another of its three attempts there. Now the sign-in is used by the
 * posting that earned it.
 *
 * Bounded: only once, only a pass that was put back for having just got
 * past a wall ("registered"), never after a Submit press, and only while
 * less than half of the posting's time budget is spent, so the second pass
 * has the time the first one needed. Pure, so unit.mjs checks it.
 */

/** The applier's per-posting time budget, as apply.mjs reads it (milliseconds). Pure but for env. */
export function jobBudgetMs(env = process.env) {
  return Math.max(60, Number(env.JOB_BUDGET_SEC ?? (env.ATS_ONLY === "oracle" ? 720 : 420))) * 1000;
}

/** Whether the first pass's outcome earns a second pass now, in the same window. Pure. */
export function secondPassAfterSignIn(first, { elapsedMs = 0, budgetMs = jobBudgetMs(), pressed = false } = {}) {
  if (pressed || !first || first.heldAtSubmit) return false;
  if (first.status !== "queued" || first.help_reason !== "registered") return false;
  return Number(elapsedMs) >= 0 && Number(elapsedMs) < budgetMs * 0.5;
}
