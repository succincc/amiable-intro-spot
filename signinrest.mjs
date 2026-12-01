/**
 * The rest after a board twice took applications only from a signed-in
 * account (apply.mjs, "resting for three days"), kept by employer AND
 * hiring system.
 *
 * Until 1 Dec it was kept by the employer's name alone, in the same map as
 * the human-check rest: an employer whose UKG board said "signed-in account
 * only" twice had its postings on every other system passed over too, for
 * three days, though nothing was learned about those boards. And the
 * reports (claimtrace.mjs, watchdog.mjs) did not know the rest at all: such
 * postings read "claimable", then "queue order: claimable for over 48
 * hours, others taken first" (watchdog run 46590587281: 19).
 *
 * The rest is the same rest (two such answers from one employer in three
 * days; a posting offered once for a fix, or an employer sent to today, is
 * not held by it), on the board that gave the answers. Pure, so it has its
 * own checks.
 */

/** The note of a board that takes applications only from a signed-in account (apply.mjs, signupwall.mjs). */
export const SIGNED_IN_ONLY = /only from a signed-in account/i;
/** Days the rest lasts, and the answers within them that start it. */
export const REST_DAYS = 3;
export const REST_AFTER = 2;

const lc = (v) => String(v ?? "").toLowerCase().trim();
/** The key of one employer's board: its name and its system, as apply.mjs's claim reads them. */
export const restKey = (company, ats) => `${lc(company)}|${lc(ats) || "none"}`;

/**
 * The boards resting now: a Set of restKey, from rows { company, ats,
 * help_reason, last_error, updated_at }. Rows outside the window, or not
 * such an answer, count for nothing. Pure.
 */
export function signInRested(rows, { now = Date.now(), days = REST_DAYS, after = REST_AFTER } = {}) {
  const since = now - days * 86_400_000;
  const seen = new Map();
  for (const r of rows ?? []) {
    if (r?.help_reason !== "login" || !SIGNED_IN_ONLY.test(String(r?.last_error ?? ""))) continue;
    const t = Date.parse(r?.updated_at ?? "");
    if (Number.isFinite(t) && t < since) continue;
    if (!lc(r?.company)) continue;
    const k = restKey(r.company, r.ats);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n >= after).map(([k]) => k));
}

/** Whether a queued posting is held by the rest: its board rests, nothing sent there today, not offered once for a fix. Pure. */
export function heldByRest(row, rested, sentToday = 0) {
  if (!rested?.size) return false;
  if (row?.reoffered_for) return false;
  if (Number(sentToday) > 0) return false;
  return rested.has(restKey(row?.company, row?.ats));
}

/**
 * A posting whose sign-in was not tried at all because the same portal's
 * sign-in refused an earlier posting in that run (apply.mjs WALLED_HOSTS).
 * It says nothing about the posting itself, so it is never "the same stop
 * after a retry" (which ends its re-offers for good: 14 of the owner's 24
 * login loops, verify 46565688016, Workday 9 and SuccessFactors 5), and the
 * attempt the claim took is given back, as for an outage. It stays parked
 * (login): a portal refusing sign-in is not visited once a posting a round. Pure.
 */
export const NOT_TRIED_HERE = /this portal's sign-in already refused an earlier job in this run/i;
export const notTriedHere = (outcome) => outcome?.help_reason === "login" && NOT_TRIED_HERE.test(String(outcome?.note ?? ""));
