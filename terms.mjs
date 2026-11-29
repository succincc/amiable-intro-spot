/**
 * Places this program never reads, because their own terms forbid a program
 * to: whatever a robots file allows, whoever adds the address as a source,
 * and whatever a page links to.
 *
 * A robots file says what a crawler may fetch; terms of use say what a
 * visitor has agreed to. The discovery reader (discover.mjs) keeps to both.
 * Each entry says what the terms say and when they were read, so the list
 * can be checked and changed by someone who has read them since:
 *
 *   - the four major job boards, and Glassdoor: no sign-in, no page opened,
 *     no search read (docs/BOARDS.md has the sources; boardroute.mjs decides
 *     what may be done with a posting already learned of); two aggregators
 *     whose terms were not read here are left unread as well;
 *   - search engines' result pages: never scraped;
 *   - NEOGOV's sites (governmentjobs.com, schooljobs.com): its terms of use
 *     forbid any "page-scrape", "robot", "spider" or other automatic device
 *     or process to access, acquire, copy or monitor any portion of the
 *     services, and versions of them name the public career pages under
 *     governmentjobs.com/careers, viewable without signing in, expressly
 *     (read 29 Nov 2026 through a search engine's copy of the pages: the
 *     build machine could not reach the site). Its per-agency feed
 *     (SearchEngine/JobsFeed) is part of the same services, so it is not
 *     read either. A government employer on NEOGOV is reached through the
 *     person themselves, or once the employer or NEOGOV says in writing
 *     that a program may read it (then the entry goes, with that noted).
 *
 * Pure: an address in, a reason or null out.
 */
import { boardOf } from "./boardroute.mjs";

/** [who, test of the host, test of the path or null, the reason in a few words] */
export const NEVER_READ = [
  ["neogov", /(^|\.)(governmentjobs\.com|schooljobs\.com|neogov\.com|neogov\.net)$/i, null, "its terms forbid programs"],
  ["glassdoor", /(^|\.)glassdoor\.(com|ca|co\.uk|de|fr|ie|nl|com\.au|co\.in)$/i, null, "a job board that forbids programs"],
  // Left unread without their terms having been read here: an aggregator's
  // postings are other sites' postings, and the safe side of not knowing is not to read.
  ["careerbuilder", /(^|\.)careerbuilder\.(com|ca|co\.uk)$/i, null, "an aggregator's site, not read"],
  ["simplyhired", /(^|\.)simplyhired\.(com|ca|co\.uk)$/i, null, "an aggregator's site, not read"],
  ["search results", /(^|\.)(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|search\.yahoo\.com|yandex\.(com|ru)|baidu\.com)$/i, /^\/(search|url|webhp|images|html)?(\/|\?|$)/i, "a search engine's results are never scraped"],
];

/**
 * Why an address is never read, or null where nothing here forbids it:
 * { who, why }. The four major boards answer through boardroute.mjs's own
 * list, so there is one list of them.
 */
export function neverRead(raw) {
  let u;
  try { u = new URL(String(raw ?? "").trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const board = boardOf(u.href);
  if (board) return { who: board, why: "a job board that forbids programs" };
  const host = u.hostname.toLowerCase();
  for (const [who, hostRe, pathRe, why] of NEVER_READ) {
    if (hostRe.test(host) && (!pathRe || pathRe.test(u.pathname + u.search))) return { who, why };
  }
  return null;
}
