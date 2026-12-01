// UKG Pro Recruiting's candidate account flow: what each screen is, and what
// the engine may do on it (apply.mjs ukgAccount). Pure: no browser, no network.
//
// The owner's decision 5: "Investigate supported UKG account creation and
// authentication workflows. Enable only after security and functionality
// certification." Until then UKG_ACCOUNTS stays off and nothing here runs in
// production. The rules it holds, whatever switch is on:
//   - UKG_ACCOUNTS=1 is the only switch (a hand-started UKG lane no longer
//     turns it on by itself), never in a rehearsal, and only for a person who
//     allowed accounts (profile.create_accounts).
//   - A human check on the sign-in, sign-up, code or registration screen
//     (reCAPTCHA, hCaptcha, Turnstile, Arkose, Friendly Captcha, DataDome,
//     PerimeterX, the identity service's own captcha) stops the flow before
//     anything more is typed: the person's.
//   - A locked or blocked account stops the flow: never retried, never reset.
//   - An emailed code is read only from the person's own connected mailbox
//     (the existing verify-code path), typed once; a refused code stops the
//     flow: never a second guess, never a code from anywhere else.
//   - Never a third party's or single-sign-on button: only the board's own
//     words "Sign in", "Sign up", "Continue", "Verify", "Register".
//   - Each board's password is generated for it alone (never the person's
//     own) and saved sealed in site_accounts.

import { memberActAs } from "./enginecreds.mjs";

export const HUMAN_CHECK = /recaptcha|hcaptcha|turnstile|arkoselabs|funcaptcha|friendlycaptcha|frc-captcha|datadome|perimeterx|px-captcha|captcha/i;

/**
 * Whether the account flow may run at all: { go, why, test }.
 *
 * The owner's decision 6 authorises ONE controlled test: an account made on
 * one legitimate board for the owner, in a hand-started rehearsal (nothing
 * submitted). UKG_ACCOUNT_TEST=1 (with UKG_ACCOUNTS=1) allows exactly that:
 * in a rehearsal, for the owner's own round only (never a member's: no
 * AP_ACT_AS), the owner's authorisation standing in for the create-accounts
 * switch. Everything else is as before: never in a rehearsal otherwise.
 */
export function ukgAccountsAllowed({ env = process.env, dryRun = false, createAccounts = false } = {}) {
  if (env.UKG_ACCOUNTS !== "1") return { go: false, why: "off" };
  if (env.UKG_ACCOUNT_TEST === "1") {
    if (memberActAs(env)) return { go: false, why: "the controlled test is the owner's only" };
    if (!dryRun) return { go: false, why: "the controlled test runs only as a rehearsal" };
    return { go: true, why: "the owner's controlled test", test: true };
  }
  if (dryRun) return { go: false, why: "rehearsal" };
  if (createAccounts !== true) return { go: false, why: "the person has not allowed accounts" };
  return { go: true, why: "on" };
}

/** The controlled test's record: booleans and kinds only, never a value. */
export function ukgTestRecord({ account = null, codeRead = false, reuse = null, sealed = null, humanCheck = false } = {}) {
  return {
    account_created: !!account?.ok,
    stopped: account?.ok ? null : (account?.reason ?? null),
    emailed_code_read: !!codeRead,
    signed_in_again_on_a_second_visit: reuse === null ? "not tried" : !!reuse,
    password_sealed_in_site_accounts: sealed === null ? "not checked" : !!sealed,
    human_check_met: !!humanCheck,
    submitted: false,
  };
}

/**
 * What a screen of the flow is, from its words (lower case), its visible
 * boxes ("type:name") and the human checks loaded on it:
 *   human_check, locked, wrong_code, code, exists, refused, or null (none of these).
 * The order matters: a human check or a lock is read before anything else.
 */
export function ukgStep({ text = "", inputs = [], checks = [] } = {}) {
  const t = String(text).toLowerCase().replace(/\s+/g, " ");
  if (checks.length || /\b(verify|confirm) (that )?you('| a)re (a )?human\b|are you a robot|i'?m not a robot/.test(t)) return "human_check";
  if (/\baccount (has been |is |was )?(temporarily )?(locked|blocked|suspended|disabled)\b|too many (failed |unsuccessful |consecutive )?(login |sign[- ]?in |log[- ]?in )?attempts/.test(t)) return "locked";
  if (/\b(the )?(code|otp|passcode)( you entered)? (is |was )?(invalid|incorrect|wrong|expired|not valid)\b|\b(invalid|incorrect|wrong|expired) (verification |one-time |security )?code\b/.test(t)) return "wrong_code";
  const codeBox = inputs.some((i) => /^(text|number|tel):.*(code|otp|passcode)/i.test(i));
  if (codeBox && /\b(enter|type) (the|your) (\d+-digit )?(verification |one-time |security )?code\b|we('ve| have) (sent|emailed)|\bverification code\b|\bone-time code\b|check your (email|inbox)/.test(t)) return "code";
  if (/already (exists|registered|in use)|user already/.test(t)) return "exists";
  if (/\b(wrong|incorrect|invalid) (email|username|user name|password|credentials)\b|email or password (is |was )?(wrong|incorrect|invalid)/.test(t)) return "refused";
  return null;
}

/** A button the flow may press: only the board's own plain words, never a third party's or single sign-on. */
export const OWN_BUTTON = /^\s*(sign in|log in|sign up|continue|verify|submit|register|create (my |an )?account|next|done)\s*$/i;
export const THIRD_PARTY = /google|linkedin|apple|facebook|microsoft|github|okta|indeed|\bsso\b|single[- ]sign|enterprise|saml/i;
export const mayPress = (label) => OWN_BUTTON.test(String(label ?? "")) && !THIRD_PARTY.test(String(label ?? ""));

/** The note the person reads when the flow stops on its own rule. */
export function ukgStopNote(why) {
  switch (why) {
    case "human_check": return "This employer's UKG board shows a human check at its sign-in; ApplyNow never gets past one. Open the posting, sign in or make the account yourself, and apply.";
    case "locked": return "This employer's UKG board says the account is locked. Nothing more was tried. Unlock it from the board's own sign-in (or ask the employer), then apply.";
    case "wrong_code": return "This employer's UKG board refused the code it emailed. Nothing more was tried. Open the posting, sign in yourself, and apply.";
    case "no_code": return "This employer's UKG board emailed a code that did not reach the connected mailbox. Open the posting, sign in yourself, and apply.";
    default: return null;
  }
}
