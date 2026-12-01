/**
 * remoteonly.mjs: the person's "I only want remote jobs" (search_config.remote_only,
 * migration 20261203120000), kept by the applier as well as by START.
 *
 * Found by apx/ux (1 Dec 2026): the panel's switch was read by START's
 * home-city precondition and by the journey's summary only. Neither
 * discovery nor the applier read it, so a person who chose remote only and
 * also gave a home city (or set no distance limit) could have an on-site
 * posting applied to. This keeps their own choice at the last moment before
 * a posting is filled. Nothing about the person's preferences is changed;
 * it is read only.
 *
 *   remote          posting goes on
 *   not remote      set aside for good (skipped), with the reason
 *   remote unknown  parked for the person (needs_help, location), never
 *                   guessed either way, as the radius check parks a posting
 *                   whose distance is unknown
 *
 * Feature-detected: on a database without the column, `readRemoteOnly`
 * answers false and the applier behaves exactly as before. Any other failure
 * to read the choice answers null, and the applier does not apply that round
 * (fail closed: a remote-only person is never applied on-site because a read
 * failed).
 */

export const NOT_REMOTE = "not a remote posting, and you chose remote work only";
export const REMOTE_UNKNOWN = "whether this posting is remote is not known, and you chose remote work only";

/** What to do with a claimed posting, or null to go on. Pure. */
export function remoteOnlyAction(job, remoteOnly) {
  if (remoteOnly !== true) return null;
  if (job?.remote === true) return null;
  if (job?.remote === false) return { status: "skipped", why: NOT_REMOTE };
  return { status: "needs_help", help_reason: "location", why: REMOTE_UNKNOWN };
}

/** The reason a posting is not applied to for a remote-only person, or null. Pure. */
export function remoteOnlyVerdict(job, remoteOnly) {
  return remoteOnlyAction(job, remoteOnly)?.why ?? null;
}

const missingColumn = (e) => /42703|PGRST204|remote_only/.test(String(e?.message ?? e)) && /does not exist|could not find/i.test(String(e?.message ?? e));

/**
 * The person's choice, read with their own row (row-level security): true or
 * false; false when the column is not on this database; null when it could
 * not be read (asked twice). Never throws.
 */
export async function readRemoteOnly(db) {
  for (let tries = 0; tries < 2; tries++) {
    try {
      const rows = await db("search_config?id=eq.1&select=remote_only");
      return Array.isArray(rows) && rows[0]?.remote_only === true;
    } catch (e) {
      if (missingColumn(e)) return false;
    }
  }
  return null;
}
