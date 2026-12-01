// Why an employer was not placed, employer by employer, with evidence.
//
// The resolver's own words for a failure are broad: "nothing recognised",
// "refused", "runs on X". This looks again at each employer a resolver run
// failed, the same authorised way employerintel.mjs does (the cheap pass
// first, then discoverEmployer's layers), and says, per employer:
//   the exact stage that failed (dns, tls, connect, http, robots, identity,
//   navigation, render, recognition, verification), the evidence class,
//   how sure it is, the recovery methods open, and the next action.
//
// Report only by default: nothing is written. With ROOTCAUSE_WRITE=1, and
// only where the database has the column (migration 20261202150000,
// feature-detected), each employer's evidence goes to
// company_candidates.rootcause; statuses and notes are never touched here.
//
// The log is public: counts, and employers as employer-xxxxx only. No name,
// domain or address of an employer is printed or put in an artifact.
//
//   RESOLVE_RUN_FROM=2026-11-30T23:39:55Z RESOLVE_RUN_TO=2026-12-01T00:30:05Z node rootcause.mjs

import { aliasFor, guardLogs, hideNames } from "./quiet.mjs";
import { discoverEmployer, makeClient, verifyFeeds, netError } from "./employerintel.mjs";
import { baseDomain } from "./atsid.mjs";
import { tokensFor } from "./ats-apis/endpoints.mjs";
// Nothing this prints names an employer, a posting or a place: see quiet.mjs.
guardLogs();

// ---------------------------------------------------------------------------
// What a page says (pure)
// ---------------------------------------------------------------------------

/** A parked or for-sale domain: the registrar's or the parking service's page. */
export function parkedPage(html) {
  const t = String(html ?? "").slice(0, 60_000);
  return /this domain (name )?(is|may be) for sale|buy this domain|domain is parked|parked free|parkingcrew|sedoparking|sedo\.com\/search|bodis\.com|dan\.com\/buy|afternic|hugedomains|undeveloped\.com|domain has expired|this web page is parked|godaddy\.com\/domainsearch|related searches|registered at namecheap|parklogic|above\.com\/marketplace/i.test(t);
}

/** A sign-in wall: a password box, or the page sent to a sign-in address. */
export function loginWall(html, url = "") {
  const t = String(html ?? "");
  return /<input[^>]+type=["']?password/i.test(t) || /\/(login|signin|sign-in|sso|auth)\b/i.test(String(url)) || /please (sign|log) in to (view|see|access)|login required|you must be logged in/i.test(t.slice(0, 40_000));
}

/** The careers page says there are no openings now. */
export function noVacancies(html) {
  const t = String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 80_000);
  return /\b(no (current|open) (openings|positions|vacancies|jobs|opportunities)|there are (currently )?no (open )?(positions|openings|jobs|vacancies)|not currently hiring|no positions (are )?(currently )?available|we do not have any (current )?(openings|vacancies|positions)|no job openings at this time)\b/i.test(t);
}

/** Does a page name the employer (its title or site name has a word of its name, or its own web name)? */
export function namesEmployer(html, name, careersUrl) {
  const t = String(html ?? "");
  const head = `${t.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i)?.[1] ?? ""} ${t.match(/property=["']og:site_name["'][^>]+content=["']([^"']{1,120})["']/i)?.[1] ?? ""} ${t.match(/"@type"\s*:\s*"Organization"[\s\S]{0,300}?"name"\s*:\s*"([^"]{1,120})"/i)?.[1] ?? ""}`.toLowerCase();
  const flatHead = head.replace(/[^a-z0-9]/g, "");
  const { label } = tokensFor(name, careersUrl);
  if (label && label.length >= 4 && flatHead.includes(label)) return true;
  const words = String(name ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^(inc|llc|corp|company|group|holdings|services|solutions|center|health|care|the|and)$/.test(w));
  if (!words.length) return null;
  return words.some((w) => head.includes(w));
}

/** The resolver's own class for a failed row, from the note it wrote (the run's tally names). */
export function oldClass(row) {
  const n = String(row?.note ?? "");
  if (row?.status === "ok") return /runs on/i.test(n) ? "other_read" : "verified";
  if (/runs on [a-z0-9]/i.test(n)) return "other";
  if (/name does not resolve|could not be reached|secure connection failed/i.test(n)) return "unreachable";
  if (/refused the visit/i.test(n)) return "blocked";
  if (/saw [a-z]+ .*but/i.test(n)) return "unverified";
  if (/no application system recognised|did not finish loading/i.test(n)) return "nothing";
  if (row?.status === "pending") return "pending";
  return "older_note";
}

const SUPPORTED = new Set(["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "workable", "oracle", "successfactors", "icims", "bamboohr", "jazzhr", "recruitee", "pinpoint", "teamtailor", "eightfold"]);

/**
 * The evidence class, stage, confidence, recovery and next action, by rule
 * (no model). `e` is the evidence gathered for one employer.
 */
export function classify(e) {
  const r = (cls, stage, confidence, recovery, next) => ({ cls, stage, confidence, recovery, next });
  const alt = [];
  if (e.ccCareers) alt.push("commoncrawl_careers_address");
  if (e.sitemapCareers) alt.push("sitemap_careers_address");
  if (e.byNameAnswered) alt.push("hiring_system_by_name");
  if (e.verified) return r("resolved_now", "verification", "high", [`board ${e.verified.ats}`], "save on the next resolver run (after integration)");
  if (e.dns) return r("dns_unresolved", "dns", "high", alt.length ? alt : ["current domain from the employer's record"], "re-check in 30 days; owner decision: retire the address");
  if (e.net === "tls") return r("tls_failure", "tls", "high", [...alt, "browser (the resolver) accepts nothing more; the site's certificate must be fixed"], "re-check in 14 days");
  if (e.net === "timeout" && !e.pagesRead) return r("timeout", "connect", "medium", alt, "re-check in 7 days with a longer wait");
  if ((e.net === "refused" || e.net === "reset") && !e.pagesRead) return r("connection_failed", "connect", "medium", alt, "re-check in 7 days");
  if (e.parked) return r("parked_or_for_sale", "identity", "high", ["none: not a working employer site"], "owner decision: drop from the list");
  // The resolver's browser saw the system (its note), and nothing now says otherwise: no adapter is the cause.
  if (e.noteSystem && !e.otherCompany) return SUPPORTED.has(e.noteSystem) ? r("system_with_reader", "recognition", "high", [`reader for ${e.noteSystem}`], "read by its own job") : r("unsupported_ats", "recognition", "high", [`adapter for ${e.noteSystem}`], "adapter queue");
  if (e.otherCompany) return r("redirects_to_another_company", "identity", "medium", ["the new owner's site, if the employer was acquired"], "owner decision: re-link or drop");
  if (e.refused) {
    const s = e.refused.status;
    const kind = e.refused.wall ? `bot_wall_${e.refused.wall.replace(/[^a-z]/g, "")}` : s === 429 ? "rate_limited" : s === 401 ? "auth_required" : "access_denied";
    return r(kind, "http", e.refused.wall || s === 429 ? "high" : "medium", alt.length ? alt : ["none authorised beyond the site itself"], s === 429 && e.refused.retryAfter != null ? `defer ${Math.min(30, Math.max(1, Math.ceil(e.refused.retryAfter / 86400)))} day(s) (Retry-After)` : "defer 30 days; honoured, not circumvented");
  }
  if (e.robotsNo && !e.pagesRead) return r("robots_disallow", "robots", "high", alt.length ? alt : ["hiring system by name only"], "honour robots.txt; re-check in 30 days");
  if (e.loginWall) return r("auth_required", "http", "medium", alt, "none: sign-in walls are not entered");
  if (e.emptyBoard) return r("no_vacancies_board", "verification", "high", ["the board itself, read again later"], "re-check in 14 days");
  if (e.unconfirmedBoard) return r("board_unconfirmed", "verification", "medium", ["the board's list, read again"], e.unconfirmedBoard === "owner" ? "owner decision: the board's stated name differs" : "re-check in 7 days");
  if (e.supportedSeen) return r("supported_ats_misclassified", "recognition", "medium", [`reader for ${e.supportedSeen}`], "resolver: read the token from the browser visit");
  if (e.other && SUPPORTED.has(e.other)) return r("system_with_reader", "recognition", "high", [`reader for ${e.other}`], "read by its own job");
  if (e.other) return r("unsupported_ats", "recognition", "high", [`adapter for ${e.other}`], "adapter queue");
  if (e.noVacancyText) return r("no_vacancies_stated", "verification", "medium", ["the careers page, read again later"], "re-check in 14 days");
  if (e.jsonld) return r("own_site_jobposting", "recognition", "high", ["jobposting.mjs (JSON-LD reader)"], "read by the JobPosting reader");
  if (e.feedItems) return r("job_feed", "recognition", "medium", ["RSS/Atom feed"], "feed reader (new adapter)");
  if (e.careersFound && e.jsShell) return r("js_rendered_careers", "render", "medium", ["browser (the resolver)"], "browser visit with a longer settle");
  if (e.careersFound) return r("own_site_no_system", "recognition", "medium", ["the general form-filler, where the page has an application form", ...alt], "owner decision: own-site applications");
  if (e.ccCareers || e.sitemapCareers) return r("careers_link_missed", "navigation", "medium", alt, "read the careers address the archive or sitemap gives");
  if (e.namesEmployer === false && e.pagesRead) return r("site_mismatch", "identity", "low", ["the employer's current address"], "owner decision: check the address on record");
  if (e.robotsNo) return r("robots_disallow", "robots", "medium", alt, "honour robots.txt");
  if (e.net && !e.pagesRead) return r("network_other", "connect", "low", alt, "re-check in 7 days");
  if (e.pagesRead) return r("no_careers_page", "navigation", e.pagesRead >= 2 ? "medium" : "low", alt.length ? alt : ["browser (the resolver)"], "browser visit, then re-check in 30 days");
  return r("inconclusive", "budget", "low", alt, "next resolver run");
}

/** One public line per employer: the alias and the classes, never a name, domain or address. */
export function publicLine(row, o, c) {
  return `  ${aliasFor(row.name)} old=${o} new=${c.cls} stage=${c.stage} confidence=${c.confidence}`;
}

/** Whether a line could name an employer: a domain or an address in it. */
export function namesSomething(line) {
  return /https?:\/\/|\b[a-z0-9-]+\.(com|org|net|edu|gov|io|co|us|biz|info|health|careers|jobs)\b/i.test(String(line));
}

/** Counts by class, the old one against the new. */
export function crossTable(items) {
  const t = {};
  for (const { old, cls } of items) ((t[old] ??= {})[cls] = (t[old][cls] ?? 0) + 1);
  return t;
}

/** The private record for an employer: evidence, no page text. */
export function privateRecord(e, c, old, run) {
  return {
    v: 1, run, old, cls: c.cls, stage: c.stage, confidence: c.confidence, recovery: c.recovery, next: c.next,
    evidence: {
      dns: e.dns ?? null, net: e.net ?? null, statuses: (e.statuses ?? []).slice(0, 8), refused: e.refused ?? null, robots_no: Boolean(e.robotsNo),
      parked: Boolean(e.parked), other_company: Boolean(e.otherCompany), names_employer: e.namesEmployer ?? null, careers_found: Boolean(e.careersFound),
      js_shell: Boolean(e.jsShell), jsonld: e.jsonld ?? 0, jsonld_newest: e.jsonldNewest ?? null, feed_items: e.feedItems ?? 0,
      sitemap_careers: e.sitemapCareers ?? 0, cc_careers: e.ccCareers ?? 0, cc_careers_url: e.ccCareersUrl ?? null, cc_status: e.ccStatus ?? null,
      other: e.other ?? null, supported_seen: e.supportedSeen ?? null, no_vacancy_text: Boolean(e.noVacancyText), login_wall: Boolean(e.loginWall),
      verified: e.verified ?? null, by_name: e.byName ?? null, layers: e.layers ?? [], requests: e.requests ?? 0,
    },
  };
}

/** Is a posting for this person: a title they search for, and a place in their state, one beside it, or remote (near.mjs, jobposting.mjs). */
export function eligibleFor(job, person, wanted, nearPattern) {
  if (!person?.titles?.length) return false;
  if (!wanted(job.title, person.titles, person.excludes ?? [])) return false;
  const where = `${job.location ?? ""}${job.remote ? " remote" : ""}`;
  if (!where.trim()) return false;
  if (job.country && !/^(us|usa|united states)/i.test(String(job.country))) return false;
  return nearPattern(person.home).test(where);
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------
if (process.env.ROOTCAUSE_IMPORT_ONLY !== "1") {
  main().then(() => process.exit(0), (e) => { console.error(`rootcause stopped: ${String(e?.message ?? e).slice(0, 160)}`); process.exit(1); });
}

async function main() {
  const t0 = Date.now();
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const FROM = process.env.RESOLVE_RUN_FROM || "2026-11-30T23:39:55Z";
  const TO = process.env.RESOLVE_RUN_TO || "2026-12-01T00:30:05Z";
  const RUN = process.env.RESOLVE_RUN_ID || "46538551295";
  const WRITE = process.env.ROOTCAUSE_WRITE === "1";
  const CONC = Math.max(1, Number(process.env.ROOTCAUSE_CONCURRENCY || 32));
  const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 40) * 60_000;
  const CC_MAX = Number(process.env.CC_MAX || 150);
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) {
    console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD.");
    process.exit(1);
  }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`sign-in failed ${sign.status}`);
  // One sign-in: the run is shorter than a token's life.
  const token = (await sign.json()).access_token;
  const db = async (path, init = {}, actAs = null) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(actAs ? { "x-act-as": actAs } : {}), ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
  const { allRows } = await import("./pages.mjs");
  // resolve.mjs's own address reader (its browser is not started); without
  // the Playwright package, the public-list systems' own reader alone.
  process.env.RESOLVE_IMPORT_ONLY = "1";
  const { apiFor } = await import("./ats-apis/endpoints.mjs");
  const atsFrom = await import("./resolve.mjs").then((m) => m.atsFrom, () => { console.log("address reader: resolve.mjs could not be loaded; the public lists' own reader only"); return apiFor; });
  const { prepass, plainFetch } = await import("./careersprobe.mjs");
  process.env.JOBPOSTING_IMPORT_ONLY = "1";
  const { wanted } = await import("./jobposting.mjs");
  const { nearPattern } = await import("./near.mjs");

  // The employers that run looked at, and what it said of each.
  const window = `checked_at=gte.${encodeURIComponent(FROM)}&checked_at=lte.${encodeURIComponent(TO)}`;
  const all = await allRows(db, `company_candidates?${window}&select=id,name,careers_url,resolved_url,note,status,ats,checked_at&order=id.asc`);
  hideNames(all.map((r) => r.name));
  const failed = all.filter((r) => r.status === "failed" || r.status === "pending");
  console.log(`resolver run ${RUN}: ${all.length} employer(s) checked in its window; ${failed.length} failed or pending, ${all.length - failed.length} placed`);
  const before = {};
  for (const r of all) before[oldClass(r)] = (before[oldClass(r)] ?? 0) + 1;
  console.log(`  by the resolver's own class: ${JSON.stringify(before)}`);

  // Boards already read (to say which openings are new).
  const known = new Set((await allRows(db, "companies?select=ats,token").catch(() => [])).map((c) => `${c.ats}|${String(c.token).toLowerCase()}`));
  // Every approved person's search (titles, excluded titles, home state), counted only.
  const people = [];
  const readPerson = async (actAs) => {
    const [cfg] = (await db("search_config?select=titles,exclude_titles&limit=1", {}, actAs).catch(() => [])) ?? [];
    const [prof] = (await db("profile?select=state,home_state&limit=1", {}, actAs).catch(() => [])) ?? [];
    const titles = (cfg?.titles ?? []).filter(Boolean);
    if (titles.length) people.push({ titles, excludes: (cfg?.exclude_titles ?? []).filter(Boolean), home: prof?.home_state || prof?.state || "" });
  };
  await readPerson(null);
  try {
    process.env.FORUSERS_IMPORT_ONLY = "1";
    const fu = await import("./forusers.mjs");
    for (const id of await fu.others()) await readPerson(id);
  } catch { /* the owner alone */ }
  console.log(`people with a search: ${people.length}`);

  // The column for the private record, if the database has it.
  let canWrite = false;
  if (WRITE) canWrite = await db("company_candidates?select=rootcause&limit=1").then(() => true, () => false);
  console.log(`private record: ${WRITE ? (canWrite ? "written to company_candidates.rootcause" : "the column is not there yet (migration 20261202150000); nothing written") : "report only; nothing written"}`);

  // 1. The cheap pass (careersprobe.mjs), as the resolver runs it.
  const tp = Date.now();
  const probed = await prepass(failed, { fetchText: plainFetch(), atsFrom, concurrency: 12, budgetMs: Math.min(12 * 60_000, BUDGET_MS / 3) }).catch(() => new Map());
  const probeMs = Date.now() - tp;
  const probeReq = [...probed.values()].reduce((n, r) => n + r.requests, 0);
  console.log(`cheap pass: ${probed.size} of ${failed.length} in ${Math.round(probeMs / 1000)} s, ${probeReq} request(s)`);

  // 2. discoverEmployer, one shared client (pacing per host across employers).
  const client = makeClient(globalThis.fetch);
  // A host that refused the cheap pass is not asked again this run.
  for (const row of failed) {
    const pr = probed.get(row.id);
    if (!pr?.refused) continue;
    try { client.deferred.set(new URL(row.careers_url).hostname.toLowerCase(), { status: Number(String(pr.refused).match(/\d+/)?.[0] ?? 403), retryAfter: null, wall: null }); } catch { /* no host */ }
  }
  let cc = false;
  try {
    const info = await client.get("https://index.commoncrawl.org/collinfo.json", { accept: "application/json" });
    const api = JSON.parse(info.text)?.[0]?.["cdx-api"];
    if (api) cc = { index: api };
  } catch { /* without the archive */ }
  console.log(`archive index: ${cc ? "available" : "not available"}`);
  let ccUsed = 0;
  const dns = await import("node:dns");
  const items = [];
  const out = { resolved: 0, resolved_by: {}, previously_unrecognised_resolved: 0, new_boards: 0, openings_new: 0, openings_listed_read: 0, eligible: people.map(() => 0), eligible_any: 0, recognised_new: {}, recognised_readable: {}, restrictions: {}, empty_boards: 0 };
  let cursor = 0;
  const td = Date.now();
  const worker = async () => {
    for (;;) {
      const row = failed[cursor++];
      if (!row) return;
      if (Date.now() - t0 > BUDGET_MS) { items.push({ row, old: oldClass(row), cls: "inconclusive", c: classify({}), e: {} }); continue; }
      const e = { statuses: [] };
      let host = "";
      try { host = new URL(row.careers_url).hostname; } catch { /* none */ }
      if (host) {
        try { await dns.promises.lookup(host); } catch (err) {
          // The careers host may be gone while the main site is not.
          try { await dns.promises.lookup(baseDomain(host)); e.dnsCareersOnly = true; } catch { e.dns = String(err?.code ?? "dns"); }
        }
      }
      const pr = probed.get(row.id);
      let verified = null;
      if (pr?.feeds?.length) {
        const v = await verifyFeeds(client, row, pr.feeds, { how: "page" }).catch(() => null);
        if (v?.verified) verified = { ...v, layer: "cheap_pass" };
        if (v?.emptyBoard) e.emptyBoard = true;
      }
      const pages = [];
      let d = null;
      if (!verified) {
        const useCc = cc && ccUsed < CC_MAX ? cc : false;
        d = await discoverEmployer(row, { fetch: client, atsFrom, cc: useCc ? { index: useCc.index } : false, budget: { requests: 45, ms: 240_000 }, onPage: (p) => pages.push({ url: p.url, parked: parkedPage(p.text), login: loginWall(p.text, p.url), none: noVacancies(p.text), names: namesEmployer(p.text, row.name, row.careers_url) }) }).catch((err) => ({ status: "none", evidence: { net: netError(err) }, jobs: [] }));
        if (d.evidence?.ccStatus) ccUsed++;
        if (d.status === "verified") verified = { feed: d.feed, count: d.count, jobs: d.jobs, layer: d.layer };
      }
      const ev = d?.evidence ?? {};
      Object.assign(e, {
        net: ev.net ?? null, statuses: ev.statuses ?? [], refused: ev.refused ?? (pr?.refused ? { status: Number(String(pr.refused).match(/\d+/)?.[0] ?? 0), retryAfter: null, wall: null } : null),
        robotsNo: Boolean(ev.robotsNo || pr?.robotsNo), careersFound: Boolean(ev.careersFound || pr?.careersUrl), jsShell: Boolean(ev.jsShell),
        jsonld: (ev.jsonld ?? 0) + (pr?.postings?.count ?? 0), jsonldNewest: ev.jsonldNewest ?? pr?.postings?.newest ?? null, feedItems: ev.feedItems ?? 0,
        sitemapCareers: ev.sitemapCareers ?? 0, ccCareers: ev.ccCareers ?? 0, ccCareersUrl: ev.ccCareersUrl ?? null, ccStatus: ev.ccStatus ?? null,
        byName: ev.byName ?? null, byNameAnswered: Boolean(ev.byName?.answered), layers: ev.layers ?? [], requests: (d?.requests ?? 0) + (pr?.requests ?? 0),
        pagesRead: pages.length, parked: pages.some((p) => p.parked), loginWall: pages.length > 0 && pages.every((p) => p.login), noVacancyText: pages.some((p) => p.none),
        namesEmployer: pages.length ? pages.some((p) => p.names === true) || (pages.every((p) => p.names === null) ? null : false) : null,
        emptyBoard: e.emptyBoard || Boolean(ev.emptyBoard),
      });
      // A site that now answers from another company's domain, and does not name the employer.
      if (pages.length && host) {
        const finals = pages.map((p) => { try { return baseDomain(new URL(p.url).hostname); } catch { return ""; } });
        e.otherCompany = finals.every((f) => f && f !== baseDomain(host)) && e.namesEmployer === false;
      }
      const otherNames = Object.keys(ev.others ?? {}).concat([...(pr?.others?.keys?.() ?? [])]);
      // What the resolver's own browser saw, from its note ("runs on adp at …").
      e.noteSystem = String(row.note ?? "").match(/runs on ([a-z0-9.]+(?: \(sign-in only\))?)/i)?.[1]?.toLowerCase() ?? null;
      const supported = otherNames.find((s) => SUPPORTED.has(s));
      e.other = otherNames.find((s) => !SUPPORTED.has(s)) ?? null;
      // A system with a reader here that the resolver's class did not name: misclassified.
      if (supported && !verified && ["nothing", "blocked", "pending", "older_note", "unverified"].includes(oldClass(row))) e.supportedSeen = supported;
      else if (supported && !e.other) e.other = supported;
      // A supported system whose board was seen but could not be confirmed.
      if (!verified) {
        const checks = [...(ev.boardChecks ?? []), ...(pr?.feeds?.length ? [{ answered: false }] : [])];
        if (checks.some((t) => t.answered && t.owner === false)) e.unconfirmedBoard = "owner";
        else if (checks.length && !e.emptyBoard) e.unconfirmedBoard = "list";
      }
      if (verified) e.verified = { ats: verified.feed.ats, count: verified.count, layer: verified.layer };
      const c = classify(e);
      const old = oldClass(row);
      items.push({ row, old, cls: c.cls, c, e });
      if (verified) {
        out.resolved++;
        out.resolved_by[verified.layer] = (out.resolved_by[verified.layer] ?? 0) + 1;
        if (old === "nothing" || old === "blocked" || old === "pending" || old === "older_note") out.previously_unrecognised_resolved++;
        const isNew = !known.has(`${verified.feed.ats}|${String(verified.feed.token).toLowerCase()}`);
        if (isNew) { out.new_boards++; out.openings_new += verified.count ?? 0; }
        out.openings_listed_read += (verified.jobs ?? []).length;
        for (const j of verified.jobs ?? []) {
          let hit = false;
          people.forEach((p, i) => { if (eligibleFor(j, p, wanted, nearPattern)) { out.eligible[i]++; hit = true; } });
          if (hit) out.eligible_any++;
        }
      } else if ((c.cls === "unsupported_ats" || c.cls === "system_with_reader" || c.cls === "supported_ats_misclassified") && (e.other || e.supportedSeen) && !e.noteSystem) {
        const sys = e.supportedSeen ?? e.other;
        out.recognised_new[sys] = (out.recognised_new[sys] ?? 0) + 1;
        if (SUPPORTED.has(sys)) out.recognised_readable[sys] = (out.recognised_readable[sys] ?? 0) + 1;
      }
      if (e.emptyBoard) out.empty_boards++;
      if (/^(bot_wall|access_denied|rate_limited|auth_required|robots_disallow)/.test(c.cls)) out.restrictions[c.cls] = (out.restrictions[c.cls] ?? 0) + 1;
      if (WRITE && canWrite) {
        await db(`company_candidates?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ rootcause: privateRecord(e, c, old, RUN), rootcause_at: new Date().toISOString() }) }).catch(() => {});
      }
    }
  };
  await Promise.all(Array.from({ length: CONC }, worker));
  const discoMs = Date.now() - td;

  // The report: counts and aliases only.
  const lines = items.map(({ row, old, c }) => publicLine(row, old, c)).filter((l) => !namesSomething(l));
  console.log("");
  console.log("per employer (aliases only):");
  for (const l of lines.sort()) console.log(l);
  const byNew = {};
  const byStage = {};
  const byConf = {};
  const byNext = {};
  for (const { c } of items) { byNew[c.cls] = (byNew[c.cls] ?? 0) + 1; byStage[c.stage] = (byStage[c.stage] ?? 0) + 1; byConf[c.confidence] = (byConf[c.confidence] ?? 0) + 1; byNext[c.next] = (byNext[c.next] ?? 0) + 1; }
  console.log("");
  console.log(`root cause, old class against new evidence class: ${JSON.stringify(crossTable(items))}`);
  console.log(`new evidence classes: ${JSON.stringify(byNew)}`);
  console.log(`failure stage: ${JSON.stringify(byStage)}`);
  console.log(`confidence: ${JSON.stringify(byConf)}`);
  console.log(`next action: ${JSON.stringify(byNext)}`);
  const unsupported = {};
  for (const { c, e } of items) if (c.cls === "unsupported_ats") { const sys = e.noteSystem ?? e.other; unsupported[sys] = (unsupported[sys] ?? 0) + 1; }
  console.log(`hiring systems recognised (recognition only; not a working adapter): ${JSON.stringify(unsupported)}`);
  console.log("");
  console.log("acceptance (report only; no status written):");
  console.log(`  employers re-evaluated: ${items.length}`);
  console.log(`  resolved now (board verified against its own list): ${out.resolved} ${JSON.stringify(out.resolved_by)}`);
  console.log(`  previously unrecognised now resolved: ${out.previously_unrecognised_resolved}`);
  console.log(`  newly verified careers boards (not already read): ${out.new_boards}`);
  console.log(`  newly recognised hiring systems (recognition only): ${JSON.stringify(out.recognised_new)}; of them with a reader here: ${JSON.stringify(out.recognised_readable)}`);
  console.log(`  openings on the new boards (their own count): ${out.openings_new}; postings read from verified boards: ${out.openings_listed_read}`);
  console.log(`  of those read, for an approved person (title and place, counts only): any ${out.eligible_any}; per person ${JSON.stringify(out.eligible)}`);
  console.log(`  boards confirmed with no openings now: ${out.empty_boards}`);
  console.log(`  genuine access restrictions remaining, by kind: ${JSON.stringify(out.restrictions)}`);
  const s = client.stats;
  console.log(`  time: cheap pass ${Math.round(probeMs / 1000)} s, discovery ${Math.round(discoMs / 1000)} s, all ${Math.round((Date.now() - t0) / 1000)} s; requests: cheap pass ${probeReq}, discovery ${s.requests} (hosts ${s.byHost.size}, refusals honoured ${s.refusals}, Retry-After waits ${s.retryAfterWaits}); archive look-ups ${ccUsed}`);
  console.log(`  actual successful applications from this work: none`);
}
