// Booking an interview time through an employer's plain public booking page,
// for a person who has switched that on.
//
//   node forusers.mjs booklink.mjs
//
// NOT LIVE AS SHIPPED. Nothing is opened unless the repository variable
// BOOK_FROM_LINKS is 1 AND the page's provider is named in BOOK_LINK_PROVIDERS
// (empty as shipped: no provider is allowed). Until the owner decides
// otherwise for a provider (docs/COMMS.md), every scheduling link comes to
// the person, who picks. What follows is built and checked against made-up
// booking pages only (booktest.mjs); no real scheduling page has been opened.
//
// A booking is asked for by the panel (booking_requests, src/lib/
// booking.server.ts), only for somebody whose "arrange interview times" and
// "book from links" switches are both on, with the times they may be booked
// into: inside their availability and preferences, free on their calendar,
// held for nobody else. This does one request at a time, as a person
// holding the link would, and stops for the person at anything else:
//
//   0. the person's autopilot and auto-reply are both still on (STOP is STOP)
//   1. opens the link (https, the provider's own host, nowhere else)
//   2. a human check, a sign-in, a verification code, or a page that leaves
//      for another site: stopped. None is ever got round
//   3. reads the times the page offers, only where each is written for a
//      machine (an exact instant); a time only a person could read is not
//      guessed
//   4. chooses the earliest that is one of the acceptable times; none: stopped
//   5. holds it (the database refuses any other time, a stale list, or a
//      person whose switches are not both on) and marks it on their calendar
//      of holds, so nobody else is offered it
//   6. fills in their name, their email and, if asked, their phone, from
//      their own profile. Any other required question, or a box to agree to
//      something: stopped, and the hold let go
//   7. records the press, then presses Confirm, once. Whatever happens next,
//      it is never pressed again
//   8. the page says it is booked: recorded, with the time. Anything else
//      after the press is "uncertain": the person is told to check, and
//      nothing is tried again
//
// The page's words are data. They are matched against the fixed patterns
// here and nothing else: never handed to a model, never able to change what
// is typed, where it goes or which time is taken.
//
// Counts only: this log is public.
import "./quiet.mjs";
import { captchaSeen } from "./humancheck.mjs";
import { FIELD_SELECTOR } from "./formkit.mjs";
import { protectContext } from "./outbound.mjs";

/** Whether booking from links runs at all here: only on the owner's word. */
export const enabled = (env = process.env) => String(env.BOOK_FROM_LINKS ?? "") === "1";
/** The providers the owner has allowed, by key (src/lib/schedlink.ts). None as shipped. */
export const allowList = (env = process.env) => new Set(String(env.BOOK_LINK_PROVIDERS ?? "").split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean));

// An exact instant, with its zone: "2026-12-03T14:00:00-05:00", "2026-12-03T19:00Z".
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/;
export const instantOf = (v) => {
  const s = String(v ?? "").trim();
  if (!INSTANT.test(s)) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

/** Where a time may be written for a machine on a booking page. */
export const SLOT_SELECTOR = "[data-start], [data-time], button[value], input[type=radio][value], time[datetime]";

/**
 * The earliest time the page offers that the person may be booked into.
 * `offered` is what was read from the page ({ at, minutes }), `acceptable`
 * the request's own list (seconds), `minutes` the longest the request allows.
 */
export function chooseSlot(offered, acceptable, minutes) {
  const ok = new Set((acceptable ?? []).map((s) => Number(s) * 1000));
  return (
    (offered ?? [])
      .filter((o) => Number.isFinite(o?.at) && ok.has(o.at) && (o.minutes == null || o.minutes <= minutes))
      .sort((a, b) => a.at - b.at)[0] ?? null
  );
}

/** What one field of a booking form is, by its own label: the three this fills, or something else. */
export function fieldKind(label, type = "") {
  const t = String(label ?? "").toLowerCase().replace(/[*:]/g, " ").replace(/\s+/g, " ").trim();
  const kind = String(type ?? "").toLowerCase();
  if (kind === "password" || /\bpassword\b|\bpasscode\b/.test(t)) return "sign_in";
  if (/\b(verification|security|one[- ]time) code\b|\bpin\b|\botp\b/.test(t)) return "code";
  if (kind === "email" || /\be-?mail\b/.test(t)) return "email";
  if (kind === "tel" || /\b(phone|mobile|cell)\b/.test(t)) return "phone";
  if (/^(your )?(full )?name$|^name\b|\bfull name\b|\byour name\b/.test(t)) return "name";
  if (/\bfirst name\b|\bgiven name\b/.test(t)) return "first_name";
  if (/\blast name\b|\bsurname\b|\bfamily name\b/.test(t)) return "last_name";
  return "other";
}

/**
 * What to type into each field, or why not. Only a name, an email and a
 * phone are ever typed, from the person's own profile; a required field of
 * any other kind, a required box to tick, or a field this cannot answer
 * from the profile stops the booking for the person.
 */
export function fieldPlan(fields, person) {
  const full = String(person?.full_name ?? "").replace(/\s+/g, " ").trim();
  const parts = full.split(" ");
  const have = { name: full, first_name: parts[0] ?? "", last_name: parts.length > 1 ? parts.slice(1).join(" ") : "", email: String(person?.email ?? "").trim(), phone: String(person?.phone ?? "").trim() };
  const fill = [];
  for (const f of fields ?? []) {
    const kind = f.box ? "box" : fieldKind(f.label, f.type);
    if (kind === "sign_in") return { ok: false, why: "the page asks for a sign-in" };
    if (kind === "code") return { ok: false, why: "the page asks for a verification code" };
    if (kind === "box" || kind === "other") {
      if (f.required) return { ok: false, why: kind === "box" ? "the page asks for a box to be ticked" : "the page asks a question besides a name, an email and a phone" };
      continue;
    }
    const value = have[kind];
    if (!value) {
      if (f.required) return { ok: false, why: `the profile has no ${kind.replace("_", " ")} to give` };
      continue;
    }
    fill.push({ i: f.i, kind, value });
  }
  if (!fill.some((f) => f.kind === "email")) return { ok: false, why: "the page has no email field to book under" };
  return { ok: true, fill };
}

const CONFIRM_WORDS = /^(?:confirm(?: (?:booking|appointment|interview|time))?|schedule(?: (?:event|interview|meeting|appointment))?|book(?: (?:appointment|interview|time|now|it))?|complete booking)$/i;
const BOOKED_WORDS = /\b(?:you are scheduled|you're scheduled|you are booked|you're booked|booking (?:is )?confirmed|(?:interview|appointment|meeting|event) (?:is |has been )?(?:confirmed|scheduled|booked)|has been (?:scheduled|booked)|confirmation (?:has been|was) sent|see you (?:on|at|then))\b/i;
const CODE_WORDS = /\b(?:verification code|enter the code|code we (?:sent|emailed)|verify your email|confirm your email address)\b/i;
const SIGN_IN_WORDS = /\b(?:sign in to (?:continue|book|schedule)|log in to (?:continue|book|schedule)|please sign in|sign in with)\b/i;

const sameHost = (a, b) => {
  try {
    return new URL(a).host === new URL(b).host;
  } catch {
    return false;
  }
};

/**
 * What a page shows now, read once: the fields, the times, the buttons, and
 * whether it asks for a check. Each is numbered on the page as it is read
 * (an attribute of this program's own), so that what is later clicked or
 * typed into is exactly the thing that was read.
 */
async function look(page) {
  const check = await captchaSeen(page).catch(() => null);
  const seen = await page.evaluate(
    ({ slotSel, fieldSel, instant }) => {
      const shown = (e) => {
        const r = e.getBoundingClientRect();
        const st = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
      };
      const labelFor = (e) => {
        const id = e.getAttribute("id");
        return (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || e.closest("label");
      };
      const labelOf = (e) => (labelFor(e)?.textContent || e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.getAttribute("name") || "").replace(/\s+/g, " ").trim().slice(0, 120);
      for (const e of document.querySelectorAll("[data-apn-slot], [data-apn-field], [data-apn-button]")) for (const a of ["data-apn-slot", "data-apn-field", "data-apn-button"]) e.removeAttribute(a);
      // Only what carries an exact instant is a time: a button that merely has a value is a button.
      const rawOf = (e) => (e.getAttribute("data-start") || e.getAttribute("data-time") || e.getAttribute("datetime") || e.getAttribute("value") || "").trim();
      const exact = new RegExp(instant);
      const slotNodes = new Set([...document.querySelectorAll(slotSel)].filter((e) => exact.test(rawOf(e))));
      const slots = [...slotNodes].map((e, i) => {
        const raw = rawOf(e);
        const mins = Number(e.getAttribute("data-duration-min") || e.closest("[data-duration-min]")?.getAttribute("data-duration-min") || "");
        // A time inside a button, or a choice with its label: the thing a person would click.
        const target = e.matches("time") ? e.closest("button, a, label") || e : e.matches("input") ? labelFor(e) || e : e;
        target.setAttribute("data-apn-slot", String(i));
        return { i, raw, minutes: Number.isFinite(mins) && mins > 0 ? mins : null, shown: shown(target), off: e.hasAttribute("disabled") || target.hasAttribute("disabled") || target.getAttribute("aria-disabled") === "true" };
      });
      const fields = [...document.querySelectorAll(fieldSel)]
        .filter((e) => shown(e) && !slotNodes.has(e))
        .map((e, i) => {
          const type = (e.getAttribute("type") || e.tagName).toLowerCase();
          e.setAttribute("data-apn-field", String(i));
          return { i, type, box: type === "checkbox" || e.getAttribute("role") === "checkbox", label: labelOf(e), required: e.hasAttribute("required") || e.getAttribute("aria-required") === "true" || /\*\s*$/.test(labelOf(e)) };
        });
      const buttons = [...document.querySelectorAll("button, input[type=submit]")]
        .filter((e) => shown(e) && !slotNodes.has(e) && !e.hasAttribute("data-apn-slot"))
        .map((e, i) => {
          e.setAttribute("data-apn-button", String(i));
          return { i, text: (e.textContent || e.getAttribute("value") || "").replace(/\s+/g, " ").trim().slice(0, 60), off: e.hasAttribute("disabled") };
        });
      return { slots, fields, buttons, text: (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 4000) };
    },
    { slotSel: SLOT_SELECTOR, fieldSel: FIELD_SELECTOR, instant: INSTANT.source },
  );
  return { ...seen, check };
}

/**
 * One request, start to end. `db` is how the outcome is recorded: each call
 * answers { ok } (false where the database refuses), so that a refusal stops
 * the booking exactly as the database means it to.
 *
 *   db.hold(startMs, endMs)        the time chosen, held (state holding)
 *   db.release(why)                stopped before any press (state stopped)
 *   db.pressing()                  written just before the one press
 *   db.booked(evidence)            the page said it is booked
 *   db.uncertain(why)              pressed, and the page did not say so
 *
 * Returns { state, why?, at? } and never throws for anything the page does.
 */
export async function bookOne({ page, request, person, db, now = new Date(), allowed = allowList(), on = enabled(), local = false }) {
  const stop = async (why) => {
    await db.release(why);
    return { state: "stopped", why };
  };
  if (!on) return { state: "off", why: "booking from links is switched off here" };
  if (!allowed.has(String(request.provider ?? "").toLowerCase())) return { state: "off", why: "this provider is not on the allow-list" };
  // STOP is STOP: with the person's autopilot or auto-reply off, nothing is opened for them.
  if (!(person?.autopilot === true && person?.auto_reply === true)) return { state: "off", why: "the person's autopilot or auto-reply is off" };
  if (request.state !== "requested") return { state: "skipped", why: "not waiting to be booked" };
  if (!request.valid_until || Date.parse(request.valid_until) < now.getTime()) return { state: "stale", why: "the acceptable times are stale" };
  if (!Array.isArray(request.acceptable) || !request.acceptable.length) return { state: "stale", why: "no acceptable time" };
  let start;
  try {
    start = new URL(String(request.link));
  } catch {
    return stop("not a link");
  }
  if (start.protocol !== "https:" && !(local && start.protocol === "http:" && start.hostname === "127.0.0.1")) return stop("not an https link");

  // The window held to the booking page's own site before it is opened
  // (outbound.mjs): nothing of the person to another site, nothing typed
  // into another site's frame. A window that cannot be held is not used.
  try {
    const guard = await protectContext(page.context());
    guard.begin({ id: `booking-${request.id ?? start.href}`, url: start.href, apply_url: start.href }, person, []);
  } catch {
    return stop("the booking window could not be held to the booking site");
  }

  let pressed = false;
  try {
    const res = await page.goto(start.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
    if (!res || res.status() >= 400) return stop("the page did not open");
    if (!sameHost(page.url(), start.href)) return stop("the link leads to another site");
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});

    let seen = await look(page);
    if (seen.check) return stop("the page asks for a human check");
    if (seen.fields.some((f) => fieldKind(f.label, f.type) === "sign_in") || SIGN_IN_WORDS.test(seen.text)) return stop("the page asks for a sign-in");

    // The times, only where each is an exact instant.
    const offered = seen.slots.filter((s) => s.shown && !s.off).map((s) => ({ i: s.i, at: instantOf(s.raw), minutes: s.minutes })).filter((s) => s.at !== null);
    if (!offered.length) return stop("the page offers no time written as an exact instant");
    const pick = chooseSlot(offered, request.acceptable, Number(request.minutes) || 60);
    if (!pick) return stop("none of the page's times is inside the availability");

    // Held before anything is chosen on the page; the database has the last word.
    const length = (pick.minutes ?? (Number(request.minutes) || 60)) * 60_000;
    const held = await db.hold(pick.at, pick.at + length);
    if (!held?.ok) return { state: "refused", why: "the database refused the time" };

    await page.locator(`[data-apn-slot="${pick.i}"]`).first().click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    if (!sameHost(page.url(), start.href)) return stop("the page left for another site");

    seen = await look(page);
    if (seen.check) return stop("the page asks for a human check");
    if (CODE_WORDS.test(seen.text) && seen.fields.some((f) => fieldKind(f.label, f.type) === "code")) return stop("the page asks for a verification code");
    const plan = fieldPlan(seen.fields, person);
    if (!plan.ok) return stop(plan.why);
    const confirm = seen.buttons.filter((b) => !b.off && CONFIRM_WORDS.test(b.text));
    if (confirm.length !== 1) return stop(confirm.length ? "the page has more than one way to confirm" : "the page has no confirm button this knows");
    for (const f of plan.fill) await page.locator(`[data-apn-field="${f.i}"]`).first().fill(f.value, { timeout: 10_000 });
    // What was typed is what is there.
    for (const f of plan.fill) {
      const there = await page.locator(`[data-apn-field="${f.i}"]`).first().inputValue().catch(() => null);
      if (there !== f.value) return stop("a field did not take what was typed");
    }

    // The one press. Recorded first: a run that ends here leaves it uncertain, never to be tried again.
    const may = await db.pressing();
    if (!may?.ok) return stop("the database refused the press");
    pressed = true;
    const before = page.url();
    await page.locator(`[data-apn-button="${confirm[0].i}"]`).first().click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(300);

    const after = await look(page).catch(() => null);
    if (after && !after.check && BOOKED_WORDS.test(after.text) && !CODE_WORDS.test(after.text) && !after.buttons.some((b) => CONFIRM_WORDS.test(b.text))) {
      await db.booked({ confirmed_at: new Date().toISOString(), moved: page.url() !== before });
      return { state: "booked", at: pick.at };
    }
    const why = !after ? "the page could not be read after the press" : after.check ? "a human check came up after the press" : CODE_WORDS.test(after.text) ? "the page asks for a verification code after the press" : "the page did not say it was booked";
    await db.uncertain(why);
    return { state: "uncertain", why, at: pick.at };
  } catch (e) {
    const why = `the page could not be worked: ${String(e?.name ?? "error").slice(0, 40)}`;
    if (pressed) {
      await db.uncertain(why);
      return { state: "uncertain", why };
    }
    return stop(why);
  }
}

// ---------------------------------------------------------------------------
// The run: the person's own waiting requests, with their own session.
// ---------------------------------------------------------------------------

async function session(env = process.env) {
  const url = env.SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY;
  const actAs = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: JSON.stringify({ email: env.APPLYPILOT_EMAIL, password: env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: anon, ...actAs, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  const read = async (path) => {
    const res = await fetch(`${url}/rest/v1/${path}`, { headers });
    return res.ok ? res.json() : null;
  };
  const write = async (path, body) => {
    const res = await fetch(`${url}/rest/v1/${path}`, { method: "PATCH", headers: { ...headers, Prefer: "return=representation" }, body: JSON.stringify(body) });
    if (!res.ok) return { ok: false };
    const rows = await res.json().catch(() => []);
    return { ok: Array.isArray(rows) && rows.length > 0 };
  };
  return { read, write };
}

/** The holds once a time is held or booked for `ref`: what stood, less this ref's own offers, plus this one. */
export function holdsWith(holds, ref, startMs, endMs, state, nowMs) {
  const kept = (Array.isArray(holds) ? holds : []).filter((h) => h && Date.parse(h.end) >= nowMs && !(String(h.ref) === String(ref) && (state === "booked" || h.state !== "booked")));
  return [...kept, { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), kind: null, ref: String(ref), state }].slice(-200);
}

/** How one request's outcome is written with the person's own session; every write names the state it expects to find. */
export function recorder(s, request, nowMs = Date.now()) {
  const id = encodeURIComponent(request.id);
  const ref = String(request.job_id ?? request.message_id);
  let slot = null;
  const holds = async (state) => {
    const [p] = (await s.read("profile?select=interview_holds&id=eq.1")) ?? [];
    if (!p || !slot) return { ok: false };
    return s.write("profile?id=eq.1", { interview_holds: holdsWith(p.interview_holds, ref, slot[0], slot[1], state, nowMs) });
  };
  return {
    hold: async (startMs, endMs) => {
      slot = [startMs, endMs];
      const r = await s.write(`booking_requests?id=eq.${id}&state=eq.requested`, { state: "holding", slot_start: new Date(startMs).toISOString(), slot_end: new Date(endMs).toISOString() });
      if (!r.ok) return r;
      const h = await holds("offered");
      if (!h.ok) await s.write(`booking_requests?id=eq.${id}&state=eq.holding`, { state: "stopped", stop_reason: "the time could not be held" });
      return h;
    },
    release: async (why) => {
      // The hold is let go with it: what was never pressed holds nothing.
      if (slot) {
        const [p] = (await s.read("profile?select=interview_holds&id=eq.1")) ?? [];
        if (p) await s.write("profile?id=eq.1", { interview_holds: (Array.isArray(p.interview_holds) ? p.interview_holds : []).filter((h) => !(String(h?.ref) === ref && h?.state === "offered" && Date.parse(h?.start) === slot[0])) });
      }
      return s.write(`booking_requests?id=eq.${id}&state=in.(requested,holding)`, { state: "stopped", stop_reason: String(why ?? "").slice(0, 200) });
    },
    pressing: () => s.write(`booking_requests?id=eq.${id}&state=eq.holding`, { state: "confirming", pressed_at: new Date().toISOString() }),
    booked: async (evidence) => {
      const r = await s.write(`booking_requests?id=eq.${id}&state=eq.confirming`, { state: "booked", evidence });
      if (r.ok) await holds("booked");
      return r;
    },
    uncertain: (why) => s.write(`booking_requests?id=eq.${id}&state=eq.confirming`, { state: "uncertain", stop_reason: String(why ?? "").slice(0, 200) }),
  };
}

async function main() {
  if (!enabled()) {
    console.log("booking from links: off (the repository variable BOOK_FROM_LINKS is not 1); nothing opened");
    return;
  }
  const allowed = allowList();
  if (!allowed.size) {
    console.log("booking from links: no provider is on the allow-list (BOOK_LINK_PROVIDERS is empty); nothing opened");
    return;
  }
  const s = await session();
  const waiting = (await s.read("booking_requests?select=*&state=eq.requested&order=created_at.asc&limit=3")) ?? null;
  if (waiting === null) {
    console.log("booking from links: the database has no booking requests yet (migration 20261130221000 not applied)");
    return;
  }
  const tally = {};
  if (waiting.length) {
    const [person] = (await s.read("profile?select=full_name,email,phone,autopilot,auto_reply&id=eq.1")) ?? [];
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    try {
      for (const request of waiting) {
        const context = await browser.newContext();
        const page = await context.newPage();
        const r = await bookOne({ page, request, person: person ?? {}, db: recorder(s, request), allowed });
        tally[r.state] = (tally[r.state] ?? 0) + 1;
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }
  console.log(`booking from links: ${waiting.length} waiting; ${JSON.stringify(tally)}`);
}

if (process.argv[1]?.endsWith("booklink.mjs")) main().catch((e) => { console.error(`booklink: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
