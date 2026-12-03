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
 * Here a sighting counts when its posting was set out (job_events kind
 * "waiting", written once by the database when the status became
 * needs_help) inside the window. With the log unreadable (a database
 * without it, a failed read) every row counts by updated_at, exactly as
 * before. Nothing here ever opens, presses or sends anything; it only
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
 * ({ job_id, at }, kind "waiting") or null when the log could not be read.
 * With null, the rows as given (the updated_at reading, as before). Pure.
 */
export function datedSightings(rows, events, since) {
  const list = Array.isArray(rows) ? rows : [];
  if (!Array.isArray(events)) return list;
  const from = Date.parse(since);
  const fresh = new Set();
  for (const e of events) {
    const t = Date.parse(e?.at ?? "");
    if (Number.isFinite(t) && (!Number.isFinite(from) || t >= from)) fresh.add(String(e?.job_id));
  }
  return list.filter((r) => fresh.has(String(r?.id)));
}

/**
 * Reads the log for these rows with `get(path)` (resolves to rows, rejects on
 * failure) and returns the rows dated inside the window, plus how many were
 * dropped as older. Any failed read: every row, as before.
 */
export async function sightingsInWindow(rows, since, get) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return { rows: list, older: 0, dated: false };
  const events = [];
  try {
    for (const ids of idChunks(list)) {
      const got = await get(`job_events?kind=eq.waiting&job_id=in.(${ids.join(",")})&at=gte.${encodeURIComponent(since)}&select=job_id,at&limit=1000`);
      if (!Array.isArray(got)) return { rows: list, older: 0, dated: false };
      events.push(...got);
    }
  } catch {
    return { rows: list, older: 0, dated: false };
  }
  const kept = datedSightings(list, events, since);
  return { rows: kept, older: list.length - kept.length, dated: true };
}
