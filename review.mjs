/**
 * The independent review's questions, answered from the record (28 Nov).
 *
 * Read-only. Counts and shapes only: this repository's logs are public.
 *
 *   1. Systems nothing here reads: how many employers each holds, how many
 *      of those were found near home, and how many carry the address a
 *      reader would start from.
 *   2. Every stop called a human check, by what the record says was seen.
 *      A stop with no evidence on it is counted as such, not as a check.
 *   3. The S&P 500, MidCap 400 and SmallCap 600 against the employers on
 *      file, placed, read, and yielding a qualified posting.
 *   4. Job-alert emails: do they carry an employer's own application
 *      address, or only the board's?
 *   5. How new a posting is when found and how soon it goes, for employers
 *      read for the first time (the backfill) and for employers already
 *      being read (ongoing discovery), kept apart.
 *
 * Run by audit.yml with only=review.
 */
import "./quiet.mjs";
import { employerKey, jobKey } from "./samejob.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAY = 86_400_000;

const count = (xs, f) => { const o = {}; for (const x of xs) { const k = f(x); if (k == null) continue; o[k] = (o[k] ?? 0) + 1; } return o; };
const top = (o, n = 12) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));
const median = (xs) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const hours = (a, b) => (a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000 : NaN);
const SENT = new Set(["applied", "interview", "offer", "rejected"]);
/** Systems whose readers take employers from the resolver's note ("runs on X"), not from the list of boards. */
const READ_ANYWAY = new Set(["adp", "ukg", "jobvite", "paylocity", "oracle", "successfactors", "icims", "bamboohr", "jazzhr", "recruitee", "pinpoint", "teamtailor", "smartrecruiters", "eightfold"]);
const TAKEN = new Set(["queued", "applying", "applied", "needs_help", "interview", "offer", "rejected", "review"]);

/** What a human-check stop's own note says was seen. Exported for the checks. */
export function checkEvidence(note) {
  const n = String(note ?? "");
  if (!n.trim()) return "no note: nothing recorded about what was seen";
  if (/^SmartRecruiters asks an automated visitor/i.test(n)) return "set out by the SmartRecruiters rule, not opened";
  if (/^SmartRecruiters: held while one posting is opened/i.test(n)) return "held while one posting is opened to check";
  if (/asked for a human check on \d+ applications in the last two weeks/i.test(n)) return "set out: check established at the employer, not opened";
  if (/human check: [a-z]+/i.test(n)) return `seen: ${(n.match(/human check: ([a-z-]+(?: [a-z-]+)?)/i) ?? [])[1].toLowerCase()}`;
  if (/prove it is a person before it shows the application/i.test(n)) return "seen: a check's frame on an empty page, before any form";
  if (/after the email step|first step ran its own human check/i.test(n)) return "seen: after the first email step";
  if (/pressed submit; the portal answered with a captcha/i.test(n)) return "seen: after submit";
  if (/try again later|too many/i.test(n)) return "the portal's 'try again later', not a check";
  return "another note";
}

/**
 * Every stop put to the person, in the classes the owner asked for (28 Nov),
 * by what was recorded, never by guess. A human check is called genuine only
 * where the note says a challenge was seen; one set out by a rule names no
 * evidence on this posting and is said so; what nothing recorded is "no
 * evidence on record", not a check.
 */
export function stopClass(helpReason, note) {
  const r = String(helpReason ?? "");
  const n = String(note ?? "");
  if (r === "captcha") {
    if (/try again later|too many/i.test(n)) return "not a check: the portal's 'try again later'";
    if (/^SmartRecruiters|^[A-Za-z]+: handed to you unopened\.|asked for a human check on \d+ applications|held while one posting/i.test(n)) return "not shown on this posting: set out by an employer- or system-wide rule";
    // A check's answer field on the page and the step not taken: the field
    // is proven, its being the cause is not (a box unticked or a defect
    // here would look the same).
    if (/invisible human check|ran its own human check/i.test(n)) return "unproven: an invisible check's field present, the step refused, cause not shown";
    if (/human check: [a-z]|human check \([^)]*seen\)|answered with a captcha challenge|frame on an otherwise empty page|prove it is a person before it shows the application|after the email step the portal asks|asked for a human check/i.test(n)
      && !/rule|asked for a human check on \d+ applications|held while one posting/i.test(n)) return "genuine: a challenge was seen on this posting";
    return "no evidence on record";
  }
  if (r === "email_verification") return "ordinary email verification (a code or link to the person's mailbox)";
  if (r === "login") return /expired|session/i.test(n) ? "an expired session" : "sign-in or account (authentication)";
  if (r === "incomplete") return /refused to move past|rejected by the form|required/i.test(n) ? "a required answer missing or refused (form answers)" : "form navigation";
  if (r === "no_form") return "no form reached (navigation or selectors)";
  if (r === "error") return /browser|crash|target closed|timeout/i.test(n) ? "browser or timing" : "an implementation defect or portal error";
  if (r === "assessment") return "an assessment for the person to take";
  if (r === "unconfirmed") return "sent, no confirmation seen (never resent)";
  return r ? `other: ${r}` : "other";
}

/** An emailed job alert: the employer's own application address, or only the board's. */
export const OWN_SYSTEMS = /myworkdayjobs\.com|myworkdaysite\.com|greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|icims\.com|oraclecloud\.com|successfactors\.|jobs2web\.com|taleo\.net|eightfold\.ai|ultipro\.com|workforcenow\.adp\.com|bamboohr\.com|applytojob\.com|jobvite\.com|paylocity\.com|dayforcehcm\.com|brassring\.com|avature\.net|csod\.com/i;
export function alertLinks(body) {
  const urls = String(body ?? "").match(/https?:\/\/[^\s"'<>)\]]+/g) ?? [];
  const own = urls.filter((u) => OWN_SYSTEMS.test(u)).length;
  const board = urls.filter((u) => /linkedin\.com|indeed\.com|ziprecruiter\.com|glassdoor\.com/i.test(u)).length;
  return { urls: urls.length, own, board };
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const db = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}` } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : [];
  };
  const all = async (path, max = 60000) => {
    const out = [];
    for (let from = 0; from < max; from += 1000) {
      const rows = await db(`${path}&order=id.asc&offset=${from}&limit=1000`);
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out;
  };
  const digest = {};

  // 1. Systems nothing reads.
  try {
    const cands = await all("company_candidates?select=id,name,status,note");
    const system = (c) => (String(c.note ?? "").match(/runs on ([a-z0-9.]+)/i) ?? [])[1]?.toLowerCase();
    const origin = (c) => (String(c.note ?? "").match(/(?:^|; )(map|feed|index|crawl|seed): ([^;]*)/) ?? [])[1] ?? "not kept";
    const near = (c) => origin(c) === "map" || /feed: [^;]*near home/.test(String(c.note ?? ""));
    // ADP and UKG have readers that take their employers whatever their
    // standing (adp.mjs, ukg.mjs): those are read, not unread.
    const unread = cands.filter((c) => c.status === "failed" && system(c) && !READ_ANYWAY.has(system(c)));
    const by = {};
    for (const c of unread) {
      const s = system(c);
      by[s] ??= { employers: 0, near_home: 0, with_address: 0, by_origin: {} };
      by[s].employers++;
      if (near(c)) by[s].near_home++;
      if (/https?:\/\//.test(String(c.note ?? "")) || /(careersection|partnerid|siteid|dayforcehcm|jobvite\.com\/|paylocity|avature|csod)/i.test(String(c.note ?? ""))) by[s].with_address++;
      by[s].by_origin[origin(c)] = (by[s].by_origin[origin(c)] ?? 0) + 1;
    }
    console.log(`unread systems (${unread.length} employers): ${JSON.stringify(Object.fromEntries(Object.entries(by).sort((a, b) => b[1].employers - a[1].employers)))}`);
    const failed = cands.filter((c) => c.status === "failed" && !system(c));
    const why = (c) => { const n = String(c.note ?? ""); return /name does not resolve|could not be reached|secure connection failed/i.test(n) ? `unreachable ${(n.match(/ERR_[A-Z_]+/) ?? ["other"])[0]}` : /refused the visit/i.test(n) ? `refused ${(n.match(/HTTP (\d{3})/) ?? [])[1] ?? (n.match(/ERR_[A-Z_]+/) ?? ["other"])[0]}` : /no application system recognised/i.test(n) ? "read, no system" : /did not finish loading/i.test(n) ? "too slow" : "other"; };
    console.log(`not placed, no system named (${failed.length}): by why ${JSON.stringify(top(count(failed, why), 10))}; by origin ${JSON.stringify(top(count(failed, origin), 8))}`);
    digest.unread_systems = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.employers]));
  } catch (e) { console.log(`unread systems: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  // 2. Human checks, by evidence.
  let jobs = [];
  try {
    const since = new Date(Date.now() - 30 * DAY).toISOString();
    jobs = await all(`jobs?found_at=gte.${encodeURIComponent(since)}&select=id,company,ats,status,help_reason,last_error,found_at,posted_at,applied_at,score,attempts`);
    const checks = jobs.filter((j) => j.status === "needs_help" && j.help_reason === "captcha");
    console.log(`human checks on record, 30 days: ${checks.length}; by what was seen ${JSON.stringify(top(count(checks, (j) => checkEvidence(j.last_error)), 12))}`);
    const bySys = {};
    for (const j of checks) { const s = j.ats ?? "own site"; (bySys[s] ??= {})[checkEvidence(j.last_error)] = ((bySys[s] ??= {})[checkEvidence(j.last_error)] ?? 0) + 1; }
    for (const [s, v] of Object.entries(bySys).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))) console.log(`    ${s}: ${JSON.stringify(v)}`);
    const stops = jobs.filter((j) => j.status === "needs_help");
    console.log(`stops for the person, 30 days, by what the evidence shows (${stops.length}): ${JSON.stringify(top(count(stops, (j) => stopClass(j.help_reason, j.last_error)), 16))}`);
    digest.stops_by_evidence = top(count(stops, (j) => stopClass(j.help_reason, j.last_error)), 16);
    const other = jobs.filter((j) => j.status === "needs_help" && ["login", "email_verification", "error", "no_form", "incomplete"].includes(j.help_reason));
    console.log(`other stops for the person, 30 days, by reason and system: ${JSON.stringify(top(count(other, (j) => `${j.help_reason} / ${j.ats ?? "own site"}`), 14))}`);
    digest.checks_30d = checks.length;
    digest.checks_unopened = checks.filter((j) => /not opened|no note/.test(checkEvidence(j.last_error))).length;
  } catch (e) { console.log(`human checks: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  // 2b. The same vacancy applied to twice: one role, employer and place
  // (samejob.mjs), sent more than once in 30 days. Counted, never named.
  try {
    const since = new Date(Date.now() - 30 * DAY).toISOString();
    const sent = await all(`jobs?status=in.(applied,interview,offer,rejected)&applied_at=gte.${encodeURIComponent(since)}&select=title,company,location,url,ats,source,applied_at,last_error,attempts`);
    const byKey = new Map();
    const rowsBy = new Map();
    for (const j of sent) { const k = jobKey(j); if (k) { byKey.set(k, (byKey.get(k) ?? 0) + 1); (rowsBy.get(k) ?? rowsBy.set(k, []).get(k)).push(j); } }
    const twice = [...byKey.values()].filter((n) => n > 1);
    // Each repeat by shape: the systems and sources, hours apart, whether the
    // addresses were the same host, the days sent. No name, title or address.
    for (const rows of [...rowsBy.values()].filter((v) => v.length > 1)) {
      const t = rows.map((r) => new Date(r.applied_at).getTime()).sort((x, y) => x - y);
      const hosts = new Set(rows.map((r) => { try { return new URL(r.url).host; } catch { return "?"; } }));
      console.log(`    a repeat: ${rows.length} sent; systems ${JSON.stringify(rows.map((r) => r.ats ?? "own site"))}; sources ${JSON.stringify(rows.map((r) => r.source ?? "?"))}; ${Math.round((t[t.length - 1] - t[0]) / 3_600_000)}h apart; ${hosts.size === 1 ? "same host" : `${hosts.size} hosts`}; days ${JSON.stringify(t.map((x) => new Date(x).toISOString().slice(5, 13)))}; notes ${JSON.stringify(rows.map((r) => String(r.last_error ?? "").replace(/[^a-z ]/gi, " ").trim().split(/\s+/).slice(0, 4).join(" ")))}`);
    }
    console.log(`same vacancy sent more than once, 30 days: ${twice.length} of ${byKey.size} vacancies (${twice.reduce((a, n) => a + n - 1, 0)} extra applications); ${sent.length - [...byKey.values()].reduce((a, n) => a + n, 0)} sent without a role or employer to compare`);
    // The applier's guards: one role, employer and place (b1f92d1, 27 Nov
    // 14:17 UTC), and the record looked at again just before each claim
    // (c676c77, 27 Nov 22:54 UTC). A repeat whose later send is after the
    // second is a guard that failed; one before it is history.
    const GUARDED = Date.parse("2026-11-27T22:54:29Z");
    const after = [...rowsBy.values()].filter((v) => v.length > 1).filter((v) => v.map((r) => Date.parse(r.applied_at)).sort((x, y) => x - y).slice(1).some((t) => t > GUARDED)).length;
    console.log(`  of those, a repeat sent after both guards were in place (27 Nov 22:54 UTC): ${after}${after ? "  <- a guard failed" : ""}`);
    digest.duplicate_vacancies_30d = twice.length;
    digest.duplicate_vacancies_since_guard = after;
  } catch (e) { console.log(`duplicate applications: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  // 3. The S&P indexes.
  try {
    const { companiesIn, employerName } = await (async () => { process.env.INDEXES_IMPORT_ONLY = "1"; return import("./indexes.mjs"); })();
    const page = async (title) => {
      const r = await fetch(`https://en.wikipedia.org/w/api.php?action=parse&format=json&prop=text&redirects=1&page=${encodeURIComponent(title)}`, { headers: { "User-Agent": "ApplyNow/1.0 (job search tool; reads index constituent lists)" } });
      const j = await r.json();
      return j?.parse?.text?.["*"] ?? "";
    };
    const cands = await all("company_candidates?select=id,name,status,ats,note");
    const companies = await all("companies?select=id,name,ats");
    const candBy = new Map(); for (const c of cands) { const k = employerKey(c.name); if (k) (candBy.get(k) ?? candBy.set(k, []).get(k)).push(c); }
    const readBy = new Map(); for (const c of companies) { const k = employerKey(c.name); if (k) (readBy.get(k) ?? readBy.set(k, []).get(k)).push(c); }
    const qualBy = new Set(jobs.filter((j) => TAKEN.has(j.status)).map((j) => employerKey(j.company)));
    const dupCand = [...candBy.values()].filter((v) => v.length > 1).length;
    const dupRead = [...readBy.values()].filter((v) => v.length > 1).length;
    console.log(`catalogue duplicates by employer name: ${dupCand} names held more than once on file; ${dupRead} employers read under more than one board`);
    for (const title of ["List of S&P 500 companies", "List of S&P 400 companies", "List of S&P 600 companies"]) {
      const list = companiesIn(await page(title));
      const keys = list.map((c) => employerKey(employerName(c.name))).filter(Boolean);
      const onFile = keys.filter((k) => candBy.has(k) || readBy.has(k));
      const read = keys.filter((k) => readBy.has(k));
      const runsOn = (k) => ((candBy.get(k) ?? []).map((c) => (String(c.note ?? "").match(/runs on ([a-z0-9]+)/i) ?? [])[1]?.toLowerCase()).find(Boolean));
      // Read by a system's own reader, from the resolver's note: read, not "placed but not read".
      const ownReader = keys.filter((k) => !readBy.has(k) && READ_ANYWAY.has(runsOn(k) ?? ""));
      const placedNotRead = keys.filter((k) => !readBy.has(k) && !READ_ANYWAY.has(runsOn(k) ?? "") && (candBy.get(k) ?? []).some((c) => c.status === "ok"));
      const failedK = keys.filter((k) => !readBy.has(k) && (candBy.get(k) ?? []).length && (candBy.get(k) ?? []).every((c) => c.status === "failed"));
      const qual = keys.filter((k) => qualBy.has(k));
      console.log(`${title.replace("List of ", "")}: ${keys.length} listed; on file ${onFile.length}; lists read ${read.length} (and ${ownReader.length} more by a system's own reader); placed but not read ${placedNotRead.length}; not placed ${failedK.length}; missing ${keys.length - onFile.length}; with a qualified posting in 30 days ${qual.length}`);
      // Placed but not read: on which system the resolver placed them, so
      // the reason is the system's (no reader, an account wall) or ours.
      console.log(`  placed but not read, by the system placed on: ${JSON.stringify(top(count(placedNotRead, (k) => (candBy.get(k) ?? []).find((c) => c.status === "ok")?.ats ?? "none named"), 12))}`);
      const said = (n) => { const t = String(n ?? ""); const on = t.match(/runs on ([a-z0-9]+)/i); return on ? `runs on ${on[1].toLowerCase()}` : /list not read/i.test(t) ? "list not read" : /jsonld|job ?posting|own site|careers page/i.test(t) ? "own site" : t ? "another note" : "no note"; };
      console.log(`  of those with no system named, by the resolver's note: ${JSON.stringify(top(count(placedNotRead.filter((k) => !(candBy.get(k) ?? []).find((c) => c.status === "ok")?.ats), (k) => said((candBy.get(k) ?? []).find((c) => c.status === "ok")?.note)), 12))}`);
      digest[title.match(/S&P \d+/)[0].replace(/\W/g, "")] = { listed: keys.length, read: read.length, qualified: qual.length };
    }
  } catch (e) { console.log(`S&P coverage: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  // 3b. Each other person's list of boards against the owner's: every board
  // the owner's list gains is meant to be copied into everyone's (the panel's
  // tick calls catalogue_sync, and ignores its failure). Owner's round only.
  if (!process.env.AP_ACT_AS) {
    try {
      const keyOf = (c) => `${c.ats}|${String(c.token ?? "").toLowerCase()}|${String(c.site ?? "").toLowerCase()}`;
      const mineRows = await all("companies?enabled=not.is.false&select=id,ats,token,site,created_at");
      const mine = mineRows.map(keyOf);
      process.env.FORUSERS_IMPORT_ONLY = "1";
      const { others } = await import("./forusers.mjs");
      let n = 0;
      for (const who of await others()) {
        n++;
        const theirs = new Set();
        for (let from = 0; from < 60000; from += 1000) {
          const res = await fetch(`${SUPABASE_URL}/rest/v1/companies?select=id,ats,token,site&order=id.asc&offset=${from}&limit=1000`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ACCESS}`, "x-act-as": who } });
          if (!res.ok) throw new Error(`DB ${res.status}`);
          const rows = await res.json();
          for (const r of rows) theirs.add(keyOf(r));
          if (rows.length < 1000) break;
        }
        const missing = mineRows.filter((r) => !theirs.has(keyOf(r)));
        const lacking = missing.length;
        if (lacking) {
          const days = missing.map((r) => String(r.created_at ?? "").slice(5, 16)).sort();
          console.log(`  what they lack, by system: ${JSON.stringify(top(count(missing, (r) => r.ats), 10))}; added to the owner's list ${days[0]} to ${days[days.length - 1]}; with no token ${missing.filter((r) => !r.token).length}`);
        }
        console.log(`boards: another person (${n}) has ${theirs.size}; of the owner's ${mine.length} switched on, they lack ${lacking}${lacking ? "  <- the copy into their list is behind" : ""}`);
        digest[`boards_lacking_person_${n}`] = lacking;
      }
    } catch (e) { console.log(`boards against the owner's: not read (${String(e?.message ?? e).slice(0, 60)})`); }
  }

  // 4. Job-alert emails.
  try {
    const since = new Date(Date.now() - 60 * DAY).toISOString();
    const mails = await all(`emails?received_at=gte.${encodeURIComponent(since)}&from_addr=ilike.*linkedin*&select=id,from_addr,body`, 4000)
      .then(async (a) => a.concat(await all(`emails?received_at=gte.${encodeURIComponent(since)}&from_addr=ilike.*indeed*&select=id,from_addr,body`, 4000)))
      .then(async (a) => a.concat(await all(`emails?received_at=gte.${encodeURIComponent(since)}&from_addr=ilike.*ziprecruiter*&select=id,from_addr,body`, 4000)));
    const board = (m) => (/linkedin/i.test(m.from_addr) ? "linkedin" : /indeed/i.test(m.from_addr) ? "indeed" : "ziprecruiter");
    const res = {};
    for (const m of mails) {
      const l = alertLinks(m.body);
      const r = (res[board(m)] ??= { mails: 0, with_body: 0, with_own_link: 0, own_links: 0, board_links: 0 });
      r.mails++; if (m.body) r.with_body++; if (l.own) r.with_own_link++; r.own_links += l.own; r.board_links += l.board;
    }
    console.log(`job-alert mail, 60 days: ${JSON.stringify(res)}`);
    digest.alert_mail = res;
  } catch (e) { console.log(`job-alert mail: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  // 5. Fresh and backfill, kept apart.
  try {
    const firstSeen = new Map();
    for (const j of await all("jobs?select=company,found_at", 80000)) { const k = employerKey(j.company); const t = new Date(j.found_at ?? 0).getTime(); if (k && (!firstSeen.has(k) || t < firstSeen.get(k))) firstSeen.set(k, t); }
    const recent = jobs.filter((j) => TAKEN.has(j.status) && Date.now() - new Date(j.found_at).getTime() < 14 * DAY);
    const ongoing = (j) => (firstSeen.get(employerKey(j.company)) ?? Infinity) < new Date(j.found_at).getTime() - DAY;
    for (const [name, set] of [["backfill (employer's first reading)", recent.filter((j) => !ongoing(j))], ["ongoing (employer already read)", recent.filter(ongoing)]]) {
      const dated = set.filter((j) => j.posted_at);
      const sent = set.filter((j) => SENT.has(j.status) && j.applied_at);
      console.log(`${name}, 14 days: ${set.length} qualified; posted to found ${Math.round(median(dated.map((j) => hours(j.posted_at, j.found_at))) ?? NaN)}h median (${dated.length} dated); found to sent ${Math.round(median(sent.map((j) => hours(j.found_at, j.applied_at))) ?? NaN)}h median (${sent.length} sent); found within a day of posting ${dated.length ? Math.round((100 * dated.filter((j) => hours(j.posted_at, j.found_at) < 24).length) / dated.length) : "-"}%`);
    }
    // Where the ongoing lag comes from: by system, and how many of those
    // postings were already old the day the employer was first read.
    {
      const on = recent.filter(ongoing).filter((j) => j.posted_at);
      const bySys = {};
      for (const j of on) (bySys[j.ats ?? "own site"] ??= []).push(hours(j.posted_at, j.found_at));
      console.log(`  ongoing, posted to found, by system: ${JSON.stringify(Object.fromEntries(Object.entries(bySys).map(([k, v]) => [k, { n: v.length, median_h: Math.round(median(v) ?? NaN), under_a_day: v.filter((h) => h < 24).length }])))}`);
      const olderThanEmployer = on.filter((j) => new Date(j.posted_at).getTime() < (firstSeen.get(employerKey(j.company)) ?? 0)).length;
      console.log(`  ongoing postings that were up before the employer was first read: ${olderThanEmployer} of ${on.length} (found late because they came into reach or into the titles later, not because the reader was slow)`);
    }
    const waiting = jobs.filter((j) => j.status === "queued");
    console.log(`queued now: ${waiting.length}; by age since posted ${JSON.stringify(count(waiting, (j) => { const h = hours(j.posted_at, new Date().toISOString()); return !Number.isFinite(h) ? "undated" : h < 48 ? "under 2 days" : h < 168 ? "2-7 days" : "over a week"; }))}`);
  } catch (e) { console.log(`freshness: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  // 6. Does Workday list an employer's newest postings first when nothing is
  //    searched for? If so, one page per employer per round catches every
  //    new posting whatever its title, where the title search reaches each
  //    title only once in several days. Shapes only: no employer is named.
  if (!process.env.AP_ACT_AS) try {
    const wd = (await db("companies?ats=eq.workday&enabled=eq.true&select=token,pod,site&order=last_pulled.desc.nullslast&limit=12")) ?? [];
    const daysOf = (s) => { const m = String(s ?? "").toLowerCase().match(/(today|yesterday|(\d+)(\+)?\s+days?\s+ago)/); return !m ? null : m[1] === "today" ? 0 : m[1] === "yesterday" ? 1 : Number(m[2]) + (m[3] ? 1 : 0); };
    const res = [];
    for (const c of wd.filter((c) => c.site).slice(0, 10)) {
      try {
        const r = await fetch(`https://${c.token}.${c.pod ?? "wd1"}.myworkdayjobs.com/wday/cxs/${c.token}/${c.site}/jobs`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: "" }), signal: AbortSignal.timeout(15_000) });
        if (!r.ok) { res.push({ status: r.status }); continue; }
        const j = await r.json();
        const days = (j.jobPostings ?? []).map((p) => daysOf(p.postedOn)).filter((d) => d != null);
        const inOrder = days.every((d, i) => i === 0 || d >= days[i - 1]);
        res.push({ total: j.total ?? null, page: days.length, newest_first: inOrder, within_4_days: days.filter((d) => d <= 4).length, oldest_on_page: days.length ? Math.max(...days) : null });
      } catch (e) { res.push({ failed: String(e?.name ?? "error").slice(0, 20) }); }
    }
    console.log(`Workday, the first page with nothing searched, ${res.length} employers: ${JSON.stringify(res)}`);
    digest.workday_newest_first = res.filter((r) => r.newest_first).length + " of " + res.filter((r) => r.page).length;
  } catch (e) { console.log(`Workday order: not read (${String(e?.message ?? e).slice(0, 60)})`); }

  console.log(`REVIEW ${process.env.AP_ACT_AS ? "another person" : "owner"}: ${JSON.stringify(digest)}`);
}

if (process.env.REVIEW_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`review failed: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
