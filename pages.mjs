/**
 * Every row a question has, not the first thousand.
 *
 * The database answers with a thousand rows at most, whatever number is
 * asked for: "limit=50000" is a thousand. Nothing said so, and for as long
 * as every list was short nothing showed it. Then the list of employers
 * passed a thousand, and the check for "is this employer already on file"
 * was reading the oldest thousand of 2,746 and calling the rest new; the
 * count of a queue stopped at exactly 1000; and a reading of the mailbox
 * saw the newest thousand letters and none before them.
 *
 * This asks a thousand at a time until a short page comes back.
 *
 * @param db    the caller's own way of asking: (path) => rows
 * @param path  the question, without limit or offset. Rows come in the
 *              order it names, or by id where it names none.
 * @param max   the most rows worth having
 */
export async function allRows(db, path, max = 60000) {
  const out = [];
  const sep = path.includes("?") ? "&" : "?";
  // A path with an order of its own is paged as before. Otherwise by id, each page starting after the last id read
  // (5 Dec 2026, the database's own top queries: paging by "offset" re-reads every row before the page, so a read of
  // ten thousand rows read fifty-five thousand; the id is added to what is selected so the next page can start from it).
  if (/[?&]order=/.test(path)) {
    for (let from = 0; from < max; from += 1000) {
      const rows = (await db(`${path}${sep}offset=${from}&limit=1000`)) ?? [];
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out.length > max ? out.slice(0, max) : out;
  }
  const sel = /[?&]select=([^&]*)/.exec(path);
  const withId = sel && sel[1] !== "*" && !sel[1].split(",").some((c) => c.trim() === "id" || c.trim().startsWith("id:"))
    ? path.replace(/([?&]select=)([^&]*)/, (_, k, cols) => `${k}${cols},id`)
    : path;
  let after = null;
  while (out.length < max) {
    const from = after ? `id=gt.${after}&` : "";
    const rows = (await db(`${withId}${sep}${from}order=id.asc&limit=1000`)) ?? [];
    out.push(...rows);
    if (rows.length < 1000) break;
    after = rows[rows.length - 1]?.id;
    if (!after) break;
  }
  return out.length > max ? out.slice(0, max) : out;
}

/**
 * A question put again when the failure was the line's and not the answer's.
 *
 * A read that fails because the network dropped, or because the database
 * said "busy" or "try later", is asked again: twice more, a moment apart.
 * Only reads. A write that may have arrived is not sent twice from here —
 * whoever wrote it decides what a lost answer means.
 *
 * @param ask    () => Promise: the read
 * @param opts   tries (3), waits in ms ([400, 1500]), sleep (for the checks)
 */
export async function readAgain(ask, { tries = 3, waits = [400, 1500], sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last;
  for (let k = 0; k < tries; k++) {
    try {
      return await ask();
    } catch (e) {
      last = e;
      if (!passing(e) || k === tries - 1) throw e;
      await sleep(waits[Math.min(k, waits.length - 1)]);
    }
  }
  throw last;
}

/** Whether a failure is one that passes: the line, or the far end being busy. Not a refusal, not a bad question. */
export function passing(e) {
  const m = String(e?.message ?? e);
  return /fetch failed|network|socket|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|terminated|aborted|timeout/i.test(m) || /\bDB (429|500|502|503|504|520|521|522|524)\b/.test(m);
}
