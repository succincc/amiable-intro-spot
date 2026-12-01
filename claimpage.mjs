/**
 * claimpage.mjs: how a portal lane reads its queue for one claim (apx/ats,
 * 1 Dec 2026, the zero-sends defect).
 *
 * A lane asked the database for the 30 newest queued postings of its kind
 * and then passed over, in the program, every one its own rules hold: an
 * employer resting after three human checks seen in three days, a board
 * resting after two "signed-in account only" answers, a system held by name,
 * an own site, an employer already in hand or stopped this run, another
 * runner's share. It never read past those 30. In the owner's queue of
 * 1 Dec (verify 46692452587) the "other" lane held 54 SmartRecruiters
 * postings at three resting employers, the newest ones; they filled the
 * page, and the lane said "No queued other jobs left" and "nothing was
 * waiting in this lane" in every timed round (9:47, 11:08 ET ...) while
 * 96 postings the claim's rules take (Eightfold 17, UKG 11, ADP 8,
 * Paylocity 5, iCIMS 3, Pinpoint 2 and 50 SmartRecruiters at employers not
 * resting) sat behind them, never reached.
 *
 * Now the lane reads page after page, in a stable order (the id last, so a
 * page boundary never repeats or drops a tie), until a posting is won, a
 * page comes back short (the end of the queue), or CLAIM_PAGES pages were
 * read. Every rule is unchanged: nothing the rules hold is taken; what the
 * page used to hide is reached. And a lane that took nothing says why: the
 * postings it passed over, by rule, instead of "nothing was waiting".
 * Pure, so it has its own checks (unit.mjs).
 */

/** Pages a lane reads for one claim at most, unless CLAIM_PAGES says otherwise (1 to 20). */
export const CLAIM_PAGES_DEFAULT = 8;

/** The pages to read: CLAIM_PAGES as a whole number from 1 to 20, else the default. */
export function claimPages(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d{1,3}$/.test(s)) return CLAIM_PAGES_DEFAULT;
  const n = Number(s);
  return n >= 1 && n <= 20 ? n : CLAIM_PAGES_DEFAULT;
}

/** A PostgREST order made stable for paging: the id last, once. */
export function stableOrder(order) {
  const o = String(order ?? "").trim();
  if (!o) return "id.asc";
  return o.split(",").some((p) => /^id\./.test(p.trim())) ? o : `${o},id.asc`;
}

/** The limit and offset of page `page` (from 0) of `size` rows. */
export function pageWindow(page, size) {
  const n = Math.max(1, Math.floor(Number(size) || 30));
  const p = Math.max(0, Math.floor(Number(page) || 0));
  return `&limit=${n}&offset=${p * n}`;
}

/**
 * A tally of the queued postings a lane passed over, by the rule that held
 * each: each posting once per rule however often it was read. Pure but for
 * its own state.
 */
export function passTally() {
  const by = new Map();
  return {
    pass(rule, id) {
      if (!by.has(rule)) by.set(rule, new Set());
      by.get(rule).add(id ?? `n${by.get(rule).size}`);
      return true;
    },
    counts() {
      return Object.fromEntries([...by].map(([k, s]) => [k, s.size]).sort((a, b) => b[1] - a[1]));
    },
    total() {
      const all = new Set();
      for (const s of by.values()) for (const id of s) all.add(id);
      return all.size;
    },
  };
}

/**
 * The end of a lane's verdict line when it tried nothing: "nothing was
 * waiting" only when nothing was passed over; otherwise how many queued
 * postings its rules held, and by which rule (counts only).
 */
export function nothingTriedTail(counts) {
  const entries = Object.entries(counts ?? {}).filter(([, n]) => Number(n) > 0);
  if (!entries.length) return " - nothing was waiting in this lane";
  return ` - nothing taken: queued postings passed over by the claim's rules (${entries.map(([k, n]) => `${k} ${n}`).join(", ")})`;
}
