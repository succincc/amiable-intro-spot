/**
 * Employer-direct discovery: what an employer's own careers page publishes
 * when no hiring system was recognised on it (natcat's "own page, no system
 * recognised", 387 in NJ and 1,678 remote on 3 Dec).
 *
 * Pure functions, page text in, findings out; discover.mjs `readSite` uses
 * them inside its robots gate, so every request still goes through one
 * function that keeps robots.txt, terms.mjs, the identifying User-Agent,
 * Crawl-delay, the per-host and per-run budgets. Nothing is fetched here.
 *
 * What it reads, all published for programs or for anyone:
 *   - schema.org JobPosting written as microdata (JSON-LD is jobposting.mjs's
 *     postingsIn, already used);
 *   - a hiring system's widget embedded in the page (an iframe, a script or
 *     its settings) for Greenhouse, Lever, Ashby, Workable, Recruitee,
 *     Teamtailor, BreezyHR, JazzHR, BambooHR, Paylocity, iCIMS and Workday:
 *     its board's own address, so the reader that already reads that system
 *     reads it (discofocus.mjs handOn: a `companies` row or the shared
 *     list's note; sysread.mjs for Breezy);
 *   - the site's link to its own careers page ("Careers", "Jobs", "Join
 *     us"), followed one step to the list;
 *   - each posting's own application route (an ApplyAction, the page's
 *     "Apply" link or form), only where it is the employer's own site or a
 *     known hiring system, never a job board.
 *
 * Sitemaps (with lastmod) and RSS/Atom feeds the page offers are read by
 * discover.mjs already (sitemapEntries, feedLinks); this adds nothing there.
 */
import { baseDomain, systemOfUrl } from "./atsid.mjs";
import { neverRead } from "./terms.mjs";

/** The ways a site can yield something, as counted in a run's line. */
export const METHODS = ["jsonld", "microdata", "widget", "sitemap", "feed", "career_link", "system_list", "links"];

const NOT_TENANT = /^(www|app|api|apps|help|support|assets|static|cdn|scripts|embed|widget|widgets|careers|jobs|apply|boards|job-boards|resources|blog|status|docs|j|v\d|en|en-us)$/i;
const TOKEN = /^[a-z0-9][a-z0-9_.-]{0,80}$/i;

/** Which tag a match at `i` sits in: iframe -> frame, script -> script, else link. */
function howAt(html, i) {
  const open = html.lastIndexOf("<", i);
  const tag = (html.slice(open + 1, open + 12).match(/^[a-z]+/i)?.[0] ?? "").toLowerCase();
  if (tag === "iframe") return "frame";
  if (tag === "script") return /^<script\b[^>]*\ssrc=/i.test(html.slice(open, i + 1)) ? "script" : "settings";
  if (tag === "a" || tag === "form") return "link";
  return "markup";
}

// [system, pattern, (match) -> canonical board address or null]
const WIDGETS = [
  ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/embed\/job_(?:board|app)(?:\/js)?\?(?:[^"'\s<>]*&(?:amp;)?)?for=([a-z0-9_-]+)/gi, (m) => `https://boards.greenhouse.io/${m[1].toLowerCase()}`],
  ["greenhouse", /boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/gi, (m) => `https://boards.greenhouse.io/${m[1].toLowerCase()}`],
  ["greenhouse", /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)(?=[/"'?#\s<]|$)/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://boards.greenhouse.io/${m[1].toLowerCase()}`)],
  ["lever", /(?:jobs|api)(?:\.eu)?\.lever\.co\/(?:v0\/postings\/)?([a-z0-9_-]+)/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://jobs.lever.co/${m[1].toLowerCase()}`)],
  ["lever", /leverJobsOptions\s*=\s*\{[^}]{0,400}?accountName\s*:\s*["']([a-z0-9_-]+)["']/gi, (m) => `https://jobs.lever.co/${m[1].toLowerCase()}`],
  ["ashby", /jobs\.ashbyhq\.com\/([A-Za-z0-9_.%-]+)/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://jobs.ashbyhq.com/${m[1]}`)],
  ["ashby", /api\.ashbyhq\.com\/posting-api\/job-board\/([A-Za-z0-9_.%-]+)/gi, (m) => `https://jobs.ashbyhq.com/${m[1]}`],
  ["workable", /apply\.workable\.com\/api\/v\d\/(?:widget\/)?accounts\/([a-z0-9_-]+)/gi, (m) => `https://apply.workable.com/${m[1].toLowerCase()}/`],
  ["workable", /apply\.workable\.com\/([a-z0-9_-]+)(?=[/"'?#\s<]|$)/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://apply.workable.com/${m[1].toLowerCase()}/`)],
  ["recruitee", /\b([a-z0-9-]+)\.recruitee\.com/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://${m[1].toLowerCase()}.recruitee.com/`)],
  ["teamtailor", /\b([a-z0-9-]+)\.teamtailor\.com/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://${m[1].toLowerCase()}.teamtailor.com/jobs`)],
  ["breezy", /\b([a-z0-9-]+)\.breezy\.hr/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://${m[1].toLowerCase()}.breezy.hr/`)],
  ["jazzhr", /\b([a-z0-9-]+)\.applytojob\.com/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://${m[1].toLowerCase()}.applytojob.com/apply`)],
  ["jazzhr", /app\.jazz\.co\/widgets\/[a-z]+\/create\/([a-z0-9_-]+)/gi, (m) => `https://${m[1].toLowerCase()}.applytojob.com/apply`],
  ["bamboohr", /\b([a-z0-9-]+)\.bamboohr\.com/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://${m[1].toLowerCase()}.bamboohr.com/careers`)],
  ["paylocity", /recruiting\.paylocity\.com\/recruiting\/jobs\/(?:All|List|Details\/\d+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi, (m) => `https://recruiting.paylocity.com/recruiting/jobs/All/${m[1].toLowerCase()}`],
  ["icims", /\b((?:careers-)?[a-z0-9-]+)\.icims\.com/gi, (m) => (NOT_TENANT.test(m[1]) ? null : `https://${m[1].toLowerCase()}.icims.com/jobs/search?ss=1`)],
  ["workday", /\b([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-zA-Z]{2}[-_][a-zA-Z]{2}\/)?([A-Za-z0-9_-]+)/g, (m) => (/^(job|jobs|details|login|userHome|search|wday)$/i.test(m[3]) || /^[a-z]{2}([-_][a-z]{2})?$/i.test(m[3]) ? null : `https://${m[1].toLowerCase()}.${m[2]}.myworkdayjobs.com/${m[3]}`)],
];

/**
 * Hiring-system widgets embedded in a page: [{ system, url, how, token }], `url`
 * the board's own address as that system's reader takes it, `how` frame,
 * script, settings (an inline script's configuration), link or markup.
 * Strongest first (frame, script, settings, link, markup); one per board.
 */
export function widgetsIn(html) {
  // A posting's own data naming its board is the posting's address, not a widget.
  const page = String(html ?? "").slice(0, 3_000_000).replace(/<script[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/&amp;/g, "&");
  const out = new Map();
  const rank = { frame: 0, script: 1, settings: 2, link: 3, markup: 4 };
  for (const [system, re, canon] of WIDGETS) {
    re.lastIndex = 0;
    let m;
    let n = 0;
    while ((m = re.exec(page)) && n++ < 50) {
      const url = canon(m);
      if (!url) continue;
      let u;
      try { u = new URL(url); } catch { continue; }
      const token = u.hostname.split(".")[0] === "boards" || /^(jobs|apply)\./.test(u.hostname) ? u.pathname.split("/").filter(Boolean)[0] : u.hostname.split(".")[0];
      if (!token || !TOKEN.test(decodeURIComponent(token))) continue;
      const how = howAt(page, m.index);
      const prev = out.get(url);
      if (!prev || rank[how] < rank[prev.how]) out.set(url, { system, url, how, token: decodeURIComponent(token).toLowerCase().replace(/^careers-/, "") });
    }
  }
  return [...out.values()].sort((a, b) => rank[a.how] - rank[b.how]);
}

// ---------------------------------------------------------------------------
// schema.org JobPosting as microdata

const text = (s) => String(s ?? "").replace(/<(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] ?? null;
const VOID = /^(meta|link|img|br|hr|input|source)$/i;

/** The inner HTML of the element whose opening tag ends at `from`, by counting its own name's nesting. */
function innerOf(html, name, from) {
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
  re.lastIndex = from;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index);
  }
  return html.slice(from, from + 20_000);
}

/**
 * Every itemprop in a stretch of HTML, in order: [{ name, value, scope, at,
 * end, depth }]. A prop that opens its own item (itemscope) spans [at, end);
 * `depth` is how many such items it sits inside, so a posting's own fields
 * (depth 0) are never taken from its employer's or its place's.
 */
function propsIn(html) {
  const out = [];
  const re = /<([a-z][a-z0-9]*)\b([^>]*?\sitemprop\s*=\s*["']([^"']+)["'][^>]*)>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 400) {
    const [whole, tag, attrs, names] = m;
    const scope = /\sitemscope\b/i.test(attrs);
    const from = m.index + whole.length;
    const inner = VOID.test(tag) ? "" : innerOf(html, tag, from);
    let value = attr(attrs, "content") ?? attr(attrs, "datetime") ?? (/^(a|link)$/i.test(tag) ? attr(attrs, "href") : null) ?? (/^img$/i.test(tag) ? attr(attrs, "src") : null);
    if (value === null && !scope) value = text(inner);
    for (const name of names.trim().split(/\s+/)) out.push({ name, value: value ?? "", scope, at: m.index, end: from + inner.length });
  }
  for (const p of out) p.depth = out.filter((q) => q.scope && q !== p && q.at < p.at && p.at < q.end).length;
  return out;
}

/** A number from a microdata value ("$18.50", "50,000"); undefined where there is none. */
const amount = (v) => {
  if (v === null || v === undefined || !/\d/.test(String(v))) return undefined;
  const n = Number(String(v).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Every JobPosting written as microdata (itemscope itemtype
 * ".../schema.org/JobPosting"), shaped as JSON-LD would give it, so the
 * same postingnorm.mjs rawFromJobPosting reads it. Each posting is read
 * from its own element only; its own fields are those not inside a nested
 * item; its places, employer and pay from their own nested items.
 */
export function microdataPostings(html) {
  const page = String(html ?? "").slice(0, 3_000_000);
  const out = [];
  const re = /<([a-z][a-z0-9]*)\b[^>]*itemtype\s*=\s*["']https?:\/\/schema\.org\/JobPosting["'][^>]*>/gi;
  let m;
  while ((m = re.exec(page)) && out.length < 100) {
    const part = innerOf(page, m[1], m.index + m[0].length).slice(0, 200_000);
    const props = propsIn(part);
    const own = props.filter((p) => p.depth === 0);
    const first = (n) => own.find((p) => p.name === n && !p.scope)?.value || null;
    const within = (sc, n) => props.find((p) => p.at > sc.at && p.at < sc.end && p.name === n && !p.scope)?.value || null;
    const title = first("title") ?? first("name");
    if (!title) continue;
    const org = own.find((p) => p.name === "hiringOrganization");
    const orgName = org ? (org.scope ? within(org, "name") : org.value || null) : null;
    const locs = own.filter((p) => p.name === "jobLocation").map((l) => (l.scope
      ? { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: within(l, "addressLocality"), addressRegion: within(l, "addressRegion"), addressCountry: within(l, "addressCountry") } }
      : l.value || null)).filter((l) => l && (typeof l === "string" || l.address.addressLocality || l.address.addressRegion));
    const pay = own.find((p) => p.name === "baseSalary" || p.name === "estimatedSalary");
    const v = (n) => (pay?.scope ? amount(within(pay, n)) : undefined);
    const salary = pay && (v("minValue") !== undefined || v("maxValue") !== undefined || v("value") !== undefined)
      ? { "@type": "MonetaryAmount", currency: within(pay, "currency"), value: { "@type": "QuantitativeValue", minValue: v("minValue"), maxValue: v("maxValue"), value: v("value"), unitText: within(pay, "unitText") } }
      : null;
    // A posting with no address of its own on a page of several: its own
    // link inside its element, so two postings of one page are not one job.
    const link = part.match(/<a\b[^>]*\shref\s*=\s*["'](?!#|mailto:|tel:|javascript:)([^"']+)["']/i)?.[1];
    out.push({
      "@type": "JobPosting", via: "microdata",
      title, description: first("description") ?? "", datePosted: first("datePosted"), validThrough: first("validThrough"),
      employmentType: own.filter((p) => p.name === "employmentType").map((p) => p.value).filter(Boolean),
      hiringOrganization: orgName ? { "@type": "Organization", name: orgName } : undefined,
      jobLocation: locs.length ? locs : undefined,
      jobLocationType: first("jobLocationType"),
      baseSalary: salary ?? undefined,
      url: first("url") ?? undefined, link,
      identifier: first("identifier") ?? undefined,
      directApply: first("directApply") === "false" ? false : undefined,
    });
  }
  // Only where the page carries several does a posting's own link stand for its address.
  for (const p of out) {
    if (!p.url && out.length > 1 && p.link) p.url = p.link;
    delete p.link;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The site's own careers page

const CAREER_WORDS = /^(careers?|jobs|job openings|open (positions|jobs|roles)|current (openings|opportunities|vacancies)|join (us|our team|the team)|work (with|for|at) us|employment( opportunities)?|we('|’)re hiring|now hiring|career opportunities|job opportunities|vacancies)$/i;
const CAREER_PATH = /\/(careers?|jobs|employment|join-?us|join-our-team|work-with-us|work-for-us|opportunities|vacancies|now-hiring)\/?$/i;

/**
 * The link from an employer's page to its own careers page ("Careers",
 * "Jobs", "Join us", "/careers"), on the employer's own registrable domain
 * (a careers.* or jobs.* address of it included). Never a job board, a host
 * terms.mjs forbids, or a known hiring system (identify() and the widgets
 * take those). Null when the page has none, or when it is that page.
 */
export function careerLink(html, base) {
  let own;
  try { own = baseDomain(new URL(base).hostname); } catch { return null; }
  const re = /<a\b([^>]*)\shref\s*=\s*["']([^"'#]+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let best = null;
  let m;
  while ((m = re.exec(String(html ?? "")))) {
    const words = text(m[4]).slice(0, 60).replace(/[.!»›>→\s]+$/, "").trim();
    let u;
    try { u = new URL(m[2].replace(/&amp;/g, "&").trim(), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || neverRead(u.href) || systemOfUrl(u.href)) continue;
    if (baseDomain(u.hostname) !== own) continue;
    const byWords = CAREER_WORDS.test(words);
    const byPath = CAREER_PATH.test(u.pathname);
    if (!byWords && !byPath) continue;
    const score = (byWords ? 2 : 0) + (byPath ? 1 : 0);
    const href = u.origin + u.pathname + u.search;
    if (href.replace(/\/$/, "") === String(base).replace(/#.*$/, "").replace(/\/$/, "")) continue;
    if (!best || score > best.score) best = { url: href, score };
  }
  return best?.url ?? null;
}

// ---------------------------------------------------------------------------
// The posting's own application route

const APPLY_WORDS = /^(apply|apply now|apply online|apply here|apply today|apply for (this|the) (job|position|role)|start (your )?application|submit (an |your )?application)$/i;

/**
 * Where one posting is applied for, from its own data and page:
 *   1. the JobPosting's ApplyAction target (potentialAction);
 *   2. the page's "Apply" link, or a form whose address names applying;
 *   3. the posting's own page (what discovery used before).
 * A route is taken only where it is the employer's own site (the posting
 * page's registrable domain) or a known hiring system's address, never a
 * job board, a host terms.mjs forbids, a mail link or a script.
 * Answers { url, how } with how "apply_action" | "apply_link" |
 * "apply_form" | "posting_page".
 */
export function applyRoute(posting, pageUrl, html = "") {
  let own = "";
  try { own = baseDomain(new URL(pageUrl).hostname); } catch { /* no page address */ }
  const ok = (raw) => {
    let u;
    try { u = new URL(String(raw ?? "").replace(/&amp;/g, "&").trim(), pageUrl); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || neverRead(u.href)) return null;
    if (baseDomain(u.hostname) !== own && !systemOfUrl(u.href)) return null;
    return u.href;
  };
  for (const a of [].concat(posting?.potentialAction ?? [])) {
    if (!/ApplyAction/i.test(String(a?.["@type"] ?? ""))) continue;
    for (const t of [].concat(a?.target ?? [])) {
      const url = ok(typeof t === "string" ? t : t?.urlTemplate ?? t?.url);
      if (url) return { url, how: "apply_action" };
    }
  }
  // The page's own furniture (menus, header, footer) is not the posting's.
  const page = String(html ?? "").replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, " ");
  const re = /<a\b[^>]*\shref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(page))) {
    if (!APPLY_WORDS.test(text(m[2]).slice(0, 60).trim())) continue;
    const url = ok(m[1]);
    if (url) return { url, how: "apply_link" };
  }
  for (const f of page.matchAll(/<form\b[^>]*\saction\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    if (!/apply|application/i.test(f[1])) continue;
    const url = ok(f[1]);
    if (url) return { url, how: "apply_form" };
  }
  let own2 = pageUrl;
  try { if (posting?.url) own2 = new URL(String(posting.url), pageUrl).href; } catch { /* the page */ }
  return { url: own2, how: "posting_page" };
}
