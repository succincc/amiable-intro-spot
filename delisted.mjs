/**
 * A posting its own board no longer lists: closed, before an application
 * slot is spent finding that out.
 *
 * Greenhouse, Lever and Ashby answer the quick reader with an employer's
 * whole list at once (quick.mjs `full`). A posting still waiting in a
 * person's queue (new, queued, review) whose own board is in that answer,
 * and whose number is not, has been taken down. Until now the applier found
 * that out by opening it ("the posting is no longer open, by its own page"),
 * one browser visit each.
 *
 * Deliberately narrow:
 *   - only addresses that name the board and the posting (boards.greenhouse.io
 *     or job-boards.greenhouse.io/{board}/jobs/{number}, jobs.lever.co/
 *     {board}/{id}, jobs.ashbyhq.com/{board}/{id}); an employer's own domain
 *     carrying the posting is left alone;
 *   - only the board just read (same system, same board name);
 *   - only where nearly every posting on the list gave its number (90%), so
 *     a list read in another shape never makes everything look gone;
 *   - at most `cap` a board a run;
 *   - the write itself only moves a row still new, queued or for review
 *     (a claimed row is never touched: the database filter decides).
 * Pure, apart from the caller's write.
 */

/** The system, board and posting an address names, or null. */
export function boardIdOf(url) {
  const u = String(url ?? "");
  let m = u.match(/^https?:\/\/(?:boards|job-boards)\.greenhouse\.io\/([a-z0-9_-]+)\/jobs\/(\d{4,})/i);
  if (m) return { ats: "greenhouse", board: m[1].toLowerCase(), id: m[2] };
  m = u.match(/^https?:\/\/jobs\.lever\.co\/([a-z0-9_.-]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (m) return { ats: "lever", board: m[1].toLowerCase(), id: m[2].toLowerCase() };
  m = u.match(/^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (m) return { ats: "ashby", board: decodeURIComponent(m[1]).toLowerCase(), id: m[2].toLowerCase() };
  return null;
}

/** The posting numbers a whole list holds, or null where too few of its postings gave one. */
export function listedIds(ats, postings) {
  const ids = new Set();
  let named = 0;
  for (const p of postings ?? []) {
    let got = false;
    if (ats === "greenhouse" && p.ref !== undefined && p.ref !== null && /^\d+$/.test(String(p.ref))) { ids.add(String(p.ref)); got = true; }
    for (const u of [p.url, p.apply_url]) {
      const b = boardIdOf(u);
      if (b && b.ats === ats) { ids.add(b.id); got = true; }
    }
    if (got) named++;
  }
  const n = (postings ?? []).length;
  return n > 0 && named / n >= 0.9 ? ids : null;
}

/**
 * The ids of a person's waiting rows that the board just read no longer
 * lists. `board` is { ats, token }; `rows` [{ id, url, apply_url }].
 */
export function goneFrom(board, postings, rows, cap = 25) {
  if (!["greenhouse", "lever", "ashby"].includes(board?.ats) || !board.token) return [];
  const listed = listedIds(board.ats, postings);
  if (!listed) return [];
  const token = String(board.token).toLowerCase();
  const out = [];
  for (const r of rows ?? []) {
    const b = boardIdOf(r.url) ?? boardIdOf(r.apply_url);
    if (!b || b.ats !== board.ats || b.board !== token) continue;
    if (listed.has(b.id)) continue;
    out.push(r.id);
    if (out.length >= cap) break;
  }
  return out;
}

export const DELISTED_REASON = "the posting is no longer on its employer's board";
