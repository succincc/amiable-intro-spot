// Human-check intelligence: what counts as a human-verification challenge,
// what is only ordinary sign-in or application machinery, and how a hold is
// kept honest (evidence on that posting), re-assessed when the engine's
// capability improves, and handed to the person with the least left to do.
//
// The owner's rule (1 Dec, Overdrive): a hold for a human check requires an
// observed, rendered, blocking challenge on THAT posting (a challenge frame or
// widget actually presented to a visitor, or a challenge response from the
// server), recorded as evidence. None of these is one:
//   an ordinary sign-in form, a password box, a create-account or forgot-password
//   link, an email-verification step or "verify your email" page, a box for an
//   emailed code, a cookie banner, an invisible or unfired check's script tag,
//   an invisible widget (data-size=invisible, the reCAPTCHA badge), a check's
//   answer field with nothing shown, the vendors' names in a page's own code.
// No platform-wide or employer-wide assumption from earlier failures: each
// posting is judged on what its own page showed (ruleheld.mjs made employer
// rules evidence-only; apply.mjs now treats the SmartRecruiters system rule the
// same way unless SYSTEM_WALLS=1).
//
// A genuine challenge is never solved, clicked, waited out or got round here.
//
// Pure except screenSnapshot(page), which only reads the page. unit.mjs tests it.

/** What a visitor's screen holds, read without touching anything (every frame). */
export async function screenSnapshot(page) {
  const snap = { frames: [], widgets: [], scripts: [], text: "", inputs: [], buttons: [], url: "" };
  try { snap.url = page.url(); } catch { /* closed */ }
  for (const f of page.frames?.() ?? []) {
    const one = await f
      .evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); let op = true; for (let p = e; p; p = p.parentElement) if (getComputedStyle(p).opacity === "0") { op = false; break; } return { w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none" && op && r.bottom + window.scrollY > 0 && r.right + window.scrollX > 0 }; };
        return {
          // A frame inside a widget whose own answer field holds its token is a check that passed (Turnstile often passes by itself).
          frames: Array.from(document.querySelectorAll("iframe")).map((e) => {
            const box = e.closest(".g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]");
            const tok = box?.querySelector("textarea[name='g-recaptcha-response'], textarea[name='h-captcha-response'], input[name='cf-turnstile-response']");
            return { src: e.getAttribute("src") || "", title: e.getAttribute("title") || "", solved: Boolean(tok && String(tok.value || "").trim()), ...vis(e) };
          }),
          widgets: Array.from(document.querySelectorAll(".g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey], .grecaptcha-badge, #px-captcha, [id*=captcha i], [class*=captcha i]")).map((e) => {
            const tok = e.querySelector("textarea[name='g-recaptcha-response'], textarea[name='h-captcha-response'], input[name='cf-turnstile-response']");
            return { cls: String(e.className || e.id || ""), size: e.getAttribute("data-size") || "", badge: Boolean(e.closest(".grecaptcha-badge")), solved: Boolean(tok && String(tok.value || "").trim()), inner: e.querySelectorAll("iframe").length, ...vis(e) };
          }),
          scripts: Array.from(document.scripts).map((s) => s.src).filter(Boolean),
          text: (document.body?.innerText ?? "").replace(/\s+/g, " ").slice(0, 4000),
          inputs: Array.from(document.querySelectorAll("input, textarea")).filter((i) => i.type !== "hidden" && vis(i).visible).map((i) => `${i.type || "text"}:${i.name || i.id || i.getAttribute("autocomplete") || ""}`),
          buttons: Array.from(document.querySelectorAll("button, a, input[type=submit], input[type=button]")).filter((b) => vis(b).visible).map((b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean).slice(0, 80),
        };
      })
      .catch(() => null);
    if (!one) continue;
    snap.frames.push(...one.frames.map((x) => ({ ...x, in: f.url() })));
    snap.frames.push({ src: f.url(), title: "", w: 0, h: 0, visible: false, self: true });
    snap.widgets.push(...one.widgets);
    snap.scripts.push(...one.scripts);
    snap.text += " " + one.text;
    snap.inputs.push(...one.inputs);
    snap.buttons.push(...one.buttons);
  }
  snap.text = snap.text.trim();
  return snap;
}

const VENDOR = /recaptcha|hcaptcha|turnstile|arkoselabs|funcaptcha|friendlycaptcha|datadome|captcha-delivery|perimeterx|px-captcha|geo\.captcha/i;
const vendorOf = (s) => {
  const t = String(s ?? "").toLowerCase().replace(/[-_]/g, "");
  return /recaptcha/.test(t) ? "recaptcha" : /hcaptcha/.test(t) ? "hcaptcha" : /turnstile|challenges\.cloudflare/.test(t) ? "turnstile" : /arkoselabs|funcaptcha/.test(t) ? "arkose" : /friendlycaptcha/.test(t) ? "friendlycaptcha" : /datadome|captchadelivery/.test(t) ? "datadome" : /perimeterx|pxcaptcha/.test(t) ? "perimeterx" : "an unnamed";
};
const big = (x) => x && x.visible && x.w > 40 && x.h > 40;

/**
 * Whether a snapshot shows a rendered, blocking challenge, and the evidence.
 * Returns { challenge, vendor, kind, evidence, signals } where signals lists
 * what was there and is NOT a challenge (for the record and the regression
 * fixtures): "check script loaded", "invisible check", "solved check",
 * "cookie banner", "sign-in form", "account creation", "password box",
 * "emailed code box", "verify your email", "guest apply".
 * Also takes { status, headers } for a server's own challenge response.
 */
export function challengeFrom(s = {}) {
  const signals = new Set();
  const text = String(s.text ?? "");
  // A server's challenge response: Cloudflare's managed challenge, DataDome's captcha redirect.
  const h = Object.fromEntries(Object.entries(s.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  if ((s.status === 403 || s.status === 503 || s.status === 429) && (h["cf-mitigated"] === "challenge" || /captcha-delivery|geo\.captcha-delivery/.test(h.location ?? "")))
    return { challenge: true, vendor: h["cf-mitigated"] ? "turnstile" : "datadome", kind: "challenge response", evidence: `HTTP ${s.status} ${h["cf-mitigated"] ? "cf-mitigated: challenge" : "captcha redirect"}`, signals: [] };
  for (const fr of s.frames ?? []) {
    if (fr.self) continue;
    const src = String(fr.src ?? "");
    const vendorish = VENDOR.test(src) || /challenge/i.test(fr.title ?? "");
    if (!vendorish) continue;
    // reCAPTCHA's own frames: "anchor" is the checkbox, "bframe" the picture challenge; anything else it loads is plumbing.
    if (/recaptcha/i.test(src) && !/anchor|bframe/i.test(src)) { signals.add("check script loaded"); continue; }
    if (/size=invisible/i.test(src)) { signals.add("invisible check"); continue; }
    if (!big(fr)) { signals.add("invisible check"); continue; }
    if (fr.solved && !/bframe/i.test(src)) { signals.add("solved check"); continue; }
    const vendor = vendorOf(src || fr.title);
    const kind = vendor === "recaptcha" ? (/bframe/i.test(src) ? "picture challenge" : "checkbox") : vendor === "an unnamed" ? "challenge frame" : "widget";
    return { challenge: true, vendor, kind, evidence: `${vendor} ${kind} frame ${fr.w}x${fr.h} shown`, signals: [...signals] };
  }
  for (const w of s.widgets ?? []) {
    if (w.badge || /badge/i.test(w.cls ?? "") || w.size === "invisible") { signals.add("invisible check"); continue; }
    if (w.solved) { signals.add("solved check"); continue; }
    // A widget's box that drew nothing (its script not run: no frame inside) is no challenge, however it is named.
    if (!big(w) || !(w.inner > 0)) { signals.add(w.visible ? "unrendered check box" : "invisible check"); continue; }
    const vendor = vendorOf(w.cls);
    return { challenge: true, vendor, kind: "widget", evidence: `${vendor} widget ${w.w}x${w.h} shown, unsolved`, signals: [...signals] };
  }
  if ((s.scripts ?? []).some((x) => VENDOR.test(x))) signals.add("check script loaded");
  // An interstitial that says so in its visible words AND draws a challenge is caught above; the words alone are recorded, not held.
  if (/\b(verify|confirm) (that )?you('| a)re (a )?human\b|are you a robot|i'?m not a robot|press (and|&) hold/i.test(text)) signals.add("human-check words without a rendered challenge");
  for (const sig of authSignals(s)) signals.add(sig);
  return { challenge: false, vendor: null, kind: null, evidence: null, signals: [...signals] };
}

const SSO = /\b(continue|sign (in|up)|log ?in|apply) with (google|linkedin|apple|microsoft|facebook|indeed|github|sso)\b|\b(google|linkedin|apple|microsoft|facebook|indeed) (sign[- ]?in|login)\b|single sign[- ]?on|\bsso\b/i;

/** Ordinary authentication and application controls on a screen (none of them a human check). */
export function authSignals(s = {}) {
  const t = String(s.text ?? "").toLowerCase();
  const inputs = (s.inputs ?? []).map((x) => String(x).toLowerCase());
  const buttons = (s.buttons ?? []).map((x) => String(x).toLowerCase());
  const any = (re) => re.test(t) || buttons.some((b) => re.test(b));
  const out = [];
  if (/cookie|consent/.test(t) && any(/\b(accept( all)?|agree|allow( all)? cookies|reject( all)?|manage (cookies|preferences)|got it)\b/)) out.push("cookie banner");
  if (inputs.some((i) => i.startsWith("password:"))) out.push("password box");
  if (any(/\b(sign in|log ?in)\b/) && inputs.some((i) => /^(email|text):.*(email|user|login)/.test(i) || i.startsWith("email:"))) out.push("sign-in form");
  if (any(/\b(create (an |your )?account|sign up|register|new user)\b/)) out.push("account creation");
  if (any(/\b(forgot|reset) (your )?password\b|create or reset your password/)) out.push("password reset link");
  if (/\b(enter|type) the (\d+[- ]digit )?(verification |security |one[- ]time )?code\b|we('ve| have) sent (an email with )?(you )?(a |your )?code/.test(t) || inputs.some((i) => /one-time-code|:code|otp|verification/.test(i))) out.push("emailed code box");
  if (/\bverify (your )?email\b|confirm your email|check your (email|inbox)/.test(t)) out.push("verify your email");
  if (any(/\b(continue|apply) as (a )?guest\b|apply without (an )?account|no account needed|quick apply\b/)) out.push("guest apply");
  if (buttons.some((b) => SSO.test(b))) out.push("third-party sign-in offered (never pressed)");
  return out;
}

/**
 * The authorised route a screen offers, in the owner's order: apply as a guest
 * (no account) > the platform's own account creation with the candidate's own
 * email (only where the person allows accounts) > sign in with the account the
 * engine holds for that board > the person's. Never a third party's sign-in.
 *   s: a snapshot; ctx: { createAccounts, haveAccount }
 */
export function authRoute(s = {}, { createAccounts = false, haveAccount = false } = {}) {
  const sig = new Set(authSignals(s));
  if (challengeFrom(s).challenge) return { route: "person", why: "a challenge is shown on this screen" };
  if (sig.has("guest apply")) return { route: "guest", why: "the page offers an application without an account" };
  if (haveAccount && sig.has("sign-in form")) return { route: "sign_in", why: "the engine holds an account for this board" };
  if (sig.has("account creation") && createAccounts) return { route: "create_account", why: "the platform's own account creation, with the candidate's own email" };
  if (sig.has("emailed code box")) return { route: "code", why: "an emailed code for a step the engine started (mail interface)" };
  if (sig.has("sign-in form") || sig.has("account creation")) return { route: "person", why: createAccounts ? "only a sign-in is offered and no account is held" : "the person has not allowed accounts to be made for them" };
  return { route: "form", why: "no authentication step on this screen" };
}

/** A press the engine may never make: a third party's or single-sign-on button. */
export const neverPress = (label) => SSO.test(String(label ?? ""));

// ---------------------------------------------------------------------------
// Holds on record: the audit classes, and re-assessment when capability changes.
// ---------------------------------------------------------------------------

/**
 * What a help_reason=captcha row is, from its note (the words this program
 * writes): { cls, why } with cls
 *   "rendered"   a challenge shown on this opened posting (the note names a vendor and kind, or a challenge response)
 *   "false"      no challenge was rendered: an invisible check's field or script, a refusal with nothing shown, words only
 *   "rule"       set out unopened by an employer-wide or system-wide rule (no evidence of its own)
 *   "setting"    handed over unopened by the owner's HANDOFF_SYSTEMS setting (owner decision, kept)
 *   "not a check" the portal's "try again later" / too many requests (a rate limit, not a challenge)
 *   "unknown"    a note this program does not recognise (kept; counted)
 */
export function holdClass(job) {
  if (String(job?.help_reason ?? "") !== "captcha") return null;
  const n = String(job?.last_error ?? "");
  if (/handed to you unopened\./.test(n)) return { cls: "setting", why: "HANDOFF_SYSTEMS (owner's setting)" };
  // A check met after Submit was pressed: whether it went is not known; never re-offered from here (submitgate.mjs guards it too).
  if (/pressed (the )?submit|after the press|after submit was pressed/i.test(n)) return { cls: "pressed", why: "met after the press: possibly sent" };
  if (/asked for a human check on \d+ applications|^SmartRecruiters(?: asks an automated visitor|: held while one posting)/i.test(n)) return { cls: "rule", why: "set out unopened by a rule" };
  if (/try again later|too many (requests|attempts)/i.test(n)) return { cls: "not a check", why: "a rate limit or the portal's own refusal" };
  if (/invisible human check|ran its own human check on the visit|human checks? loaded|its answer field present/i.test(n)) return { cls: "false", why: "an invisible check's field or script; nothing rendered" };
  if (/human check: (recaptcha|hcaptcha|turnstile|arkose|friendlycaptcha|datadome|perimeterx|an unnamed) (checkbox|picture challenge|widget|challenge frame)|frame [0-9]+x[0-9]+ shown|challenge response|answered with a captcha challenge \((recaptcha|hcaptcha|turnstile|an unnamed)|asked for a human check \((recaptcha|hcaptcha|turnstile|an unnamed) [a-z ]+, seen\)/i.test(n)) return { cls: "rendered", why: "a challenge shown on this posting" };
  if (/frame on an otherwise empty page|prove it is a person before it shows the application/i.test(n)) return { cls: "rendered", why: "a challenge frame shown on this posting" };
  if (/human check|captcha/i.test(n)) return { cls: "false", why: "called a human check without a rendered challenge named" };
  return { cls: "unknown", why: "note not recognised" };
}

/** Counts of holdClass over rows (a benchmark): { rendered, false, rule, setting, "not a check", unknown, by_system }. */
export function holdAudit(rows = []) {
  const out = { rows: 0, rendered: 0, false: 0, rule: 0, setting: 0, "not a check": 0, pressed: 0, unknown: 0, by_system: {} };
  for (const r of rows) {
    const c = holdClass(r);
    if (!c) continue;
    out.rows++;
    out[c.cls]++;
    const sys = String(r.ats ?? "none").toLowerCase();
    (out.by_system[sys] ??= {})[c.cls] = (out.by_system[sys][c.cls] ?? 0) + 1;
  }
  return out;
}

/**
 * Capability versions: when the reader/adapter or the human-check judgement
 * that caused a hold changes, the postings it held are offered once more
 * (never one sent, pressed, or uncertain). `at` is when the capability
 * changed; a hold written before it is re-assessed once, keyed so it is
 * never offered twice for the same version.
 */
export const CAP_MARK = "[hc2]";
export const CAPABILITIES = [
  { key: "hc2", why: "human checks counted only when rendered on the posting (humangate.mjs)", reasons: ["captcha"], classes: ["false", "unknown"], ats: /.*/, mark: CAP_MARK },
  // hc2-rules: a rule's set-out written before the release window closes (main still writes them until this ships);
  // after it, rule set-outs exist only where SYSTEM_WALLS=1 was chosen and stay as that choice made them.
  { key: "hc2-rules", why: "system-wide rules evidence-only; postings set out unopened by a rule before it", reasons: ["captcha"], classes: ["rule"], ats: /.*/, at: "2026-12-02T12:00:00Z" },
  { key: "ukg-rendered", why: "UKG's sign-in no longer stopped by a check's script loaded and not shown", reasons: ["captcha", "login"], note: /human check|human_check|captcha/i, ats: /^ukg$/i, mark: CAP_MARK },
];

/** A human-check stop written by this code carries the capability mark, so it is never re-assessed for the change it already has. */
export function capMarked(note, outcome = {}) {
  const n = String(note ?? "");
  const hc = outcome.help_reason === "captcha" || (outcome.help_reason === "login" && /human check/i.test(n));
  return hc && !n.includes(CAP_MARK) ? `${n} ${CAP_MARK}` : n;
}

/**
 * The capability a held posting is to be offered once more for, or null.
 * guards: { sentPerhaps, mayOfferAgain } from submitgate.mjs (handed in).
 */
export function capabilityOffer(row, caps = CAPABILITIES, { sentPerhaps = () => false, mayOfferAgain = () => true } = {}) {
  if (!row || row.status !== "needs_help") return null;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at || row.send_hold) return null;
  if (["unconfirmed", "interrupted", "submitting"].includes(String(row.help_reason ?? ""))) return null;
  if (sentPerhaps(row) || !mayOfferAgain(row)) return null;
  if (holdClass(row)?.cls === "pressed") return null;
  const note = String(row.last_error ?? "");
  const at = Date.parse(row.updated_at ?? "");
  const ats = String(row.ats ?? "none");
  const cls = holdClass(row)?.cls ?? null;
  return caps.find((c) => c.reasons.includes(String(row.help_reason ?? "")) && c.ats.test(ats) && row.reoffered_for !== c.key
    && (!c.mark || !note.includes(c.mark)) && (!c.at || (Number.isFinite(at) && at < Date.parse(c.at)))
    && (!c.classes || c.classes.includes(cls)) && (!c.note || c.note.test(note))) ?? null;
}

// ---------------------------------------------------------------------------
// A genuine challenge: the smallest hand-off, and noticing when it is done.
// ---------------------------------------------------------------------------

/**
 * The note for a genuine challenge met after the form was filled: a direct
 * link and "everything else is filled". What was filled stays in the job's
 * own record (answers saved, the tailored resume version) for the resume.
 */
export function handoffNote({ evidence, where, filled = 0, resumeVersion = null, url = "" } = {}) {
  const ready = filled > 0 ? ` Everything else is filled (${filled} field(s)${resumeVersion ? `, resume ${resumeVersion}` : ""}): complete the check and press Continue.` : " Open the posting to finish it.";
  return `human check: ${evidence ?? "a challenge"}, ${where ?? "on the page"}.${ready}${url ? ` Link: ${url}` : ""}`;
}

/**
 * Whether the person has completed a challenge, judged by the next page
 * state, never by guessing: the challenge is gone AND the page moved on (a
 * new address, a new step's inputs, or a confirmation's words).
 */
export function checkCleared(before = {}, after = {}) {
  if (challengeFrom(after).challenge) return false;
  const moved = (after.url && before.url && after.url !== before.url)
    || (after.inputs ?? []).join("|") !== (before.inputs ?? []).join("|")
    || /thank you for (applying|your application)|application (has been )?(submitted|received)/i.test(String(after.text ?? ""));
  return Boolean(moved);
}

// ---------------------------------------------------------------------------
// Emailed codes (agent MAIL owns recognising the message): the engine asks for
// one only for an account step it started itself, for that board's host, and
// only after it asked; the code comes through the existing authorised mailbox
// path (apply.mjs waitForVerificationCode -> /api/public/email/verify-code).
// ---------------------------------------------------------------------------

/** Whether the engine may fetch an emailed code: { ok, why }. step: { startedByEngine, host, since, kind } */
export function codeAllowed(step = {}) {
  if (!step.startedByEngine) return { ok: false, why: "an account step the engine did not start: the code is the person's" };
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(step.host ?? ""))) return { ok: false, why: "no board host to match the message against" };
  if (!Number.isFinite(Number(step.since))) return { ok: false, why: "no time the step was started (an older code is never taken)" };
  if (!["sign_up", "sign_in", "verify_email", "apply"].includes(String(step.kind ?? ""))) return { ok: false, why: "not an account or application step" };
  return { ok: true, why: "an account step the engine started on this board" };
}

/**
 * The emailed code for an account step the engine started, through agent
 * MAIL's vcode.mjs awaitCode when this build carries it (feature-detected:
 * a build without it gives { ok: false } and the step goes to the person,
 * never to a looser lookup). The code is returned to the caller only, never
 * printed. load: injected for tests.
 */
export async function awaitEmailedCode(step = {}, { load = () => import("./vcode.mjs"), timeoutMs = 120_000 } = {}) {
  const allowed = codeAllowed(step);
  if (!allowed.ok) return { ok: false, why: allowed.why };
  const mod = await Promise.resolve().then(load).catch(() => null);
  if (!mod || typeof mod.awaitCode !== "function") return { ok: false, why: "the mail interface (vcode.mjs awaitCode) is not in this build" };
  const personId = String(step.personId ?? "");
  if (!personId) return { ok: false, why: "no person to read the mailbox of" };
  if (typeof mod.noteAccountStep === "function") mod.noteAccountStep({ personId, portalDomain: step.host, at: Number(step.since) });
  const got = await mod.awaitCode({ personId, portalDomain: step.host, startedAt: Number(step.since), timeoutMs: Math.min(Number(timeoutMs) || 120_000, 20 * 60_000) }).catch(() => null);
  if (!got?.ok || !got.code) return { ok: false, why: got?.why ?? "no code from the portal's own mail" };
  return { ok: true, code: String(got.code) };
}
