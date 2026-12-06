import { toJobQueueRow } from "./activation.mjs";

/**
 * Ingest unified, qualified, direct-ATS opportunities into ApplyNow's existing
 * `public.jobs` table per active member (`status: "new"`, deduplicated by
 * `on_conflict=user_id,url`) so they flow automatically through the certified
 * scorer -> tailor -> autonomous applier -> Question Zero 2.0 -> evidence pipeline.
 *
 * Rechecks START/STOP (`checkAutopilot`) before writing, defers excess items
 * above `maxPerMember` into `deferredByMember` (never silently dropped), and
 * reports `ackedMembers` so scheduler delivery state is acknowledged only after
 * successful persistence.
 */
/** A database refusal as its status and the database's own code ("400 23505", "400 PGRST204 employment_type"); no values. */
export function refusalCode(e) {
  const m = String(e?.message ?? e ?? "").match(/^DB (\d{3}): ([\s\S]*)$/);
  if (!m) return "no answer";
  let code = "";
  let col = "";
  try {
    const j = JSON.parse(m[2]);
    code = String(j?.code ?? "");
    const msg = String(j?.message ?? "");
    col = msg.match(/find the '([a-z_]+)' column/i)?.[1] ?? msg.match(/column (?:[a-z_]+\.)?"?([a-z_]+)"? (?:of relation [a-z_"]+ )?does not exist/i)?.[1] ?? msg.match(/violates (?:check|not-null|unique|foreign key) constraint "([a-z0-9_]+)"/i)?.[1] ?? "";
  } catch { code = ""; }
  return [m[1], code, col].filter(Boolean).join(" ").slice(0, 60);
}

export async function ingestUnifiedJobsToQueue({
  perMemberUnified,
  db,
  apply = false,
  maxPerMember = 100,
  checkAutopilot = null,
} = {}) {
  const summary = {
    membersProcessed: 0,
    membersStoppedMidRun: 0,
    rowsPrepared: 0,
    rowsInserted: 0,
    rowsDeferred: 0,
    errors: 0,
    errorCodes: {},
    rowCodes: {},
    ackedMembers: new Set(),
    deferredByMember: new Map(),
    byMember: {},
  };
  for (const [memberId, items] of perMemberUnified.entries()) {
    if (typeof checkAutopilot === "function") {
      const stillOn = await checkAutopilot(memberId).catch(() => false);
      if (!stillOn) {
        summary.membersStoppedMidRun++;
        summary.byMember[memberId] = { prepared: 0, inserted: 0, deferred: 0, stopped: true };
        continue;
      }
    }
    const rows = [];
    const deferred = [];
    for (const item of items ?? []) {
      const row = toJobQueueRow(item);
      if (!row) continue;
      if (rows.length < maxPerMember) rows.push(row);
      else deferred.push(item);
    }
    if (deferred.length) {
      summary.deferredByMember.set(memberId, deferred);
      summary.rowsDeferred += deferred.length;
    }
    summary.membersProcessed++;
    summary.rowsPrepared += rows.length;
    let inserted = 0;
    let hadError = false;
    if (apply && rows.length) {
      const actHeaders = memberId && memberId !== "owner" ? { "x-act-as": memberId } : {};
      for (let i = 0; i < rows.length; i += 50) {
        try {
          const got = await db("jobs?on_conflict=user_id,url&select=id", {
            method: "POST",
            headers: { ...actHeaders, Prefer: "resolution=ignore-duplicates,return=representation" },
            body: JSON.stringify(rows.slice(i, i + 50)),
          });
          inserted += Array.isArray(got) ? got.length : 0;
        } catch (e) {
          // 6 Dec 2026 (the first run with a Jooble key: prepared 200, inserted 0, errors 4, and no reason anywhere): the
          // database's own code for the refusal, never a row's values, and the batch tried again a row at a time, so
          // one row the table refuses no longer keeps the other forty-nine out of the member's queue.
          summary.errors++;
          const why = refusalCode(e);
          summary.errorCodes[why] = (summary.errorCodes[why] ?? 0) + 1;
          const left = [];
          for (const row of rows.slice(i, i + 50)) {
            try {
              const one = await db("jobs?on_conflict=user_id,url&select=id", {
                method: "POST",
                headers: { ...actHeaders, Prefer: "resolution=ignore-duplicates,return=representation" },
                body: JSON.stringify([row]),
              });
              inserted += Array.isArray(one) ? one.length : 0;
            } catch (e1) {
              const w1 = refusalCode(e1);
              summary.rowCodes[w1] = (summary.rowCodes[w1] ?? 0) + 1;
              left.push(row);
            }
          }
          if (left.length) {
            hadError = true;
            // Keep the rows still refused in the deferred queue so nothing is lost silently
            const prevDef = summary.deferredByMember.get(memberId) ?? [];
            summary.deferredByMember.set(memberId, [...left, ...prevDef]);
            summary.rowsDeferred += left.length;
          }
        }
      }
    }
    if (!hadError && deferred.length === 0) {
      summary.ackedMembers.add(memberId);
    }
    summary.rowsInserted += inserted;
    summary.byMember[memberId] = { prepared: rows.length, inserted, deferred: summary.deferredByMember.get(memberId)?.length ?? 0 };
  }
  return summary;
}
// Employers that are hiring near home right now, from public job feeds.
//
// Indeed, LinkedIn and ZipRecruiter mostly list jobs that live somewhere
// else: the posting says "apply on company site" and the link goes to the
// employer's own Workday, Greenhouse or Oracle portal — the same portals the
// applier already completes. What those sites add is knowing WHICH employers
// have an opening this week. The same knowledge is published, for free and
// without an account, by feeds that exist to be read by programs.
//
// This reads those feeds for the owner's titles around home and hands the
// employers it finds to the resolver, which opens each one's careers site,
// finds the application system behind it and checks that system's own feed
// before anything is saved. Nothing is applied to from here, nothing is
// signed in to, and no posting is taken from an aggregator: the job is always
// read from, and applied for on, the employer's own portal.
//
// Sources:
//   Remotive, Jobicy, Remote OK, Himalayas, We Work Remotely, Working Nomads
//            — public, no key. (The Muse's feed is not answering.)
//   Adzuna   — free key (ADZUNA_APP_ID / ADZUNA_APP_KEY); skipped without one.
//   Jooble   — free key (JOOBLE_KEY); skipped without one.
//
// Free: a public-repo runner and public feeds.

import { login, signInEmail } from "./enginecreds.mjs";
import { allRows } from "./pages.mjs";
import { guardLogs, hideNames, shape } from "./quiet.mjs";
import { FRESH_DAYS, FRESH_MS } from "./fresh.mjs";
// asr/disc: every word of a wanted title, under any of its spellings (titlesyn.mjs).
import { excludedSpelling, synonymWanted } from "./titlesyn.mjs";
// Nothing this prints names an employer, a posting or a place: see quiet.mjs.
guardLogs();
const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
// Whose round this is, when the runner is doing somebody else's: see forusers.mjs.
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const AP_EMAIL = signInEmail();
const AP_PASSWORD = login().password;
const APPLY = process.env.APPLY === "true"; // off: look and report, write nothing
const MAX_NEW = Number(process.env.MAX_NEW || 150);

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
    headers: {
      apikey: ANON_KEY, ...ACT_AS,
      Authorization: `Bearer ${ACCESS}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// asr/disc: a public feed's answer, kept for the run, so another person's
// titles are matched against the same answer without asking the feed again.
const ANSWERS = new Map();
async function getJson(url, init = {}) {
  const once = !init.method && !init.body;
  if (once && ANSWERS.has(url)) return ANSWERS.get(url);
  const res = await fetch(url, {
    signal: AbortSignal.timeout(25_000),
    ...init,
    headers: { "User-Agent": "applypilot-feeds/1.0", Accept: "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (once) ANSWERS.set(url, j);
  return j;
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Does this title look like one the owner searches for? */
export function wanted(title, titles, excludes) {
  const t = String(title ?? "").toLowerCase();
  if (!t) return false;
  if (excludes.some((x) => x && t.includes(String(x).toLowerCase()))) return false;
  if (excludedSpelling(title, excludes)) return false;
  if (!titles.length) return true;
  return titles.some((want) => {
    const words = String(want).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    return words.length > 0 && words.every((w) => t.includes(w));
  }) || synonymWanted(title, titles, excludes, { every: true });
}

export const flat = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|plc|lp|the)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, "");

/**
 * The employer's own careers address, guessed from its name. The resolver
 * treats it as a guess: it follows it to whatever is really there, and adds
 * nothing if it leads nowhere.
 */
export function guessCareersUrl(company) {
  const slug = flat(company);
  if (slug.length < 3 || slug.length > 30) return null;
  return `https://www.${slug}.com/careers`;
}

// Staffing firms and job boards post other employers' jobs under their own
// name; there is no portal of theirs to apply on.
const NOT_AN_EMPLOYER =
  /staffing|recruit|talent|search group|personnel|solutions inc|consulting group|jobot|cybercoders|robert half|adecco|randstad|kelly services|insight global|aerotek|teksystems|manpower|kforce|apex systems|beacon hill|actalent|motion recruitment|dice|lensa|talentify|jobs via|confidential|careerbuilder|ziprecruiter|indeed|linkedin|monster|glassdoor|upwork|appcast|joveo|vaco|collabera|mindlance|pyramid consulting|artech/i;

const fresh14 = (iso) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? Date.now() - t <= FRESH_MS : true;
};

/**
 * The Muse: jobs by city, twenty to a page. The cities are the caller's to
 * give — the person's own town and the places they have listed — and none
 * is written here: this file is public, and a list of towns says where
 * somebody lives.
 */
async function fromMuse(titles, excludes, tally, places = []) {
  const out = [];
  for (const place of places) {
    for (let page = 1; page <= 12; page++) {
      let j;
      try {
        // Its pages have been numbered from 0 and from 1 at different times.
        j = await getJson(`https://www.themuse.com/api/public/jobs?location=${encodeURIComponent(place)}&page=${page}`).catch(
          () => getJson(`https://www.themuse.com/api/public/jobs?page=${page - 1}&location=${encodeURIComponent(place)}`),
        );
      } catch (e) {
        tally.errors.push(`muse ${place} p${page}: ${String(e?.message ?? e).slice(0, 30)}`);
        break;
      }
      const rows = j?.results ?? [];
      tally.read += rows.length;
      for (const r of rows) {
        if (!fresh14(r.publication_date)) continue;
        if (!wanted(r.name, titles, excludes)) continue;
        if (r?.company?.name) out.push({ name: r.company.name, source: "muse" });
      }
      if (page >= (j?.page_count ?? 1)) break;
      await pause(350);
    }
  }
  return out;
}

/** Remotive: remote jobs, searched by title. Public, no key. */
async function fromRemotive(titles, excludes, tally) {
  const out = [];
  for (const title of titles.slice(0, 25)) {
    let j;
    try {
      j = await getJson(`https://remotive.com/api/remote-jobs?search=${encodeURIComponent(title)}&limit=40`);
    } catch (e) {
      tally.errors.push(`remotive "${title.slice(0, 16)}": ${String(e?.message ?? e).slice(0, 30)}`);
      if (out.length === 0 && tally.errors.filter((x) => x.startsWith("remotive")).length >= 3) break;
      continue;
    }
    const rows = j?.jobs ?? [];
    tally.read += rows.length;
    for (const r of rows) {
      if (!fresh14(r.publication_date)) continue;
      if (!/usa|united states|north america|worldwide|anywhere|americas/i.test(String(r.candidate_required_location ?? ""))) continue;
      if (!wanted(r.title, titles, excludes)) continue;
      if (r?.company_name) out.push({ name: r.company_name, source: "remotive" });
    }
    await pause(1500);
  }
  return out;
}

/** Jobicy: remote jobs open to the United States. Public, no key. */
async function fromJobicy(titles, excludes, tally) {
  const out = [];
  let j;
  try {
    j = await getJson("https://jobicy.com/api/v2/remote-jobs?count=50&geo=usa");
  } catch (e) {
    tally.errors.push(`jobicy: ${String(e?.message ?? e).slice(0, 30)}`);
    return out;
  }
  const rows = j?.jobs ?? [];
  tally.read += rows.length;
  for (const r of rows) {
    if (!fresh14(r.pubDate)) continue;
    if (!wanted(r.jobTitle, titles, excludes)) continue;
    if (r?.companyName) out.push({ name: r.companyName, source: "jobicy" });
  }
  return out;
}

// A feed's first record, by field name and size only: enough to see from a
// run's log whether the feed still has the fields this reads.
const SHAPES_SHOWN = new Set();
function showShape(label, row) {
  if (!row || SHAPES_SHOWN.has(label)) return;
  SHAPES_SHOWN.add(label);
  console.log(`${label}: a record is made of ${JSON.stringify(shape(row)).slice(0, 500)}`);
}
/**
 * A posting's own "apply here" address, when it is on a job board this
 * system reads: the board is then known for certain, and nothing has to be
 * guessed from the employer's name. Returns the board's address, or null.
 */
const BOARD_LINK = [
  ["greenhouse", /^https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)/i, (m) => `https://boards.greenhouse.io/${m[1]}`],
  ["lever", /^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([a-z0-9_.-]+)/i, (m) => `https://jobs.lever.co/${m[1]}`],
  ["ashby", /^https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i, (m) => `https://jobs.ashbyhq.com/${m[1]}`],
  ["smartrecruiters", /^https?:\/\/(?:jobs|careers)\.smartrecruiters\.com\/([a-z0-9_-]+)/i, (m) => `https://jobs.smartrecruiters.com/${m[1]}`],
  ["workday", /^https?:\/\/([a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?[A-Za-z0-9_-]+)/i, (m) => `https://${m[1]}`],
];
const LINKS = {};
export function boardLink(url) {
  const u = String(url ?? "").trim();
  for (const [name, re, make] of BOARD_LINK) {
    const m = u.match(re);
    if (m && !/^(embed|search|jobs|careers)$/i.test(m[1])) {
      LINKS[name] = (LINKS[name] ?? 0) + 1;
      return make(m);
    }
  }
  if (u) LINKS.other = (LINKS.other ?? 0) + 1;
  return null;
}

const US_OR_ANYWHERE = /\b(usa?|u\.s\.a?\.?|united states|america|north america|americas|worldwide|anywhere|global|remote)\b/i;

/** Remote OK: every remote job it lists, in one request. Public, no key. */
async function fromRemoteOk(titles, excludes, tally) {
  const out = [];
  let j;
  try {
    j = await getJson("https://remoteok.com/api");
  } catch (e) {
    tally.errors.push(`remoteok: ${String(e?.message ?? e).slice(0, 30)}`);
    return out;
  }
  // The first item is the feed's own notice, not a job.
  const rows = (Array.isArray(j) ? j : []).filter((r) => r && (r.position || r.title));
  showShape("remoteok", rows[0]);
  tally.read += rows.length;
  for (const r of rows) {
    if (!fresh14(r.date)) continue;
    const where = String(r.location ?? "");
    if (where && !US_OR_ANYWHERE.test(where)) continue;
    if (!wanted(r.position ?? r.title, titles, excludes)) continue;
    if (r.company) out.push({ name: r.company, source: "remoteok", link: boardLink(r.apply_url) ?? boardLink(r.url) });
  }
  return out;
}

/** Himalayas: remote jobs, twenty to a page. Public, no key. */
async function fromHimalayas(titles, excludes, tally) {
  const out = [];
  for (let offset = 0; offset < 400; offset += 20) {
    let j;
    try {
      j = await getJson(`https://himalayas.app/jobs/api?limit=20&offset=${offset}`);
    } catch (e) {
      tally.errors.push(`himalayas @${offset}: ${String(e?.message ?? e).slice(0, 30)}`);
      break;
    }
    const rows = j?.jobs ?? [];
    if (!rows.length) break;
    showShape("himalayas", rows[0]);
    tally.read += rows.length;
    let old = 0;
    for (const r of rows) {
      const at = Number(r.pubDate) > 1e9 ? new Date(Number(r.pubDate) * (Number(r.pubDate) > 1e12 ? 1 : 1000)).toISOString() : r.pubDate;
      if (!fresh14(at)) { old++; continue; }
      const places = Array.isArray(r.locationRestrictions) ? r.locationRestrictions.join(" ") : String(r.locationRestrictions ?? "");
      if (places && !US_OR_ANYWHERE.test(places)) continue;
      if (!wanted(r.title, titles, excludes)) continue;
      if (r.companyName) out.push({ name: r.companyName, source: "himalayas", link: boardLink(r.applicationLink) });
    }
    // Newest first: a page that is all older than two weeks ends it.
    if (old === rows.length) break;
    await pause(1200);
  }
  return out;
}

/** We Work Remotely: its public feed, where a title reads "Company: Role". */
async function fromWeWorkRemotely(titles, excludes, tally) {
  const out = [];
  let xml = ANSWERS.get("wwr");
  if (xml === undefined) try {
    const res = await fetch("https://weworkremotely.com/remote-jobs.rss", {
      signal: AbortSignal.timeout(25_000),
      headers: { "User-Agent": "applypilot-feeds/1.0", Accept: "application/rss+xml, application/xml, text/xml" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    xml = await res.text();
    ANSWERS.set("wwr", xml);
  } catch (e) {
    tally.errors.push(`weworkremotely: ${String(e?.message ?? e).slice(0, 30)}`);
    return out;
  }
  const items = xml.split(/<item>/i).slice(1);
  tally.read += items.length;
  const tag = (item, name) => {
    const m = item.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`, "i"));
    return m ? m[1].trim() : "";
  };
  for (const item of items) {
    if (!fresh14(tag(item, "pubDate"))) continue;
    const region = tag(item, "region");
    if (region && !US_OR_ANYWHERE.test(region)) continue;
    const full = tag(item, "title").replace(/&amp;/g, "&");
    const cut = full.indexOf(":");
    if (cut < 2) continue;
    const company = full.slice(0, cut).trim();
    const role = full.slice(cut + 1).trim();
    if (!wanted(role, titles, excludes)) continue;
    out.push({ name: company, source: "weworkremotely" });
  }
  return out;
}

/** Working Nomads: its public list of remote jobs. No key. */
async function fromWorkingNomads(titles, excludes, tally) {
  const out = [];
  let j;
  try {
    j = await getJson("https://www.workingnomads.com/api/exposed_jobs/");
  } catch (e) {
    tally.errors.push(`workingnomads: ${String(e?.message ?? e).slice(0, 30)}`);
    return out;
  }
  const rows = Array.isArray(j) ? j : [];
  showShape("workingnomads", rows[0]);
  tally.read += rows.length;
  for (const r of rows) {
    if (!fresh14(r.pub_date)) continue;
    const where = String(r.location ?? "");
    if (where && !US_OR_ANYWHERE.test(where)) continue;
    if (!wanted(r.title, titles, excludes)) continue;
    if (r.company_name) out.push({ name: r.company_name, source: "workingnomads" });
  }
  return out;
}

/** Adzuna: by title, within about forty miles of home, posted in two weeks. */
async function fromAdzuna(titles, excludes, where, tally) {
  const id = process.env.ADZUNA_APP_ID;
  const key = process.env.ADZUNA_APP_KEY;
  if (!id || !key) return null;
  const out = [];
  for (const title of titles.slice(0, 40)) {
    for (let page = 1; page <= 2; page++) {
      let j;
      try {
        j = await getJson(
          `https://api.adzuna.com/v1/api/jobs/us/search/${page}?app_id=${id}&app_key=${key}` +
            `&results_per_page=50&max_days_old=${FRESH_DAYS}&distance=65&where=${encodeURIComponent(where)}` +
            `&what=${encodeURIComponent(title)}&content-type=application/json`,
        );
      } catch (e) {
        tally.errors.push(`adzuna "${title.slice(0, 16)}": ${String(e?.message ?? e).slice(0, 30)}`);
        break;
      }
      const rows = j?.results ?? [];
      tally.read += rows.length;
      for (const r of rows) {
        if (!wanted(r.title, titles, excludes)) continue;
        if (r?.company?.display_name) out.push({ name: r.company.display_name, source: "adzuna" });
      }
      if (rows.length < 50) break;
      await pause(1200);
    }
  }
  return out;
}

/** Jooble: by title and place. */
async function fromJooble(titles, excludes, where, tally) {
  const key = process.env.JOOBLE_KEY;
  if (!key) return null;
  const out = [];
  // A few titles a run, a different few each time. What a free key allows
  // is not stated by the service and is reported as low; asked forty times
  // a run it would be spent in a week. Six a run, in turn, covers every
  // title every few days and lasts.
  const turn = Math.floor(Date.now() / (12 * 3_600_000));
  const startAt = titles.length ? (turn * 6) % titles.length : 0;
  for (const title of [...titles.slice(startAt), ...titles.slice(0, startAt)].slice(0, 6)) {
    let j;
    try {
      j = await getJson(`https://jooble.org/api/${key}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords: title, location: where, radius: "40", page: "1" }),
      });
    } catch (e) {
      tally.errors.push(`jooble "${title.slice(0, 16)}": ${String(e?.message ?? e).slice(0, 30)}`);
      continue;
    }
    const rows = j?.jobs ?? [];
    tally.read += rows.length;
    for (const r of rows) {
      if (!fresh14(r.updated)) continue;
      if (!wanted(r.title, titles, excludes)) continue;
      if (r?.company) out.push({ name: r.company, source: "jooble" });
    }
    await pause(900);
  }
  return out;
}

/**
 * CareerOneStop (the U.S. Department of Labor's job search over the National Labor Exchange: every state's own job
 * bank, New Jersey's among them; owner, 6 Dec 2026: "expand discovery greatly, including niche boards"). Free with a
 * token the owner registers for (repository secrets CAREERONESTOP_TOKEN and its user id CAREERONESTOP_USERID); without
 * them nothing is asked. Only the employers' names are kept, as from Jooble: the resolver finds each one's own
 * application. The answer's fields are read under more than one spelling (the service writes "AccquisitionDate").
 *
 *   GET https://api.careeronestop.org/v1/jobsearch/{userId}/{keyword}/{location}/{radius}/0/0/0/{pageSize}/{days}
 *   Authorization: Bearer <token>
 */
export function careerOneStopEmployers(json, titles, excludes) {
  const rows = Array.isArray(json?.Jobs) ? json.Jobs : Array.isArray(json?.jobs) ? json.jobs : [];
  const out = [];
  for (const r of rows) {
    const title = r?.JobTitle ?? r?.jobTitle ?? r?.title ?? "";
    const company = String(r?.Company ?? r?.company ?? "").trim();
    if (!company || !wanted(title, titles, excludes)) continue;
    if (!fresh14(r?.AccquisitionDate ?? r?.AcquisitionDate ?? r?.acquisitionDate ?? r?.datePosted)) continue;
    out.push({ name: company, source: "careeronestop" });
  }
  return { read: rows.length, employers: out };
}
export async function fromCareerOneStop(titles, excludes, where, tally) {
  const token = String(process.env.CAREERONESTOP_TOKEN || "").trim();
  const user = String(process.env.CAREERONESTOP_USERID || "").trim();
  if (!token || !user || !where) return null;
  const out = [];
  // Six titles a run, in turn, as Jooble.
  const turn = Math.floor(Date.now() / (12 * 3_600_000));
  const startAt = titles.length ? (turn * 6) % titles.length : 0;
  const days = String(Math.max(1, Math.round(FRESH_MS / 86_400_000)));
  for (const title of [...titles.slice(startAt), ...titles.slice(0, startAt)].slice(0, 6)) {
    let j;
    try {
      const path = [user, title, where, "40", "0", "0", "0", "100", days].map((x) => encodeURIComponent(x)).join("/");
      j = await getJson(`https://api.careeronestop.org/v1/jobsearch/${path}`, { method: "GET", headers: { Authorization: `Bearer ${token}` } });
    } catch (e) {
      // The title asked is not printed (a member's titles are not for this log); the status is.
      tally.errors.push(`careeronestop: ${String(e?.message ?? e).slice(0, 30)}`);
      if (/HTTP 40[13]/.test(String(e?.message ?? e))) break;
      continue;
    }
    const got = careerOneStopEmployers(j, titles, excludes);
    tally.read += got.read;
    out.push(...got.employers);
    await pause(900);
  }
  return out;
}

/**
 * ZipRecruiter, through the search it publishes for assistants: by title and
 * place, a few titles a run. Only the employers' names are kept.
 *
 * ZipRecruiter's own connector (docs/BOARDS.md): one read-only tool,
 * search_jobs, with no account and no key; it has no apply tool, and
 * applying is finished on ZipRecruiter by the person. So this only learns
 * which employers are hiring, and the resolver finds each one's own
 * application. Two switches, both off by default: the person's own
 * (ziprecruiter among their search sources), and the owner's
 * ZIPRECRUITER=on for the runner (the repository variable ZIPRECRUITER,
 * feeds.yml), since the endpoint refused this runner outright (403 at its
 * front door) on both tries.
 *
 * A refusal is an answer (zipmcp.mjs): it ends the search, is written to
 * the person's own record of asks (board_search_log, migration
 * 20261130200500) with how every other ask ended, and is not knocked on
 * again for a week, by this person (the record) or by anybody else in the
 * same run (a note left on the runner). boardreport.mjs prints the tally.
 */
export function zipSearchOn(sources, env = process.env) {
  return env.ZIPRECRUITER === "on" && Array.isArray(sources) && sources.map((s) => String(s).toLowerCase()).includes("ziprecruiter");
}
// Left on the runner by the first person's refusal (or limit), for the others
// of the same run. Only on a runner (a run has a number): on somebody's own
// machine a note would outlive the run it was about.
const ZIP_NOTE = () => (process.env.GITHUB_RUN_ID ? `${process.env.RUNNER_TEMP || process.env.TMPDIR || "/tmp"}/applynow-ziprecruiter-${process.env.GITHUB_RUN_ID}.stopped` : null);
/** What this run has already been told by the endpoint, if anything: "refused" or "limited". */
export async function zipStoppedThisRun(file = ZIP_NOTE()) {
  if (!file) return null;
  const fs = await import("node:fs");
  try { const t = fs.readFileSync(file, "utf8").trim(); return t === "refused" || t === "limited" ? t : null; } catch { return null; }
}

/**
 * Build a secure per-member external OAuth bearer-token reader for feeds.mjs.
 * Calls the engine-authenticated `/api/public/accounts/token` endpoint using
 * `x-engine-key` (and `x-act-as` for non-owner members). Returns `{ ok, token }`
 * or `{ ok: false, token: null }` when unconfigured, disconnected, or paused by START/STOP.
 */
export function makeExternalAuthReader({
  panelUrl = process.env.APP_URL || process.env.PANEL_URL || "",
  engineKey = process.env.ENGINE_API_KEY || "",
  actAs = null,
  fetchImpl = fetch,
  timeoutMs = 8000,
} = {}) {
  const base = String(panelUrl ?? "").replace(/\/+$/, "");
  const key = String(engineKey ?? "").trim();
  return async function readExternalAuth(provider = "ziprecruiter") {
    if (!base || !key) return { ok: false, token: null, reason: "unconfigured" };
    try {
      const headers = {
        "Content-Type": "application/json",
        "x-engine-key": key,
        ...(actAs ? { "x-act-as": actAs } : {}),
      };
      const res = await fetchImpl(`${base}/api/public/accounts/token`, {
        method: "POST",
        headers,
        body: JSON.stringify({ provider }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return { ok: false, token: null, reason: `http_${res.status}` };
      const json = await res.json().catch(() => null);
      if (json?.ok && typeof json.token === "string" && json.token) {
        return { ok: true, token: json.token, scopes: Array.isArray(json.scopes) ? json.scopes : [] };
      }
      return { ok: false, token: null, reason: json?.reason ?? "unavailable" };
    } catch {
      return { ok: false, token: null, reason: "network_error" };
    }
  };
}
/**
 * One person's ZipRecruiter search, with its switches, its record and its
 * waits. `io` is how it reads and writes (the database, the search itself,
 * the runner's note), so the checks can run it against stand-ins. Answers
 * null where it is switched off, otherwise the employers found (none where
 * it did not go through).
 */
export async function zipSearch({ titles, excludes, where, tally, sources, config = {}, existingKeys = null, maxCalls = 12, env = process.env, io }) {
  if (!zipSearchOn(sources, env)) return null;
  const zip = await import("./zipmcp.mjs");
  const record = async (row) => io.write(row).then(() => true, () => false);
  // Somebody else in this run was refused, or asked to slow down: stood aside, and said so.
  const stopped = await io.stoppedThisRun();
  if (stopped) {
    await record({ board: "ziprecruiter", outcome: stopped === "refused" ? "not_asked_refused" : "limited", http_status: null, calls: 0 });
    console.log(`  ziprecruiter: not asked (the endpoint ${stopped === "refused" ? "refused this runner" : "asked for a pause"} earlier in this run)`);
    return [];
  }
  const log = await io.read().catch(() => null);
  const due = zip.askAgain(log ?? []);
  if (!due.ask) {
    console.log(`  ziprecruiter: not asked (${due.why})`);
    return [];
  }
  const turn = Math.floor(Date.now() / (12 * 3_600_000));
  const startAt = titles.length ? (turn * 6) % titles.length : 0;
  const singleEmp = Array.isArray(config?.employment_types) && config.employment_types.length === 1 ? config.employment_types[0] : null;
  // Optional per-member connected ZipRecruiter OAuth token (never confuses connection status with functional discovery).
  let bearerToken = null;
  if (typeof io.readExternalAuth === "function") {
    const ext = await io.readExternalAuth("ziprecruiter").catch(() => null);
    if (ext?.ok && ext.token) bearerToken = ext.token;
  }
  const got = await io.search({
    titles: [...titles.slice(startAt), ...titles.slice(0, startAt)].slice(0, 6), where,
    radius: Number.isFinite(Number(config?.radius_miles)) ? Number(config.radius_miles) : 40,
    remote: config?.remote_only === true ? true : null,
    salaryMin: Number(config?.salary_floor) > 0 ? Number(config.salary_floor) : null,
    employmentType: singleEmp,
    maxCalls,
    ...(bearerToken ? { bearerToken } : {}),
    // What the tool takes and what an answer is made of, by name and kind; never what is put in it.
    onSchema: (tool, result, rows) => {
      const props = tool.inputSchema?.properties ?? {};
      console.log(`  ziprecruiter: tool "${tool.name}" takes ${JSON.stringify(Object.fromEntries(Object.entries(props).map(([k, v]) => [k, Array.isArray(v?.enum) ? v.enum : v?.type ?? "?"])))}`);
      const kinds = (result?.content ?? []).map((c) => `${c?.type}${typeof c?.text === "string" ? ` of ${c.text.length}` : ""}`);
      console.log(`  ziprecruiter: an answer holds ${JSON.stringify(kinds)}${result?.structuredContent ? ` and a structure with ${JSON.stringify(Object.keys(result.structuredContent).slice(0, 8))}` : ""}; a posting has ${JSON.stringify(rows[0]?.keys?.slice(0, 16) ?? [])}`);
    },
  });
  const out = [];
  const seenKeys = new Set(existingKeys ?? []);
  const filteredBy = {};
  const prefs = {
    ...config,
    state: config?.state ?? (where && where.includes(",") ? where.split(",").pop().trim() : where || null),
  };
  for (const r of got.hits ?? []) {
    const verdict = zip.filterZipListing(r, prefs, {
      seenKeys,
      titleOk: (t) => wanted(t, titles, excludes),
    });
    if (!verdict.keep) {
      filteredBy[verdict.reason] = (filteredBy[verdict.reason] ?? 0) + 1;
      continue;
    }
    const link = boardLink(r.apply_url) ?? boardLink(r.url);
    const hasMeta = Boolean(
      r.id || r.location || r.remote === true || r.employment_type ||
      r.salary_min != null || r.salary_max != null || r.salary_text ||
      r.description || r.url || r.apply_url
    );
    out.push({
      name: r.company,
      source: "ziprecruiter",
      ...(link ? { link } : {}),
      ...(hasMeta ? {
        listing: {
          id: r.id ?? null,
          title: r.title,
          company: r.company,
          location: r.location ?? null,
          remote: r.remote ?? false,
          employment_type: r.employment_type ?? null,
          salary_min: r.salary_min ?? null,
          salary_max: r.salary_max ?? null,
          salary_text: r.salary_text ?? null,
          description: r.description ?? null,
          posted: r.posted ?? null,
          url: r.url ?? null,
          apply_url: r.apply_url ?? null,
          dedupeKey: verdict.dedupeKey,
        },
      } : {}),
    });
  }
  tally.read += got.postings ?? 0;
  if (got.outcome === "refused" || got.outcome === "limited") await io.noteStopped(got.outcome).catch(() => {});
  if (got.outcome !== "answered") tally.errors.push(`ziprecruiter: ${got.outcome}${got.http_status ? ` (HTTP ${got.http_status})` : ""}: ${String(got.said ?? "").slice(0, 160)}`);
  const kept = await record({ board: "ziprecruiter", outcome: got.outcome, http_status: got.http_status || null, calls: got.calls ?? 0, postings: got.postings ?? 0, employers: new Set(out.map((o) => flat(o.name))).size, ms: got.ms ?? null });
  console.log(`  ziprecruiter: ${got.outcome}${got.http_status ? ` (HTTP ${got.http_status})` : ""}; tools offered ${(got.tools ?? []).length}, the one read with ${got.tool ? "is a search" : "none"}; calls ${got.calls ?? 0}; postings read ${got.postings ?? 0}; employers for this person's titles ${new Set(out.map((o) => flat(o.name))).size}; ${Math.round((got.ms ?? 0) / 100) / 10} s; ${kept ? "recorded" : "not recorded (board_search_log is not in this database yet: migration 20261130200500)"}`);
  return out;
}
/**
 * Per-member ZipRecruiter search across approved members (up to 30 by default).
 * Each member runs with strictly isolated preferences, existingKeys, and board_search_log IO.
 * A shared runner-level stop (HTTP 403 refusal or 429 limit) halts remaining members cleanly.
 */
export async function zipSearchForMembers({
  members = [],
  env = process.env,
  ioFor,
  maxMembers = 30,
  perMemberMaxCalls = 6,
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  pauseMs = 150,
} = {}) {
  const t0 = Date.now();
  const summary = {
    membersEligible: 0,
    membersSearched: 0,
    membersSkipped: 0,
    membersStoodAside: 0,
    totalCalls: 0,
    totalPostingsRead: 0,
    totalKept: 0,
    errors: [],
    perMember: {},
    hits: [],
    ms: 0,
  };
  let sharedStop = null;
  for (const m of (members ?? []).slice(0, maxMembers)) {
    if (!m || !m.id || m.held || m.autopilot !== true) {
      summary.membersSkipped++;
      continue;
    }
    if (!zipSearchOn(m.sources, env)) {
      summary.membersSkipped++;
      continue;
    }
    const titles = (m.titles ?? []).filter(Boolean);
    if (!titles.length) {
      summary.membersSkipped++;
      continue;
    }
    summary.membersEligible++;
    const baseIo = ioFor(m.id);
    let memberCalls = 0;
    const tally = { read: 0, errors: [] };
    const wrappedIo = {
      read: () => baseIo.read(),
      write: (row) => baseIo.write(row),
      ...(typeof baseIo.readExternalAuth === "function"
        ? { readExternalAuth: (provider) => baseIo.readExternalAuth(provider) }
        : {}),
      stoppedThisRun: async () => sharedStop ?? (await baseIo.stoppedThisRun?.()) ?? null,
      noteStopped: async (how) => {
        sharedStop = how;
        await baseIo.noteStopped?.(how);
      },
      search: async (opts) => {
        const res = await baseIo.search(opts);
        memberCalls += Number(res?.calls ?? 0);
        return res;
      },
    };
    const beforeStop = sharedStop;
    const got = await zipSearch({
      titles,
      excludes: (m.exclude_titles ?? []).filter(Boolean),
      where: m.where ?? "",
      tally,
      sources: m.sources,
      config: m.config ?? {},
      existingKeys: m.existingKeys ?? null,
      maxCalls: perMemberMaxCalls,
      env,
      io: wrappedIo,
    });
    const kept = Array.isArray(got) ? got : [];
    if (beforeStop) summary.membersStoodAside++;
    else if (memberCalls > 0 || tally.read > 0 || tally.errors.length > 0) summary.membersSearched++;
    else summary.membersSkipped++;
    summary.totalCalls += memberCalls;
    summary.totalPostingsRead += tally.read;
    summary.totalKept += kept.length;
    if (tally.errors.length) summary.errors.push(...tally.errors);
    summary.perMember[m.id] = {
      calls: memberCalls,
      postingsRead: tally.read,
      kept: kept.length,
      stoodAside: Boolean(beforeStop),
      hits: kept,
    };
    summary.hits.push(...kept.map((h) => ({ ...h, other: !m.isOwner, memberId: m.id })));
    if (!sharedStop && pauseMs > 0) await pause(pauseMs);
  }
  summary.ms = Date.now() - t0;
  return summary;
}
async function fromZipRecruiter(titles, excludes, where, tally, sources, config = {}) {
  const fs = await import("node:fs");
  return zipSearch({
    titles, excludes, where, tally, sources, config,
    io: {
      read: () => db("board_search_log?board=eq.ziprecruiter&select=at,outcome&order=at.desc&limit=10"),
      write: async (row) => {
        await db("board_search_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row) });
        // The record is short: what is older than ninety days goes.
        await db(`board_search_log?at=lt.${encodeURIComponent(new Date(Date.now() - 90 * 86_400_000).toISOString())}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
      },
      search: async (o) => (await import("./zipmcp.mjs")).runSearch(o),
      stoppedThisRun: () => zipStoppedThisRun(),
      noteStopped: async (how) => { if (ZIP_NOTE()) fs.writeFileSync(ZIP_NOTE(), how); },
      readExternalAuth: makeExternalAuthReader({ actAs: null }),
    },
  });
}

/** A board's own MCP search (boardmcp.mjs): the employers it names for these titles, or null where switched off. */
async function fromBoardMcp(board, titles, excludes, where, tally) {
  const { boardSearch } = await import("./boardmcp.mjs");
  const r = await boardSearch(board, { titles, where, titleOk: (t) => wanted(t, titles, excludes) });
  if (r === null) return null;
  console.log(`${board}: ${r.calls} search(es), ${r.listings} listing(s), ${r.employers.length} employer(s); ${r.outcome}`);
  if (!/^answered$/.test(r.outcome)) tally.errors.push(`${board}: ${r.outcome.slice(0, 40)}`);
  return r.employers;
}

/** The public feeds that need no key and no place: asked again (from the answers kept above) for each person's titles. */
const PUBLIC_SOURCES = [
  ["remotive", fromRemotive], ["jobicy", fromJobicy], ["remoteok", fromRemoteOk],
  ["himalayas", fromHimalayas], ["weworkremotely", fromWeWorkRemotely], ["workingnomads", fromWorkingNomads],
];

/**
 * asr/disc: every approved person's own titles, not the owner's alone. This
 * round is the owner's only (forusers.mjs ONE_LIST), so a member whose titles
 * differ never had an employer found here for them. Each person's titles and
 * exclusions are matched apart, against the same public answers (getJson
 * keeps them: no feed is asked twice for the same address); the keyed feeds,
 * asked by the owner's town, are not asked for anyone else. A person with no
 * titles (who would match everything), or the owner's very titles, adds
 * nothing. FEEDS_EVERYONE=false turns it off.
 */
export async function forOthers({ ids, owner, configOf, sources, held = new Set() }) {
  const out = { people: ids.length, titled: 0, held: 0, bySource: {}, errors: [], hits: [] };
  const seen = new Set([JSON.stringify([owner.titles, owner.excludes])]);
  for (const id of ids) {
    // A test account's round is held to the test sites (forusers.mjs TEST_IDS), and a
    // person whose autopilot is off is not searched for: neither steers this.
    if (held.has(id)) { out.held++; continue; }
    const c = await configOf(id).catch(() => null);
    if (c?.autopilot !== true) { out.held++; continue; }
    const titles = (c?.titles ?? []).filter(Boolean);
    const excludes = (c?.exclude_titles ?? []).filter(Boolean);
    const key = JSON.stringify([titles, excludes]);
    if (!titles.length || seen.has(key)) continue;
    seen.add(key);
    out.titled++;
    // Errors are counted by source only: a source's own error text can carry a
    // fragment of the title asked, and a member's titles are not for this log.
    const tally = { read: 0, errors: [] };
    for (const [label, run] of sources) {
      const before = tally.errors.length;
      const got = (await run(titles, excludes, tally).catch(() => { tally.errors.push(label); return []; })) ?? [];
      if (tally.errors.length > before) out.errors.push(`${label}: ${tally.errors.length - before} error(s)`);
      out.bySource[label] = (out.bySource[label] ?? 0) + got.length;
      out.hits.push(...got.map((h) => ({ ...h, other: true })));
    }
  }
  return out;
}

if (process.env.FEEDS_IMPORT_ONLY !== "1") {
  if (!SUPABASE_URL || !ANON_KEY || !AP_EMAIL || !AP_PASSWORD) {
    console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD.");
    process.exit(1);
  }
  await auth({ email: AP_EMAIL, password: AP_PASSWORD }, "password");

  const [cfg] = (await db("search_config?id=eq.1&select=titles,exclude_titles,sources,radius_miles,remote_only,include_remote,include_unknown_location,same_state_only,same_country_only,employment_types,employment_unknown,salary_floor,exclude_companies,no_go_patterns")) ?? [{}];
  const titles = (cfg?.titles ?? []).filter(Boolean);
  const excludes = (cfg?.exclude_titles ?? []).filter(Boolean);
  // The town is the owner's; it is used in the request and not printed.
  const [prof] = (await db("profile?id=eq.1&select=city,state,autopilot")) ?? [];
  const where = prof?.city && prof?.state ? `${prof.city}, ${prof.state}` : String(prof?.state ?? "");

  const tally = { read: 0, errors: [] };
  const hits = [];
  const bySource = {};
  for (const [label, run] of [
    // The Muse's public feed answered "not found" for every city on two
    // runs; it is kept in the file and left out of the round until it returns.
    ["remotive", () => fromRemotive(titles, excludes, tally)],
    ["jobicy", () => fromJobicy(titles, excludes, tally)],
    ["remoteok", () => fromRemoteOk(titles, excludes, tally)],
    ["himalayas", () => fromHimalayas(titles, excludes, tally)],
    ["weworkremotely", () => fromWeWorkRemotely(titles, excludes, tally)],
    ["workingnomads", () => fromWorkingNomads(titles, excludes, tally)],
    ["adzuna", () => fromAdzuna(titles, excludes, where, tally)],
    ["jooble", () => fromJooble(titles, excludes, where, tally)],
    ["careeronestop", () => fromCareerOneStop(titles, excludes, where, tally)],
    ["ziprecruiter", () => fromZipRecruiter(titles, excludes, where, tally, cfg?.sources, { ...cfg, state: prof?.state ?? null })],
    // Beta acceptance (MCP addendum): Dice and JobGet/Snagajob's own MCP search, employer names only (boardmcp.mjs);
    // off unless DICE=on / JOBGET=on.
    ["dice", () => fromBoardMcp("dice", titles, excludes, where, tally)],
    ["jobget", () => fromBoardMcp("jobget", titles, excludes, where, tally)],
  ]) {
    const got = await run().catch((e) => {
      tally.errors.push(`${label}: ${String(e?.message ?? e).slice(0, 40)}`);
      return [];
    });
    if (got === null) {
      console.log(`${label}: no key set or switched off, skipped`);
      continue;
    }
    bySource[label] = got.length;
    hits.push(...got);
  }

  // asr/disc: every approved person's own titles too (forOthers, above).
  const activeMembers = [{
    id: "owner",
    user_id: "owner",
    autopilot: prof?.autopilot !== false,
    titles,
    excludes,
    state: prof?.state ?? null,
    remote_only: cfg?.remote_only === true,
    include_remote: cfg?.include_remote !== false,
    same_state_only: cfg?.same_state_only === true,
    same_country_only: cfg?.same_country_only !== false,
    employment_types: cfg?.employment_types ?? null,
    employment_unknown: cfg?.employment_unknown !== false,
    salary_floor: cfg?.salary_floor ?? 0,
  }];
  if (process.env.FEEDS_EVERYONE !== "false") {
    process.env.FORUSERS_IMPORT_ONLY = "1";
    const fu = await import("./forusers.mjs").catch(() => null);
    const ids = fu ? await fu.others().catch(() => []) : [];
    const theirs = await forOthers({
      ids, owner: { titles, excludes }, held: fu?.TEST_IDS ?? new Set(),
      configOf: async (id) => {
        const as = { headers: { "x-act-as": id } };
        const [cfg] = (await db("search_config?id=eq.1&select=titles,exclude_titles", as).catch(() => null)) ?? [];
        const [me] = (await db("profile?select=autopilot&limit=1", as).catch(() => null)) ?? [];
        return cfg ? { ...cfg, autopilot: me?.autopilot === true } : null;
      },
      sources: PUBLIC_SOURCES,
    });
    hits.push(...theirs.hits);
    console.log(`other people: ${theirs.people} (held back: test account or autopilot off ${theirs.held}), with titles of their own ${theirs.titled}; matching their titles and fresh: ${JSON.stringify(theirs.bySource)}; the owner's own employers stay first`);
    if (theirs.errors.length) console.log(`their errors: ${JSON.stringify(theirs.errors.slice(0, 8))}`);
    if (ids.length) {
      const memberSpecs = [];
      for (const id of ids.slice(0, 30)) {
        if (fu?.TEST_IDS?.has(id)) continue;
        const as = { headers: { "x-act-as": id } };
        const [mCfg] = (await db("search_config?id=eq.1&select=titles,exclude_titles,sources,radius_miles,remote_only,include_remote,include_unknown_location,same_state_only,same_country_only,employment_types,employment_unknown,salary_floor,exclude_companies,no_go_patterns", as).catch(() => null)) ?? [];
        const [mProf] = (await db("profile?select=autopilot,city,state&limit=1", as).catch(() => null)) ?? [];
        if (!mCfg || mProf?.autopilot !== true) continue;
        const mWhere = mProf?.city && mProf?.state ? `${mProf.city}, ${mProf.state}` : String(mProf?.state ?? "");
        memberSpecs.push({
          id,
          user_id: id,
          autopilot: true,
          titles: mCfg.titles ?? [],
          exclude_titles: mCfg.exclude_titles ?? [],
          excludes: mCfg.exclude_titles ?? [],
          sources: mCfg.sources ?? [],
          where: mWhere,
          config: { ...mCfg, state: mProf?.state ?? null },
          state: mProf?.state ?? null,
          remote_only: mCfg.remote_only === true,
          include_remote: mCfg.include_remote !== false,
          same_state_only: mCfg.same_state_only === true,
          same_country_only: mCfg.same_country_only !== false,
          employment_types: mCfg.employment_types ?? null,
          employment_unknown: mCfg.employment_unknown !== false,
          salary_floor: mCfg.salary_floor ?? 0,
        });
      }
      activeMembers.push(...memberSpecs);
      // CareerOneStop for each member too, by their own titles and their own town (the state job banks are local):
      // the employers found are theirs alone (other: true). Nothing of the town or the titles is printed.
      if (process.env.CAREERONESTOP_TOKEN && process.env.CAREERONESTOP_USERID && memberSpecs.length) {
        const cTally = { read: 0, errors: [] };
        let cFound = 0;
        for (const m of memberSpecs) {
          const titlesOf = (m.titles ?? []).filter(Boolean);
          if (!titlesOf.length || !m.where) continue;
          const got = (await fromCareerOneStop(titlesOf, (m.excludes ?? []).filter(Boolean), m.where, cTally).catch(() => [])) ?? [];
          cFound += got.length;
          hits.push(...got.map((h) => ({ ...h, other: true })));
        }
        bySource["careeronestop (other people)"] = cFound;
        console.log(`careeronestop (other people): ${memberSpecs.length} member(s), ${cTally.read} listing(s) read, ${cFound} employer(s) matching their titles${cTally.errors.length ? `; errors ${cTally.errors.length}` : ""}`);
      }
      if (process.env.ZIPRECRUITER === "on" && memberSpecs.length) {
      const fs = await import("node:fs");
      const zipAll = await zipSearchForMembers({
        members: memberSpecs,
        env: process.env,
        ioFor: (id) => {
          const as = { headers: { "x-act-as": id } };
          return {
            read: () => db("board_search_log?board=eq.ziprecruiter&select=at,outcome&order=at.desc&limit=10", as),
            write: async (row) => {
              await db("board_search_log", { method: "POST", headers: { ...as.headers, Prefer: "return=minimal" }, body: JSON.stringify(row) });
              await db(`board_search_log?at=lt.${encodeURIComponent(new Date(Date.now() - 90 * 86_400_000).toISOString())}`, { method: "DELETE", headers: { ...as.headers, Prefer: "return=minimal" } }).catch(() => {});
            },
            search: async (o) => (await import("./zipmcp.mjs")).runSearch(o),
            stoppedThisRun: () => zipStoppedThisRun(),
            noteStopped: async (how) => { if (ZIP_NOTE()) fs.writeFileSync(ZIP_NOTE(), how); },
            readExternalAuth: makeExternalAuthReader({ actAs: id }),
          };
        },
      });
      hits.push(...zipAll.hits);
      console.log(`ziprecruiter (other people): eligible ${zipAll.membersEligible}, searched ${zipAll.membersSearched}, stood aside ${zipAll.membersStoodAside}, calls ${zipAll.totalCalls}, postings ${zipAll.totalPostingsRead}, kept ${zipAll.totalKept}`);
      }
    }
  }

  // FreeHire public employer-direct ATS search (freehire.mjs): shared query cache,
  // member-specific filtering, START/STOP enforcement, zero extra cost.
  const perMemberChannels = new Map();
  const addMemberChannel = (mid, channel, item) => {
    if (!perMemberChannels.has(mid)) perMemberChannels.set(mid, { atsCatalog: [], freehire: [], externalFeeds: [] });
    perMemberChannels.get(mid)[channel].push(item);
  };

  if (String(process.env.FREEHIRE ?? "").toLowerCase() !== "false") {
    try {
      const { runSharedFreehireDiscovery } = await import("./freehire.mjs");
      const fh = await runSharedFreehireDiscovery({ members: activeMembers, directAtsOnly: true, limitPerQuery: 50 });
      let fhKept = 0;
      for (const [mid, res] of fh.perMember.entries()) {
        if (res.skipped) continue;
        for (const item of res.items) {
          fhKept++;
          addMemberChannel(mid, "freehire", { ...item, source: `freehire:${item.source ?? "ats"}` });
          const link = boardLink(item.apply_url) ?? boardLink(item.url) ?? item.url ?? null;
          hits.push({ name: item.company, source: "freehire", ...(link ? { link } : {}), ...(mid !== "owner" ? { other: true } : {}) });
        }
      }
      bySource.freehire = fhKept;
      console.log(`freehire: queries ${fh.uniqueQueries} (net ${fh.networkCalls}, cached ${fh.cacheHits}), kept ${fhKept}${fh.rateLimited ? " (rate limited)" : ""}`);
    } catch (e) {
      tally.errors.push(`freehire: ${String(e?.message ?? e).slice(0, 40)}`);
    }
  }

  // Scheduled 115k-board ATS catalog discovery (discovery-scheduler.mjs) with
  // persistent ETag/backoff state across runs and active-member fan-out.
  let schedResult = null;
  let schedStateFile = "";
  let priorDeferred = new Map();
  if (String(process.env.CATALOG_SCHEDULER ?? "").toLowerCase() !== "false") {
    try {
      const { loadSeed } = await import("./seedboards.mjs");
      const { loadSchedulerBundle, runScheduledDiscovery, fetchAtsBoard } = await import("./discovery-scheduler.mjs");
      schedStateFile = process.env.SCHEDULER_STATE_FILE || "";
      const maxBoards = Math.max(0, Math.min(400, Number(process.env.SCHEDULER_MAX_BOARDS || 200) || 200));
      if (maxBoards > 0) {
        const bundle = loadSchedulerBundle(schedStateFile);
        priorDeferred = bundle.deferred;
        const sched = await runScheduledDiscovery({
          boards: loadSeed(),
          members: activeMembers,
          stateMap: bundle.stateMap,
          fetchBoard: (b, o) => fetchAtsBoard(b, o),
          maxBoards,
          maxConcurrency: 12,
        });
        schedResult = sched;
        let schedKept = 0;
        for (const [mid, bucket] of sched.perMember.entries()) {
          if (bucket.skipped) continue;
          for (const item of bucket.items) {
            schedKept++;
            addMemberChannel(mid, "atsCatalog", item);
            const link = boardLink(item.url) ?? item.url ?? null;
            hits.push({ name: item.company, source: `catalog:${item.ats}`, ...(link ? { link } : {}), ...(mid !== "owner" ? { other: true } : {}) });
          }
        }
        bySource.catalog_scheduler = schedKept;
        console.log(`catalog scheduler: selected ${sched.stats.selected}, fetched ${sched.stats.fetched}, 304 ${sched.stats.notModified} (replayed ${sched.stats.notModifiedReplayed}), inactive ${sched.stats.inactiveDetected}, qualified ${sched.stats.qualifiedListings} in ${Math.round(sched.stats.durationMs / 100) / 10}s`);
      }
    } catch (e) {
      tally.errors.push(`catalog_scheduler: ${String(e?.message ?? e).slice(0, 40)}`);
    }
  }

  // Unify and deduplicate per-member listings across channels and ingest directly
  // into ApplyNow's existing `public.jobs` queue (rechecking START/STOP, draining
  // prior deferred items first, and acknowledging scheduler deliveries only after success).
  for (const [mid, list] of priorDeferred.entries()) {
    for (const item of list) addMemberChannel(mid, "atsCatalog", item);
  }
  if (perMemberChannels.size > 0) {
    try {
      const { unifyDiscoverySources, acknowledgeDelivered, saveSchedulerState } = await import("./discovery-scheduler.mjs");
      const perMemberUnified = new Map();
      let dedupDropped = 0;
      for (const [mid, ch] of perMemberChannels.entries()) {
        const u = unifyDiscoverySources({
          atsCatalog: ch.atsCatalog,
          freehire: ch.freehire,
          externalFeeds: ch.externalFeeds,
        });
        dedupDropped += u.duplicatesDropped;
        perMemberUnified.set(mid, u.items);
      }
      const queued = await ingestUnifiedJobsToQueue({
        perMemberUnified,
        db,
        apply: APPLY,
        maxPerMember: 100,
        checkAutopilot: async (mid) => {
          const as = mid && mid !== "owner" ? { headers: { "x-act-as": mid } } : {};
          const [p] = (await db("profile?select=autopilot&limit=1", as).catch(() => null)) ?? [];
          return p?.autopilot === true;
        },
      });
      if (schedResult && schedStateFile) {
        for (const mid of queued.ackedMembers) {
          acknowledgeDelivered(schedResult.stateMap, mid, schedResult.pendingDeliveries?.get(mid) ?? []);
        }
        saveSchedulerState(schedStateFile, schedResult.stateMap, Date.now(), queued.deferredByMember);
      }
      console.log(`unified queue ingestion: members ${queued.membersProcessed}, stoppedMidRun ${queued.membersStoppedMidRun}, prepared ${queued.rowsPrepared}, inserted ${queued.rowsInserted}, deferred ${queued.rowsDeferred}, dedupDropped ${dedupDropped}, errors ${queued.errors}${queued.errors ? ` (batches refused: ${JSON.stringify(queued.errorCodes)}; rows still refused one at a time: ${JSON.stringify(queued.rowCodes)})` : ""}${APPLY ? "" : " (report only)"}`);
    } catch (e) {
      tally.errors.push(`queue_ingest: ${String(e?.message ?? e).slice(0, 40)}`);
    }
  } else if (schedResult && schedStateFile) {
    const { saveSchedulerState } = await import("./discovery-scheduler.mjs");
    saveSchedulerState(schedStateFile, schedResult.stateMap, Date.now());
  }

  // One row per employer, most openings first.
  const count = new Map();
  for (const h of hits) {
    const k = flat(h.name);
    if (!k || NOT_AN_EMPLOYER.test(h.name)) continue;
    const c = count.get(k) ?? { name: h.name.trim(), n: 0, link: null, near: false, mine: false };
    c.n++;
    // asr/disc: an employer the owner's own titles found keeps its place ahead of those only others' found.
    if (!h.other) c.mine = true;
    // A feed asked about the person's own town says the employer is hiring
    // there; a feed of remote jobs says nothing about where it is.
    if (["adzuna", "jooble", "careeronestop", "ziprecruiter"].includes(h.source)) c.near = true;
    c.link ??= h.link ?? null;
    count.set(k, c);
  }
  const ranked = [...count.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || b.n - a.n);

  const known = await allRows(db, "company_candidates?select=name,careers_url");
  const firms = await allRows(db, "companies?select=name");
  const names = new Set([...known, ...firms].map((r) => flat(r.name)));
  const urls = new Set(known.map((r) => String(r.careers_url ?? "").replace(/\/+$/, "").toLowerCase()));

  const fresh = [];
  for (const c of ranked) {
    if (names.has(flat(c.name))) continue;
    // The board the posting itself pointed at, where there was one; the
    // guess from the name otherwise.
    const url = c.link ?? guessCareersUrl(c.name);
    if (!url || urls.has(url.toLowerCase())) continue;
    urls.add(url);
    fresh.push({ name: c.name, careers_url: url, status: "pending", note: c.near ? "feed: near home" : "feed: remote" });
    if (fresh.length >= MAX_NEW) break;
  }

  console.log(
    `read ${tally.read} posting(s); matching the owner's titles and fresh: ${JSON.stringify(bySource)}; ` +
      `${ranked.length} employer(s), ${ranked.length - fresh.length} already known or unusable, ${fresh.length} new`,
  );
  console.log(`"apply here" addresses, by the system they are on: ${JSON.stringify(LINKS)}`);
  console.log(`most openings at one employer: ${JSON.stringify(ranked.slice(0, 25).map((c) => c.n))}`);
  if (tally.errors.length) console.log(`errors: ${JSON.stringify(tally.errors.slice(0, 8))}`);

  // asr/d2: the owner-adopted list of boards on systems read here
  // (seedboards.mjs): counted every run, added (200 a run) when saving.
  // Before the employers' write below, so a failure there cannot skip it.
  await import("./seedboards.mjs")
    .then(({ seedBoards }) => seedBoards({ db, allRows, apply: APPLY }))
    .catch((e) => console.log(`seed boards: stopped (${String(e?.message ?? e).slice(0, 60)})`));

  if (APPLY && fresh.length) {
    for (let i = 0; i < fresh.length; i += 50) {
      await db("company_candidates?on_conflict=user_id,careers_url", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify(fresh.slice(i, i + 50)),
      });
    }
    console.log(`added ${fresh.length} employer(s) for the resolver to look at.`);
  } else if (fresh.length) {
    console.log(`report only: would add ${fresh.length} employer(s)`);
  }
}
