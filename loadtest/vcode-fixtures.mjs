// FICTIONAL verification mail for src/lib/vcode.ts and vcode.mjs: codes and
// links from applicant portals (Workday, UKG, Paylocity, SuccessFactors,
// iCIMS, Greenhouse), and what must be refused: look-alike and stale codes,
// human checks, phishing-like mail, another portal's or a bank's code, an
// account the engine did not start, another person's mailbox. Every address,
// tenant, code and token here is made up.
//
// Each fixture: { id, portal, ask: {offsetMs from the step, engineStarted,
// mailbox, timeoutMs, nowAfterMs}, mail: {from_addr, from_name, subject,
// body, atMs (after the step)}, want: {code|link} | {refuse: reason} }.

const P = "person-a";
const pos = (id, portal, from, subject, body, want, atMs = 40_000, auth) => ({ id, portal, person: P, mail: { from_addr: from, subject, body, atMs, ...(auth !== undefined ? { auth } : {}) }, want });
const neg = (id, portal, from, subject, body, refuse, extra = {}) => ({ id, portal, person: P, mail: { from_addr: from, subject, body, atMs: extra.atMs ?? 40_000, mailbox: extra.mailbox, ...("auth" in extra ? { auth: extra.auth } : {}) }, engineStarted: extra.engineStarted, timeoutMs: extra.timeoutMs, nowAfterMs: extra.nowAfterMs, want: { refuse } });

export const FIXTURES = [
  // ---- accepted -------------------------------------------------------------
  pos("wd-link", "quillfeather.wd5.myworkdayjobs.com", "quillfeather@myworkday.com", "Verify your candidate account",
    "Hello,\n\nClick the link below to verify your email address and complete setup of your candidate account.\nhttps://quillfeather.wd5.myworkdayjobs.com/en-US/Careers/activate/c3f9a1e2b7?redirect=%2Fjobs\nThis link expires in 24 hours.\n\nQuillfeather Books Careers", { link: "https://quillfeather.wd5.myworkdayjobs.com/en-US/Careers/activate/c3f9a1e2b7?redirect=%2Fjobs" }),
  pos("wd-otp", "redstone.wd1.myworkdayjobs.com", "redstone@myworkday.com", "Your one-time passcode",
    "Use this one-time passcode to sign in to your candidate account: 739104\nThe passcode expires in 10 minutes. Requisition R-20481 is not affected.", { code: "739104" }),
  pos("wd-subject", "saltmarsh.wd3.myworkdayjobs.com", "saltmarsh@myworkday.com", "482193 is your verification code",
    "Enter this code on the careers site to verify your candidate account email.", { code: "482193" }),
  pos("ukg-create", "recruiting.ultipro.com", "noreply@ultipro.com", "UKG Pro Recruiting - Verification Code",
    "Your verification code is 552018.\nEnter this code to finish creating your candidate account. Call 1-800-555-0123 with questions.", { code: "552018" }),
  pos("ukg-signin", "recruiting2.ultipro.com", "no-reply@ukg.com", "Sign in to the careers portal",
    "Your one-time sign-in code for the careers portal: 904417. It expires in 10 minutes. Do not share this code with anyone.", { code: "904417" }),
  pos("pay-code", "recruiting.paylocity.com", "no-reply@paylocity.com", "Paylocity Applicant Portal",
    "Paylocity Applicant Portal: your security code is 318822. Enter it to verify your applicant account.", { code: "318822" }),
  pos("sf-passcode", "career5.successfactors.com", "careers@successfactors.com", "Your passcode",
    "Dear Candidate,\nYour passcode to access your candidate profile is 66120437. Job requisition 30219.", { code: "66120437" }),
  pos("sf-link", "jobs.sap.com", "talentcommunity@sap.com", "Activate your candidate account",
    "Please confirm your email address to activate your candidate account:\nhttps://jobs.sap.com/talentcommunity/activate/?token=9f8e7d6c5b\nThank you for your interest in careers with us.", { link: "https://jobs.sap.com/talentcommunity/activate/?token=9f8e7d6c5b" }),
  pos("icims-code", "careers-tidewater.icims.com", "donotreply@icims.com", "Your verification code",
    "Your verification code is 772615. Use it to sign in to the careers portal and continue your application.", { code: "772615" }),
  pos("icims-link", "careers-umberfield.icims.com", "careers@umberfield.icims.com", "Confirm your email address",
    "Thanks for creating a candidate profile. Confirm your email address: https://careers-umberfield.icims.com/jobs/login?verify=Zx81Qp\nApplication portal team", { link: "https://careers-umberfield.icims.com/jobs/login?verify=Zx81Qp" }),
  pos("gh-security", "job-boards.greenhouse.io", "no-reply@us.greenhouse-mail.io", "Security code for your application to Vantage Point",
    "Copy and paste this code into the security code field on your application: 48213907\nAfter you enter the code, resubmit your application.", { code: "48213907" }),
  // SPF alone (no DMARC record) for the portal's own envelope domain is enough.
  pos("pay-spf-only", "recruiting.paylocity.com", "no-reply@paylocity.com", "Paylocity Applicant Portal",
    "Paylocity Applicant Portal: your security code is 318840. Enter it to verify your applicant account.", { code: "318840" }, 40_000,
    "mx.google.com; spf=pass (google.com: domain of bounce@mail.paylocity.com designates 192.0.2.11 as permitted sender) smtp.mailfrom=bounce@mail.paylocity.com; dmarc=none (p=NONE) header.from=paylocity.com"),
  pos("ukg-skew", "recruiting.ultipro.com", "noreply@ultipro.com", "Verification Code",
    "Your verification code is 120944. Enter this code to create your candidate account.", { code: "120944" }, -30_000),

  // ---- refused ----------------------------------------------------------------
  neg("stale", "recruiting.ultipro.com", "noreply@ultipro.com", "Verification Code",
    "Your verification code is 552001. Enter this code to finish creating your candidate account.", "before the step was started", { atMs: -10 * 60_000 }),
  neg("late", "recruiting.paylocity.com", "no-reply@paylocity.com", "Applicant Portal",
    "Your security code is 318800. Enter it to verify your applicant account.", "after the window", { atMs: 9 * 60_000, timeoutMs: 5 * 60_000 }),
  neg("expired", "recruiting.ultipro.com", "noreply@ultipro.com", "Verification Code",
    "Your verification code is 552002. Enter this code to finish creating your candidate account.", "expired", { atMs: 60_000, timeoutMs: 20 * 60_000, nowAfterMs: 18 * 60_000 }),
  neg("lookalike-dash", "quillfeather.wd5.myworkdayjobs.com", "security@myworkdayjobs-verify.com", "Verify your candidate account",
    "Your verification code is 739100. Enter it to keep your candidate account active.", "a look-alike sending domain"),
  neg("lookalike-suffix", "quillfeather.wd5.myworkdayjobs.com", "alerts@workday.com.account-check.example", "Candidate account verification",
    "Your verification code is 739101 for your careers account.", "a look-alike sending domain"),
  neg("lookalike-puny", "career5.successfactors.com", "noreply@xn--successfctors-9db.com", "Your passcode",
    "Your passcode to access your candidate profile is 66120400.", "a look-alike sending domain"),
  neg("display-spoof", "recruiting.ultipro.com", "ukg.recruiting.help@gmail.com", "UKG Pro Recruiting - Verification Code",
    "Your verification code is 552003. Enter this code to finish creating your candidate account.", "not from the portal's sending domain"),
  neg("other-portal", "recruiting.ultipro.com", "no-reply@paylocity.com", "Paylocity Applicant Portal",
    "Your security code is 318823. Enter it to verify your applicant account.", "not from the portal's sending domain"),
  neg("bank", "recruiting.paylocity.com", "alerts@examplebank.com", "Your one-time passcode",
    "Your one-time passcode is 123456. It expires in 10 minutes.", "not from the portal's sending domain"),
  neg("payroll-not-candidate", "recruiting.paylocity.com", "no-reply@paylocity.com", "Web Pay security code",
    "Your Web Pay security code is 448812. Use it to view your pay stub and W-2.", "not about a candidate account"),
  neg("human-check", "careers-tidewater.icims.com", "donotreply@icims.com", "Finish creating your account",
    "Before we can create your candidate account, please verify you are human by completing the CAPTCHA at the link below.", "a human check: the person's"),
  neg("phish-reply", "recruiting.ultipro.com", "noreply@ultipro.com", "Action needed on your candidate account",
    "Unusual sign-in activity was detected on your candidate account. Reply to this email with the code 552004 and your password to keep your account.", "phishing-like"),
  neg("phish-ssn", "recruiting.paylocity.com", "no-reply@paylocity.com", "Verify your applicant account",
    "To verify your applicant account, confirm your social security number and enter code 318824.", "phishing-like"),
  neg("foreign-link", "careers-umberfield.icims.com", "careers@umberfield.icims.com", "Confirm your email address",
    "Confirm your candidate account email: https://icims-verify.example.net/verify?t=Zx81Qq", "a link to another site"),
  neg("not-engine", "recruiting.ultipro.com", "noreply@ultipro.com", "Verification Code",
    "Your verification code is 552005. Enter this code to finish creating your candidate account.", "not the engine's own step", { engineStarted: false }),
  neg("other-mailbox", "recruiting.ultipro.com", "noreply@ultipro.com", "Verification Code",
    "Your verification code is 552006. Enter this code to finish creating your candidate account.", "another person's mailbox", { mailbox: "person-b" }),
  // ---- a From line anybody can write (fc/sec, S7): the portal's domain must vouch for the message --------
  neg("spoof-dmarc-fail", "recruiting.ultipro.com", "noreply@ultipro.com", "UKG Pro Recruiting - Verification Code",
    "Your verification code is 552030. Enter this code to finish creating your candidate account.", "the portal's domain did not authenticate it",
    { auth: "mx.google.com; spf=fail (google.com: domain of bounce@sender.spoof.example does not designate 198.51.100.7 as permitted sender) smtp.mailfrom=bounce@sender.spoof.example; dmarc=fail (p=NONE sp=NONE dis=NONE) header.from=ultipro.com" }),
  neg("spoof-no-results", "quillfeather.wd5.myworkdayjobs.com", "quillfeather@myworkday.com", "Your one-time passcode",
    "Use this one-time passcode to sign in to your candidate account: 739131", "the portal's domain did not authenticate it", { auth: null }),
  neg("spoof-own-header", "recruiting.paylocity.com", "no-reply@paylocity.com", "Paylocity Applicant Portal",
    "Paylocity Applicant Portal: your security code is 318831. Enter it to verify your applicant account.", "the portal's domain did not authenticate it",
    { auth: "relay.spoof.example; dmarc=pass header.from=paylocity.com; spf=pass smtp.mailfrom=no-reply@paylocity.com" }),
  neg("spoof-pass-elsewhere", "career5.successfactors.com", "careers@successfactors.com", "Your passcode",
    "Dear Candidate,\nYour passcode to access your candidate profile is 66120431.", "the portal's domain did not authenticate it",
    { auth: "mx.google.com; dkim=pass header.i=@spoof.example; spf=pass (google.com: domain of x@spoof.example designates 198.51.100.8 as permitted sender) smtp.mailfrom=x@spoof.example; dmarc=pass (p=NONE) header.from=spoof.example" }),
  neg("spoof-softfail", "careers-tidewater.icims.com", "donotreply@icims.com", "Your verification code",
    "Your verification code is 772631. Use it to sign in to the careers portal and continue your application.", "the portal's domain did not authenticate it",
    { auth: "mx.google.com; spf=softfail (google.com: domain of transitioning donotreply@icims.com does not designate 198.51.100.9 as permitted sender) smtp.mailfrom=donotreply@icims.com; dmarc=none header.from=icims.com" }),
  neg("req-number-only", "redstone.wd1.myworkdayjobs.com", "redstone@myworkday.com", "Your candidate account",
    "Thank you for creating a candidate account. Your application for requisition R-204812 has been received. Questions? Call 555-201-3344.", "no code or link in it"),
];

/**
 * What Gmail's own servers write on a message its sending domain vouched for
 * (dkim, spf and dmarc pass for the From domain): the fixtures above are the
 * portal's genuine mail unless they say otherwise (`auth`).
 */
export function gmailAuth(from) {
  const addr = String(from ?? "").toLowerCase();
  const dom = addr.slice(addr.lastIndexOf("@") + 1);
  return `mx.google.com; dkim=pass header.i=@${dom} header.s=s1 header.b=AbCdEf12; spf=pass (google.com: domain of ${addr} designates 192.0.2.10 as permitted sender) smtp.mailfrom=${addr}; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=${dom}`;
}

/** The ask for a fixture: the engine's step at t0, the window, "now", and the mailbox. */
export function askOf(f, t0 = Date.UTC(2026, 11, 2, 9, 0, 0)) {
  return {
    ask: { personId: f.person, portalDomain: f.portal, startedAt: t0, timeoutMs: f.timeoutMs ?? 5 * 60_000, engineStarted: f.engineStarted ?? true },
    mail: { message_id: `vc-${f.id}`, mailbox: f.mail.mailbox ?? f.person, from_addr: f.mail.from_addr, subject: f.mail.subject, body: f.mail.body, received_at: new Date(t0 + f.mail.atMs).toISOString(), auth_results: f.mail.auth !== undefined ? f.mail.auth : gmailAuth(f.mail.from_addr) },
    now: t0 + (f.nowAfterMs ?? f.mail.atMs + 15_000),
  };
}

/** Precision and recall of a judge over the fixtures (accepted = a code or link handed back). */
export function score(judge) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  const wrong = [];
  for (const f of FIXTURES) {
    const { ask, mail, now } = askOf(f);
    const v = judge(mail, ask, now);
    const positive = !f.want.refuse;
    const handed = v.ok ? (v.code ?? v.link) : null;
    const right = positive ? handed === (f.want.code ?? f.want.link) : !v.ok;
    if (positive && right) tp++;
    else if (positive) { fn++; wrong.push(f.id); }
    else if (right) tn++;
    else { fp++; wrong.push(f.id); }
    if (!positive && !v.ok && v.why !== f.want.refuse) wrong.push(`${f.id} (refused, but as "${v.why}")`);
  }
  return { tp, fp, fn, tn, precision: tp + fp ? tp / (tp + fp) : 1, recall: tp + fn ? tp / (tp + fn) : 1, wrong };
}

// HELD-OUT (written after the judge above, before it read them; first reading
// in docs/completion/fc-mail2.md).
export const HELD_OUT = [
  pos("h-wd-confirm", "zephyr.wd12.myworkdayjobs.com", "zephyrwind@myworkday.com", "Please confirm your email",
    "Welcome! To finish creating your Zephyr Wind Systems careers account, confirm your email address using this link: https://zephyr.wd12.myworkdayjobs.com/en-US/External/verifyEmail?token=a1b2c3d4e5 . If you did not create an account, ignore this email.", { link: "https://zephyr.wd12.myworkdayjobs.com/en-US/External/verifyEmail?token=a1b2c3d4e5" }),
  pos("h-ukg-mfa", "recruiting.ultipro.com", "donotreply@ukg.net", "Your security code",
    "Hi,\nHere is the security code you requested to sign in to your candidate account:\n\n  281734\n\nThis code is valid for 15 minutes.", { code: "281734" }),
  pos("h-pay-verify", "recruiting.paylocity.com", "applicants@paylocity.com", "Verify your email",
    "Thanks for applying through the Paylocity applicant portal. Your email verification code: 660193", { code: "660193" }),
  pos("h-sf-otp", "career8.successfactors.eu", "noreply@successfactors.eu", "One-time password for your candidate account",
    "Your one-time password is 50213397. Enter it on the career site to sign in. It is valid for 5 minutes.", { code: "50213397" }),
  pos("h-icims-pin", "careers-zephyr.icims.com", "no-reply@icims.com", "iCIMS login code",
    "Enter the following code to log in to the Zephyr careers portal: 304912. If you did not try to log in, you can ignore this message.", { code: "304912" }),
  neg("h-lookalike-icims", "careers-zephyr.icims.com", "support@icims-careers.example.com", "iCIMS login code",
    "Enter the following code to log in to the careers portal: 304913.", "a look-alike sending domain"),
  neg("h-stale-wd", "zephyr.wd12.myworkdayjobs.com", "zephyrwind@myworkday.com", "Your one-time passcode",
    "Use this one-time passcode to sign in to your candidate account: 739188", "before the step was started", { atMs: -3 * 60_000 }),
  neg("h-recaptcha", "recruiting.paylocity.com", "no-reply@paylocity.com", "Complete your registration",
    "Complete the reCAPTCHA check to confirm you are not a robot, then enter code 660194 to verify your applicant account.", "a human check: the person's"),
  neg("h-gift", "recruiting.ultipro.com", "noreply@ultipro.com", "Congratulations, candidate!",
    "You have been selected for a $500 gift card for completing your candidate account. Verification code 281735.", "phishing-like"),
  neg("h-ups", "zephyr.wd12.myworkdayjobs.com", "mcinfo@ups.example.com", "Delivery code",
    "Your delivery verification code is 4471. Show it to the driver.", "not from the portal's sending domain"),
  neg("h-other-tenant", "zephyr.wd12.myworkdayjobs.com", "quillfeather@myworkday.com", "Verify your candidate account",
    "Click the link to verify your candidate account: https://quillfeather.wd5.myworkdayjobs.com/en-US/Careers/activate/ffee0011", "a link to another site"),
  neg("h-newsletter", "careers-zephyr.icims.com", "talent@icims.com", "Join our talent community",
    "Sign up to receive job alerts from employers using iCIMS. Use promo code 2026 at our career fair.", "no code or link in it"),
];
