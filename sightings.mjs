/**
 * asr/thru: when a human check was met, from the event log, for the employer rest.
 *
 * The claim rests an employer whose portal asked for a human check three
 * times in three days (apply.mjs CHECKED, peek.mjs restingEmployers). The
 * three days were read from jobs.updated_at, which any later write to the
 * posting moves: a check met a week ago looked new after any bookkeeping
 * write, and the employer rested for as long as such writes went on. The
 * SmartRecruiters rule moved to the event log for this reason (walls.mjs
 * sightingAt). Production 2-3 Dec: the count of resting employers read 8 in
 * every round for 20 hours, and the 101-102 ready SmartRecruiters postings
 * were never opened.
 *
 * Here a sighting the log dates (job_events kind "waiting", written once by
 * the database when the status became needs_help) counts from its latest
 * set-out. One the log does not date, or every one when the log cannot be
 * read (a database without it, a failed read), counts by updated_at,
 * exactly as before. Nothing here ever opens, presses or sends anything; it only
 * decides whether an employer's rest is still inside its three days.
 */

/** The ids to ask the log about, in pieces a request can carry. */
export function idChunks(rows, size = 80) {
  const ids = [...new Set((rows ?? []).map((r) => r?.id).filter((v) => v != null && /^[A-Za-z0-9-]{1,64}$/.test(String(v))).map(String))];
  const out = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/**
 * The rows whose sighting is inside the window. `events` are job_events rows
 * ({ job_id, at }, kind "waiting", any time) or null when the log could not
 * be read. A row is dropped only when the log dates it and its latest
 * set-out is before the window; a row the log does not date at all (set out
 * before the log began, or not visible to this login) counts by updated_at
 * as before, and so do all rows when the log could not be read. Pure.
 */
export function datedSightings(rows, events, since) {
  const list = Array.isArray(rows) ? rows : [];
  if (!Array.isArray(events)) return list;
  const from = Date.parse(since);
  if (!Number.isFinite(from)) return list;
  const latest = new Map();
  for (const e of events) {
    const t = Date.parse(e?.at ?? "");
    const k = String(e?.job_id);
    if (Number.isFinite(t) && t > (latest.get(k) ?? -Infinity)) latest.set(k, t);
  }
  return list.filter((r) => !latest.has(String(r?.id)) || latest.get(String(r?.id)) >= from);
}

/**
 * Reads the log for these rows with `get(path)` (resolves to rows, rejects on
 * failure) and returns the rows still inside the window, plus how many the
 * log dated before it. Any failed read: every row, as before.
 */
export async function sightingsInWindow(rows, since, get) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return { rows: list, older: 0, dated: false };
  const events = [];
  try {
    for (const ids of idChunks(list)) {
      const got = await get(`job_events?kind=eq.waiting&job_id=in.(${ids.join(",")})&select=job_id,at&order=at.desc&limit=1000`);
      if (!Array.isArray(got)) return { rows: list, older: 0, dated: false };
      events.push(...got);
    }
  } catch {
    return { rows: list, older: 0, dated: false };
  }
  const kept = datedSightings(list, events, since);
  return { rows: kept, older: list.length - kept.length, dated: true };
}
