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

/**
 * What the posting ends as when the second pass met the sign-in wall again.
 *
 * The second pass is there to use a session the first pass just earned. A
 * portal that does not keep that session in the same window shows the wall
 * again; signing in there with the account made a minute before is not the
 * same as a fresh visit: where that fails the applier marks the new account
 * failed, holds the portal walled for the rest of the round and may ask the
 * portal for a password reset, and the posting ended "login" for the person
 * (selftest "workday sign-in step", once site_accounts is read back as the
 * database does). So the second pass never goes through the account code:
 * meeting the wall again, the posting is put back exactly as the first pass
 * left it (registered), and the next round, in a fresh window, signs in with
 * the saved account as it did before the second pass existed.
 *
 * `wallAgain` says the second pass reached the account code; anything else
 * the second pass ended on (sent, a human check, a question) is its own
 * result. Never after a press. Pure, so unit.mjs checks it.
 */
export function secondPassOutcome(first, second, { wallAgain = false, pressed = false } = {}) {
  if (pressed || !wallAgain || !second || second.heldAtSubmit) return second;
  return {
    ...first,
    status: "queued",
    help_reason: "registered",
    note: "Signed in at a wall; the portal asked for the sign-in again in the same window. Requeued to apply.",
  };
}

/** The account code's answer on a second pass: no sign-in, nothing saved, nothing marked. Pure. */
export const SECOND_PASS_WALL = Object.freeze({ ok: false, again: true, reason: "the portal asked for the sign-in again in the same window" });
