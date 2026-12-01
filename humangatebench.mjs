// Human checks against made-up pages (fc/cov; the owner's rule of 1 Dec):
// a posting is held for a human check only where a challenge is RENDERED and
// BLOCKING on its page. One page per false-positive pattern seen on record
// (a sign-in form, a password box, an emailed-code step, a "verify your
// email" page, a cookie banner, a check's script tag that never ran, a
// widget's box with nothing drawn in it, an invisible reCAPTCHA and its
// badge, a Turnstile widget that passed by itself, a challenge frame parked
// off-screen, the words alone) and one per genuine challenge (a reCAPTCHA
// checkbox, its picture challenge, an hCaptcha challenge, an unsolved
// Turnstile widget, a challenge on a sign-in page). Both judges are asked:
// humancheck.mjs blockingCaptcha (the stops before any press) and
// humangate.mjs challengeFrom(screenSnapshot). Nothing leaves the machine:
// every request is answered here.
//
//   node humangatebench.mjs        exits 1 on any page judged wrongly

import "./quiet.mjs";
import { chromium } from "playwright";
import { blockingCaptcha } from "./humancheck.mjs";
import { screenSnapshot, challengeFrom, authRoute } from "./humangate.mjs";

const RC = "https://www.google.com/recaptcha";
const page = (body) => `<!doctype html><html><head><title>Apply</title></head><body>${body}</body></html>`;
const SIGN_IN = `<form><h1>Sign in</h1><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label>
<button type="submit">Sign in</button><a href="#">Forgot your password?</a><a href="#">Create an account</a><button type="button">Continue with Google</button></form>`;

export const PAGES = [
  // Not a human check.
  { name: "an ordinary sign-in form (email, password, forgot password, create account, a Google button never pressed)", challenge: false, html: page(SIGN_IN), route: "person" },
  { name: "a password box alone", challenge: false, html: page(`<label>Choose a password <input type="password" name="pw"></label><button>Next</button>`) },
  { name: "an emailed-code step", challenge: false, html: page(`<h2>Enter the 6-digit code we sent to your email</h2><input name="code" autocomplete="one-time-code"><button>Verify</button>`), route: "code" },
  { name: "a 'verify your email' page", challenge: false, html: page(`<h1>Verify your email</h1><p>Check your inbox and click the link we sent to continue.</p><button>Resend</button>`) },
  { name: "a cookie banner", challenge: false, html: page(`<div id="c"><p>We use cookies and similar technologies.</p><button>Accept all</button><button>Manage preferences</button></div><form><input name="first_name"><button>Submit application</button></form>`) },
  { name: "a check's script tag that never ran", challenge: false, html: page(`<script src="${RC}/api.js?render=explicit" async></script><form><input name="first_name"><button>Submit</button></form>`) },
  { name: "a widget's box with nothing drawn in it (its script not run)", challenge: false, html: page(`<div class="g-recaptcha" data-sitekey="k" style="width:304px;height:78px;border:1px solid #ccc"></div><button>Submit</button>`) },
  { name: "an invisible reCAPTCHA and its badge", challenge: false, html: page(`<div class="g-recaptcha" data-sitekey="k" data-size="invisible"></div><div class="grecaptcha-badge" style="width:256px;height:60px;position:fixed;bottom:14px;right:0"><iframe title="reCAPTCHA" src="${RC}/api2/anchor?k=k&size=invisible" width="256" height="60"></iframe></div><button>Submit</button>`) },
  { name: "a Turnstile widget that passed by itself (its token held)", challenge: false, html: page(`<div class="cf-turnstile" style="width:300px;height:65px"><iframe src="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/turnstile/if/ov2/av0/rcv0/0/x" width="300" height="65"></iframe><input type="hidden" name="cf-turnstile-response" value="0.token"></div><button>Submit</button>`) },
  { name: "a challenge frame parked off-screen (drawn only when a check fires)", challenge: false, html: page(`<div style="position:absolute;top:-10000px"><iframe title="recaptcha challenge expires in two minutes" src="${RC}/api2/bframe?k=k" width="400" height="580"></iframe></div><button>Submit</button>`) },
  { name: "the words alone ('verify you are human') with nothing drawn", challenge: false, html: page(`<p>Please verify you are human before continuing.</p><button>Continue</button>`) },
  { name: "a guest route offered beside a sign-in", challenge: false, html: page(`${SIGN_IN}<button>Continue as guest</button>`), route: "guest" },
  // A human check.
  { name: "a reCAPTCHA checkbox drawn", challenge: true, html: page(`<div class="g-recaptcha" data-sitekey="k"><iframe title="reCAPTCHA" src="${RC}/api2/anchor?k=k&size=normal" width="304" height="78"></iframe><textarea name="g-recaptcha-response" style="display:none"></textarea></div><button>Submit</button>`) },
  { name: "a reCAPTCHA picture challenge shown", challenge: true, html: page(`<div style="position:absolute;top:40px"><iframe title="recaptcha challenge expires in two minutes" src="${RC}/api2/bframe?k=k" width="400" height="580"></iframe></div>`) },
  { name: "an hCaptcha challenge shown", challenge: true, html: page(`<div class="h-captcha"><iframe title="Main content of the hCaptcha challenge" src="https://newassets.hcaptcha.com/captcha/v1/x/static/hcaptcha.html#frame=challenge" width="400" height="600"></iframe></div>`) },
  { name: "an unsolved Turnstile widget", challenge: true, html: page(`<div class="cf-turnstile" style="width:300px;height:65px"><iframe src="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/turnstile/if/ov2/av0/rcv0/0/x" width="300" height="65"></iframe><input type="hidden" name="cf-turnstile-response" value=""></div><button>Submit</button>`) },
  { name: "a reCAPTCHA checkbox drawn on a sign-in page", challenge: true, html: page(`${SIGN_IN}<div class="g-recaptcha"><iframe title="reCAPTCHA" src="${RC}/api2/anchor?k=k&size=normal" width="304" height="78"></iframe></div>`), route: "person" },
];

const main = async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext();
  // Nothing leaves the machine: a frame's page is blank, a script empty.
  await ctx.route("**/*", (r) => r.fulfill({ status: 200, contentType: /\.js(\?|$)/.test(r.request().url()) ? "application/javascript" : "text/html", body: /\.js(\?|$)/.test(r.request().url()) ? "" : "<!doctype html><html><body style='margin:0'><div style='width:100%;height:100%'>&nbsp;</div></body></html>" }));
  let wrong = 0;
  const tally = { pages: 0, false_positive_patterns: 0, genuine: 0, held_wrongly: 0, missed: 0 };
  for (const p of PAGES) {
    const pg = await ctx.newPage();
    await pg.setContent(p.html, { waitUntil: "load" });
    await pg.waitForTimeout(150);
    const old = await blockingCaptcha(pg).catch((e) => `error ${e.message}`);
    const snap = await screenSnapshot(pg);
    const now = challengeFrom(snap);
    const route = p.route ? authRoute(snap, { createAccounts: false }).route : null;
    const bad = [];
    if (Boolean(old) !== p.challenge) bad.push(`humancheck.mjs said ${old ?? "none"}`);
    if (now.challenge !== p.challenge) bad.push(`humangate.mjs said ${now.challenge ? now.evidence : "none"}`);
    if (p.route && route !== p.route) bad.push(`route ${route}, expected ${p.route}`);
    tally.pages++;
    if (p.challenge) tally.genuine++; else tally.false_positive_patterns++;
    if (bad.length) {
      wrong++;
      if (p.challenge) tally.missed++; else tally.held_wrongly++;
    }
    console.log(`${bad.length ? "FAIL" : "PASS"}  ${p.challenge ? "a human check" : "not a human check"}: ${p.name}${bad.length ? ` — ${bad.join("; ")}` : now.challenge ? ` (${now.evidence})` : now.signals.length ? ` (seen, not held: ${now.signals.join(", ")})` : ""}`);
    await pg.close();
  }
  await browser.close();
  console.log(`human checks against made-up pages: ${JSON.stringify(tally)}`);
  console.log(wrong ? `humangatebench: ${wrong} of ${PAGES.length} judged wrongly.` : `humangatebench: all ${PAGES.length} judged as they should be.`);
  process.exit(wrong ? 1 : 0);
};

if (import.meta.url === `file://${process.argv[1]}`) await main();
