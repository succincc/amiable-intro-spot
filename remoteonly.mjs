/**
 * remoteonly.mjs: the person's "I only want remote jobs" (search_config.remote_only,
 * migration 20261203120000), kept by the applier as well as by START.
 *
 * Found by apx/ux (1 Dec 2026): the panel's switch was read by START's
 * home-city precondition and by the journey's summary only. Neither
 * discovery nor the applier read it, so a person who chose remote only and
 * also gave a home city (or set no distance limit) could have an on-site
 * posting applied to. This keeps their own choice at the last moment before
 * a posting is filled: a posting that is not known to be remote is set
 * aside, with the reason, never sent. Nothing about the person's preferences
 * is changed here; it is read only.
 *
 * Feature-detected: on a database without the column, `readRemoteOnly`
 * answers false and the applier behaves exactly as before.
 */

/** The reason a posting is set aside for a remote-only person, or null to go on. Pure. */
export function remoteOnlyVerdict(job, remoteOnly) {
  if (remoteOnly !== true) return null;
  if (job?.remote === true) return null;
  return "not a remote posting, and you chose remote work only";
}

/** The person's choice, read with their own row (row-level security); false when the column is not there. Never throws. */
export async function readRemoteOnly(db) {
  try {
    const rows = await db("search_config?id=eq.1&select=remote_only");
    return Array.isArray(rows) && rows[0]?.remote_only === true;
  } catch {
    return false;
  }
}
