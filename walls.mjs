/**
 * When a portal's human check is taken as established, and on what.
 *
 * A posting set out for the person without being opened rests on an earlier
 * observation, never on a guess. The observation must be recent: a portal's
 * check is judged on the visitor, and what one week walls in, the next may
 * let through. So the rule for a whole system (SmartRecruiters, which walled
 * four employers of four on 27 Nov) holds only while an opened posting has
 * met the check within the week; with none, one posting is let through to be
 * opened, as a probe, and the rest wait for what it shows; and when one has
 * gone through since the last check was seen, nothing is set out at all and
 * the postings set out unopened are offered again. None of those was ever
 * submitted, so offering them again sends nothing twice.
 *
 * Pure, so it has its own checks.
 */

export const WEEK = 7 * 86_400_000;

/**
 * @param seenAt     ms of the latest opened posting that met the check, or null
 * @param wentAt     ms of the latest application on the system that went, or null
 * @param now        ms
 * @returns "set out"  — the check is established: set the queue out, unopened
 *          "probe"    — no recent evidence: open one, hold the rest this round
 *          "open"     — it let one through since: apply as normal, offer the unopened again
 */
export function systemWall({ seenAt = null, wentAt = null, now = Date.now() } = {}) {
  if (wentAt != null && (seenAt == null || wentAt > seenAt)) return "open";
  if (seenAt != null && now - seenAt <= WEEK) return "set out";
  return "probe";
}

/** A note that rests on what was seen: when, and how many times. */
export function wallNote(system, seenTimes, seenAt, now = Date.now()) {
  const days = Math.max(0, Math.round((now - seenAt) / 86_400_000));
  return `${system} asks an automated visitor to prove it is a person before it shows the application (met on ${seenTimes} opened posting(s), the latest ${days === 0 ? "today" : `${days} day(s) ago`}). Open the posting and apply by hand.`;
}

/**
 * When a system-wide check was last met: the event log's time for the
 * postings it was met on (a "set out" event, which no later write moves),
 * or the posting's own updated_at where there is no log at all. A sighting
 * the log does not date is not relied on (null: open one posting to see).
 */
export function sightingAt(seen, events) {
  if (!seen?.length) return null;
  if (!Array.isArray(events)) return new Date(seen[0].updated_at).getTime();
  const t = events.map((e) => Date.parse(e.at)).filter(Number.isFinite);
  return t.length ? Math.max(...t) : null;
}
