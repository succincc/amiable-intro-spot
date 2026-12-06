/**
 * The hand-off of a hiring system, judged per employer instead of per system.
 *
 * Why the systems are handed over today (apply.yml HOLD_SYSTEMS and
 * HANDOFF_SYSTEMS "ashby,bamboohr,jazzhr", the owner's setting; git
 * e0b5d294, 145259cb, 95aa3403, 30 Nov 2026):
 *   - Ashby: 8 presses of 8 answered by reCAPTCHA's picture challenge (apply
 *     runs 46344928532, 46350529657, 46424084263). Every Ashby form seen
 *     carried the same invisible reCAPTCHA (an anchor frame at
 *     size=invisible, a challenge frame loaded unseen, an answer field
 *     g-recaptcha-response-100000): whether the challenge comes is Google's
 *     decision at the press, from the visitor, and the page says nothing of
 *     it beforehand. A press that meets it is held as perhaps sent, never
 *     sent again.
 *   - BambooHR: 7 of 9 attempts "pressed submit; the portal answered with a
 *     captcha challenge", 0 sent (production record over 30 days).
 *   - JazzHR: 3 of 3 attempts stopped on a human check after the press, 0 sent.
 *
 * What this module adds (owner, 3 Dec: "apply where the employer's own form
 * presents no challenge, hand off only where it does"): an opt-in mode,
 * HANDOFF_MODE=employer, in which a system named in HANDOFF_SYSTEMS is not
 * handed over unopened as a whole. Each posting is opened and filled as any
 * other, and immediately before Submit the form is looked at:
 *   - no human-check marker of any kind on the page (no reCAPTCHA, hCaptcha,
 *     Turnstile or other challenge script, frame or answer field): pressed,
 *     under every existing guard (begin_submit, submitgate, send_hold, STOP,
 *     the cap);
 *   - any marker, visible or invisible: not pressed. Handed to the person,
 *     with the filled form's evidence, exactly as today's hand-off (nothing
 *     sent, nothing to be resent);
 *   - an employer where a check was ever met after a press, or whose form
 *     carried a marker before: its postings are handed over unopened.
 * Nothing here ever answers, hides, solves or waits out a check, changes
 * how the browser presents itself, or presses anything a check guards.
 *
 * HANDOFF_MODE unset (or "system"): exactly today's behaviour. The switch is
 * the owner's; this module never sets it.
 *
 * Pure, so it has its own checks (unit.mjs).
 */

/** The hand-off mode the run carries: "employer" only when said so exactly; anything else is today's "system". */
export function handoffMode(env = {}) {
  return String(env.HANDOFF_MODE ?? "").trim().toLowerCase() === "employer" ? "employer" : "system";
}

const VENDOR = /recaptcha|hcaptcha|turnstile|captcha-delivery|datadome|perimeterx|px-captcha|arkoselabs|funcaptcha|geetest|friendlycaptcha|mtcaptcha|captcha/i;

/**
 * What a form shows of human checks, from a plain snapshot of the page taken
 * at the Submit button (frames' addresses, scripts' sources, answer fields'
 * names, widgets drawn and whether they are seen). Pure.
 * @param snap { frames?: string[], scripts?: string[], fields?: string[], widgets?: { vendor?: string, visible?: boolean }[] }
 * @returns { vendors: string[], visible: boolean, invisible: boolean, none: boolean }
 */
export function formMarkers(snap = {}) {
  const vendors = new Set();
  let visible = false;
  let invisible = false;
  const name = (s) => {
    const m = String(s ?? "").toLowerCase().match(VENDOR);
    if (!m) return null;
    const v = m[0];
    return v === "captcha-delivery" ? "datadome" : v === "px-captcha" ? "perimeterx" : v === "funcaptcha" ? "arkoselabs" : v;
  };
  for (const u of snap.frames ?? []) {
    const v = name(u);
    if (!v) continue;
    vendors.add(v);
    // reCAPTCHA's anchor at size=invisible and its challenge frame loaded unseen: a check that decides at the press.
    if (/size=invisible|\/bframe/i.test(String(u))) invisible = true;
    else visible = true; // any other check frame (a checkbox at size=normal, a widget): taken as shown
  }
  for (const s of snap.scripts ?? []) { const v = name(s); if (v) { vendors.add(v); invisible = true; } }
  for (const f of snap.fields ?? []) { const v = name(f); if (v) { vendors.add(v); invisible = true; } }
  for (const w of snap.widgets ?? []) {
    const v = name(w?.vendor) ?? "an unnamed check";
    vendors.add(v);
    if (w?.visible) visible = true; else invisible = true;
  }
  return { vendors: [...vendors].sort(), visible, invisible, none: vendors.size === 0 };
}

/**
 * Whether the claim leaves a posting of a handed-over system unopened.
 * mode "system": every posting of a system named in HANDOFF_SYSTEMS or HOLD_SYSTEMS (today).
 * mode "employer": only an employer already known to put a check on its form or to have met one after a press.
 */
export function heldUnopened(row, { mode = "system", hold = [], handoff = [], walledEmployers = new Set() } = {}) {
  const sys = String(row?.ats ?? "").toLowerCase();
  const named = hold.includes(sys) || handoff.includes(sys);
  if (!named) return false;
  if (mode !== "employer" || !handoff.includes(sys)) return true;
  return walledEmployers.has(employerKeyOf(row));
}

/** A posting's employer, as the walled-employer set keys it: system and company, lower case, spaces folded. */
export function employerKeyOf(row) {
  return `${String(row?.ats ?? "").toLowerCase()}:${String(row?.company ?? "").toLowerCase().replace(/\s+/g, " ").trim()}`;
}

/**
 * At the Submit button, in "employer" mode, for a system named in HANDOFF_SYSTEMS: press or hand over.
 * @returns { press: boolean, why: string }
 */
export function atSubmit({ mode = "system", system = "", handoff = [], markers = null, walled = false } = {}) {
  const sys = String(system).toLowerCase();
  if (mode !== "employer" || !handoff.includes(sys)) return { press: true, why: "not a handed-over system in employer mode" };
  if (walled) return { press: false, why: "this employer's form carried a check before, or one was met after a press" };
  if (!markers) return { press: false, why: "the form could not be read for checks: not pressed" };
  if (markers.visible) return { press: false, why: `a check is shown on the form (${markers.vendors.join("/")})` };
  // The owner's rule (6 Dec 2026): "attempt to submit regardless ... unless it's an in-depth check where it actually
  // makes us do something, then it backs out." A check that shows nothing (an invisible reCAPTCHA, a script, an answer
  // field) decides at the press by itself: Submit is pressed under every guard, and a challenge shown after the press
  // is never answered, solved or waited out (the press is held and the posting handed over as before).
  if (markers.invisible || !markers.none) return { press: true, why: `the form carries a check that shows nothing (${markers.vendors.join("/")}): pressed, the owner's rule; a challenge shown after it is handed over` };
  return { press: true, why: "no check of any kind on this employer's form" };
}

const NAMES = { ashby: "Ashby", bamboohr: "BambooHR", jazzhr: "JazzHR" };

/** The note of a posting handed over at the Submit button because its own form carries a check (jobs.last_error). */
export function employerHandoffNote(system, markers) {
  const name = NAMES[String(system).toLowerCase()] ?? system;
  const what = markers?.visible ? "shows a human check" : "carries a human check that decides when Submit is pressed";
  return `${name}: handed to you at Submit. This employer's own form ${what} (${(markers?.vendors ?? []).join("/") || "unreadable"}), so Submit was not pressed and nothing was sent. Open the posting and apply by hand.`;
}

/**
 * Whether a note says the employer's form SHOWED a check (so its other postings go to the person unopened). A form that
 * only carried an invisible one is no longer a wall (the owner's rule of 6 Dec 2026: it is pressed).
 */
export function employerWalledNote(note) {
  return /^(Ashby|BambooHR|JazzHR): handed to you at Submit\. This employer's own form shows a human check/.test(String(note ?? ""));
}

/**
 * Employers known to wall: their handed-at-Submit notes, and any check met after a press (help_reason captcha with
 * submitted_at or a "pressed" note). Rows: { ats, company, last_error, help_reason, submitted_at }.
 */
export function walledEmployers(rows = []) {
  const out = new Set();
  for (const r of rows) {
    if (employerWalledNote(r?.last_error)) out.add(employerKeyOf(r));
    else if (r?.help_reason === "captcha" && (r?.submitted_at || /press(ed)? (of )?submit|after (the )?press|pressed submit/i.test(String(r?.last_error ?? "")))) out.add(employerKeyOf(r));
  }
  return out;
}

/**
 * A rehearsal's measurements, one per opened posting at the Submit button: { system, employer, markers }.
 * Shares by employer: "executable now" (no marker), "decides at the press" (invisible only), "shown" (visible).
 * Counts only; employers are tags.
 */
export function measureSummary(rows = []) {
  const per = new Map();
  for (const r of rows) {
    const k = `${String(r.system).toLowerCase()}:${r.employer}`;
    const m = r.markers ?? { none: false, visible: false, invisible: false };
    const prev = per.get(k);
    // The worst seen on any of an employer's forms decides for the employer.
    const rank = (x) => (x.visible ? 2 : x.invisible ? 1 : x.none ? 0 : 1);
    if (!prev || rank(m) > rank(prev)) per.set(k, m);
  }
  const by = {};
  for (const [k, m] of per) {
    const sys = k.split(":")[0];
    by[sys] ??= { employers: 0, none: 0, invisible: 0, visible: 0 };
    by[sys].employers++;
    if (m.visible) by[sys].visible++; else if (m.invisible || !m.none) by[sys].invisible++; else by[sys].none++;
  }
  return by;
}

/** A 95% Wilson interval for k of n, as whole percentages; "too few to tell" under 5. */
export function share(k, n) {
  if (!n || n < 5) return { k, n, pct: n ? Math.round((100 * k) / n) : null, ci: null, note: "too few to tell" };
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { k, n, pct: Math.round(100 * p), ci: [Math.max(0, Math.round(100 * (c - h))), Math.min(100, Math.round(100 * (c + h)))], note: "" };
}

/**
 * What a page carries of human checks, read at the Submit button: every frame's address, every script's source in
 * every frame, and the names of answer fields. Read only; nothing pressed, typed or waited for. Throws if the page is
 * gone (the caller takes that as unreadable: not pressed).
 */
export async function formSnapshot(page) {
  const frames = [];
  const scripts = [];
  const fields = [];
  for (const f of page.frames()) {
    frames.push(f.url());
    const got = await f.evaluate(() => ({
      s: Array.from(document.scripts).map((x) => x.src).filter(Boolean),
      f: Array.from(document.querySelectorAll("textarea, input")).map((e) => e.name || e.id || "").filter((n) => /captcha|turnstile/i.test(n)),
    })).catch(() => ({ s: [], f: [] }));
    scripts.push(...got.s);
    fields.push(...got.f);
  }
  return { frames, scripts, fields };
}

/**
 * The record's employers that wall, and the systems tripped back to the whole-system hand-off, read for the
 * systems handed over per employer. `db` is the engine's PostgREST reader. Read only.
 * Tripped: a check met after a press (help_reason captcha with submitted_at) on or after `since`: a form that showed
 * nothing before the press did not tell, so the system goes back to the whole-system hand-off until the owner looks.
 */
export async function loadEmpWall(db, { systems = [], since = "", submitColumn = false } = {}) {
  if (!systems.length) return { walled: new Set(), names: new Map(), tripped: new Set() };
  const list = systems.map(encodeURIComponent).join(",");
  const rows = await db(`jobs?ats=in.(${list})&help_reason=eq.captcha&select=ats,company,last_error,help_reason${submitColumn ? ",submitted_at" : ""}&limit=5000`);
  if (!Array.isArray(rows)) throw new Error("unreadable");
  const walled = walledEmployers(rows);
  const names = new Map();
  for (const r of rows) {
    if (!walled.has(employerKeyOf(r)) || !r.company) continue;
    const sys = String(r.ats).toLowerCase();
    if (!names.has(sys)) names.set(sys, new Set());
    names.get(sys).add(r.company);
  }
  const t = Date.parse(since);
  const tripped = new Set(rows.filter((r) => r.submitted_at && (Number.isFinite(t) ? Date.parse(r.submitted_at) >= t : Date.now() - Date.parse(r.submitted_at) <= 7 * 86_400_000)).map((r) => String(r.ats).toLowerCase()));
  return { walled, names, tripped };
}
