#!/usr/bin/env node
// The postings found on LinkedIn, Indeed, ZipRecruiter and Monster, each
// given the one route this program may take with it (boardroute.mjs,
// docs/BOARDS.md): the employer's own application where it can be found
// without opening the board, or the person's "apply yourself" list with
// everything ready.
//
//   APPLY=true node forusers.mjs boardpass.mjs     (APPLY off: report only)
//
// For each person, with their own session:
//  - a board posting not yet sent (new, review or queued) whose employer
//    address is already on record (on the posting, or carried in a board
//    redirect held) has that address put first, under the employer's own
//    system, so the applier opens the employer's application and never the
//    board;
//  - one whose role the employer's own feed has already given us is set
//    aside as the same role (the employer's posting is the one applied to);
//  - one whose employer is known but whose role is not yet read waits for
//    that feed, 48 hours at most;
//  - a queued one with neither goes to the person's "apply yourself" list
//    (help_reason apply_yourself) with the resume written for it and the
//    answers they verified.
// Nothing here opens a page, signs in to anything, or sends an application.
// It prints counts only.
//
// The wider reading (docs/BOARDS.md, "Reaching the employer more often"),
// off unless the repository variable BOARD_WIDER is "on": a redirect read
// more widely, the same role under another listing's dress, an employer
// address named in the posting's own text, an employer known under another
// form of its name, and the employers of board postings that are not on
// file handed to the resolver (resolve.mjs). With BOARD_TENANT_LOOKUP "on"
// as well, the employer's own public list at the hiring system on record
// for it is asked for the same role (boardtenant.mjs). Switched off, the
// pass still counts what the wider reading would have found, and changes
// nothing by it.
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { employerKey, employerForms } from "./samejob.mjs";
import { BOARDS, BOARD_DOMAINS, boardOfPosting, routeFor, handoffRecord, handoffNote, WIDER_VIAS } from "./boardroute.mjs";
import { tenantIndex, tenantsFor, findAtTenants, LOOKUP_SYSTEMS } from "./boardtenant.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const APPLY = process.env.APPLY === "true";
const DAYS = Number(process.env.BOARD_DAYS || 30);
const WIDER = process.env.BOARD_WIDER === "on";
const LOOKUP = WIDER && process.env.BOARD_TENANT_LOOKUP === "on";
const LOOKUP_BUDGET = Number(process.env.BOARD_TENANT_BUDGET || 30);
const RESOLVE_NEW = Number(process.env.BOARD_RESOLVE_NEW || 25);

let ACCESS = "";
let REFRESH = "";
let EXPIRES = 0;
async function auth(body, grant) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Sign-in failed ${res.status}`);
  const j = await res.json();
  ACCESS = j.access_token;
  REFRESH = j.refresh_token;
  EXPIRES = Date.now() + (j.expires_in - 120) * 1000;
}
async function db(path, init = {}) {
  if (Date.now() > EXPIRES) await auth({ refresh_token: REFRESH }, "refresh_token");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// The addresses a board posting can carry, as the database is asked them.
const ON_BOARD = [
  `ats.in.(${BOARDS.join(",")})`,
  `source.in.(${BOARDS.join(",")})`,
  // Each board by the first label of its domains ("indeed." for all of Indeed's); boardOfPosting then decides.
  ...[...new Set(BOARDS.flatMap((b) => BOARD_DOMAINS[b].map((d) => `${d.split(".")[0]}.`)))].flatMap((h) => [`url.ilike.*${h}*`, `apply_url.ilike.*${h}*`]),
].join(",");

// Staffing firms and boards post other employers' jobs under their own
// name: there is no careers site of theirs to resolve (feeds.mjs has the same list).
const NOT_AN_EMPLOYER = /staffing|recruit|talent|personnel|jobot|cybercoders|robert half|adecco|randstad|kelly services|insight global|aerotek|teksystems|manpower|kforce|confidential|careerbuilder|ziprecruiter|indeed|linkedin|monster|glassdoor|upwork|lensa|talentify|jobs via/i;

/**
 * The employers of board postings that nothing on file knows, as rows for
 * the resolver (company_candidates): a careers address guessed from the
 * name, which the resolver follows to whatever is really there and drops
 * where it leads nowhere (feeds.mjs does the same for a feed's employers).
 */
export function employersToResolve(postings, knownForms, max = 25) {
  const out = [];
  const seen = new Set();
  for (const j of postings ?? []) {
    const name = String(j?.company ?? "").trim();
    const forms = employerForms(name);
    if (!name || !forms.length || NOT_AN_EMPLOYER.test(name)) continue;
    if (forms.some((f) => knownForms.has(f) || seen.has(f))) continue;
    const slug = forms[0];
    if (slug.length < 3 || slug.length > 30) continue;
    forms.forEach((f) => seen.add(f));
    out.push({ name, careers_url: `https://www.${slug}.com/careers`, status: "pending", note: "board: the employer of a posting found on a job board" });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * What one posting's route changes on its record (or null for nothing):
 * pure, so the checks can hold it to what is said above.
 */
export function changesFor(job, route) {
  const sameRole = route.via === "employer_posting" || route.via === "employer_posting_near";
  if (route.route === "direct" && !sameRole) {
    return { apply_url: route.url, ats: route.ats ?? null };
  }
  if (route.route === "direct" && sameRole) {
    return { status: "skipped", skip_reason: "same role on the employer's own portal: applied to there, not on the job board" };
  }
  if (route.route === "handoff" && job.status === "queued") {
    return { status: "needs_help", help_reason: "apply_yourself", last_error: handoffNote(job) };
  }
  return null;
}

/** The row kept for a posting's route (board_routes), or null where none is kept yet. */
export function routeRow(job, route, record = null) {
  const board = boardOfPosting(job);
  if (!board || route.route === "not_board") return null;
  if (route.route === "handoff" && !record) return null;
  return {
    job_id: job.id,
    board,
    route: route.route,
    via: route.via ?? null,
    direct_job_id: route.job_id ?? null,
    dest_ats: route.route === "direct" ? (route.ats ?? (route.job_id ? null : "none")) : null,
    reason: route.reason ?? null,
    handoff: route.route === "handoff" ? record : null,
    decided_at: new Date().toISOString(),
  };
}

async function main() {
  await auth({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }, "password");
  const there = await db("board_routes?select=job_id&limit=1").then(() => true, () => false);
  if (!there) {
    console.log("board routes: the table is not in this database yet (migration 20261130110000); nothing changed");
    return;
  }
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  // The press on the record (jobs.submitted_at, migration 20261129090000),
  // where this database has it: a posting pressed is never touched.
  const pressed = (await db("jobs?select=submitted_at&limit=1").then(() => true, () => false)) ? "&submitted_at=is.null" : "";
  // The posting's own text (a feed's copy of it, held already), for the
  // employer address it may name; only for the few postings looked at here.
  const cols = "id,url,apply_url,title,company,location,ats,source,status,found_at,tailored_resume";
  const openQ = (extra) => allRows(db, `jobs?status=in.(new,review,queued)${pressed}&or=(${ON_BOARD})&select=${cols}${extra}`, 20000);
  const open = (await openQ(",description:full_description").catch(() => openQ(",description")).catch(() => openQ("")))
    .filter((j) => boardOfPosting(j));
  const decided = new Map((await allRows(db, "board_routes?select=job_id,route&order=job_id.asc", 20000)).map((r) => [r.job_id, r.route]));
  // With each posting's own employment type where the database has it
  // (migration 20261129020000): part-time is not matched to full-time.
  const othersQ = (extra) => allRows(db, `jobs?found_at=gte.${encodeURIComponent(since)}&select=id,url,apply_url,title,company,location,ats,source,status,applied_at,found_at${extra}`, 40000);
  const others = (await othersQ(",employment_type").catch(() => othersQ("")))
    .filter((j) => !boardOfPosting(j));
  const firms = await allRows(db, "companies?select=name,ats,token,pod,site", 20000);
  const waiting = await allRows(db, "company_candidates?select=name,status,ats,token,pod,site", 20000).catch(() => []);
  const known = new Set([...firms, ...waiting].map((r) => employerKey(r.name)).filter(Boolean));
  const knownForms = new Set([...firms, ...waiting].flatMap((r) => employerForms(r.name)));
  // The employers' hiring systems on record: those watched, and those the resolver placed.
  const tenants = [...firms, ...waiting.filter((r) => r.status === "ok")].filter((r) => r.ats && r.token);
  const index = tenantIndex(tenants);
  const [profile] = (await db("profile?id=eq.1&select=*")) ?? [];
  const marks = await allRows(db, "review_marks?select=item,state,value&order=item.asc", 5000).catch(() => []);
  const answers = await allRows(db, "answers?confirmed=eq.true&select=question,answer,confirmed,generated,reusable,provenance&order=id.asc", 8000)
    .catch(() => allRows(db, "answers?confirmed=eq.true&select=question,answer,confirmed,generated,reusable&order=id.asc", 8000))
    .catch(() => []);

  const todo = open.filter((j) => !["direct", "handoff"].includes(decided.get(j.id)));
  // The route as it is read today, for every posting: what the wider
  // reading is measured against, and what is written while it is off.
  const plain = new Map(todo.map((j) => [j.id, routeFor(j, { others, known })]));

  // The employer's own list, asked for the same role: only with both
  // switches on, only for postings that nothing already held reaches, only
  // where a hiring system is on record for the employer.
  let finds = null;
  let lookup = null;
  const wantLookup = todo.filter((j) => routeFor(j, { others, known, wider: true, tenants, knownForms }).route !== "direct" && tenantsFor(j.company, index).length);
  if (LOOKUP && wantLookup.length) {
    const { politeClient } = await import("./cadence.mjs");
    const client = politeClient({ perHost: 1, gapMs: 600, total: 3, timeoutMs: 15_000 });
    ({ finds, tally: lookup } = await findAtTenants(wantLookup, index, client, { budget: LOOKUP_BUDGET }));
  }

  const tally = { postings: 0, byBoard: {}, direct: {}, pending: 0, handoff: 0, waitingToBeQueued: 0, changed: 0, failed: 0 };
  const wider = { direct: {}, more: 0, pendingMore: 0 };
  for (const job of todo) {
    tally.postings++;
    const board = boardOfPosting(job);
    tally.byBoard[board] = (tally.byBoard[board] ?? 0) + 1;
    const was = plain.get(job.id);
    const wide = routeFor(job, { others, known, wider: true, tenants, finds, knownForms });
    if (wide.route === "direct" && was.route !== "direct") { wider.more++; wider.direct[wide.via] = (wider.direct[wide.via] ?? 0) + 1; }
    if (wide.route === "pending" && was.route === "handoff") wider.pendingMore++;
    let route = WIDER ? wide : was;
    // A queued posting is the applier's next: it is not kept waiting for a
    // feed (the applier would only hand it off itself).
    if (route.route === "pending" && job.status === "queued") route = { route: "handoff", reason: route.reason.replace("is read before this posting is handed to the person", "has not shown this role") };
    if (route.route === "direct") tally.direct[route.via] = (tally.direct[route.via] ?? 0) + 1;
    if (route.route === "pending") tally.pending++;
    if (route.route === "handoff" && job.status !== "queued") { tally.waitingToBeQueued++; continue; }
    if (route.route === "handoff") tally.handoff++;
    const record = route.route === "handoff" ? handoffRecord(job, profile ?? {}, answers, marks) : null;
    const row = routeRow(job, route, record);
    const change = changesFor(job, route);
    if (!APPLY) continue;
    try {
      if (row) {
        await db("board_routes?on_conflict=user_id,job_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(row),
        });
      }
      if (change) {
        // Only while the posting is still where it was read: never one the
        // applier has claimed since, or one pressed.
        await db(`jobs?id=eq.${job.id}&status=eq.${job.status}${pressed}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ ...change, updated_at: new Date().toISOString() }),
        });
        tally.changed++;
      }
    } catch {
      // A way the database does not keep yet (migration 20261130200500) is
      // left for the next pass: the posting stays as it is.
      tally.failed++;
    }
  }

  // Employers of board postings that nothing on file knows: to the
  // resolver, so that their own list is read and the same role found there.
  const unknownFirms = employersToResolve(todo.filter((j) => (WIDER ? routeFor(j, { others, known, wider: true, tenants, finds, knownForms }) : plain.get(j.id)).route !== "direct"), knownForms, RESOLVE_NEW);
  let handed = 0;
  if (WIDER && APPLY && unknownFirms.length) {
    handed = await db("company_candidates?on_conflict=user_id,careers_url", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(unknownFirms),
    }).then(() => unknownFirms.length, () => 0);
  }

  console.log(`board postings not yet sent, newly looked at: ${tally.postings} ${JSON.stringify(tally.byBoard)}`);
  console.log(`  the employer's own application found, by how: ${JSON.stringify(tally.direct)}; waiting for the employer's own feed: ${tally.pending}`);
  console.log(`  to the person's apply-yourself list: ${tally.handoff}; neither, not queued yet (left as they are): ${tally.waitingToBeQueued}`);
  console.log(`  the wider reading (${WIDER ? "on" : "off: counted only, nothing changed by it"}): ${wider.more} more would reach the employer's own application ${JSON.stringify(wider.direct)}; ${wider.pendingMore} more would wait for an employer known under another form of its name`);
  console.log(`  the employer's own list at its hiring system (${LOOKUP ? "asked" : "not asked: BOARD_TENANT_LOOKUP is off"}): postings whose employer has one on record ${wantLookup.length} (systems read: ${LOOKUP_SYSTEMS.join(", ")})${lookup ? `; requests ${lookup.requests}, answered ${lookup.answered}, refused ${lookup.refused}, no answer ${lookup.failed}; the same role found ${lookup.found} ${JSON.stringify(lookup.bySystem)}, not listed ${lookup.notListed}, listed but not one job that could be told ${lookup.twoJobs}, over this pass's ceiling ${lookup.overBudget}` : ""}`);
  console.log(`  employers of board postings not on file: ${unknownFirms.length}${WIDER && APPLY ? `; handed to the resolver ${handed}` : " (not handed to the resolver: the wider reading is off, or report only)"}`);
  if (tally.failed && WIDER) console.log(`  a write was refused ${tally.failed} time(s): a way of reaching the employer (${WIDER_VIAS.join(", ")}) is kept only once migration 20261130200500 is published`);
  console.log(APPLY ? `  records changed: ${tally.changed}; writes refused: ${tally.failed}` : "  report only (APPLY is off): nothing changed");
}

if (process.env.BOARDPASS_IMPORT_ONLY !== "1") {
  main().catch((e) => {
    console.error(`boardpass failed: ${String(e?.message ?? e).slice(0, 200)}`);
    process.exit(1);
  });
}
