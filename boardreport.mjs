// Postings found on LinkedIn, Indeed, ZipRecruiter and Monster, per person,
// in counts: how many there were, how many reach the employer's own
// application (the direct route), how many were applied to that way, how
// many went to the person's "apply yourself" list, and how many were sent
// on the board itself by the board automation retired on 30 Nov 2026.
//
//   node forusers.mjs boardreport.mjs        (BOARD_DAYS, default 30)
//
// Reads only. Works before the board_routes table is published (migration
// 20261130110000): the route is then read from each posting's own record,
// the way boardpass.mjs would decide it. Counts and board names only; never
// an employer, a title, an address or an answer.
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { BOARDS, boardOf, boardOfPosting, routeFor } from "./boardroute.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAYS = Number(process.env.BOARD_DAYS || 30);

const SENT = (j) => Boolean(j.applied_at) || ["applied", "interview", "offer", "rejected"].includes(String(j.status ?? ""));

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
  for (const b of BOARDS) out[b] = { found: 0, direct: 0, directBy: {}, appliedDirect: 0, handoff: 0, handoffOpened: 0, pending: 0, neither: 0, sentOnBoard: 0, sentUnknownRoute: 0, notSentYet: 0 };
  for (const j of board) {
    const c = out[boardOfPosting(j)];
    c.found++;
    const rec = kept.get(j.id);
    // The route: the one recorded, else the one the record itself shows.
    const r = rec
      ? { route: rec.route, via: rec.via, job_id: rec.direct_job_id }
      : j.help_reason === "apply_yourself"
        ? { route: "handoff" }
        : routeFor(j, { others, known: new Set(), now: Date.parse(j.found_at ?? "") || Date.now() });
    // A hand-off read only from the record is one that has not happened.
    if (!rec && j.help_reason !== "apply_yourself" && r.route === "handoff") r.route = "neither";
    const opened = String(j.apply_url || j.url || "");
    if (r.route === "direct") {
      c.direct++;
      c.directBy[r.via] = (c.directBy[r.via] ?? 0) + 1;
      const target = r.via === "employer_posting" ? byId.get(r.job_id) ?? others.find((o) => o.id === r.job_id) : j;
      if (target && SENT(target) && !(r.via !== "employer_posting" && boardOf(opened))) c.appliedDirect++;
    } else if (r.route === "handoff") {
      c.handoff++;
      if (rec?.opened_at) c.handoffOpened++;
    } else if (r.route === "pending") c.pending++;
    else c.neither++;
    // Sent from the board's own page: the address opened was the board's.
    if (SENT(j) && boardOf(opened)) c.sentOnBoard++;
    else if (SENT(j) && r.route !== "direct") c.sentUnknownRoute++;
    if (!SENT(j)) c.notSentYet++;
  }
  return out;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const jobs = await allRows(get, `jobs?found_at=gte.${encodeURIComponent(since)}&select=id,url,apply_url,title,company,location,ats,source,status,help_reason,applied_at,found_at`, 60000);
  const routes = await allRows(get, "board_routes?select=job_id,route,via,direct_job_id,opened_at&order=job_id.asc", 20000).catch(() => null);
  const byId = new Map();
  const wanted = [...new Set((routes ?? []).map((r) => r.direct_job_id).filter(Boolean))].filter((id) => !jobs.some((j) => j.id === id));
  for (let i = 0; i < wanted.length; i += 80) {
    for (const r of await get(`jobs?id=in.(${wanted.slice(i, i + 80).join(",")})&select=id,status,applied_at`).catch(() => [])) byId.set(r.id, r);
  }
  const counts = boardCounts(jobs, routes, byId);
  console.log(`job board postings, ${DAYS} days (by when found); routes ${routes === null ? "read from each posting's record (board_routes is not in this database yet, migration 20261130110000)" : `on record: ${routes.length}`}`);
  for (const [b, c] of Object.entries(counts)) {
    if (!c.found) { console.log(`  ${b}: found 0`); continue; }
    console.log(`  ${b}: found ${c.found}; employer's own application reached ${c.direct} ${JSON.stringify(c.directBy)}, applied that way ${c.appliedDirect}; to the apply-yourself list ${c.handoff} (opened by the person ${c.handoffOpened}); waiting for the employer's feed ${c.pending}; neither yet ${c.neither}`);
    console.log(`      sent on the board's own page (the retired board automation) ${c.sentOnBoard}; sent, route not known ${c.sentUnknownRoute}; not sent yet ${c.notSentYet}`);
  }
  // Board sign-ins still stored from before the retirement: counts only.
  const accounts = await get("site_accounts?select=host,session_state").catch(() => null);
  if (Array.isArray(accounts)) {
    const onBoards = accounts.filter((a) => boardOf(`https://${String(a.host ?? "").replace(/^https?:\/\//, "")}/`));
    console.log(`board sign-ins still stored (no longer used): ${onBoards.length}; with a session saved ${onBoards.filter((a) => a.session_state != null).length}`);
  }
}

if (process.env.BOARDREPORT_IMPORT_ONLY !== "1") {
  main().catch((e) => {
    console.error(`boardreport failed: ${String(e?.message ?? e).slice(0, 200)}`);
    process.exit(1);
  });
}
