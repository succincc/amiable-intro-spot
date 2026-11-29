// Account recovery through the person's own mailbox: the rule that a portal
// is asked for a password reset at most once a week, read from the saved
// sign-in's own note so it holds across rounds (apply.mjs resetNotRecent).

const WEEK = 7 * 86_400_000;

/** Whether a password reset was asked of this portal in the last week. */
export function resetRecently(note, at, now = Date.now()) {
  return /password reset (requested|through)/i.test(String(note ?? "")) && now - (Date.parse(at ?? "") || 0) < WEEK;
}

// The words of the person's own switch in Settings, as the panel shows it.
export const RECOVERY_SWITCH = "Let ApplyNow reset a job portal password through my own email";

/**
 * Whether a UKG board's account may be recovered (its own password reset,
 * the link read from the person's mailbox) on this visit. Only the person's
 * own switch in Settings (profile.account_recovery) allows it, exactly
 * true and nothing else: no environment variable, no default. Then at most
 * once a board a run, and once a board a week.
 */
export function ukgRecovery({ allowed, triedThisRun = false, recent = false } = {}) {
  if (allowed !== true) return { go: false, why: "off" };
  if (triedThisRun) return { go: false, why: "already asked this run" };
  if (recent) return { go: false, why: "already asked this week" };
  return { go: true, why: "allowed" };
}

/** What the person is told when a UKG board holds their account and the switch is off. */
export function ukgRecoveryOffNote() {
  return (
    "This UKG board already holds an account under your email, and only you can allow it to be recovered. " +
    `To let it be done through your own mailbox, switch on "${RECOVERY_SWITCH}" in Settings; ` +
    "or open the posting, sign in there yourself, and apply."
  );
}
