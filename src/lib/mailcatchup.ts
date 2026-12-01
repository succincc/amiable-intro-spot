// mailcatchup.ts — the mailbox catch-up's rules, pure (fc-resilience; owner's approval of 1 Dec 2026:
// "idempotent mailbox catch-up using durable message ids and safe cursor advancement").
//
// The ordinary reading asks Gmail for a rolling window (the cron tick: in:inbox newer_than:6h, at most 30).
// After an outage, or a mailbox that failed for longer than that window, the older mail is never read. The
// catch-up keeps a cursor: the receive time up to which every message is known to be dealt with for good
// (filed in `emails`, or left out on purpose by the reading). It reads from the cursor (less an overlap),
// oldest first, and moves the cursor only past an unbroken run of messages that are durably recorded. A
// message that could not be read or filed stops the cursor there, so it is read again next time. Filing is
// by Gmail's message id (an upsert), so reading a message twice files it once.
//
// Classification and what a message means stay in email.server.ts / classify.server.ts (agent MAIL).

export const CATCHUP = {
  /** The ordinary reading's window; a cursor inside it needs no catch-up beyond what the reading does. */
  windowH: 6,
  /** Read from this long before the cursor: messages that arrive late in Gmail's index are not skipped. */
  overlapMin: 30,
  /** Never further back than this (an older cursor is clamped, and the clamp is reported). */
  maxDays: 7,
  /** Messages read in full per call (the oldest first); the rest wait for the next call. */
  cap: 300,
  /** Messages filed per write, the cursor saved after each. */
  batch: 25,
  /** Ids listed at most per call (Gmail pages of up to 500). */
  listCap: 2000,
};
export type CatchUpOptions = typeof CATCHUP;

/** The Gmail search for a catch-up from `cursor` (ISO time, or null for none yet). */
export function catchUpQuery(cursor: string | null, now: number, o: CatchUpOptions = CATCHUP) {
  const floor = now - o.maxDays * 86_400_000;
  const c = cursor ? Date.parse(cursor) : NaN;
  if (!Number.isFinite(c)) {
    const from = now - o.windowH * 3_600_000;
    return { query: `in:inbox newer_than:${o.windowH}h`, from: new Date(from).toISOString(), clamped: false, behindH: 0 };
  }
  let from = Math.min(c, now) - o.overlapMin * 60_000;
  const clamped = from < floor;
  if (clamped) from = floor;
  return { query: `in:inbox after:${Math.floor(from / 1000)}`, from: new Date(from).toISOString(), clamped, behindH: Math.max(0, Math.round((now - c) / 3_600_000)) };
}

export type Seen = { message_id: string; received_at: string | null };

/**
 * The cursor after a pass. `ordered` is every message of the pass, oldest first (Gmail lists newest first:
 * the caller reverses); `durable` holds the ids recorded for good. The cursor moves to the newest receive
 * time of the unbroken run of durable messages from the oldest, and never backwards. `stoppedAt` is the
 * index of the first message that was not recorded (null when every one was).
 */
export function advanceCursor(cursor: string | null, ordered: Seen[], durable: Set<string>) {
  let to = cursor && Number.isFinite(Date.parse(cursor)) ? cursor : null;
  let moved = 0;
  for (const [i, m] of ordered.entries()) {
    if (!durable.has(m.message_id)) return { cursor: to, moved, stoppedAt: i };
    const t = m.received_at && Number.isFinite(Date.parse(m.received_at)) ? new Date(Date.parse(m.received_at)).toISOString() : null;
    if (t && (!to || Date.parse(t) > Date.parse(to))) to = t;
    moved++;
  }
  return { cursor: to, moved, stoppedAt: null as number | null };
}
