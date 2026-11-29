/**
 * Readers for what sites publish to be read by programs: their maps
 * (sitemaps) and their job feeds (RSS, Atom, the XML job feeds hiring
 * systems send to boards, JSON feeds, and open-data portals' JSON rows).
 *
 * Each returns plain records; deciding what to keep is the caller's
 * (prefilter.mjs), and so is fetching (discover.mjs, through the polite
 * client and the robots file). Pure.
 */
import zlib from "node:zlib";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const unxml = (s) =>
  String(s ?? "")
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, k) => ENT[k])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .trim();

/** A body that may be gzipped (a sitemap.xml.gz), as text. */
export function bodyText(buf) {
  if (typeof buf === "string") return buf;
  const b = Buffer.from(buf ?? []);
  if (b.length > 2 && b[0] === 0x1f && b[1] === 0x8b) {
    try { return zlib.gunzipSync(b, { maxOutputLength: 60 * 1024 * 1024 }).toString("utf8"); } catch { return ""; }
  }
  return b.toString("utf8");
}

/** One tag's text inside a piece of XML, first match; "" when absent. */
export function tag(xml, name) {
  const re = new RegExp(`<(?:[a-z0-9]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[a-z0-9]+:)?${name}>`, "i");
  const m = String(xml ?? "").match(re);
  return m ? unxml(m[1]) : "";
}

// ---------------------------------------------------------------------------
// Sitemaps

/**
 * A sitemap: { kind: "index" | "urlset" | "unknown", entries: [{ loc, lastmod }] }.
 * An index lists further maps; a urlset lists pages.
 */
export function sitemapEntries(xml) {
  const text = String(xml ?? "");
  const kind = /<sitemapindex\b/i.test(text) ? "index" : /<urlset\b/i.test(text) ? "urlset" : "unknown";
  const entries = [];
  const block = kind === "index" ? /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi : /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  for (const m of text.matchAll(block)) {
    const loc = tag(m[1], "loc");
    if (!/^https?:\/\//i.test(loc)) continue;
    const lm = Date.parse(tag(m[1], "lastmod"));
    entries.push({ loc, lastmod: Number.isFinite(lm) ? lm : null });
    if (entries.length >= 50_000) break;
  }
  // A plain-text sitemap: one address a line.
  if (kind === "unknown" && !/<[a-z]/i.test(text)) {
    for (const line of text.split(/\r?\n/)) if (/^https?:\/\/\S+$/.test(line.trim())) entries.push({ loc: line.trim(), lastmod: null });
  }
  return { kind, entries };
}

const DECODE = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/**
 * Whether a map of further maps is one about jobs: by its own address.
 * A site's map of blog posts or products is not read.
 */
export function jobsMap(loc) {
  const p = DECODE(String(loc ?? "")).toLowerCase();
  if (/(^|[/_.-])(jobs?|careers?|positions?|openings?|vacanc(y|ies)|requisitions?|postings?|opportunit(y|ies)|employment)([/_.-]|\d|$)/.test(p)) return true;
  return /sitemap(_index)?\.xml(\.gz)?$/.test(p) && !/(blog|news|product|post|article|press|event|categor|tag|author|image|video|page-sitemap|location)/.test(p);
}

/**
 * How much an address reads like one posting's own page, 0 (not) to 3:
 * a path under jobs/careers/positions with something after it that is an
 * id or a title. Lists, searches and landing pages are 0.
 */
export function jobUrlScore(loc) {
  let u;
  try { u = new URL(loc); } catch { return 0; }
  const path = DECODE(u.pathname).toLowerCase().replace(/\/+$/, "");
  const q = u.search.toLowerCase();
  if (/\.(pdf|jpe?g|png|gif|svg|css|js|xml|ico|webp|mp4|zip|docx?)$/.test(path)) return 0;
  if (/\/(search|search-results|results|category|categories|department|departments|teams?|locations?|benefits|culture|students?|life|faq|blog|news|events?|about|privacy|terms|login|sign-?in|register|talent-?community|join-?our-?talent)(\/|$)/.test(path) && !/\/(job|jobs|position|requisition)\/[^/]*\d/.test(path)) return 0;
  const seg = path.split("/").filter(Boolean);
  const at = seg.findIndex((s) => /^(jobs?|careers?|positions?|openings?|vacanc(y|ies)|requisitions?|postings?|opportunit(y|ies)|job-?details?|jobdetails?|jobposting|job-posting|apply)$/.test(s));
  const tail = at >= 0 ? seg.slice(at + 1) : [];
  const idish = (s) => /\d{3,}|^[a-z]{0,3}-?\d{2,}|[0-9a-f]{8}-[0-9a-f]{4}/.test(s);
  const titleish = (s) => (s.match(/[a-z]{3,}/g) ?? []).length >= 2;
  if (at >= 0 && tail.length && tail.some(idish) && tail.some(titleish)) return 3;
  if (at >= 0 && tail.length && (tail.some(idish) || tail.some(titleish))) return 2;
  if (/[?&](jobid|job_id|reqid|req_id|requisitionid|postingid|jid|gh_jid|id)=\w{2,}/.test(q) && /job|career|position|posting|requisition/.test(path + q)) return 2;
  if (at < 0 && seg.length >= 2 && /job|career|position|vacanc|opening/.test(seg[0]) && seg.slice(1).some(idish)) return 1;
  return 0;
}

/** The words of a posting's address, as a stand-in for its title before the page is read. */
export function slugWords(loc) {
  let u;
  try { u = new URL(loc); } catch { return ""; }
  return DECODE(u.pathname)
    .toLowerCase()
    .split("/")
    .filter((s) => !/^(jobs?|careers?|positions?|openings?|en(-[a-z]{2})?|us|details?|job-?details?|apply|view)$/.test(s))
    .join(" ")
    .replace(/\.(html?|aspx?|php|jsp)$/, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b|\b\d+\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Feeds

/** Links a page offers to its own feeds: <link rel="alternate" type="application/rss+xml">. */
export function feedLinks(html, base) {
  const out = [];
  for (const m of String(html ?? "").matchAll(/<link\b[^>]*>/gi)) {
    const t = m[0];
    if (!/rel=["']?alternate/i.test(t) || !/type=["']?application\/(rss|atom)\+xml|type=["']?application\/(feed\+)?json/i.test(t)) continue;
    const href = t.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try {
      const u = new URL(href.replace(/&amp;/g, "&"), base).href;
      // A site's feed of news is not a job feed: only those that say jobs.
      const label = (t.match(/title=["']([^"']+)["']/i)?.[1] ?? "") + " " + u;
      if (/job|career|position|vacanc|opening|employment|hiring/i.test(label) && !out.includes(u)) out.push(u);
    } catch {
      /* not an address */
    }
  }
  return out.slice(0, 5);
}

const plain = (html) =>
  unxml(html)
    .replace(/<(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

/**
 * Items of an RSS, Atom or XML job feed, as raw postings:
 * { title, url, company, location, posted, description, employment, salary, id, raw }.
 * Fields a feed does not carry are null. "Company: Role" titles are split
 * only where the feed has no company field and says it is that format.
 */
export function feedItems(text, { splitTitle = false } = {}) {
  const t = String(text ?? "");
  const out = [];
  // The XML job feed hiring systems hand to boards: <source><job>…</job></source>.
  const jobs = [...t.matchAll(/<job\b[^>]*>([\s\S]*?)<\/job>/gi)];
  if (jobs.length && !/<rss\b|<feed\b/i.test(t.slice(0, 500))) {
    for (const [, j] of jobs) {
      const city = tag(j, "city"), state = tag(j, "state"), country = tag(j, "country");
      out.push({
        title: tag(j, "title"), url: tag(j, "url") || tag(j, "link") || tag(j, "apply_url"),
        company: tag(j, "company") || tag(j, "companyname") || null,
        location: [city, state].filter(Boolean).join(", ") || tag(j, "location") || null, country: country || null,
        posted: tag(j, "date") || tag(j, "posted_at") || tag(j, "dateposted") || null, closes: tag(j, "expiration_date") || tag(j, "validthrough") || null,
        description: plain(tag(j, "description")) || null, employment: tag(j, "jobtype") || tag(j, "employment_type") || null,
        salary: tag(j, "salary") || null, id: tag(j, "referencenumber") || tag(j, "requisitionid") || tag(j, "id") || null,
        remote: /remote|telecommute/i.test(tag(j, "remotetype") + tag(j, "remote")) || null,
      });
      if (out.length >= 5000) break;
    }
    return out;
  }
  const atom = /<feed\b[^>]*xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom/i.test(t);
  const items = atom ? [...t.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)] : [...t.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  for (const [, it] of items) {
    let title = tag(it, "title");
    let company = tag(it, "company") || tag(it, "hiringOrganization") || tag(it, "author") || null;
    if (atom && company) company = tag(company, "name") || company;
    if (splitTitle && !tag(it, "company")) {
      const cut = title.indexOf(":");
      if (cut > 1) { company = title.slice(0, cut).trim(); title = title.slice(cut + 1).trim(); }
    }
    const link = atom ? (it.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1] ?? "") : tag(it, "link") || tag(it, "guid");
    out.push({
      title, url: unxml(link), company,
      location: tag(it, "location") || tag(it, "region") || [tag(it, "city") || tag(it, "locationCity"), tag(it, "state") || tag(it, "locationState")].filter(Boolean).join(", ") || null,
      country: tag(it, "country") || tag(it, "locationCountry") || null,
      posted: tag(it, "pubDate") || tag(it, "published") || tag(it, "updated") || tag(it, "date") || null, closes: tag(it, "validThrough") || null,
      // A system's own fuller text, where its feed carries one beside the summary.
      description: plain(tag(it, "html-description") || tag(it, "description") || tag(it, "summary") || tag(it, "content") || tag(it, "encoded")) || null,
      employment: tag(it, "jobtype") || tag(it, "type") || tag(it, "employmentType") || null,
      salary: tag(it, "salary") || null, id: tag(it, "reqId") || tag(it, "jobId") || tag(it, "guid") || null, remote: null,
    });
    if (out.length >= 5000) break;
  }
  return out;
}

/**
 * A JSON feed: JSON Feed 1.x ({ items: [...] }), a list of postings, or a
 * board's { jobs: [...] }. Fields are taken by their usual names; a feed
 * whose names differ is read with `map` ({ title: "job_title", ... }).
 */
export function jsonItems(data, map = {}) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : Array.isArray(data?.jobs) ? data.jobs : Array.isArray(data?.results) ? data.results : Array.isArray(data?.data) ? data.data : [];
  const pick = (r, key, ...names) => {
    if (map[key]) return [].concat(map[key]).map((k) => k.split(".").reduce((o, p) => (o == null ? o : o[p]), r)).find((v) => v != null && v !== "") ?? null;
    for (const n of names) if (r?.[n] != null && r[n] !== "") return r[n];
    return null;
  };
  const out = [];
  for (const r of list.slice(0, 5000)) {
    if (!r || typeof r !== "object") continue;
    const url = pick(r, "url", "url", "external_url", "apply_url", "applyUrl", "link", "absolute_url", "hostedUrl");
    const loc = pick(r, "location", "location", "work_location", "city_state", "locations");
    out.push({
      title: String(pick(r, "title", "title", "job_title", "business_title", "name", "position") ?? ""),
      url: typeof url === "object" ? url?.url ?? null : url,
      company: pick(r, "company", "company", "company_name", "agency", "department", "organization", "employer"),
      location: Array.isArray(loc) ? loc.join("; ") : typeof loc === "object" && loc ? loc.name ?? loc.city ?? null : loc,
      country: pick(r, "country", "country"),
      posted: pick(r, "posted", "date_published", "posting_date", "posted_at", "datePosted", "created_at", "publication_date", "pubDate"),
      closes: pick(r, "closes", "post_until", "closing_date", "validThrough", "expires_at"),
      description: pick(r, "description", "content_text", "job_description", "description", "summary") ? plain(String(pick(r, "description", "content_text", "job_description", "description", "summary"))) : null,
      employment: pick(r, "employment", "employment_type", "full_time_part_time_indicator", "job_type", "employmentType", "type"),
      salary: pick(r, "salary", "salary", "salary_range"),
      salary_min: pick(r, "salary_min", "salary_range_from", "salary_min", "minSalary"),
      salary_max: pick(r, "salary_max", "salary_range_to", "salary_max", "maxSalary"),
      salary_unit: pick(r, "salary_unit", "salary_frequency", "salary_unit"),
      qualifications: pick(r, "qualifications", "minimum_qual_requirements", "qualifications", "preferred_skills"),
      id: pick(r, "id", "id", "job_id", "requisition_id", "guid"),
      remote: pick(r, "remote", "remote", "is_remote") === true ? true : null,
    });
  }
  return out;
}


// ---------------------------------------------------------------------------
// A posting's own page, where it carries no JobPosting data

/**
 * The labelled rows of a page: a table's heading cell with the cell beside
 * it, a definition list's term with its definition. Hiring systems that
 * draw a posting as a form (PeopleAdmin, Taleo, a county's own pages) name
 * each part this way: "Location", "Closing Date", "Minimum Qualifications".
 * Answers [[label, text], …] in the page's order, each label once.
 */
export function labelledRows(html) {
  const out = [];
  const seen = new Set();
  const page = String(html ?? "").replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  const add = (label, value) => {
    const k = plain(label).replace(/\s+/g, " ").replace(/[:*]+\s*$/, "").trim();
    const v = plain(value);
    if (!k || k.length > 80 || !v || seen.has(k.toLowerCase())) return;
    seen.add(k.toLowerCase());
    out.push([k, v.slice(0, 12_000)]);
  };
  for (const m of page.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>\s*<td\b[^>]*>([\s\S]*?)<\/td>/gi)) add(m[1], m[2]);
  for (const m of page.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)) add(m[1], m[2]);
  return out.slice(0, 80);
}

const ROW = {
  location: /^(job |work |position |primary |campus )?(location|city|campus|work site|duty station)s?$/i,
  closes: /^(clos(e|ing) date|application deadline|apply by|deadline|posting end date|open until)$/i,
  posted: /^(post(ed|ing)? date|date posted|open date|posting start date|opening date)$/i,
  employment: /^(position type|employment (type|status)|job type|full[- ]?time ?\/ ?part[- ]?time|appointment type|time type|fte)$/i,
  salary: /^(salary|pay|compensation|hiring|wage)( range| rate| grade)?$|^(salary|pay) (and|&) benefits$/i,
  qualifications: /^(minimum|required|basic) qualifications?$|^qualifications?$|^requirements?$/i,
  company: /^(department|agency|college|school|division|employer|organi[sz]ation)$/i,
  id: /^(posting|job|requisition|position) (number|id|#)$/i,
};

/**
 * A posting read from its labelled rows, as a raw posting's parts: place,
 * dates, type, pay, qualifications, and its text (every row that is a
 * paragraph of prose, under its label). Fields no row names are absent.
 */
export function rawFromRows(rows) {
  const out = {};
  const prose = [];
  for (const [label, value] of rows ?? []) {
    const key = Object.keys(ROW).find((k) => ROW[k].test(label));
    if (key && key !== "qualifications" && out[key] === undefined) { if (key !== "company") out[key] = value.split("\n")[0].slice(0, 300); else out.department = value.split("\n")[0].slice(0, 120); continue; }
    if (key === "qualifications" && out.qualifications === undefined) out.qualifications = value.slice(0, 4000);
    if (value.length >= 60) prose.push(`${label}\n${value}`);
  }
  if (prose.length) out.description = prose.join("\n\n").slice(0, 20_000);
  return out;
}

/**
 * An open-data portal's rows asked newest first: a Socrata resource
 * (…/resource/<id>.json) takes its order and its size in the address
 * ($order, $limit), so the rows that matter come first and a list of
 * thousands is not pulled whole. `field` is the row's date field (the
 * feed's field_map "posted"). Other addresses come back as they were.
 */
export function newestFirstUrl(raw, field, limit = 500) {
  let u;
  try { u = new URL(String(raw ?? "")); } catch { return raw; }
  if (!/\/resource\/[a-z0-9]{4}-[a-z0-9]{4}\.json$/i.test(u.pathname)) return raw;
  const f = [].concat(field ?? [])[0];
  if (f && /^[a-z_][a-z0-9_]*$/i.test(f) && !u.searchParams.has("$order")) u.searchParams.set("$order", `${f} DESC`);
  if (!u.searchParams.has("$limit")) u.searchParams.set("$limit", String(limit));
  return u.toString();
}
