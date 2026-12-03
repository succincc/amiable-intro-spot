// Postings found on LinkedIn, Indeed, ZipRecruiter, Monster and Glassdoor,
// per person, in counts. For each board: how many were found; how many
// reach the employer's own application (the direct route), by how; how many
// were applied to that way; how many were handed to the person; how many of
// those the person opened; and how many the person applied to themselves.
//
//   node forusers.mjs boardreport.mjs        (BOARD_DAYS, default 30)
//
// Two things are kept apart in what it prints, as in the code
// (boardroute.mjs) and docs/BOARDS.md:
//   - submission on a board's own page: unsupported on every board, and
//     there is no code for it. What the automation removed on 30 Nov 2026
//     sent that way earlier in the window is counted, as history;
//   - integrations that work: ZipRecruiter's own read-only search, with its
//     two switches and how the endpoint answered each time it was asked.
//
// Reads only. Works before the board_routes table is published (migration
// 20261130110000): the route is then read from each posting's own record,
// the way boardpass.mjs would decide it. Counts and board names only; never
// an employer, a title, an address or an answer.
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { BOARDS, BOARD_SUBMISSION, integrationsOf, boardOf, boardOfHost, boardOfPosting, routeFor } from "./boardroute.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAYS = Number(process.env.BOARD_DAYS || 30);

const SENT = (j) => Boolean(j.applied_at) || ["applied", "interview", "offer", "rejected"].includes(String(j.status ?? ""));

// The mark that an application was sent by the person, not by this
// program. The panel has written its own words on such a posting since 2.0
// (journey.server.ts recordHandled); a column that says the same is read
// where the database has one, under whichever of these names it is given.
export const BY_HAND_COLUMNS = {
  who: ["sent_by", "applied_by", "submitted_by", "pressed_by", "applied_via", "sent_via", "submitted_via"],
  flag: ["by_hand", "applied_by_hand", "sent_by_hand", "hand_applied", "by_person", "sent_by_person", "applied_by_person"],
  when: ["hand_applied_at", "by_hand_at", "applied_by_hand_at", "person_applied_at", "sent_by_person_at"],
};
const BY_HAND_WORDS = /^(the )?(person|human|candidate|hand|by[ _-]?hand|manual|manually|self|owner|user)$/i;
const BY_HAND_NOTE = /^Applied by the person in their own browser\./;

/** Whether a posting's own record says the person sent it themselves. Reads whatever of the mark is there; absent, false. */
export function sentByPerson(j) {
  if (!j) return false;
  if (BY_HAND_COLUMNS.who.some((k) => BY_HAND_WORDS.test(String(j[k] ?? "").trim()))) return true;
  if (BY_HAND_COLUMNS.flag.some((k) => j[k] === true)) return true;
  if (BY_HAND_COLUMNS.when.some((k) => j[k] !== null && j[k] !== undefined && String(j[k]).trim() !== "")) return true;
  return BY_HAND_NOTE.test(String(j.last_error ?? ""));
}

/** The by-hand columns a jobs row has, from one row's own names. */
export function byHandColumnsIn(names) {
  const have = new Set(names ?? []);
  return [...BY_HAND_COLUMNS.who, ...BY_HAND_COLUMNS.flag, ...BY_HAND_COLUMNS.when].filter((k) => have.has(k));
}

/**
 * The counts for one person, from their postings in the window (`jobs`, with
 * the board ones among them), every posting of theirs that a board posting
 * may have been routed to (`byId`), and the routes on record (`routes`, or
 * null where the table is not there).
 */
export function boardCounts(jobs, routes = null, byId = new Map()) {
  const board = jobs.filter((j) => boardOfPosting(j));
  const others = jobs.filter((j) => !boardOfPosting(j));
  const kept = new Map((routes ?? []).map((r) => [r.job_id, r]));
  const out = {};
  for (const b of BOARDS) out[b] = { found: 0, direct: 0, directBy: {}, appliedDirect: 0, appliedDirectByPerson: 0, handoff: 0, handoffOpened: 0, appliedByPerson: 0, setAsideByPerson: 0, pending: 0, neither: 0, sentOnBoard: 0, sentUnknownRoute: 0, notSentYet: 0 };
  for (const j of board) {
    const c = out[boardOfPosting(j)];
    c.found++;
    const rec = kept.get(j.id);
    const opened = String(j.apply_url || j.url || "");
    // The person's own word that they applied (on the board, by hand).
    const byHand = SENT(j) && sentByPerson(j);
    // The route: the one recorded, else the one the record itself shows.
    const r = rec
      ? { route: rec.route, via: rec.via, job_id: rec.direct_job_id }
      : j.help_reason === "apply_yourself" || (byHand && boardOf(opened))
        ? { route: "handoff" }
        : routeFor(j, { others, known: new Set(), now: Date.parse(j.found_at ?? "") || Date.now() });
    // A hand-off read only from the record is one that has not happened.
    if (!rec && j.help_reason !== "apply_yourself" && !byHand && r.route === "handoff") r.route = "neither";
    if (r.route === "direct") {
      c.direct++;
      c.directBy[r.via] = (c.directBy[r.via] ?? 0) + 1;
      const target = r.job_id ? byId.get(r.job_id) ?? others.find((o) => o.id === r.job_id) : j;
      // Sent at the employer's own application: by this program, or by the
      // person themselves there (a human check or a sign-in only they could pass).
      if (target && SENT(target) && !(!r.job_id && boardOf(opened))) (sentByPerson(target) ? c.appliedDirectByPerson++ : c.appliedDirect++);
    } else if (r.route === "handoff") {
      c.handoff++;
      if (rec?.opened_at) c.handoffOpened++;
      if (byHand) c.appliedByPerson++;
      if (String(j.status ?? "") === "skipped" && /the person chose not to apply/.test(String(j.skip_reason ?? ""))) c.setAsideByPerson++;
    } else if (r.route === "pending") c.pending++;
    else c.neither++;
    // Sent from the board's own page by this program: the address opened was
    // the board's, and the person did not say they sent it. Only the
    // automation removed on 30 Nov 2026 ever did that.
    if (SENT(j) && !byHand && boardOf(opened)) c.sentOnBoard++;
    else if (SENT(j) && !byHand && r.route !== "direct") c.sentUnknownRoute++;
    // Still open: not sent, and not set aside (as the same role as the employer's own posting, or by the person).
    if (!SENT(j) && ["new", "review", "queued", "applying", "needs_help"].includes(String(j.status ?? ""))) c.notSentYet++;
  }
  return out;
}

/** How a board's own search answered, from the person's record of asks (board_search_log): counts by answer, and the last one. */
export function searchTally(rows, now = Date.now()) {
  const by = {};
  let last = null;
  for (const r of rows ?? []) {
    by[r.outcome] = (by[r.outcome] ?? 0) + 1;
    if (!last || Date.parse(r.at) > Date.parse(last.at)) last = r;
  }
  return { asks: (rows ?? []).length, by, last: last ? { outcome: last.outcome, daysAgo: Math.max(0, Math.round((now - Date.parse(last.at)) / 86_400_000)) } : null };
}

/**
 * Per-member and per-board coverage summary. Keeps member identities anonymous
 * (keyed by caller-supplied memberKey/index) and never emits employer or title text.
 */
export function memberBoardSummary(memberRecords = [], now = Date.now()) {
  const perMember = [];
  const byBoard = {};
  for (const b of BOARDS) {
    byBoard[b] = { found: 0, direct: 0, appliedDirect: 0, appliedDirectByPerson: 0, handoff: 0, appliedByPerson: 0, unresolved: 0, sentOnBoard: 0 };
  }
  for (let i = 0; i < (memberRecords ?? []).length; i++) {
    const rec = memberRecords[i] ?? {};
    const boards = boardCounts(rec.jobs ?? [], rec.routes ?? null, rec.byId ?? new Map());
    const totals = { found: 0, direct: 0, appliedDirect: 0, appliedDirectByPerson: 0, handoff: 0, appliedByPerson: 0, unresolved: 0, sentOnBoard: 0 };
    for (const b of BOARDS) {
      const c = boards[b];
      const unresolved = c.pending + c.neither;
      totals.found += c.found;
      totals.direct += c.direct;
      totals.appliedDirect += c.appliedDirect;
      totals.appliedDirectByPerson += c.appliedDirectByPerson;
      totals.handoff += c.handoff;
      totals.appliedByPerson += c.appliedByPerson;
      totals.unresolved += unresolved;
      totals.sentOnBoard += c.sentOnBoard;
      byBoard[b].found += c.found;
      byBoard[b].direct += c.direct;
      byBoard[b].appliedDirect += c.appliedDirect;
      byBoard[b].appliedDirectByPerson += c.appliedDirectByPerson;
      byBoard[b].handoff += c.handoff;
      byBoard[b].appliedByPerson += c.appliedByPerson;
      byBoard[b].unresolved += unresolved;
      byBoard[b].sentOnBoard += c.sentOnBoard;
    }
    perMember.push({
      memberKey: rec.memberKey ?? `member_${i + 1}`,
      boards,
      totals,
      search: searchTally(rec.searchLog ?? [], now),
    });
  }
  return { members: perMember.length, byBoard, perMember };
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  // Which of the by-hand columns this database has, from one row's own names.
  const [one] = await get("jobs?select=*&limit=1").catch(() => []);
  const marks = byHandColumnsIn(Object.keys(one ?? {}));
  const cols = ["id", "url", "apply_url", "title", "company", "location", "ats", "source", "status", "help_reason", "skip_reason", "last_error", "applied_at", "found_at", ...marks].join(",");
  const jobs = await allRows(get, `jobs?found_at=gte.${encodeURIComponent(since)}&select=${cols}`, 60000);
  const routes = await allRows(get, "board_routes?select=job_id,route,via,direct_job_id,opened_at&order=job_id.asc", 20000).catch(() => null);
  const byId = new Map();
  const wanted = [...new Set((routes ?? []).map((r) => r.direct_job_id).filter(Boolean))].filter((id) => !jobs.some((j) => j.id === id));
  for (let i = 0; i < wanted.length; i += 80) {
    for (const r of await get(`jobs?id=in.(${wanted.slice(i, i + 80).join(",")})&select=${["id", "status", "applied_at", "last_error", ...marks].join(",")}`).catch(() => [])) byId.set(r.id, r);
  }
  const counts = boardCounts(jobs, routes, byId);
  console.log(`job board postings, ${DAYS} days (by when found); routes ${routes === null ? "read from each posting's record (board_routes is not in this database yet, migration 20261130110000)" : `on record: ${routes.length}`}; the person's own "I applied" read from ${marks.length ? `${marks.length} column(s) of the posting and its note` : "the posting's note (no by-hand column in this database)"}`);
  for (const [b, c] of Object.entries(counts)) {
    if (!c.found) { console.log(`  ${b}: found 0`); continue; }
    console.log(`  ${b}: found ${c.found}; employer's own application reached ${c.direct} ${JSON.stringify(c.directBy)}, applied that way ${c.appliedDirect} (and ${c.appliedDirectByPerson} by the person themselves, at the employer); handed to the person ${c.handoff} (opened by the person ${c.handoffOpened}, applied by the person ${c.appliedByPerson}, set aside by the person ${c.setAsideByPerson}); waiting for the employer's feed ${c.pending}; neither yet ${c.neither}; still open ${c.notSentYet}`);
  }
  // 1. Submission on a board's own page: unsupported, everywhere.
  const all = Object.values(counts);
  const sum = (k) => all.reduce((n, c) => n + c[k], 0);
  console.log(`submission on a job board's own page: ${BOARD_SUBMISSION} on every board (${BOARDS.join(", ")}): there is no code for it. Sent that way in this window by the automation removed on 30 Nov 2026: ${sum("sentOnBoard")}; sent, route not known: ${sum("sentUnknownRoute")}`);
  // 2. What does work with a board: each integration, its switches, and how it answered.
  const [cfg] = await get("search_config?id=eq.1&select=sources").catch(() => []);
  const mine = Array.isArray(cfg?.sources) && cfg.sources.map((s) => String(s).toLowerCase()).includes("ziprecruiter");
  const log = await allRows(get, `board_search_log?board=eq.ziprecruiter&at=gte.${encodeURIComponent(since)}&select=at,outcome&order=id.asc`, 5000).catch(() => null);
  for (const b of BOARDS) {
    const works = integrationsOf(b);
    if (!works.length) continue;
    const t = searchTally(log ?? []);
    console.log(`integration that works, ${b}: its own read-only search (employers' names only; nothing applied to on ${b}). Switches: this person's ${mine ? "on" : "off"}, the owner's ${process.env.ZIPRECRUITER === "on" ? "on" : process.env.ZIPRECRUITER === undefined ? "not given to this report" : "off"}. Asked in ${DAYS} days: ${log === null ? "no record (board_search_log is not in this database yet, migration 20261130200500)" : `${t.asks} ${JSON.stringify(t.by)}${t.last ? `; last answer ${t.last.outcome}, ${t.last.daysAgo} day(s) ago` : ""}`}`);
  }
  console.log(`integrations on the other boards: none (${BOARDS.filter((b) => !integrationsOf(b).length).join(", ")}); Indeed's connector programme is an option for the owner, not applied for (docs/BOARDS.md)`);
  // Board sign-ins still stored from before their removal: counts only.
  const accounts = await get("site_accounts?select=host,session_state").catch(() => null);
  if (Array.isArray(accounts)) {
    const onBoards = accounts.filter((a) => boardOfHost(a.host));
    console.log(`job board sign-ins still stored: ${onBoards.length}; with a session saved ${onBoards.filter((a) => a.session_state != null).length}${onBoards.length ? " (removed for everyone when migration 20261130200000 is published)" : " (none: removed, and refused by the database once migration 20261130200000 is published)"}`);
  }
}

if (process.env.BOARDREPORT_IMPORT_ONLY !== "1") {
  main().catch((e) => {
    console.error(`boardreport failed: ${String(e?.message ?? e).slice(0, 200)}`);
    process.exit(1);
  });
}
