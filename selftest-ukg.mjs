// A UKG Pro Recruiting board and its candidate account flow, as a visitor
// meets it, for selftest.mjs (owner decision 5: certified synthetically
// before UKG_ACCOUNTS is ever turned on). Made-up employer and person;
// nothing leaves the machine.
//
// The shape modelled: a posting that shows "Sign In" and nothing to apply
// with; a sign-in on the identity service's universal-login paths
// (/u/login, /u/signup, /u/reset), with "Continue with Google" beside it
// (never pressed); a sign-up of an email and a password; a code emailed to
// the person and typed on /u/email-verification; the board's own
// registration (/AuthCode/Register: first name, last name, terms); then the
// posting offers its application. The board's real pages are to be confirmed
// by ukgprobe.mjs; nothing here is copied from a real employer.
//
// Each mode is its own tenant, /<MODE>/JobBoard/7c7c/OpportunityDetail:
//   UKGSIGNUP  — no account: sign-up, the emailed code, registration, applied once.
//   UKGSIGNIN  — an account on file (site_accounts): signed in with it, applied once.
//   UKGWRONG   — the board refuses the emailed code: stops, typed once, nothing sent.
//   UKGLOCKED  — the account on file is locked: stops, nothing reset or made, nothing sent.
//   UKGCAPTCHA — a human check on the sign-in, rendered (the checkbox's frame shown): stops before anything is typed.
//   UKGSCRIPT  — the sign-up of UKGSIGNUP with what is NOT a human check on its screens: a check's script tag that
//                never draws anything, an invisible widget, a cookie banner, the emailed-code step (humangate.mjs).

export const UKG_MODES = ["UKGSIGNUP", "UKGSIGNIN", "UKGWRONG", "UKGLOCKED", "UKGCAPTCHA", "UKGSCRIPT"];
const NOT_A_CHECK = (mode) => (mode === "UKGSCRIPT" ? `<div id="cookies"><p>We use cookies to run this site.</p><button type="button" onclick="this.parentElement.remove()">Accept all</button></div>
<div class="g-recaptcha" data-sitekey="fixture" data-size="invisible"></div><script src="/${mode}/recaptcha/api.js" async></script>` : "");
export const UKG_SAVED_PASSWORD = "Fixture-Board-Pass-7731!";
const FRESH = () => ({ logins: 0, loginOk: 0, signups: 0, signupPassword: null, codes: [], registered: 0, registeredName: null, resets: 0, thirdParty: 0, typed: 0, submits: 0, got: null });
export const SEEN = FRESH();
export function resetSeen() { Object.assign(SEEN, FRESH()); }

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}
<script>for (const i of document.querySelectorAll("input:not([type=hidden])")) i.addEventListener("input", () => fetch("/ukgx-typed", { method: "POST" }));</script>
</body></html>`;

const posting = (mode, signedIn) => page("Posting Details", signedIn
  ? `<p><a href="/${mode}/JobBoard/7c7c/">Find Opportunities</a> <a href="/${mode}/signout">Sign Out</a></p>
<h2>Posting Details</h2><p>Count and receive deliveries at the dock.</p>
<form id="apply" method="post" action="/${mode}/JobBoard/7c7c/submit">
  <p><label for="fn">First Name</label><input id="fn" name="first" required></p>
  <p><label for="ln">Last Name</label><input id="ln" name="last" required></p>
  <p><label for="em">Email</label><input id="em" name="email" type="email" required></p>
  <p><label for="ph">Phone</label><input id="ph" name="phone" type="tel" required></p>
  <p><button type="submit">Submit Application</button></p>
</form>`
  : `<p><a href="/${mode}/JobBoard/7c7c/">Find Opportunities</a> <a href="/${mode}/u/login">Sign In</a></p>
<h2>Posting Details</h2><h3>Description</h3><p>Count and receive deliveries at the dock.</p>
<p><a href="/${mode}/thirdparty">Apply With LinkedIn</a></p>
<form id="token"><input type="hidden" name="__RequestVerificationToken" value="t"></form>`);

const login = (mode, said = "") => page("Log in", `
${mode === "UKGCAPTCHA" ? `<div class="g-recaptcha" data-sitekey="fixture" style="width:304px;height:78px"><iframe title="reCAPTCHA" src="/${mode}/recaptcha/api2/anchor?k=fixture&size=normal" width="304" height="78" frameborder="0"></iframe></div>` : ""}${NOT_A_CHECK(mode)}
<form method="post" action="/${mode}/u/login">
  <p><label for="username">Email address</label><input id="username" name="username" type="text" required></p>
  <p><label for="password">Password</label><input id="password" name="password" type="password"></p>
  <p><button type="submit">Sign in</button></p><p role="alert">${said}</p>
</form>
<p><button type="button" onclick="location.href='/${mode}/thirdparty'">Continue with Google</button></p>
<p><a href="/${mode}/u/reset">Create or reset your password</a></p>
<p><a href="/${mode}/u/signup">Sign up</a></p>`);

const signup = (mode) => page("Sign up", `${NOT_A_CHECK(mode)}
<form method="post" action="/${mode}/u/signup">
  <p><label for="email">Email address</label><input id="email" name="email" type="text" required></p>
  <p><label for="password">Password</label><input id="password" name="password" type="password"></p>
  <p><button type="submit">Continue</button></p>
</form>
<p><button type="button" onclick="location.href='/${mode}/thirdparty'">Continue with Google</button></p>`);

const codePage = (mode, said = "") => page("Verify your email", `
<h1>Verify Your Email</h1><p>We've sent an email with your code to your inbox. Enter the code to continue.</p>
<form method="post" action="/${mode}/u/email-verification">
  <p><label for="code">Enter the code</label><input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required></p>
  <p><button type="submit">Continue</button></p><p role="alert">${said}</p>
</form>`);

const register = (mode) => page("Register", `
<form method="post" action="/${mode}/AuthCode/Register">
  <p><label for="FirstName">First Name</label><input id="FirstName" name="FirstName" required></p>
  <p><label for="LastName">Last Name</label><input id="LastName" name="LastName" required></p>
  <p><label><input type="checkbox" name="Agree" value="1" required> I agree to the terms of use</label></p>
  <p><button type="submit">Register</button></p>
</form>`);

const form = (body) => Object.fromEntries(new URLSearchParams(body));
const signedIn = (req, mode) => new RegExp(`(^|; )ukgx_${mode}=1`).test(String(req.headers.cookie ?? ""));

/**
 * The fixture's own server: true where it answered. `code()` is the code the
 * test's mailbox last handed out (the verify-code path): the one this board
 * "emailed".
 */
export function serveUkg(req, res, url, { code = () => null } = {}) {
  if (url.pathname === "/ukgx-typed") { SEEN.typed++; res.writeHead(200); res.end("{}"); return true; }
  const m = url.pathname.match(/^\/(UKG[A-Z]+)(\/.*)$/);
  if (!m || !UKG_MODES.includes(m[1])) return false;
  const [, mode, rest] = m;
  const html = (body, status = 200, headers = {}) => { res.writeHead(status, { "Content-Type": "text/html", ...headers }); res.end(body); };
  const go = (to, headers = {}) => { res.writeHead(302, { Location: to, ...headers }); res.end(); };
  const back = `/${mode}/JobBoard/7c7c/OpportunityDetail?opportunityId=2`;
  const cookie = { "Set-Cookie": `ukgx_${mode}=1; Path=/${mode}` };
  const body = (then) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => then(form(b))); };
  if (rest === "/thirdparty") { SEEN.thirdParty++; html("<p>third party</p>"); return true; }
  if (rest.startsWith("/u/reset")) { SEEN.resets++; html(page("Reset", '<form><p><label for="e">Email address</label><input id="e" type="email"></p><p><button type="button">Continue</button></p></form>')); return true; }
  if (rest === "/JobBoard/7c7c/OpportunityDetail") { html(posting(mode, signedIn(req, mode))); return true; }
  if (rest === "/JobBoard/7c7c/submit" && req.method === "POST") {
    body((f) => { SEEN.submits++; SEEN.got = f; html(page("Thank you", "<h2>Thank you for applying!</h2><p>Your application has been submitted.</p>")); });
    return true;
  }
  if (rest === "/u/login") {
    if (req.method !== "POST") { html(login(mode)); return true; }
    body((f) => {
      SEEN.logins++;
      if (mode === "UKGLOCKED") return html(login(mode, "Your account has been blocked after multiple consecutive login attempts. We've sent you an email with instructions on how to unblock it."));
      if ((f.password === UKG_SAVED_PASSWORD && mode === "UKGSIGNIN") || (SEEN.registered && SEEN.signupPassword && f.password === SEEN.signupPassword)) { SEEN.loginOk++; return go(back, cookie); }
      return html(login(mode, "Wrong email or password"));
    });
    return true;
  }
  if (rest === "/u/signup") {
    if (req.method !== "POST") { html(signup(mode)); return true; }
    body((f) => { SEEN.signups++; SEEN.signupPassword = f.password ?? ""; go(`/${mode}/u/email-verification`); });
    return true;
  }
  if (rest === "/u/email-verification") {
    if (req.method !== "POST") { html(codePage(mode)); return true; }
    body((f) => {
      SEEN.codes.push(String(f.code ?? ""));
      const want = mode === "UKGWRONG" ? "never-this-code" : String(code() ?? "");
      if (want && f.code === want) return go(`/${mode}/AuthCode/Register`);
      return html(codePage(mode, "The code you entered is invalid"));
    });
    return true;
  }
  if (rest === "/AuthCode/Register") {
    if (req.method !== "POST") { html(register(mode)); return true; }
    body((f) => { SEEN.registered++; SEEN.registeredName = `${f.FirstName ?? ""} ${f.LastName ?? ""}`.trim(); go(back, cookie); });
    return true;
  }
  if (rest === "/signout") { go(back, { "Set-Cookie": `ukgx_${mode}=; Path=/${mode}; Max-Age=0` }); return true; }
  return false;
}
