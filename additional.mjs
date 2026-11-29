/**
 * Whether a posting discovery found is genuinely additional: one that no
 * other source holds.
 *
 * Discovery beyond the known systems (discover.mjs) is worth its requests
 * only for what the other readers would not have brought in: the readers of
 * the known hiring systems, the feeds, the quick reader. So each posting it
 * reads is put to four questions, and counts as additional only if every
 * answer is no:
 *
 *   1. Does the person's queue already hold this job from another source —
 *      by its address (one posting, one address: samejob.mjs canonicalUrl),
 *      by its own number at the same employer (postingNumber), or as the
 *      same role at the same employer in the same place (jobKey)?
 *      -> "another source's"
 *   2. Does the queue hold it from discovery itself, saved on an earlier
 *      round?  -> "already ours" (not new, and not another source's either)
 *   3. Is its address on a board a known-system reader already reads for
 *      this person (a board on their list, or an employer the resolver
 *      placed on a system with a reader)? That reader brings it in itself,
 *      whichever came first.  -> "another source's"
 *   4. Was it the less direct copy of a job read twice in the same round
 *      (mergeSame)?  -> "the same job twice in one round"
 *
 * What the queue holds is kept between runs as short hashes with the day
 * they were found (never an address, a title or an employer), so a run
 * reads only what was added since the last one: a few kilobytes of the
 * database's allowance, not the whole of sixty days each time.
 *
 * Pure, apart from the hashing.
 */
import crypto from "node:crypto";
import { canonicalUrl, employerKey, jobKey, postingNumber } from "./samejob.mjs";
import { systemOfUrl } from "./atsid.mjs";

const DAY = 86_400_000;
/** How long a held posting stands in the way of the same job from elsewhere. */
export const HELD_DAYS = 60;

const h = (s) => crypto.createHash("sha1").update(String(s)).digest("base64url").slice(0, 11);
const dayOf = (ms) => Math.floor(ms / DAY);

/** The ways one posting can be known again: its address, its number at its employer, its role-employer-place. */
export function marksOf(p) {
  const out = [];
  for (const u of [p?.url, p?.apply_url]) {
    const c = canonicalUrl(u);
    if (c) out.push(h(`u:${c}`));
  }
  const firm = employerKey(p?.company);
  if (firm) {
    for (const id of [...(p?.ids ?? []), postingNumber(p?.url), postingNumber(p?.apply_url)]) {
      if (id) out.push(h(`n:${firm}:${String(id).toUpperCase()}`));
    }
  }
  const k = jobKey(p);
  if (k) out.push(h(`k:${k}`));
  return [...new Set(out)];
}

/** Whether a queue row came from discovery itself. */
export const fromDiscovery = (row) => /^discover:/.test(String(row?.source ?? ""));

/** An empty memory of what the queue holds. */
export const emptyHeld = () => ({ at: 0, other: {}, own: {} });

/**
 * Queue rows ({ url, apply_url, title, company, location, source, found_at })
 * added to the memory. A job held from another source stays another
 * source's even if discovery saved the same job too.
 */
export function remember(held, rows, now = Date.now()) {
  for (const r of rows ?? []) {
    const day = dayOf(Date.parse(r?.found_at ?? "") || now);
    const into = fromDiscovery(r) ? held.own : held.other;
    for (const m of marksOf(r)) into[m] = Math.max(into[m] ?? 0, day);
  }
  // What was found longer ago than the window no longer stands in the way.
  const floor = dayOf(now) - HELD_DAYS;
  for (const side of [held.other, held.own]) for (const [m, d] of Object.entries(side)) if (d < floor) delete side[m];
  return held;
}

/**
 * The board an address is on, where a known-system reader reads boards by
 * a name in the address: "workday|acme", "greenhouse|acme". Null elsewhere.
 */
export function boardKeyOf(raw) {
  let u;
  try { u = new URL(String(raw ?? "")); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  const first = seg.find((s) => !/^[a-z]{2}([-_][A-Za-z]{2})?$/.test(s));
  let m = host.match(/^([a-z0-9_-]+)\.wd\d+\.myworkdayjobs\.com$/);
  if (m) return `workday|${m[1]}`;
  if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(host)) return u.searchParams.get("for") ? `greenhouse|${u.searchParams.get("for").toLowerCase()}` : first ? `greenhouse|${first.toLowerCase()}` : null;
  if (/^jobs(\.eu)?\.lever\.co$/.test(host)) return seg[0] ? `lever|${seg[0].toLowerCase()}` : null;
  if (host === "jobs.ashbyhq.com") return seg[0] ? `ashby|${decodeURIComponent(seg[0]).toLowerCase()}` : null;
  if (/^(jobs|careers)\.smartrecruiters\.com$/.test(host)) return seg[0] ? `smartrecruiters|${seg[0].toLowerCase()}` : null;
  if (host === "apply.workable.com") return seg[0] ? `workable|${seg[0].toLowerCase()}` : null;
  m = host.match(/^([a-z0-9-]+)\.(bamboohr\.com|recruitee\.com|pinpointhq\.com|teamtailor\.com|applytojob\.com|icims\.com)$/);
  if (m) return `host|${host}`;
  return null;
}

/**
 * What the known-system readers read for this person, as a set to ask:
 *   boards   companies rows { ats, token } (their list of boards)
 *   placed   company_candidates rows { note, resolved_url } the resolver
 *            placed on a system with a reader of its own
 */
export function readBoards(boards = [], placed = []) {
  const set = new Set();
  for (const b of boards) if (b?.ats && b?.token) set.add(`${String(b.ats).toLowerCase()}|${String(b.token).toLowerCase()}`);
  for (const c of placed) {
    const at = String(c?.note ?? "").match(/runs on [a-z0-9 .()-]+? at ([a-z0-9.-]+\.[a-z]{2,})/i)?.[1];
    if (at) set.add(`host|${at.toLowerCase()}`);
    try { if (c?.resolved_url && systemOfUrl(c.resolved_url)?.reader) set.add(`host|${new URL(c.resolved_url).hostname.toLowerCase()}`); } catch { /* not an address */ }
  }
  return set;
}

/** Whether a posting's address is on a board in that set. */
export function onReadBoard(p, set) {
  if (!set?.size) return false;
  for (const u of [p?.url, p?.apply_url]) {
    if (!u) continue;
    const k = boardKeyOf(u);
    if (k && set.has(k)) return true;
    try { if (set.has(`host|${new URL(u).hostname.toLowerCase()}`)) return true; } catch { /* not an address */ }
  }
  return false;
}

/**
 * Who already holds a posting, or null where nobody does:
 *   "source"  another source's row in the queue
 *   "board"   a board a known-system reader reads for this person
 *   "own"     discovery's own row from an earlier round
 */
export function holderOf(p, held, boards = null) {
  const marks = marksOf(p);
  if (marks.some((m) => held?.other?.[m] !== undefined)) return "source";
  if (onReadBoard(p, boards)) return "board";
  if (marks.some((m) => held?.own?.[m] !== undefined)) return "own";
  return null;
}

/**
 * The older way of asking (a set of addresses and a set of job keys, as
 * discover.mjs took them before): turned into the memory above, every row
 * taken for another source's.
 */
export function heldFromSets({ urls = new Set(), keys = new Set() } = {}, now = Date.now()) {
  const held = emptyHeld();
  const day = dayOf(now);
  for (const u of urls) if (u) held.other[h(`u:${u}`)] = day;
  for (const k of keys) if (k) held.other[h(`k:${k}`)] = day;
  return held;
}

/**
 * A count of what is additional kept once: a posting counted as additional
 * on one round is not counted again on the next, when a report-only run
 * meets it once more (nothing was saved, so nothing holds it). `seen` is
 * { mark: day }, kept in the run's state; entries older than the window go.
 */
export function countedBefore(p, seen, now = Date.now()) {
  const marks = marksOf(p);
  const before = marks.some((m) => seen[m] !== undefined);
  const day = dayOf(now);
  for (const m of marks) seen[m] = day;
  return before;
}
export function pruneCounted(seen, now = Date.now()) {
  const floor = dayOf(now) - 35;
  for (const [m, d] of Object.entries(seen)) if (d < floor) delete seen[m];
  return seen;
}

/**
 * What became of the postings discovery saved, per kind of source, from the
 * queue's own rows ({ source, score, status, applied_at, confirmed_at,
 * skip_reason }): saved, scored, at or above the person's bar, applied,
 * confirmed by the employer. `bar` is search_config.auto_apply_score.
 */
export function outcomes(rows, bar = null) {
  const by = {};
  for (const r of rows ?? []) {
    if (!fromDiscovery(r)) continue;
    const kind = String(r.source).slice("discover:".length) || "feed";
    const t = (by[kind] ??= { saved: 0, scored: 0, qualified: 0, applied: 0, confirmed: 0 });
    t.saved++;
    if (r.score !== null && r.score !== undefined) t.scored++;
    if (bar !== null && r.score !== null && r.score !== undefined && Number(r.score) >= Number(bar)) t.qualified++;
    if (r.applied_at) t.applied++;
    if (r.confirmed_at) t.confirmed++;
  }
  return by;
}
