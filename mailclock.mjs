// mailclock.mjs: the mailbox's turn, kept by the clock (watch.yml), 5 Dec 2026.
//
// The mailbox is read when a clock run asks the panel as a caller that waits
// ({"patient":true}); the panel reads it only if its turn was last taken 25 or
// more minutes before (tick.ts, MAIL_EVERY_MIN, one statement, so never twice
// at once). Nothing else asks that way: mail.yml's timer asks as a caller that
// does not wait, which wakes the clock but never reads the mailbox.
//
// The clock hands on every 25 minutes plus however long GitHub takes to start
// the next run, and asks partway through each run, after its look at every
// job. So two asks fell either side of 25 minutes by a few seconds: one that
// fell short was told "not due", and the mailbox waited a whole further run.
// Measured over a day (schedule.mjs, verify.yml): 50 turns, median 25 min,
// longest 122 min.
//
// So the clock now carries the time its turn was taken from run to run (the
// hand-on's mail_at), and:
//   wait   before asking, waits the few seconds (at most WAIT_CAP_S) until the
//          turn the run before took has come round: the ask finds it due;
//   note   reads the panel's answer: "taken" (read, or tried and failed: the
//          turn is spent; the ask's start is kept as mail_at), "not due", or
//          "unknown" (no answer that says);
//   next   only after "not due": when to ask again inside this run's own
//          25-minute wait. At the turn's due time where it is known, else every
//          POLL_S; never past the hand-on. So a turn taken by anyone is read
//          again within about 25 + 5 minutes, and the clock's own turns come
//          round about every 26 (unit.mjs simulates a month of runs).
// No ask is added while each turn is found due (the usual case), and none when
// the panel's answer does not say "not due": a failing panel is not asked again.
// Nothing changes how often the mailbox may be read: that is the panel's claim.
// Prints seconds and one word; nothing of anybody's.
//
//   node mailclock.mjs wait              env MAIL_AT: prints seconds to wait (0 if none)
//   node mailclock.mjs note <answer> <asked>  prints taken | not due | unknown; on taken writes <asked> to <RUNNER_TEMP>/mail-at
//   node mailclock.mjs next              env MAIL_AT, STARTED: prints seconds to the next ask, or "none"

import { guardLogs } from "./quiet.mjs";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

guardLogs();

/** The panel's turn (tick.ts MAIL_EVERY_MIN), in seconds. */
export const TURN_S = 25 * 60;
/** Past the turn: the seconds between an ask and the panel taking the turn differ from ask to ask, and two runners' clocks may. */
export const MARGIN_S = 30;
/** The longest the clock waits before its ask; a turn further off is left to `next`. */
export const WAIT_CAP_S = 240;
/** How often a turn someone else took is asked for again, so the worst gap is about TURN_S + POLL_S. */
export const POLL_S = 300;
/** The clock's own wait (watch.yml, 25 minutes from its start) and the room kept before its hand-on. */
export const KEEP_S = 1500;
export const HANDON_ROOM_S = 30;

const epoch = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 1_600_000_000 ? n : null;
};

/** Seconds to wait before asking, so that the turn taken at mailAt has come round. Pure. */
export function waitBeforeAsk(mailAt, now) {
  const t = epoch(mailAt);
  if (t === null || t > now + 60) return 0;
  const w = t + TURN_S + MARGIN_S - now;
  return w > 0 && w <= WAIT_CAP_S ? w : 0;
}

/** What the panel's answer says of the mailbox's turn. Pure. */
export function said(answer) {
  if (!answer || answer.ok !== true || typeof answer.mail !== "string") return "unknown";
  return answer.mail === "not due" ? "not due" : "taken";
}

/** Seconds from now to the next ask after "not due", or null when it would fall past this run's hand-on. Pure. */
export function nextAsk({ mailAt, now, started }) {
  const t = epoch(mailAt);
  const due = t === null ? null : t + TURN_S + MARGIN_S;
  const at = due !== null && due > now ? due : now + POLL_S;
  return at <= started + KEEP_S - HANDON_ROOM_S ? at - now : null;
}

function main(argv, env) {
  const now = Math.floor(Date.now() / 1000);
  const [mode, file, asked] = argv;
  if (mode === "wait") return String(waitBeforeAsk(env.MAIL_AT, now));
  if (mode === "next") {
    const n = nextAsk({ mailAt: env.MAIL_AT, now, started: Number(env.STARTED ?? now) });
    return n === null ? "none" : String(n);
  }
  if (mode === "note") {
    let answer = null;
    try {
      answer = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      answer = null;
    }
    const s = said(answer);
    // When the ask began: the panel took the turn a few seconds after it.
    if (s === "taken" && env.RUNNER_TEMP) fs.writeFileSync(path.join(env.RUNNER_TEMP, "mail-at"), `${epoch(asked) ?? now}\n`);
    return s;
  }
  throw new Error("usage: node mailclock.mjs wait | note <answer.json> | next");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    console.log(main(process.argv.slice(2), process.env));
  } catch (e) {
    console.error(`mailclock: ${String(e?.message ?? e).slice(0, 80)}`);
    process.exit(2);
  }
}
