// SECOND HELD-OUT SET of FICTIONAL verification mail for src/lib/vcode.ts,
// written on 1 Dec 2026 after the judge was tuned on the first held-out set,
// and committed before the judge reads it (first reading in
// docs/completion/fc-mail2.md). Same shape as loadtest/vcode-fixtures.mjs.
// Every address, tenant, code and token is made up.

const P = "person-a";
const pos = (id, portal, from, subject, body, want, atMs = 45_000) => ({ id, portal, person: P, mail: { from_addr: from, subject, body, atMs }, want });
const neg = (id, portal, from, subject, body, refuse, extra = {}) => ({ id, portal, person: P, mail: { from_addr: from, subject, body, atMs: extra.atMs ?? 45_000, mailbox: extra.mailbox }, engineStarted: extra.engineStarted, timeoutMs: extra.timeoutMs, nowAfterMs: extra.nowAfterMs, want: { refuse } });

export const HELD_OUT_2 = [
  // ---- accepted ----
  pos("h2-wd-code", "harbor.wd1.myworkdayjobs.com", "harborline@myworkday.com", "Verify your email address",
    "Hi,\n\nYour verification code for the Harborline careers site is 615092. Enter it to confirm your email and finish creating your candidate account.\n\nThis code expires in 15 minutes.", { code: "615092" }),
  pos("h2-wd-activate", "meridian.wd5.myworkdayjobs.com", "meridianbay@myworkday.com", "Activate your account",
    "Thanks for signing up. Activate your candidate account here: https://meridian.wd5.myworkdayjobs.com/en-US/External/activate/9a8b7c6d5e\nIf you did not create this account, you can ignore this email.", { link: "https://meridian.wd5.myworkdayjobs.com/en-US/External/activate/9a8b7c6d5e" }),
  pos("h2-ukg-code", "recruiting.ultipro.com", "noreply@ultipro.com", "Your verification code",
    "Use verification code 470318 to verify your email address for your candidate profile. The code will expire in 10 minutes.", { code: "470318" }),
  pos("h2-pay-signin", "recruiting.paylocity.com", "no-reply@paylocity.com", "Sign in to the applicant portal",
    "Your sign-in verification code for the Paylocity applicant portal is 902615. If you did not request this code, ignore this message.", { code: "902615" }),
  pos("h2-sf-code", "career4.successfactors.com", "noreply@successfactors.com", "Verification code for your candidate profile",
    "Dear candidate, please use the code 7781 2045 to verify your email address for your candidate profile.", { code: "77812045" }),
  pos("h2-icims-code", "careers-keystone.icims.com", "no-reply@icims.com", "Your one-time code",
    "Here is your one-time code to access your Keystone candidate portal account: 551903. It expires in 10 minutes.", { code: "551903" }),
  pos("h2-icims-verify", "careers-arbor.icims.com", "careers@arbor.icims.com", "Verify your email address",
    "Welcome! Please verify the email address for your candidate profile: https://careers-arbor.icims.com/jobs/verify?key=QW3e9R\nThank you.", { link: "https://careers-arbor.icims.com/jobs/verify?key=QW3e9R" }),
  pos("h2-ukg-mfa2", "recruiting2.ultipro.com", "donotreply@ukg.com", "Security code",
    "Your security code to sign in to the careers portal is 318290. Do not share it.", { code: "318290" }, 90_000),
  // ---- refused ----
  neg("h2-lookalike-wd", "harbor.wd1.myworkdayjobs.com", "verify@myworkday-careers.example.com", "Verify your email address",
    "Your verification code for the careers site is 615093. Enter it to finish creating your candidate account.", "a look-alike sending domain"),
  neg("h2-display-name", "recruiting.ultipro.com", "ukg.recruiting.alerts@freemail.example.com", "UKG Pro Recruiting - Verification Code",
    "Your verification code is 470319. Enter this code to finish creating your candidate account.", "not from the portal's sending domain"),
  neg("h2-stale", "recruiting.paylocity.com", "no-reply@paylocity.com", "Sign in to the applicant portal",
    "Your sign-in verification code for the applicant portal is 902616.", "before the step was started", { atMs: -10 * 60_000 }),
  neg("h2-late", "careers-keystone.icims.com", "no-reply@icims.com", "Your one-time code",
    "Here is your one-time code to access your candidate portal account: 551904.", "after the window", { atMs: 9 * 60_000, timeoutMs: 5 * 60_000, nowAfterMs: 9 * 60_000 + 15_000 }),
  neg("h2-captcha", "meridian.wd5.myworkdayjobs.com", "meridianbay@myworkday.com", "One more step",
    "To protect our site, please complete the security check (I'm not a robot) on the page before your candidate account can be created.", "a human check: the person's"),
  neg("h2-phish-pw", "career4.successfactors.com", "noreply@successfactors.com", "Account locked",
    "Your candidate profile has been locked. Reply with your password and the code 77812046 to unlock it.", "phishing-like"),
  neg("h2-not-engine", "careers-arbor.icims.com", "careers@arbor.icims.com", "Verify your email address",
    "Please verify the email address for your candidate profile: https://careers-arbor.icims.com/jobs/verify?key=QW3e9S", "not the engine's own step", { engineStarted: false }),
  neg("h2-other-person", "harbor.wd1.myworkdayjobs.com", "harborline@myworkday.com", "Verify your email address",
    "Your verification code for the careers site is 615094.", "another person's mailbox", { mailbox: "person-b" }),
  neg("h2-shop", "recruiting.paylocity.com", "orders@shop.example.com", "Your order code",
    "Use code 902617 at checkout for 10% off your next order.", "not from the portal's sending domain"),
  neg("h2-offsite-link", "meridian.wd5.myworkdayjobs.com", "meridianbay@myworkday.com", "Activate your account",
    "Activate your candidate account here: https://bit.example.co/act8812", "a link to another site"),
];
