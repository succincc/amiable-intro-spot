/**
 * phasecap.mjs: a phase of an application that may not hold a worker for the
 * whole of its budget (closure REL, 2 Dec 2026).
 *
 * The production holds report (audit 46776117059) names 5 postings "Gave up
 * after 420s on this form. It is still being filled when every other
 * application has finished" (Workday, Greenhouse, Paylocity). The one in the
 * logs of the last ten rounds (46770694426) shows where: Workday's Create
 * Account/Sign In step, "Sign In" pressed by force, and then nothing for the
 * rest of the seven minutes: one await in the sign-in that never came back.
 *
 * bounded(work, ms, late) settles with `late()` once `ms` have passed and the
 * work has not, so the phase ends with an outcome that says what it was, and
 * the posting is set out on that (a sign-in that did not answer) instead of
 * the whole budget running out. The work itself is left to finish or fail on
 * its own; its answer is no longer read. Nothing is pressed after: the
 * caller's gate (beforeFinalSubmit) and the outer budget are unchanged.
 *
 * PHASES keeps, per posting, the last phase it was in, so a posting that does
 * run out of budget is named by where it was (lastPhase).
 */

/** The last phase each posting reached, by posting id. */
export const PHASES = new Map();

/** Says that `job` has reached `phase` (a few program words, never a value from a page). */
export function stepReached(job, name) {
  if (job?.id != null) PHASES.set(job.id, { name: String(name).slice(0, 60), at: Date.now() });
}

/** " Last step reached: <phase>, <n>s before." or "" where none was said. Pure apart from the clock. */
export function lastPhase(job, now = Date.now()) {
  const p = job?.id != null ? PHASES.get(job.id) : null;
  return p ? ` Last step reached: ${p.name}, ${Math.max(0, Math.round((now - p.at) / 1000))}s before.` : "";
}

/** Forgotten once the posting's outcome is written. */
export function forgetPhase(job) {
  if (job?.id != null) PHASES.delete(job.id);
}

/** `work` (a promise), or `late()` once `ms` have passed without it. Never throws for the timer. */
export function bounded(work, ms, late) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(late()), ms);
  });
  return Promise.race([Promise.resolve(work), timeout]).finally(() => clearTimeout(timer));
}

/** How long a portal's sign-in or registration may take before it is said not to answer. */
export const SIGNIN_MS = (() => {
  const n = Number(process.env.SIGNIN_BUDGET_SEC ?? 180);
  return Math.max(30, Number.isFinite(n) ? n : 180) * 1000;
})();

/**
 * The late answer for a sign-in on `page`: the tab is closed first, so the sign-in still running on it can press or
 * type nothing more (code review), then ensureAccount's shape for "did not answer".
 */
export function signInLateOn(page) {
  return () => {
    try { page?.close?.().catch?.(() => {}); } catch { /* already gone */ }
    return signInLate();
  };
}

/** The outcome of a sign-in that did not answer in time (ensureAccount's shape). */
export function signInLate() {
  return { ok: false, reason: `the portal's sign-in did not answer within ${Math.round(SIGNIN_MS / 1000)}s` };
}
