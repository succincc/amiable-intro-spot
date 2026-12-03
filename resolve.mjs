// Find the application system behind an employer's careers page — with a
// real browser.
//
// The employer list holds each company's own careers address, and the panel
// resolves it by fetching that address and reading the markup. About a third
// resolve that way. The rest do not, and not because they run on anything
// exotic: a large employer's careers site draws itself with JavaScript, so
// the link to its Workday tenant or Greenhouse board is simply not in the
// HTML a plain fetch receives. It appears when the page runs, or one click
// further in — on the search page, or on the Apply button of a posting.
//
// So this does what a person would: open the page, look at where it reaches
// and what it links to, follow "search jobs", open a posting, look at where
// Apply goes. Whatever it finds is checked against that system's own public
// job feed before anything is saved, so a wrong guess cannot become a company
// row that quietly returns nothing.
//
// It also names the system when it is one the applier cannot use yet. A count
// of how many employers sit on each is the honest answer to "which portal is
// worth building next".
//
// Free: a GitHub runner, a browser, and public pages. Nothing is logged in to.

import { login, signInEmail } from "./enginecreds.mjs";
import { originOf } from "./origin.mjs";
import { identify, systemOfUrl, unfamiliarIn } from "./atsid.mjs";
import { allRows } from "./pages.mjs";
import { guardLogs, hideNames } from "./quiet.mjs";
import { prepass, plainFetch, orderForResolver, queueNote, adapterQueue, robotsRules, allowed, UA_PROBE } from "./careersprobe.mjs";
import { readFound, handedRank } from "./monitor.mjs";
import { knowledgeFromNote, nextKnowledge, worthALook, dueForLook, maskOf } from "./discoknow.mjs";
import { visitFailedNote, failureClass, netCode } from "./failclass.mjs";
import * as SHARED from "./sharedintel.mjs"; // NEXUS 3: validated, non-personal employer facts (hints only)
// Nothing this prints names an employer, a posting or a place: see quiet.mjs.
guardLogs();
import { chromium } from "playwright";
import fs from "node:fs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
// Whose round this is, when the runner is doing somebody else's: see forusers.mjs.
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const AP_EMAIL = signInEmail();
const AP_PASSWORD = login().password;
const APPLY = process.env.APPLY === "true"; // off: look and report, write nothing
const MAX = Number(process.env.MAX_CANDIDATES || 400);
const WORKERS = Math.max(1, Number(process.env.WORKERS || 4));
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 50) * 60_000;
const PER_SITE_MS = 80_000;
// The cheap pass (careersprobe.mjs): plain requests, many employers at once,
// one at a time per host, before any browser visit. PROBE=off turns it off.
const PROBE = process.env.PROBE !== "off";
const PROBE_CONCURRENCY = Math.max(1, Number(process.env.PROBE_CONCURRENCY || 12));
// What the catalogue monitor's shards handed on (resolve.yml, monitor.mjs): a directory of sealed found-*.bin (MONITOR_STATE_KEY opens them).
const MONITOR_FOUND = String(process.env.MONITOR_FOUND || "").trim();
// For trying it against a handful of addresses without a database:
//   RESOLVE_URLS="Target|https://jobs.target.com/,Stripe|https://stripe.com/jobs"
const LOCAL = String(process.env.RESOLVE_URLS || "").trim();
let MONITOR_SEEDS = new Map();
let HAS_DISCOVERY = false;
// Agent U's layered discovery (employerintel.mjs), when it is there: see the CALL POINT in the worker.
const INTEL = process.env.RESOLVE_IMPORT_ONLY !== "1" && fs.existsSync(new URL("./employerintel.mjs", import.meta.url)) ? await import("./employerintel.mjs").catch(() => null) : null;
// One client a run (pacing per host across employers), and the Common Crawl index (owner: allowed within its terms;
// index look-ups only, never a WARC; at most CC_MAX a run; COMMONCRAWL=off turns it off).
const INTEL_CLIENT = INTEL?.makeClient ? INTEL.makeClient(fetch) : null;
const CC_MAX = Number(process.env.CC_MAX || 150);
let ccIndex;
let ccUsed = 0;
async function ccFor() {
  if (process.env.COMMONCRAWL === "off" || !INTEL_CLIENT || ccUsed >= CC_MAX) return false;
  if (ccIndex === undefined) {
    ccIndex = false;
    try { const api = JSON.parse((await INTEL_CLIENT.get("https://index.commoncrawl.org/collinfo.json", { accept: "application/json" })).text)?.[0]?.["cdx-api"]; if (/^https:\/\/index\.commoncrawl\.org\//.test(String(api))) ccIndex = { index: api }; } catch { /* without the archive */ }
  }
  if (ccIndex) ccUsed++;
  return ccIndex;
}
// The ways this run can look (for reconsideration: an employer judged before one of these existed is looked at again).
const CAPS = { mask: maskOf(["browser", "byname", ...(process.env.PROBE !== "off" ? ["probe"] : []), ...(INTEL?.discoverEmployer ? ["intel"] : [])]), systems: [] };

// ---------------------------------------------------------------------------
// Database, the same way measure.mjs talks to it
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Reading an address: which system is this, and what does its feed need
// ---------------------------------------------------------------------------
const LOCALE = /^[a-z]{2}(-[a-z]{2,4})?$/i;

// Systems the applier cannot fill in yet. Recognised so they can be counted.
const OTHER = [
  [/(^|\.)icims\.com$/, "icims"],
  [/(^|\.)taleo\.net$/, "taleo"],
  [/(^|\.)oraclecloud\.com$/, "oracle"],
  [/(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu)|jobs2web\.com)$/, "successfactors"],
  [/(^|\.)eightfold\.ai$/, "eightfold"],
  [/(^|\.)brassring\.com$/, "brassring"],
  [/(^|\.)jobvite\.com$/, "jobvite"],
  [/(^|\.)(ultipro\.com|ukg\.com)$/, "ukg"],
  [/(^|\.)dayforcehcm\.com$/, "dayforce"],
  [/(^|\.)(workforcenow\.adp\.com|myjobs\.adp\.com|recruiting\.adp\.com)$/, "adp"],
  [/(^|\.)paylocity\.com$/, "paylocity"],
  [/(^|\.)avature\.net$/, "avature"],
  [/(^|\.)bamboohr\.com$/, "bamboohr"],
  [/(^|\.)teamtailor\.com$/, "teamtailor"],
  [/(^|\.)recruitee\.com$/, "recruitee"],
  [/(^|\.)pinpointhq\.com$/, "pinpoint"],
  [/(^|\.)tal\.net$/, "tal.net"],
  [/(^|\.)csod\.com$/, "cornerstone"],
  [/(^|\.)hirebridge\.com$/, "hirebridge"],
  [/(^|\.)applytojob\.com$/, "jazzhr"],
  // Named so the count of employers on each says which is worth building
  // next; none of these is applied to yet.
  [/(^|\.)breezy\.hr$/, "breezy"],
  [/^ats\.rippling\.com$/, "rippling"],
  [/(^|\.)paycomonline\.net$/, "paycom"],
  [/(^|\.)(recruitingbypaycor\.com|paycor\.com)$/, "paycor"],
  [/(^|\.)isolvedhire\.com$/, "isolved"],
  [/(^|\.)applicantpro\.com$/, "applicantpro"],
  [/(^|\.)hireology\.com$/, "hireology"],
  [/(^|\.)clearcompany\.com$/, "clearcompany"],
  [/(^|\.)zohorecruit\.(com|eu|in)$/, "zoho recruit"],
  [/(^|\.)jobs\.personio\.(com|de)$/, "personio"],
  [/(^|\.)harri\.com$/, "harri"],
  [/(^|\.)fountain\.com$/, "fountain"],
  [/(^|\.)paradox\.ai$/, "paradox"],
  [/(^|\.)governmentjobs\.com$/, "neogov"],
  [/(^|\.)myworkday\.com$/, "workday (sign-in only)"],
];

/** One address, as a feed we can pull, a system we can only name, or nothing. */
export function atsFrom(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);

  // Workday: {tenant}.wd{N}.myworkdayjobs.com/{locale}/{site}/…
  let m = host.match(/^([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
  if (m) {
    // Its own API: /wday/cxs/{tenant}/{site}/…
    if (seg[0] === "wday") {
      if (seg[1] === "cxs" && seg[3]) return { ats: "workday", token: m[1], pod: m[2], site: seg[3] };
      return null;
    }
    const site = seg.find((s) => !LOCALE.test(s));
    if (!site || /^(job|jobs|details|login|userHome|search)$/i.test(site)) return null;
    return { ats: "workday", token: m[1], pod: m[2], site };
  }
  // The same service on its other domain: wd5.myworkdaysite.com/recruiting/{tenant}/{site}
  m = host.match(/^(wd\d+)\.myworkdaysite\.com$/);
  if (m) {
    const i = seg.indexOf("recruiting");
    if (i >= 0 && seg[i + 1] && seg[i + 2]) return { ats: "workday", token: seg[i + 1].toLowerCase(), pod: m[1], site: seg[i + 2] };
    return null;
  }

  if (host.endsWith("greenhouse.io")) {
    const named = u.searchParams.get("for");
    if (named) return { ats: "greenhouse", token: named };
    if (host.startsWith("boards-api") || host.startsWith("api")) {
      const i = seg.indexOf("boards");
      return i >= 0 && seg[i + 1] ? { ats: "greenhouse", token: seg[i + 1] } : null;
    }
    if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(host)) {
      const token = seg.find((s) => !LOCALE.test(s));
      if (token && !/^(embed|v1|static|assets)$/i.test(token)) return { ats: "greenhouse", token };
    }
    return null;
  }

  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    return seg[0] ? { ats: "lever", token: seg[0] } : null;
  }
  if (host === "api.lever.co") {
    const i = seg.indexOf("postings");
    return i >= 0 && seg[i + 1] ? { ats: "lever", token: seg[i + 1] } : null;
  }

  if (host === "jobs.ashbyhq.com") return seg[0] ? { ats: "ashby", token: decodeURIComponent(seg[0]) } : null;
  if (host === "api.ashbyhq.com") {
    const i = seg.indexOf("job-board");
    return i >= 0 && seg[i + 1] ? { ats: "ashby", token: decodeURIComponent(seg[i + 1]) } : null;
  }

  if (host === "careers.smartrecruiters.com" || host === "jobs.smartrecruiters.com") {
    return seg[0] && !/^(oneclick-ui|sr-jobs)$/i.test(seg[0]) ? { ats: "smartrecruiters", token: seg[0] } : null;
  }
  if (host === "api.smartrecruiters.com") {
    const i = seg.indexOf("companies");
    return i >= 0 && seg[i + 1] ? { ats: "smartrecruiters", token: seg[i + 1] } : null;
  }

  if (host === "apply.workable.com") {
    return seg[0] && !/^(api|j)$/i.test(seg[0]) ? { ats: "workable", token: seg[0] } : null;
  }
  // An account's own address on Workable, which sends a visitor on to
  // apply.workable.com/{account}: the account is the first label.
  m = host.match(/^([a-z0-9-]+)\.workable\.com$/);
  if (m && !/^(www|apply|jobs|api|help|resources|careers|blog|app)$/.test(m[1])) return { ats: "workable", token: m[1] };
  // Greenhouse's board drawn into an employer's page: its script names the board.
  if (host.endsWith("greenhouse.io") === false && u.searchParams.get("gh_jid") && u.searchParams.get("for")) return { ats: "greenhouse", token: u.searchParams.get("for") };

  for (const [re, name] of OTHER) {
    if (!re.test(host)) continue;
    // Oracle's portal is a site on a shared host; the site is half the address.
    const site = name === "oracle" ? (u.pathname.match(/\/sites\/([A-Za-z0-9_-]+)/) ?? [])[1] : null;
    return { other: name, host: site ? `${host}/sites/${site}` : host };
  }
  // The wider catalogue (atsid.mjs): PeopleSoft by its path on the
  // employer's own host, Phenom, Radancy, PageUp, PeopleAdmin, the
  // staffing firms' systems and the rest. Named, so they are counted.
  const e = systemOfUrl(u.href);
  if (e && !FEED_NAMES.has(e.name)) return { other: e.name, host: e.host ? host : `${host}${(u.pathname.match(/^\/(psc|psp)\/[^/]+/) ?? [""])[0]}` };
  return null;
}
// Systems atsFrom reads as feeds above: never named as "other" by the catalogue.
const FEED_NAMES = new Set(["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "workable"]);

// ---------------------------------------------------------------------------
// Checking a find against the system's own public feed
// ---------------------------------------------------------------------------
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function getJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(20_000),
    headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

/** How many openings the feed reports, or null when it does not answer. */
export async function openings(t) {
  try {
    if (t.ats === "workday") {
      const j = await getJson(`https://${t.token}.${t.pod}.myworkdayjobs.com/wday/cxs/${t.token}/${t.site}/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: "" }),
      });
      return typeof j?.total === "number" ? j.total : null;
    }
    if (t.ats === "greenhouse") {
      const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t.token)}/jobs`);
      return Array.isArray(j?.jobs) ? j.jobs.length : null;
    }
    if (t.ats === "lever") {
      const j = await getJson(`https://api.lever.co/v0/postings/${encodeURIComponent(t.token)}?mode=json&limit=50`);
      return Array.isArray(j) ? j.length : null;
    }
    if (t.ats === "ashby") {
      const j = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t.token)}`);
      return Array.isArray(j?.jobs) ? j.jobs.length : null;
    }
    if (t.ats === "smartrecruiters") {
      const j = await getJson(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t.token)}/postings?limit=1`);
      return typeof j?.totalFound === "number" ? j.totalFound : null;
    }
    if (t.ats === "workable") {
      const j = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(t.token)}`);
      return Array.isArray(j?.jobs) ? j.jobs.length : null;
    }
  } catch {
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Looking at one employer's careers site
// ---------------------------------------------------------------------------

/** Every address the page knows about: links, frames, scripts, and its markup. */
async function addressesOn(page) {
  const out = new Set();
  for (const frame of page.frames()) {
    const found = await frame
      .evaluate(() => {
        const urls = [];
        for (const el of document.querySelectorAll("a[href], iframe[src], script[src], form[action], link[href]")) {
          const v = el.href || el.src || el.action;
          if (typeof v === "string" && v.startsWith("http")) urls.push(v);
        }
        // Addresses written into inline data rather than into an attribute.
        const html = document.documentElement.innerHTML.slice(0, 1_500_000);
        const re =
          /https?:\\?\/\\?\/[a-z0-9._-]*(?:myworkdayjobs\.com|myworkdaysite\.com|greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|icims\.com|taleo\.net|oraclecloud\.com|successfactors\.com|eightfold\.ai|brassring\.com|kenexa\.com|jobvite\.com|ultipro\.com|dayforcehcm\.com|avature\.net|phenompeople\.com|pageuppeople\.com|peopleadmin\.com|interfolio\.com|governmentjobs\.com|schooljobs\.com|applitrack\.com|paycomonline\.net|csod\.com|talentbrew\.com|jibeapply\.com|healthcaresource\.com|bullhornstaffing\.com)[^"'\s<>)]*/gi;
        for (const hit of html.match(re) ?? []) urls.push(hit.replace(/\\\//g, "/").replace(/&amp;/g, "&"));
        return urls.slice(0, 4000);
      })
      .catch(() => []);
    for (const f of found) out.add(f);
    out.add(frame.url());
  }
  return out;
}

/** Links worth following, best first: the way to the job search, then to a posting. */
async function waysIn(page) {
  return await page
    .evaluate(() => {
      const here = location.href.split("#")[0];
      const shown = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const SEARCH = [
        [/^(search|view|see|browse|explore|find)( all| our| open| current)?( jobs?| openings| positions| roles| opportunities| careers)/i, 9],
        [/job search|search jobs|all jobs|open (positions|roles|jobs)|current openings|job openings|view openings/i, 8],
        [/find (a|your)( next)? (job|role|career)|explore (jobs|roles|opportunities|careers)|see (jobs|roles|openings)/i, 7],
        [/^(apply|apply now|apply today|join us|join our team|work with us)$/i, 5],
        // What a small business calls the page: one word in a menu or a footer.
        [/^(careers?|jobs?|employment|employment opportunities|job opportunities|career opportunities|join the team|work (for|with) us|work here|we(’|')?re hiring|now hiring|hiring|open positions)$/i, 6],
        [/careers?|jobs/i, 2],
      ];
      const DETAIL = /\/(job|jobs|position|positions|opening|requisition|vacancy|details?)\/[^/?#]{3,}|[?&](jobid|job_id|reqid|gh_jid|id)=/i;
      const NO = /linkedin\.|facebook\.|twitter\.|x\.com|instagram\.|youtube\.|glassdoor\.|mailto:|tel:|\/login|sign-?in|privacy|cookie|terms|investor|press|news|blog|\.pdf($|\?)/i;
      const picks = new Map();
      for (const a of document.querySelectorAll("a[href]")) {
        const href = (a.href || "").split("#")[0];
        if (!href.startsWith("http") || href === here || NO.test(href)) continue;
        const text = (a.innerText || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        let score = 0;
        for (const [re, w] of SEARCH) if (re.test(text)) { score = Math.max(score, w); }
        if (/\/(search|jobs|job-search|openings|positions|search-results|search-jobs)\b/i.test(href)) score += 2;
        if (DETAIL.test(href) && text.length >= 8 && text.length <= 140) score = Math.max(score, 6);
        if (/^apply/i.test(text)) score += 3;
        if (!score) continue;
        if (!shown(a)) score -= 1;
        if (score > (picks.get(href)?.score ?? 0)) picks.set(href, { href, score, text: text.slice(0, 50), detail: DETAIL.test(href) });
      }
      return [...picks.values()].sort((x, y) => y.score - x.score).slice(0, 8);
    })
    .catch(() => []);
}

/**
 * For a system with no reader yet, the address that says which of its
 * tenants this employer is: the next thing a reader for it needs, and not
 * something its bare host tells.
 */
const WAY_IN = {
  adp: /[?&]cid=[0-9a-f-]{8,}|myjobs\.adp\.com\/[^/?#]+/i,
  avature: /avature\.net\/[^/?#]+/i,
  taleo: /careersection\/[^/?#]+/i,
  brassring: /partnerid=\d+[^#]*siteid=\d+|siteid=\d+[^#]*partnerid=\d+/i,
  dayforce: /dayforcehcm\.com\/(?:[a-z]{2}-[A-Z]{2}\/[^/?#]+\/[^/?#]+|CandidatePortal\/[a-z]{2}-[A-Z]{2}\/[^/?#]+)/i,
  ukg: /(?:recruiting\d*\.ultipro\.com\/[A-Za-z0-9]+\/)?JobBoard\/[0-9a-f-]{36}/i,
  cornerstone: /careersite\/\d+/i,
  jobvite: /jobs\.jobvite\.com\/[^/?#]+/i,
  // The board's own id is in the address and nowhere else: kept so that
  // boards.mjs can read it (28 Nov: seven employers placed, none readable).
  paylocity: /recruiting\.paylocity\.com\/recruiting\/jobs\/all\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
};

/** What a set of addresses says: feeds we can pull, and systems we can only name. */
function readAddresses(urls) {
  const feeds = new Map();
  const others = new Map();
  const ways = new Map();
  // Where each such system lives for this employer: the next thing anyone
  // building for it needs. A careers host, not a tracking or asset one.
  const hosts = new Map();
  for (const url of urls) {
    const t = atsFrom(url);
    if (!t) continue;
    if (t.other) {
      others.set(t.other, (others.get(t.other) ?? 0) + 1);
      const prev = hosts.get(t.other);
      const careersy = (h) => /^careers?[-.]|jobs|recruit/.test(h);
      if (!prev || (careersy(t.host) && !careersy(prev)) || (t.host.includes("/sites/") && !prev.includes("/sites/"))) hosts.set(t.other, t.host);
      if (WAY_IN[t.other]?.test(url) && !ways.has(t.other)) ways.set(t.other, String(url).split("#")[0].slice(0, 200));
    } else feeds.set(`${t.ats}|${t.token}|${t.pod ?? ""}|${t.site ?? ""}`, t);
  }
  return { feeds: [...feeds.values()], others, hosts, ways };
}

/**
 * Other places an employer's careers pages usually are, given one address
 * for them that turned out to be dead: careers. and jobs. under its own
 * name, and /careers and /jobs on its main site.
 */
/** The employer's own name as its web address has it: "careers.acme.com" is "acme" at "acme.com". */
export function ownDomain(careersUrl) {
  try {
    const host = new URL(careersUrl).hostname.toLowerCase().replace(/^(www|careers?|jobs?|work|join|apply|hire|talent)\./, "");
    const labels = host.split(".");
    if (labels.length < 2) return null;
    const two = /^(co|com|org|net|ac)$/.test(labels.at(-2)) && labels.length >= 3;
    const base = labels.slice(two ? -3 : -2).join(".");
    return { base, label: base.split(".")[0] };
  } catch {
    return null;
  }
}

/**
 * The places to try after a refusal. A refusal is honoured where it was
 * given: nothing more is asked of the host that said no. Only the employer's
 * other public addresses are tried — a jobs site is often a different
 * server from the marketing site in front of it. For an address that was
 * simply dead, every usual place is tried.
 */
export function afterRefusal(careersUrl, blocked) {
  const all = otherAddresses(careersUrl);
  if (/HTTP 404|HTTP 410|NAME_NOT_RESOLVED|CERT_|SSL_/.test(String(blocked ?? ""))) return all;
  let refused = "";
  try {
    refused = new URL(careersUrl).hostname.toLowerCase();
  } catch {
    return [];
  }
  return all.filter((u) => new URL(u).hostname.toLowerCase() !== refused);
}

/**
 * Asking two hiring systems directly whether the employer is on them, by
 * the name in its own web address. Each is that system's public page for
 * that employer. An answer counts only when the page names the employer's
 * own domain, so that a namesake is not taken for it.
 */
async function askByName(careersUrl) {
  const own = ownDomain(careersUrl);
  if (!own || own.label.length < 3) return null;
  const text = async (url) => {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(15_000), redirect: "follow" });
      return res.ok ? { body: (await res.text()).slice(0, 600_000), final: res.url } : null;
    } catch {
      return null;
    }
  };
  const ef = await text(`https://${own.label}.eightfold.ai/careers`);
  if (ef && new RegExp(`["']domain["']\\s*:\\s*["']${own.base.replace(/\./g, "\\.")}["']`, "i").test(ef.body)) {
    return { system: "eightfold", host: `${own.label}.eightfold.ai` };
  }
  for (const host of [`careers-${own.label}.icims.com`, `${own.label}.icims.com`]) {
    const ic = await text(`https://${host}/jobs/search?ss=1`);
    if (ic && /icims/i.test(ic.body) && ic.body.toLowerCase().includes(own.base)) return { system: "icims", host: new URL(ic.final).hostname.toLowerCase() };
  }
  return null;
}

/**
 * The names an employer might go by on a hiring system: the one in its own
 * web address, and its name run together. Short ones are left out; three
 * letters are anybody's.
 */
export function namesFor(name, careersUrl) {
  const own = ownDomain(careersUrl);
  const run = String(name ?? "").toLowerCase().replace(/&/g, "and").replace(/\b(inc|llc|corp|corporation|company|co|group|holdings|plc|ltd)\b\.?/g, " ").replace(/[^a-z0-9]/g, "");
  const out = [];
  for (const n of [own?.label, run]) if (n && n.length >= 4 && !out.includes(n)) out.push(n);
  // The name and the address agreeing is what makes a bare name on a system
  // this employer's and not a namesake's.
  return { names: out.slice(0, 2), agree: Boolean(own?.label && run && (own.label === run || (own.label.length >= 5 && (run.includes(own.label) || own.label.includes(run))))) };
}

/**
 * Asking the systems the applier already works on whether the employer is
 * there, by name. Used when the employer's own careers site refused the
 * visit or showed nothing: the hiring system is a different server, and its
 * list is public. A refusal is still honoured where it was given; nothing
 * more is asked of the site that said no.
 *
 * Returned as feeds for bestFeed to count and to check against the
 * employer's name, as any feed found on a page is.
 */
async function askFeedsByName(name, careersUrl) {
  const { names, agree } = namesFor(name, careersUrl);
  const feeds = [];
  for (const n of names) {
    // Workday: a tenant's own address sends a visitor on to its careers
    // site, and that address says which site it is.
    for (const pod of ["wd1", "wd5", "wd3", "wd12", "wd2", "wd10"]) {
      try {
        const res = await fetch(`https://${n}.${pod}.myworkdayjobs.com/`, { headers: { "User-Agent": UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(12_000) });
        const t = res.ok ? atsFrom(res.url) : null;
        if (t && t.ats === "workday" && t.site && agree) {
          feeds.push(t);
          break;
        }
      } catch {
        /* not on this pod */
      }
    }
    // Boards named in an address. Greenhouse says whose board it is, and
    // bestFeed holds it to that; the others are taken only where the
    // employer's name and web address agree on the word.
    feeds.push({ ats: "greenhouse", token: n });
    if (agree && n.length >= 5) {
      feeds.push({ ats: "lever", token: n }, { ats: "ashby", token: n });
    }
  }
  return feeds;
}

/** Why a board's list could not be confirmed: the answer its address gave. */
async function listAnswer(t) {
  const url =
    t.ats === "workday" ? `https://${t.token}.${t.pod}.myworkdayjobs.com/wday/cxs/${t.token}/${t.site}/jobs`
    : t.ats === "greenhouse" ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t.token)}/jobs`
    : t.ats === "lever" ? `https://api.lever.co/v0/postings/${encodeURIComponent(t.token)}?mode=json&limit=1`
    : null;
  if (!url) return "not asked";
  try {
    const res = await fetch(url, {
      method: t.ats === "workday" ? "POST" : "GET",
      headers: { "User-Agent": UA, Accept: "application/json", ...(t.ats === "workday" ? { "Content-Type": "application/json" } : {}) },
      ...(t.ats === "workday" ? { body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: "" }) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return `HTTP ${res.status}`;
    const j = await res.json().catch(() => null);
    const n = t.ats === "workday" ? j?.total : Array.isArray(j?.jobs) ? j.jobs.length : Array.isArray(j) ? j.length : null;
    return `answered, ${n ?? "no count"} listed`;
  } catch (e) {
    return String(e?.message ?? e).slice(0, 40);
  }
}

/** Systems whose postings are read by a job of their own, from the resolver's note. */
export const READ_SYSTEMS = ["oracle", "successfactors", "icims", "bamboohr", "jazzhr", "recruitee", "pinpoint", "teamtailor", "eightfold"];

/**
 * Every employer on the list, counted by where it stands and why. Counts
 * only: which employers they are is not said.
 */
export function census(rows) {
  const out = { total: rows.length, found: {}, unreadable: {}, waiting: 0, not_found: {} };
  const add = (bag, k) => (bag[k] = (bag[k] ?? 0) + 1);
  for (const r of rows) {
    const note = String(r.note ?? "");
    const on = (note.match(/runs on ([a-z0-9]+)/i) ?? [])[1]?.toLowerCase();
    if (r.status === "ok" && /list not read/i.test(note)) add(out.unreadable, on ?? "other");
    else if (r.status === "ok") add(out.found, r.ats ?? on ?? "other");
    else if (r.status === "pending") out.waiting++;
    else if (on) add(out.not_found, `on ${on}, no reader`);
    else if (/name does not resolve|could not be reached|secure connection failed/i.test(note)) add(out.not_found, `${failureClass({ status: "failed", note })?.cls ?? "unreachable"} (${netCode(note) ?? "other"})`);
    else if (/refused the visit/i.test(note)) add(out.not_found, `refused (${(note.match(/HTTP (\d{3})/) ?? note.match(/(ERR_[A-Z0-9_]+)/) ?? note.match(/(timeout)/i) ?? [])[1] ?? "other"})`);
    else if (/no application system recognised/i.test(note)) add(out.not_found, "site read, no system recognised");
    else if (/did not finish loading/i.test(note)) add(out.not_found, "site too slow");
    else if (/returned nothing/i.test(note)) add(out.not_found, `board seen, its list empty${(note.match(/its list answered: (HTTP \d{3}|answered)/) ?? [])[1] ? ` (${(note.match(/its list answered: (HTTP \d{3}|answered)/) ?? [])[1]})` : ""}`);
    else if (/does not look like/i.test(note)) add(out.not_found, "board seen, not this employer's");
    else add(out.not_found, note ? "older note" : "no note");
  }
  return out;
}

export function otherAddresses(careersUrl) {
  let host = "";
  try {
    host = new URL(careersUrl).hostname.toLowerCase();
  } catch {
    return [];
  }
  const base = host.replace(/^(www|careers?|jobs?|work|join|apply|hire|talent)\./, "");
  if (!base.includes(".")) return [];
  const all = [
    `https://www.${base}/careers`,
    `https://careers.${base}/`,
    `https://jobs.${base}/`,
    `https://www.${base}/jobs`,
    `https://www.${base}/company/careers`,
    `https://www.${base}/about/careers`,
  ];
  const same = (u) => u.replace(/\/+$/, "").toLowerCase();
  return all.filter((u) => same(u) !== same(careersUrl));
}

async function look(browser, name, careersUrl) {
  const context = await browser.newContext({
    userAgent: UA,
    viewport: { width: 1366, height: 900 },
    locale: "en-US",
  });
  // Pictures, fonts and video are most of a careers page's weight and none of
  // its information.
  await context
    .route("**/*", (route) =>
      ["image", "media", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue(),
    )
    .catch(() => {});

  const reached = new Set();
  context.on("request", (req) => {
    const u = req.url();
    if (u.startsWith("http")) reached.add(u);
  });

  const visited = [];
  let blocked = null;
  const result = { feeds: [], others: new Map(), hosts: new Map(), ways: new Map(), unfamiliar: [], pages: 0, final: careersUrl, blocked: null };

  const settle = async (page) => {
    await page.waitForLoadState("domcontentloaded", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(3500);
  };
  const read = async (page) => {
    const urls = new Set([...reached, ...(await addressesOn(page))]);
    for (const p of context.pages()) urls.add(p.url());
    const seen = readAddresses(urls);
    for (const f of seen.feeds) {
      if (!result.feeds.some((x) => x.ats === f.ats && x.token === f.token && (x.site ?? "") === (f.site ?? ""))) result.feeds.push(f);
    }
    for (const [k, n] of seen.others) result.others.set(k, Math.max(result.others.get(k) ?? 0, n));
    for (const [k, h] of seen.hosts) if (!result.hosts.has(k)) result.hosts.set(k, h);
    for (const [k, w] of seen.ways ?? []) if (!result.ways.has(k)) result.ways.set(k, w);
    // What the page's own markup says (atsid.mjs): a system drawn by script
    // leaves its marks there and nowhere in an address. And, where nothing
    // known is found, where the page sends applicants off the site.
    const html = await page.content().catch(() => "");
    const id = identify({ url: page.url(), html: html.slice(0, 1_500_000) });
    for (const sys of id.systems) if (!FEED_NAMES.has(sys.name) && !result.others.has(sys.name)) result.others.set(sys.name, 1);
    for (const u of [...id.unfamiliar, ...unfamiliarIn(urls, page.url())]) if (!result.unfamiliar.includes(u.host)) result.unfamiliar.push(u.host);
    return result.feeds.length > 0;
  };

  try {
    const page = await context.newPage();
    const open = async (url) => {
      blocked = null;
      const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 35_000 }).catch((e) => {
        blocked = String(e?.message ?? e).split("\n")[0].slice(0, 80);
        return null;
      });
      if (res && res.status() >= 400) blocked = `HTTP ${res.status()}`;
      return res;
    };
    let first = await open(careersUrl);
    // An address that no longer exists is usually a careers subdomain that
    // was retired: careers.tenethealth.com is gone, tenethealth.com is not,
    // and its front page links to wherever the jobs went.
    if (!first && /ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_CERT|ERR_SSL/i.test(blocked ?? "")) {
      try {
        const host = new URL(careersUrl).hostname.split(".");
        const base = host.slice(-2).join(".");
        for (const alt of [`https://www.${base}/careers`, `https://www.${base}/`, `https://${base}/`]) {
          first = await open(alt);
          if (first && first.status() < 400) break;
        }
      } catch {
        /* keep the first failure */
      }
    }
    // A careers address that was only ever a guess — "www.<site>/careers"
    // for a business found on the map — answers "no such page" more often
    // than not: 248 employers were written off that way. The front page is
    // there, and links to wherever the jobs are.
    if (first && [404, 410].includes(first.status())) {
      try {
        const front = new URL("/", careersUrl).href;
        if (front.replace(/\/+$/, "") !== careersUrl.replace(/\/+$/, "")) {
          const alt = await open(front);
          if (alt && alt.status() < 400) first = alt;
          else blocked = `HTTP ${first.status()}`;
        }
      } catch {
        /* keep the first answer */
      }
    }
    await settle(page);
    visited.push(page.url());
    result.final = page.url();
    if (await read(page)) return result;

    // Two rounds in: the search page, then a posting and its Apply button.
    const queue = (await waysIn(page)).slice(0, 4);
    const tried = new Set([page.url().split("#")[0]]);
    for (let hop = 0; hop < 7 && queue.length; hop++) {
      const next = queue.shift();
      if (!next || tried.has(next.href)) continue;
      tried.add(next.href);
      await page.goto(next.href, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
      await settle(page);
      visited.push(page.url());
      if (await read(page)) return result;

      // An Apply control that is a button, not a link: press it and watch
      // where the browser goes.
      if (next.detail) {
        const apply = page
          .locator('a, button, [role=button]')
          .filter({ hasText: /^\s*apply( now| today| for this job)?\s*$/i })
          .first();
        if (await apply.isVisible().catch(() => false)) {
          await apply.click({ timeout: 4000 }).catch(() => {});
          await page.waitForTimeout(4500);
          if (await read(page)) return result;
        }
      }
      const more = await waysIn(page);
      // From a search page, the postings; from anywhere else, its best links.
      const details = more.filter((x) => x.detail).slice(0, 2);
      const rest = more.filter((x) => !x.detail).slice(0, 2);
      for (const x of [...details, ...rest]) if (!tried.has(x.href)) queue.unshift(x);
      if (queue.length > 8) queue.length = 8;
    }
    return result;
  } catch (e) {
    blocked = blocked ?? String(e?.message ?? e).split("\n")[0].slice(0, 80);
    return result;
  } finally {
    result.pages = visited.length;
    result.blocked = blocked;
    await context.close().catch(() => {});
  }
}

/**
 * Could this feed be this employer's?
 *
 * A Workday tenant belongs to one employer, so reaching one from a company's
 * own careers site is as good as being told. A Greenhouse or Lever board is
 * just a name in a URL, and careers sites link to other people's: the vendor
 * that built the site, a partner, a parent. Saving one of those would file a
 * stranger's openings under this employer's name, so a board has to look like
 * the company it is being attached to.
 */
export function plausible(name, t) {
  if (t.ats === "workday") return true;
  const n = flat(name);
  const k = flat(t.token);
  if (!n || k.length < 2) return false;
  if (n.includes(k) || k.includes(n)) return true;
  return String(name).toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && k.includes(w));
}

const flat = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Does the board say it belongs to this employer?
 *
 * A board token is a short word, and short words are shared: "gemini",
 * "cedar" and "carta" are each somebody's company. Greenhouse states the
 * company a board belongs to, so where an employer was named by its board
 * the two names have to agree. True when they do or when the board does not
 * say; false only on a stated name that is somebody else's.
 */
async function boardIsTheirs(name, t) {
  if (t.ats !== "greenhouse") return true;
  try {
    const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t.token)}`);
    const said = String(j?.name ?? "");
    if (!said) return true;
    const a = flat(name);
    const b = flat(said);
    if (a.includes(b) || b.includes(a)) return true;
    return String(name).toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && b.includes(w));
  } catch {
    return true;
  }
}

/** Of several feeds found, the one the public should apply through. */
async function bestFeed(feeds, name) {
  let best = null;
  for (const f of feeds.filter((x) => plausible(name, x)).slice(0, 6)) {
    const n = await openings(f);
    if (n === null || n < 1) continue;
    if (!(await boardIsTheirs(name, f))) continue;
    // A tenant often has a campus or internal site beside the main one.
    const side = /intern|campus|student|alumni|internal|university|early/i.test(f.site ?? "");
    const rank = (side ? 0 : 1_000_000) + n;
    if (!best || rank > best.rank) best = { feed: f, count: n, rank };
  }
  return best;
}

/**
 * Whether robots.txt lets an address be opened (its rules for this tool, else
 * "*"; read once per site with this tool's own name; no robots.txt: yes).
 * The browser opens nothing robots.txt forbids, as the cheap pass never did.
 */
const ROBOTS = new Map();
export async function robotsAllows(url, fetchImpl = fetch) {
  let u;
  try { u = new URL(url); } catch { return true; }
  if (!ROBOTS.has(u.origin)) {
    ROBOTS.set(u.origin, (async () => {
      try {
        const r = await fetchImpl(`${u.origin}/robots.txt`, { headers: { "User-Agent": UA_PROBE }, signal: AbortSignal.timeout(10_000) });
        if (r.ok) { const t = await r.text(); if (!/<html/i.test(t.slice(0, 300))) return robotsRules(t).rules; }
      } catch { /* no robots.txt: nothing forbidden */ }
      return [];
    })());
  }
  return allowed(await ROBOTS.get(u.origin), u.pathname + u.search);
}

/** How a find is described in its note, by the way it was made. */
const viaWords = (via) => (via === "probe" ? "found by the cheap pass" : via === "intel" ? "found by layered discovery" : "found with a browser");
const viaTag = (via) => (via === "probe" ? "probe" : via === "intel" ? "layered" : "browser");

// ---------------------------------------------------------------------------
if (process.env.RESOLVE_IMPORT_ONLY !== "1") {
  let list = [];
  if (LOCAL) {
    list = LOCAL.split(",").map((pair, i) => {
      const [name, url] = pair.split("|");
      return { id: `local-${i}`, name: name.trim(), careers_url: url.trim() };
    });
  } else {
    if (!SUPABASE_URL || !ANON_KEY || !AP_EMAIL || !AP_PASSWORD) {
      console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD.");
      process.exit(1);
    }
    await auth({ email: AP_EMAIL, password: AP_PASSWORD }, "password");
    // What discovery knows per employer (company_candidates.discovery, migration
    // 20261202160000): used when the column is there, else read from the note.
    HAS_DISCOVERY = Array.isArray(await db("company_candidates?select=discovery&limit=1").catch(() => null));
    console.log(`discovery knowledge: ${HAS_DISCOVERY ? "the column" : "the note (the column is not there yet)"}`);
    // There was a list of employers near the owner kept beside this file.
    // It is gone on purpose: this repository is public, and such a list says
    // where somebody lives. Its employers are in the database already, and
    // the employers near each person now come from the map (nearby.mjs).
    // An employer on a system that has a reader of its own is found, not
    // failed. Ones marked before that was the rule are put right here, in
    // one statement each, rather than waiting weeks to be looked at again.
    if (APPLY) {
      for (const sys of READ_SYSTEMS) {
        await db(`company_candidates?status=eq.failed&note=ilike.*runs%20on%20${sys}%20at*`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "ok" }),
        }).catch(() => {});
      }
    }
    // Where every employer stands, by kind and count: what the panel's
    // "resolved" and "failed" are made of.
    try {
      const all = await allRows(db, "company_candidates?select=status,ats,note");
      console.log(`census: ${JSON.stringify(census(all))}`);
      // Employers on a system an adapter is being built for: kept, by their note, for that adapter.
      console.log(`adapter queue (employers seen on ADP, Paylocity, UKG; read once their adapter is in READ_SYSTEMS): ${JSON.stringify(adapterQueue(all))}`);
    } catch (e) {
      console.log(`census: could not be read (${String(e.message).slice(0, 60)})`);
    }
    // Never looked at first; then what failed, longest ago first — but not
    // what failed within the week. A site that refused the visit yesterday
    // refuses it today: a thousand failed employers were each being opened
    // again every day or so, which is most of what this job can do in a
    // day, spent on reaching the same answer. Once a week is often enough
    // for a site to have changed. The one exception is made once: employers
    // written off as "no such page" before the front page was tried (28 Nov)
    // are looked at again now, whenever they were last looked at.
    // The catalogue monitor's finds (resolve.yml's monitor shards): added to
    // the shared list the way natcat adds the cold tier (its own dedup by
    // name, domain, board and address, and its own record shape), so they
    // are looked at below, first, with the plain look's answer already in
    // hand (no site is asked twice).
    if (MONITOR_FOUND) {
      const found = readFound(MONITOR_FOUND, fs, process.env.MONITOR_STATE_KEY || "");
      try {
        process.env.NATCAT_IMPORT_ONLY = "1";
        const nc = await import("./natcat.mjs");
        const [cands, comps] = await Promise.all([allRows(db, "company_candidates?select=name,careers_url,resolved_url"), allRows(db, "companies?select=name,careers_url,ats,token")]);
        const tally = {};
        const fresh = nc.freshFromList(found.map((f) => ({ name: f.name, domain: f.domain, site: f.careers_url, state: f.state, source: "cold-monitor", promise: f.promise, v: f.v })), nc.heldFrom({ candidates: cands, companies: comps }), tally);
        const byV = {};
        for (const f of fresh) byV[f.v] = (byV[f.v] ?? 0) + 1;
        let added = 0;
        if (APPLY) {
          const rows = fresh.map((r) => nc.asCandidate({ ...r, prio: { score: r.promise } }));
          for (let i = 0; i < rows.length; i += 50) {
            try {
              await db("company_candidates?on_conflict=user_id,careers_url", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(rows.slice(i, i + 50)) });
              added += Math.min(50, rows.length - i);
            } catch (e) {
              console.log(`monitor: a batch could not be added (${String(e?.message ?? e).slice(0, 80)})`);
            }
          }
        }
        console.log(`monitor: ${found.length} employer(s) handed on; already in the list ${tally.held ?? 0}; new ${fresh.length} by what the plain look saw ${JSON.stringify(byV)}; ${APPLY ? `added ${added}` : "report only: none added"}`);
      } catch (e) {
        console.log(`monitor: the hand-on could not be read (${String(e?.message ?? e).slice(0, 80)})`);
      }
      MONITOR_SEEDS = new Map(found.map((f) => [String(f.careers_url).replace(/\/+$/, "").toLowerCase(), f]));
    }
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const FRONT_PAGE_TRIED_FROM = "2026-11-28T07:40:00Z";
    list =
      (await db(
        (process.env.ONLY_SYSTEM
          ? `company_candidates?status=in.(failed,pending)&note=ilike.*runs%20on%20${encodeURIComponent(process.env.ONLY_SYSTEM)}*`
          : `company_candidates?or=(status.eq.pending,and(status.eq.failed,checked_at.lt.${weekAgo}),and(status.eq.failed,note.ilike.*HTTP%2040*,checked_at.lt.${FRONT_PAGE_TRIED_FROM}))`) +
          `&select=id,name,careers_url,note,status,checked_at${HAS_DISCOVERY ? ",discovery" : ""}&order=checked_at.asc.nullsfirst&limit=${process.env.ONLY_SYSTEM ? MAX : MAX * 3}`,
      // Should the database not take the question as put, the plain one is asked: everything not yet placed.
      ).catch(() => db(`company_candidates?status=in.(failed,pending)&select=id,name,careers_url,note,status,checked_at&order=checked_at.asc.nullsfirst&limit=${MAX}`))) ?? [];
    // Gone for good (the domain does not resolve twice, no careers page twice,
    // a refusal twice, a robots.txt "no") is not looked at again, unless a way
    // that can help has been added since it was judged (reconsider).
    CAPS.systems = [...READ_SYSTEMS, ...FEED_NAMES];
    const before = list.length;
    const { classifyCandidateFailure } = await import("./activation.mjs");
    list = list.filter((c) => {
      if (c.status !== "failed") return true;
      if (classifyCandidateFailure(c).reason === "newly_supported_ats") return true;
      return worthALook(c.discovery ?? null, CAPS);
    });
    if (before !== list.length) console.log(`discovery knowledge: ${before - list.length} employer(s) gone for good left alone`);
    // A failure that does not change week to week is not due a look every
    // week (discoknow.mjs dueForLook): it goes behind everything that is, and
    // is looked at only with room left over (so it never holds the oldest
    // places in the list against what is due). A run asked for one system
    // looks at all of them.
    const today = new Date().toISOString().slice(0, 10);
    const notDue = new Set(process.env.ONLY_SYSTEM ? [] : list.filter((c) => c.status === "failed" && !dueForLook(c.discovery ?? null, CAPS, today)).map((c) => c.id));
    if (notDue.size) console.log(`discovery knowledge: ${notDue.size} employer(s) not due another look yet (same failure, backing off): only with room left over`);
    // The monitor's finds, when they are not among the oldest already asked for.
    if (MONITOR_SEEDS.size) {
      const more = (await db(`company_candidates?status=eq.pending&note=like.${encodeURIComponent("list: cold-monitor*")}&select=id,name,careers_url,note,status,checked_at&limit=${MAX}`).catch(() => [])) ?? [];
      const have = new Set(list.map((c) => c.id));
      for (const c of more) if (!have.has(c.id)) list.push(c);
    }
    // Never looked at first, as before; among those the people's regions (NJ, then NY/PA, then the East Coast), then natcat's priority.
    // The monitor's finds lead: those settled without a browser, then hiring signs, then careers pages.
    const seedOf = (c) => MONITOR_SEEDS.get(String(c.careers_url ?? "").replace(/\/+$/, "").toLowerCase());
    const ordered = orderForResolver(list);
    list = [...ordered.filter(seedOf).sort((a, b) => handedRank(seedOf(a).v) - handedRank(seedOf(b).v)), ...ordered.filter((c) => !seedOf(c) && !notDue.has(c.id)), ...ordered.filter((c) => !seedOf(c) && notDue.has(c.id))].slice(0, MAX);
  }
  hideNames(list.map((c) => c.name));
  // The plain look the monitor already made, kept for the employers it handed on.
  const seeded = new Map();
  for (const c of list) {
    const f = MONITOR_SEEDS.get(String(c.careers_url ?? "").replace(/\/+$/, "").toLowerCase());
    if (f?.probe) seeded.set(c.id, f.probe);
  }
  console.log(`${list.length} employer(s) to look at; ${APPLY && !LOCAL ? "saving what is found" : "report only"}.`);

  // The cheap pass first: what it settles never opens a browser.
  const probeStarted = Date.now();
  const probed = PROBE ? await prepass(list.filter((c) => !seeded.has(c.id)), { fetchText: plainFetch(), atsFrom, concurrency: PROBE_CONCURRENCY, budgetMs: Math.min(15 * 60_000, BUDGET_MS / 3) }).catch(() => new Map()) : new Map();
  for (const [id, p] of seeded) probed.set(id, p);
  if (seeded.size) console.log(`monitor: ${seeded.size} employer(s) in this batch with the monitor's plain look in hand (not asked again)`);
  if (PROBE) {
    const v = [...probed.values()];
    console.log(`cheap pass: ${v.length} of ${list.length} employer(s) in ${Math.round((Date.now() - probeStarted) / 1000)} s, ${v.reduce((n, r) => n + r.requests, 0)} request(s); a hiring system seen at ${v.filter((r) => r.feeds.length).length}, another system at ${v.filter((r) => !r.feeds.length && r.others.size).length}; JobPosting markup at ${v.filter((r) => r.postings.count).length}; refused ${v.filter((r) => r.refused).length}; robots.txt said no at ${v.filter((r) => r.robotsNo).length}`);
  }
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const started = Date.now();
  const tally = { found: 0, other: 0, nothing: 0, blocked: 0, unverified: 0, skipped: 0 };
  const byAts = {};
  const byOther = {};
  const otherNames = {};
  const lines = [];
  let cursor = 0;

  const save = async (c, patch) => {
    if (!APPLY || LOCAL) return;
    // Where the employer came from stays on its record when what was found
    // is written over the rest: it is what the worth of each way of finding
    // employers is measured by afterwards.
    const from = originOf(c.note);
    if (from && patch.note && !patch.note.includes(from)) patch = { ...patch, note: `${String(patch.note).slice(0, 376 - from.length)}; ${from}` };
    const at = new Date().toISOString();
    const body = { ...patch, checked_at: at };
    // What discovery now knows about this employer, carried forward from what it knew.
    if (HAS_DISCOVERY) {
      const now = knowledgeFromNote({ status: patch.status, note: patch.note, ats: patch.ats ?? null, token: patch.token ?? null, resolved_url: patch.resolved_url ?? null, checked_at: at });
      body.discovery = nextKnowledge(c.discovery ?? null, now, { caps: CAPS, today: at.slice(0, 10), nextDays: patch.status === "failed" ? 7 : null });
    }
    await db(`company_candidates?id=eq.${c.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(body),
    }).catch((e) => console.log(`  could not update ${c.name}: ${String(e.message).slice(0, 80)}`));
  };

  async function worker() {
    for (;;) {
      const c = list[cursor++];
      if (!c) return;
      if (Date.now() - started > BUDGET_MS) {
        tally.skipped++;
        continue;
      }
      let seen = null;
      // An address that is already a job board says what it is; there is
      // nothing to look for.
      const named = atsFrom(c.careers_url);
      if (named && !named.other) {
        seen = { feeds: [named], others: new Map(), hosts: new Map(), pages: 0, final: c.careers_url, blocked: null };
      }
      // The cheap pass's answer: a hiring system it saw whose own list answers for this employer,
      // or a system the applier only names; a refusal is honoured (no browser visit to that host).
      const pr = probed.get(c.id);
      if (!seen && pr?.feeds.length) {
        const ok = await bestFeed(pr.feeds, c.name).catch(() => null);
        if (ok) {
          tally.probe = (tally.probe ?? 0) + 1;
          seen = { feeds: [ok.feed], others: pr.others, hosts: pr.hosts, pages: pr.requests, final: pr.careersUrl ?? c.careers_url, blocked: null, via: "probe" };
        }
      }
      if (!seen && pr && !pr.feeds.length && pr.others.size) {
        tally.probe = (tally.probe ?? 0) + 1;
        seen = { feeds: [], others: pr.others, hosts: pr.hosts, pages: pr.requests, final: pr.careersUrl ?? c.careers_url, blocked: null, via: "probe" };
      }
      // A site that refused, or whose robots.txt says no, is never opened; but
      // that does not end the search for the employer: the ways that never
      // touch the site (the hiring systems asked by name, and agent U's
      // off-site layers) are still tried below.
      const keepOff = pr?.refused ? pr.refused : pr?.robotsNo && !pr?.careersUrl ? "robots.txt says no" : null;
      // NEXUS 3 (sharedintel.mjs): a board an earlier round verified from this
      // employer's own pages, as a hint only. Its own list must still answer for
      // this employer (bestFeed), exactly as for any other feed; one request.
      if (!seen) {
        const dom = SHARED.employerDomain(c.careers_url);
        const hinted = dom ? SHARED.feedOfFact((await SHARED.readShared(db, "employer", [dom])).get(dom)) : null;
        const ok = hinted && FEED_NAMES.has(hinted.ats) ? await bestFeed([hinted], c.name).catch(() => null) : null;
        if (ok) {
          SHARED.countReused();
          tally.shared = (tally.shared ?? 0) + 1;
          seen = { feeds: [ok.feed], others: new Map(), hosts: new Map(), pages: 0, final: c.careers_url, blocked: null, via: "shared" };
        }
      }
      // The quick way first: the hiring systems the applier already works
      // on are asked for this employer by name. That is a handful of plain
      // requests against a browser visit of a minute or more, and for a
      // large employer it is usually enough. Only what it does not settle is
      // looked at with the browser.
      if (!seen) {
        const quick = await bestFeed(await askFeedsByName(c.name, c.careers_url).catch(() => []), c.name).catch(() => null);
        if (quick) {
          tally.quick = (tally.quick ?? 0) + 1;
          seen = { feeds: [quick.feed], others: new Map(), hosts: new Map(), pages: 0, final: c.careers_url, blocked: null };
        }
      }
      // ---------------------------------------------------------------------
      // CALL POINT (agent U): layered discovery, after the cheap pass and the
      // ask by name, before the browser. Until ./employerintel.mjs exists this
      // does nothing; the coordinator wires the evidence's shape. It counts
      // only where it names a board whose own list answers for this employer
      // (bestFeed, the name check) or a system the applier names. A site that
      // refused or said no in robots.txt is passed as offsite: only layers that
      // never touch the site may be used for it.
      // ---------------------------------------------------------------------
      if (!seen && INTEL?.discoverEmployer) {
        // discoverEmployer answers { status, feed, system, careersUrl }; resolverSeen puts it in the worker's shape.
        const ev = await INTEL.discoverEmployer({ id: c.id, name: c.name, careers_url: c.careers_url, offsite: Boolean(keepOff) }, { fetch: INTEL_CLIENT ?? plainFetch(), atsFrom, cc: await ccFor(), offsite: Boolean(keepOff), budget: { requests: 12, ms: 30_000 } }).catch(() => null);
        const got = ev && INTEL.resolverSeen ? INTEL.resolverSeen(ev, c.careers_url) : null;
        const feeds = (got?.feeds ?? (Array.isArray(ev?.feeds) ? ev.feeds : [])).filter((f) => f && f.ats && f.token && FEED_NAMES.has(f.ats));
        const ok = feeds.length ? await bestFeed(feeds, c.name).catch(() => null) : null;
        if (ok) {
          tally.intel = (tally.intel ?? 0) + 1;
          seen = { feeds: [ok.feed], others: new Map(), hosts: new Map(), pages: 0, final: ev.careersUrl ?? c.careers_url, blocked: null, via: "intel" };
          // NEXUS 3: learned only where the board was found on the employer's own
          // pages (never by a guess by name) and its own list answered for them.
          const dom = SHARED.employerDomain(c.careers_url);
          const fact = SHARED.boardFact(ok.feed);
          if (dom && fact && SHARED.OWN_PAGE_LAYERS.has(String(ev.layer ?? "")) && ev.careersUrl) await SHARED.noteShared(db, { kind: "employer", key: dom, value: fact }, ev.careersUrl).catch(() => null);
        } else if (got?.others?.size && [...got.others.keys()].every((k) => /^[a-z0-9 _-]{2,30}$/i.test(k))) {
          tally.intel = (tally.intel ?? 0) + 1;
          seen = { ...got, feeds: [], blocked: null, via: "intel" };
        } else if (typeof ev?.system === "string" && /^[a-z0-9 _-]{2,30}$/i.test(ev.system)) {
          tally.intel = (tally.intel ?? 0) + 1;
          seen = { feeds: [], others: new Map([[ev.system.toLowerCase(), 1]]), hosts: new Map([[ev.system.toLowerCase(), String(ev.host ?? "")]]), pages: 0, final: ev.careersUrl ?? c.careers_url, blocked: null, via: "intel" };
        }
        if (ev?.evidence?.ccStatus) tally.commoncrawl = (tally.commoncrawl ?? 0) + 1;
      }
      if (!seen && keepOff) seen = { feeds: [], others: new Map(), hosts: new Map(), pages: 0, final: c.careers_url, blocked: keepOff };
      // robots.txt is obeyed by the browser too.
      if (!seen && !(await robotsAllows(c.careers_url))) seen = { feeds: [], others: new Map(), hosts: new Map(), pages: 0, final: c.careers_url, blocked: "robots.txt says no" };
      try {
        seen ??= await Promise.race([
          look(browser, c.name, c.careers_url),
          new Promise((r) => setTimeout(() => r(null), PER_SITE_MS)),
        ]);
      } catch {
        seen = null;
      }
      // A careers address that is dead — not found, or no such site — is a
      // wrong guess at the address, not an employer without jobs. The usual
      // places are tried before giving up: careers and jobs under the
      // employer's own name, and the pages of those names on its main site.
      if (seen && !seen.feeds.length && !seen.others.size && seen.blocked) {
        for (const other of afterRefusal(c.careers_url, seen.blocked)) {
          if (Date.now() - started > BUDGET_MS) break;
          if (!(await robotsAllows(other))) continue;
          let again = null;
          try {
            again = await Promise.race([
              look(browser, c.name, other),
              new Promise((r) => setTimeout(() => r(null), PER_SITE_MS)),
            ]);
          } catch {
            again = null;
          }
          if (again && (again.feeds.length || again.others.size)) {
            tally.elsewhere = (tally.elsewhere ?? 0) + 1;
            seen = again;
            c.careers_url = other;
            break;
          }
        }
      }
      if (!seen) {
        tally.nothing++;
        lines.push(`  ?  ${c.name} — took too long`);
        await save(c, { status: "failed", note: "browser: the careers site did not finish loading in time" });
        continue;
      }

      const best = seen.feeds.length ? await bestFeed(seen.feeds, c.name) : null;
      if (best) {
        const t = best.feed;
        tally.found++;
        byAts[t.ats] = (byAts[t.ats] ?? 0) + 1;
        lines.push(`  ok ${c.name} — ${t.ats} ${t.token}${t.site ? "/" + t.site : ""} (${best.count} openings, ${seen.pages} page(s))`);
        if (APPLY && !LOCAL) {
          try {
            const where =
              `ats=eq.${t.ats}&token=eq.${encodeURIComponent(t.token)}&` +
              (t.site ? `site=eq.${encodeURIComponent(t.site)}` : "site=is.null");
            const have = (await db(`companies?${where}&select=id&limit=1`)) ?? [];
            const row = {
              ats: t.ats, token: t.token, name: c.name, enabled: true,
              pod: t.pod ?? null, site: t.site ?? null, careers_url: c.careers_url, last_error: null,
            };
            // Already pulled under some name: leave that row as it is.
            if (!have.length) {
              await db("companies", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([row]) });
            }
            await save(c, {
              status: "ok", ats: t.ats, token: t.token, pod: t.pod ?? null, site: t.site ?? null,
              resolved_url: seen.final, note: `${viaWords(seen.via)} (${best.count} openings)`,
            });
          } catch (e) {
            lines.push(`     could not save ${c.name}: ${String(e.message).slice(0, 90)}`);
          }
        }
        continue;
      }

      if (seen.feeds.length) {
        // An address of the right shape that could not be confirmed: its feed
        // did not answer, or the board does not look like this employer's.
        tally.unverified++;
        const f = seen.feeds.find((x) => plausible(c.name, x)) ?? seen.feeds[0];
        const why = plausible(c.name, f) ? "its job feed returned nothing" : "the board does not look like this employer's";
        const said = await listAnswer(f).catch(() => "?");
        lines.push(`  ~  ${c.name} — ${f.ats} ${f.token}${f.site ? "/" + f.site : ""} seen, but ${why} [${f.ats}${f.pod ? " " + f.pod : ""}: ${said}; ${seen.feeds.length} address(es) seen]`);
        // Still worth knowing what else the site runs on.
        const also = seen.others.size ? ` Also reaches ${[...seen.others.keys()].slice(0, 3).join(", ")}.` : "";
        await save(c, {
          status: "failed", resolved_url: seen.final,
          note: `browser: saw ${f.ats} ${f.token}${f.site ? "/" + f.site : ""}, but ${why} (its list answered: ${said}).${also}`.slice(0, 380),
        });
        if (!seen.others.size) continue;
        const top = [...seen.others.entries()].sort((x, y) => y[1] - x[1])[0][0];
        byOther[top] = (byOther[top] ?? 0) + 1;
        (otherNames[top] ??= []).push(c.name);
        continue;
      }

      if (seen.others.size) {
        const top = [...seen.others.entries()].sort((a, b) => b[1] - a[1])[0][0];
        tally.other++;
        byOther[top] = (byOther[top] ?? 0) + 1;
        (otherNames[top] ??= []).push(c.name);
        const at = seen.hosts?.get(top) ?? "";
        lines.push(`  -  ${c.name} — runs on ${top}${at ? ` (${at})` : ""}`);
        // A system with a reader of its own is an employer found, not one
        // failed: its postings are pulled by that reader from this note.
        const READ = READ_SYSTEMS.includes(top);
        await save(c, {
          status: READ ? "ok" : "failed", resolved_url: seen.final,
          note: `${viaTag(seen.via)}: ${READ ? `runs on ${top}${at ? ` at ${at}` : ""}, read by its own job` : (queueNote(top, at) ?? `runs on ${top}${at ? ` at ${at}` : ""}, which the applier does not handle yet`)}${seen.ways?.get(top) ? `; way in ${seen.ways.get(top)}` : ""}`.slice(0, 380),
        });
        continue;
      }

      // The systems the applier already works on, asked by name.
      const asked = await bestFeed(await askFeedsByName(c.name, c.careers_url).catch(() => []), c.name).catch(() => null);
      if (asked) {
        const t = asked.feed;
        tally.found++;
        tally.byname = (tally.byname ?? 0) + 1;
        byAts[t.ats] = (byAts[t.ats] ?? 0) + 1;
        lines.push(`  ok ${c.name} — ${t.ats} ${t.token}${t.site ? "/" + t.site : ""}, found by asking it (${asked.count} openings)`);
        if (APPLY && !LOCAL) {
          try {
            const where = `ats=eq.${t.ats}&token=eq.${encodeURIComponent(t.token)}&` + (t.site ? `site=eq.${encodeURIComponent(t.site)}` : "site=is.null");
            const have = (await db(`companies?${where}&select=id&limit=1`)) ?? [];
            if (!have.length) {
              await db("companies", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ ats: t.ats, token: t.token, name: c.name, enabled: true, pod: t.pod ?? null, site: t.site ?? null, careers_url: c.careers_url, last_error: null }]) });
            }
            await save(c, { status: "ok", ats: t.ats, token: t.token, pod: t.pod ?? null, site: t.site ?? null, resolved_url: seen.final, note: `asked ${t.ats} by name (${asked.count} openings)` });
          } catch (e) {
            lines.push(`     could not save ${c.name}: ${String(e.message).slice(0, 90)}`);
          }
        }
        continue;
      }

      // Then the two systems with readers of their own that can be asked by
      // the employer's name.
      const named2 = await askByName(c.careers_url).catch(() => null);
      if (named2) {
        tally.asked = (tally.asked ?? 0) + 1;
        byOther[named2.system] = (byOther[named2.system] ?? 0) + 1;
        lines.push(`  ok ${c.name} — on ${named2.system}, found by asking it`);
        await save(c, { status: "ok", resolved_url: seen.final, note: `asked: runs on ${named2.system} at ${named2.host}, read by its own job` });
        continue;
      }

      if (seen.blocked) tally.blocked++;
      else tally.nothing++;
      lines.push(`  ?  ${c.name} — ${seen.blocked ? visitFailedNote(seen.blocked).replace(/^browser: /, "") : `nothing recognised on ${seen.pages} page(s)`}`);
      await save(c, {
        status: "failed", resolved_url: seen.final,
        // A refusal only where the site answered (failclass.mjs): a dead name, a dropped connection or a
        // certificate is said as what it is, its code only (never the address the browser's message carried).
        note: seen.blocked
          ? visitFailedNote(seen.blocked)
          : `browser: no application system recognised after ${seen.pages} page(s)${seen.unfamiliar?.length ? `; unfamiliar: ${seen.unfamiliar.slice(0, 2).join(", ")}` : ""}${pr?.postings?.count ? `; own careers page with ${pr.postings.count} JobPosting(s), newest ${pr.postings.newest ?? "undated"}` : ""}`,
      });
    }
  }

  await Promise.all(Array.from({ length: WORKERS }, worker));
  await browser.close().catch(() => {});

  console.log(lines.join("\n"));
  console.log(SHARED.sharedLine());
  console.log(`result: ${JSON.stringify(tally)} in ${Math.round((Date.now() - started) / 60000)} min`);
  console.log(`now pullable, by system: ${JSON.stringify(byAts)}`);
  console.log(`on systems the applier does not handle yet: ${JSON.stringify(byOther)}`);
  for (const [k, names] of Object.entries(otherNames)) console.log(`  ${k}: ${names.length} employer(s)`);
  process.exit(0);
}
