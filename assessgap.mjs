// Why assessments have no due date (and some no link) on record, and what
// the backfill from the person's own stored mail (src/lib/assessfill.ts, the
// code the assessment agent's pass runs) would fill.
//
//   node forusers.mjs assessgap.mjs        (ASSESSGAP_DAYS, default 60)
//
// Per person, from their own rows, for every assessment still open:
//   why no due date   by the first that holds: recorded at the employer's
//                     own page with no mail about the application; that mail
//                     states no deadline; the invitation is not stored; it
//                     states none in words the reader knows; it has words
//                     like a deadline the reader does not take as one
//   why no link       stored before the address behind an HTML button was
//                     kept (no links section), or kept and none is a place
//                     to go
//   the backfill      what it would fill (link, due, provider, kind, done),
//                     from where (the invitation, later mail), and a second
//                     run over the result (must fill nothing)
//
// Reads only. Counts only: never an address, a subject, a link or a word of
// any message. Runs the panel's TypeScript as it is (Node 22.18 or later).
import "./quiet.mjs";
import { since, signedIn } from "./reporting.mjs";

const LINKS_MARK = "\n\n[Links in this message]\n";
/** Words a deadline is usually said in; where they are and none is read, the reader may have missed one. */
const DEADLINE_WORDS = /\b(?:deadline|due (?:by|on|date)|expires?|expiration|no later than|within \d+|by (?:the )?end of|complete (?:it |this |the \w+ )?by|before (?:mon|tues|wednes|thurs|fri|satur|sun)day|valid for|available for|closes?)\b/i;

const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** The report's lines. Pure, given the engine's reading code (`lib`: assessfill.ts, deadline.ts), so it is tested. */
export function assessGap({ assessments = [], emails = [], profile = {}, zone = "America/New_York", now = Date.now(), days = 60, lib }) {
  const own = String(profile?.email ?? "").trim().toLowerCase();
  const mailOf = new Map((emails ?? []).map((e) => [String(e.message_id), e]));
  const open = (assessments ?? []).filter((a) => a && (a.status === "invited" || a.status === "reminded"));
  const bySource = {};
  for (const a of open) inc(bySource, String(a.source ?? "email"));
  const lines = [`assessments open, ${days} days: ${open.length} of ${(assessments ?? []).length}; by where recorded ${JSON.stringify(bySource)}; no due date ${open.filter((a) => !a.due_at).length}; no link ${open.filter((a) => !a.link).length}`];

  const related = (a, invite) => {
    const out = [];
    const seen = new Set();
    for (const e of emails ?? []) {
      if (!e || seen.has(e.message_id) || e.message_id === a.message_id) continue;
      // As the agent's pass reads them: its conversation whole; other mail about the application where its subject is about an assessment.
      const inThread = invite?.thread_id && e.thread_id === invite.thread_id;
      if (inThread || (a.job_id && e.job_id === a.job_id && lib.ABOUT_ASSESSMENT.test(String(e.subject ?? "")))) {
        seen.add(e.message_id);
        out.push(e);
      }
    }
    return out;
  };
  const noDue = {};
  const noLink = {};
  const would = {};
  const from = {};
  let again = 0;
  let portalWithMail = 0;
  for (const a of open) {
    const portal = String(a.message_id ?? "").startsWith("portal:") || a.source === "portal";
    const invite = portal ? null : mailOf.get(String(a.message_id)) ?? null;
    const rel = related(a, invite);
    const aboutIt = rel.filter((e) => e.direction !== "out" && lib.ABOUT_ASSESSMENT.test(`${e.subject ?? ""}\n${e.body ?? ""}`));
    if (portal && aboutIt.length) portalWithMail++;
    if (!a.due_at) {
      const said = (m) => lib.deadlineOf(`${m.subject ?? ""}\n${m.body ?? ""}`, new Date(Date.parse(m.received_at ?? "") || now), zone);
      const words = (m) => DEADLINE_WORDS.test(`${m.subject ?? ""}\n${String(m.body ?? "").split(LINKS_MARK)[0]}`);
      if (portal) inc(noDue, !aboutIt.length ? "recorded at the employer's page; no mail about its assessment" : aboutIt.some(said) ? "recorded at the employer's page; mail about its assessment states one (the backfill takes it)" : aboutIt.some(words) ? "recorded at the employer's page; mail about its assessment has deadline words the reader does not take" : "recorded at the employer's page; mail about its assessment states no deadline");
      else if (!invite) inc(noDue, "the invitation is not stored");
      else if (said(invite)) inc(noDue, "the invitation states one (the backfill takes it)");
      else if (aboutIt.some(said)) inc(noDue, "later mail states one (the backfill takes it)");
      else if (words(invite)) inc(noDue, "the invitation has deadline words the reader does not take");
      else inc(noDue, "the invitation states no deadline");
    }
    if (!a.link) {
      if (!invite) inc(noLink, portal ? "recorded at the employer's page with no address" : "the invitation is not stored");
      else if (!String(invite.body ?? "").includes(LINKS_MARK)) inc(noLink, "stored before links were kept (no links section): read again once from Gmail");
      else inc(noLink, "links kept; none is a place to go");
    }
    const f = lib.refill(a, invite, rel, { zone, now: new Date(now), own });
    for (const k of f.filled) inc(would, k);
    for (const [k, w] of Object.entries(f.from)) inc(from, `${k} from ${w}`);
    // Idempotent: the same pass over the record as filled fills nothing.
    const twice = lib.refill({ ...a, ...f.patch }, invite, rel, { zone, now: new Date(now), own });
    if (twice.filled.length) again++;
  }
  lines.push(`  why no due date ${JSON.stringify(noDue)}`);
  lines.push(`  why no link ${JSON.stringify(noLink)}`);
  lines.push(`  recorded at the employer's page with mail about the same application ${portalWithMail}`);
  lines.push(`  the backfill from the person's own stored mail would fill ${JSON.stringify(would)}; from ${JSON.stringify(from)}; a second run fills more (must be 0) ${again}`);
  return lines;
}

async function main() {
  process.removeAllListeners("warning");
  const days = Math.max(7, Math.min(120, Number(process.env.ASSESSGAP_DAYS || 60) || 60));
  const { all, rows, first } = await signedIn();
  const assessments = await first(
    `assessments?select=id,job_id,message_id,source,link,due_at,due_text,provider,provider_key,test_kind,kind,status,invited_at&invited_at=gte.${since(days)}&order=id.asc`,
    `assessments?select=id,job_id,message_id,link,due_at,due_text,provider,kind,status,invited_at&invited_at=gte.${since(days)}&order=id.asc`,
  );
  if (assessments === null) {
    console.log("assessments: not readable");
    return;
  }
  const cols = "message_id,thread_id,job_id,direction,from_addr,subject,body,received_at";
  const emails = [];
  const seen = new Set();
  const take = (got) => { for (const e of got ?? []) if (!seen.has(e.message_id)) { seen.add(e.message_id); emails.push(e); } };
  const ids = (xs) => xs.map((x) => `"${String(x).replace(/"/g, "")}"`).join(",");
  const mids = [...new Set(assessments.map((a) => a.message_id).filter((m) => m && !String(m).startsWith("portal:")))];
  for (let i = 0; i < mids.length; i += 40) take(await all(`emails?select=${cols}&message_id=in.(${encodeURIComponent(ids(mids.slice(i, i + 40)))})&order=id.asc`));
  const jobIds = [...new Set(assessments.map((a) => a.job_id).filter(Boolean))];
  for (let i = 0; i < jobIds.length; i += 40) take(await all(`emails?select=${cols}&job_id=in.(${jobIds.slice(i, i + 40).join(",")})&received_at=gte.${since(days + 7)}&order=id.asc`));
  const threads = [...new Set(emails.map((e) => e.thread_id).filter(Boolean))];
  for (let i = 0; i < threads.length; i += 40) take(await all(`emails?select=${cols}&thread_id=in.(${encodeURIComponent(ids(threads.slice(i, i + 40)))})&received_at=gte.${since(days + 7)}&order=id.asc`));
  const [profile] = (await rows("profile?select=email&limit=1")) ?? [];
  const [sched] = (await rows("scheduling_prefs?select=timezone&limit=1")) ?? [];
  const lib = { ...(await import("./src/lib/assessfill.ts")), ...(await import("./src/lib/deadline.ts")) };
  for (const line of assessGap({ assessments, emails, profile: profile ?? {}, zone: sched?.timezone || "America/New_York", days, lib })) console.log(line);
}

if (process.argv[1]?.endsWith("assessgap.mjs")) main().catch((e) => { console.error(`assessgap: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
