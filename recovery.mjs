// Account recovery through the person's own mailbox: the rule that a portal
// is asked for a password reset at most once a week, read from the saved
// sign-in's own note so it holds across rounds (apply.mjs resetNotRecent).

const WEEK = 7 * 86_400_000;

/** Whether a password reset was asked of this portal in the last week. */
export function resetRecently(note, at, now = Date.now()) {
  return /password reset (requested|through)/i.test(String(note ?? "")) && now - (Date.parse(at ?? "") || 0) < WEEK;
}
