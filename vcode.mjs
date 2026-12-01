// The emailed code or link for an account step the engine itself started:
// the engine's side of src/lib/vcode.ts (human-check intelligence, 1 Dec).
//
//   noteAccountStep({ personId, portalDomain, at })   the engine records that
//       IT pressed Create account / Sign in / Send code on that portal
//   awaitCode({ personId, portalDomain, startedAt, timeoutMs }, deps?)
//       -> { ok: true, code | link } or { ok: false, why, counts }
//
// awaitCode refuses at once, reading nothing, unless this process recorded
// the step for that person and portal within two minutes of `startedAt`: no
// code is ever fetched for an account the engine did not start. It then asks
// the panel (POST /api/public/email/verify-code with strict: true), which
// reads the person's own mailbox through the authorized Gmail integration
// and judges each message by vcode.ts: the portal's own sending domain (not
// a look-alike, not a display name), after the step and inside the window,
// not a human check, not phishing-like, about a candidate account. A panel
// that does not answer `strict: true` (not yet published) gives nothing:
// the older, looser lookup is never used from here.
//
// The code is handed to the caller and to nothing else: never printed (it is
// passed to quiet.mjs's secret() the moment it arrives), never stored; the
// log gets counts of verdicts only. A message id handed out once is not
// handed out again in this process.
import { secret } from "./quiet.mjs";

const STEPS = new Map(); // `${person}|${site}` -> [at, ...]
const USED = new Set(); // message ids handed out
const STEP_SLACK_MS = 2 * 60_000;
const MAX_WAIT_MS = 20 * 60_000;

/** The registrable part of a portal host, as vcode.ts reads it. */
export function siteKey(host) {
  const h = String(host ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/[/:?#].*$/, "").replace(/\.$/, "");
  const parts = h.split(".").filter(Boolean);
  return parts.slice(/\.(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(h) ? -3 : -2).join(".");
}

/** The engine's own record: it started an account or sign-in step on this portal for this person. */
export function noteAccountStep({ personId, portalDomain, at = Date.now() }) {
  if (!personId || !portalDomain) return false;
  const k = `${personId}|${siteKey(portalDomain)}`;
  const list = STEPS.get(k) ?? [];
  list.push(Number(at));
  // A process applies for hours at most; keep the last few steps only.
  STEPS.set(k, list.slice(-8));
  return true;
}

/** Whether the engine started a step for this person and portal near `startedAt`. */
export function engineStarted({ personId, portalDomain, startedAt }) {
  const at = typeof startedAt === "number" ? startedAt : Date.parse(String(startedAt ?? ""));
  if (!Number.isFinite(at)) return false;
  return (STEPS.get(`${personId}|${siteKey(portalDomain)}`) ?? []).some((x) => Math.abs(x - at) <= STEP_SLACK_MS);
}

/** For tests: forget every step and every handed-out message. */
export function resetCodes() { STEPS.clear(); USED.clear(); }

async function askPanel({ portalDomain, startedAt, timeoutMs, used }) {
  const base = (process.env.APP_URL || "https://applynow.lol").replace(/\/+$/, "");
  const key = process.env.ENGINE_API_KEY;
  if (!key) return { strict: false, error: "no engine key on this run" };
  const actAs = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const res = await fetch(`${base}/api/public/email/verify-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-engine-key": key, ...actAs },
    body: JSON.stringify({ host: portalDomain, strict: true, engineStarted: true, startedAt: new Date(startedAt).toISOString(), timeoutMs, used: [...used] }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) return { strict: false, error: `HTTP ${res.status}` };
  return res.json();
}

/**
 * Wait for the code or link of an account step the engine started.
 * `deps` (tests): { ask(params) -> panel answer, sleep(ms), now() }.
 */
export async function awaitCode({ personId, portalDomain, startedAt, timeoutMs = 5 * 60_000 }, deps = {}) {
  const started = typeof startedAt === "number" ? startedAt : Date.parse(String(startedAt ?? ""));
  const counts = {};
  if (!personId || !portalDomain || !Number.isFinite(started)) return { ok: false, why: "missing person, portal or start", counts };
  if (!engineStarted({ personId, portalDomain, startedAt: started })) return { ok: false, why: "not the engine's own step", counts };
  const wait = Math.max(5_000, Math.min(Number(timeoutMs) || 0, MAX_WAIT_MS));
  const ask = deps.ask ?? askPanel;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  let first = true;
  while (now() - started <= wait) {
    await sleep(first ? 6_000 : 10_000);
    first = false;
    let a;
    try { a = await ask({ personId, portalDomain, startedAt: started, timeoutMs: wait, used: USED }); } catch { counts["could not ask"] = (counts["could not ask"] ?? 0) + 1; continue; }
    if (!a || a.strict !== true) return { ok: false, why: "the panel does not judge codes strictly yet (needs a publish)", counts };
    for (const [k, n] of Object.entries(a.counts ?? {})) counts[k] = (counts[k] ?? 0) + Number(n || 0);
    if (a.code || a.link) {
      if (a.message_id && USED.has(String(a.message_id))) continue;
      if (a.message_id) USED.add(String(a.message_id));
      if (a.code) secret(String(a.code));
      if (a.link) secret(String(a.link));
      return { ok: true, code: a.code ?? null, link: a.link ?? null, counts };
    }
  }
  return { ok: false, why: "no acceptable message in the window", counts };
}
