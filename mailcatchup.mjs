// mailcatchup.mjs: the mailbox catch-up, for one person (forusers.mjs runs it for each; AP_ACT_AS says whose).
//
// Asks the panel's sync route for a catch-up ({"catchup": true}; src/lib/mailcatchup.server.ts): from the
// person's cursor, oldest first, each message filed once by its Gmail id, the cursor moved only past what is
// recorded. A pass that reads its most and says there is more is asked again, at most PASSES times.
//
//   node forusers.mjs mailcatchup.mjs        (mail.yml)
//
// Exit: 0 when the catch-up went through, or the person has no mailbox connected, or the panel does not have
// the route yet (it needs a publish); 1 when it failed (so the run is not green over a failed catch-up).
// Counts only: this log is public.
import { guardLogs, secret } from "./quiet.mjs";

guardLogs();
const APP_URL = (process.env.APP_URL || "https://applynow.lol").replace(/\/+$/, "");
const KEY = process.env.ENGINE_API_KEY ?? "";
const PASSES = Math.max(1, Math.min(10, Number(process.env.MAILCATCHUP_PASSES) || 4));
if (KEY) secret(KEY);

/**
 * How far the cursor is from now, in the right words. The cursor is the receive time of the newest
 * message recorded, so a quiet mailbox ages by the hour with nothing unread in it: that was printed
 * as "11 h behind" (2 Dec) and read as a mailbox not being reached. "Behind" is said only where the
 * pass left something unread (more to read, a stop at an unrecorded message, or an error).
 */
export function age(j) {
  const h = j?.behind_h ?? 0;
  const unread = Boolean(j?.more) || Boolean(j?.stopped_at_unrecorded) || Number(j?.errors ?? 0) > 0;
  return unread ? `${h} h behind` : `read up to now (the newest message on record arrived ${h} h ago)`;
}

/** One line from the route's answer: counts and flags only. */
export function said(j) {
  if (!j || typeof j !== "object") return "no answer";
  if (j.ok === false) return `not read: ${j.error === "no Gmail connection" ? "no mailbox connected" : "the catch-up failed"}`;
  return `listed ${j.listed ?? 0}, already on file ${j.already ?? 0}, read ${j.read ?? 0}, filed ${j.filed ?? 0}, errors ${j.errors ?? 0}; ` +
    `${age(j)}${j.clamped ? " (clamped to 7 days)" : ""}; cursor ${j.persisted ? `saved ${j.saved ?? 0} time(s)` : "not kept (no migration yet)"}` +
    `${j.stopped_at_unrecorded ? "; stopped at a message not yet recorded (read again next time)" : ""}${j.more ? "; more to read" : ""}`;
}

/** The verdict of one answer: "done", "more", "none" (no mailbox), "missing" (needs a publish) or "failed". */
export function verdict(code, j) {
  if (code === 404) return "missing";
  if (code !== 200 || !j) return "failed";
  if (j.ok === false) return j.error === "no Gmail connection" ? "none" : "failed";
  if (j.ok !== true) return "failed";
  return j.more && !j.stopped_at_unrecorded ? "more" : "done";
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  if (!KEY) { console.log("mail catch-up: no engine key here; nothing asked"); process.exit(0); }
  let v = "failed";
  for (let pass = 1; pass <= PASSES; pass++) {
    let code = 0;
    let j = null;
    try {
      const res = await fetch(`${APP_URL}/api/public/email/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-engine-key": KEY, ...(process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {}) },
        body: JSON.stringify({ catchup: true }),
        signal: AbortSignal.timeout(150_000),
      });
      code = res.status;
      j = await res.json().catch(() => null);
    } catch {
      code = 0;
    }
    v = verdict(code, j);
    console.log(`mail catch-up, pass ${pass}: the panel answered ${code || "nothing"}; ${v === "missing" ? "the panel does not have the catch-up yet (it needs a publish)" : said(j)}`);
    if (v !== "more") break;
  }
  process.exit(v === "failed" ? 1 : 0);
}
