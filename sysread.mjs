/**
 * Readers for hiring systems that publish their openings to be read by
 * programs: a feed (RSS, Atom, XML) or the public list their own career
 * pages are drawn from, with no sign-in, no session and no token.
 *
 * atsid.mjs names the system behind an employer's careers page. For most
 * of the systems it names, the list of openings is only there for a browser
 * that holds the page's own session (a form posted back, a token minted for
 * the visit): those are named and counted, and not read. For the ones
 * below, the system itself offers the list:
 *
 *   peopleadmin   universities and public bodies: every site's Atom feed of
 *                 its postings (/postings/search.atom)
 *   taleo         Taleo Business Edition only: the career site's RSS feed
 *                 (/ats/servlet/Rss?org=&cws=), whole, with each posting's text
 *   bullhorn      staffing firms: the public job list Bullhorn's own
 *                 open-source career portal is drawn from (the portal's
 *                 app.json names the firm's list)
 *   jobdiva       staffing firms: the portal's own "RSS feed" of its newest
 *                 two hundred jobs
 *   breezy        small employers: the board's public list (/json)
 *   jibe          career sites in front of iCIMS: the site's public list
 *                 (/api/jobs), with each posting's text
 *   personio      the employer's public XML feed (/xml)
 *
 * Every request goes through the same gate as the rest of discovery
 * (discover.mjs): the host's robots file first, its Crawl-delay kept to, at
 * most two requests at once to a host, and never a host terms.mjs names.
 * Each list is asked "only if changed". What a list says of a posting
 * (title, place, date) is judged before any page of it is fetched
 * (prefilter.mjs), newest first.
 *
 * NOT_READ says, for each system named and not read, why not.
 *
 * Where these shapes come from, and what has and has not been seen in
 * production: docs/DISCOVERY.md. Each reader here is checked against a
 * made-up answer of the published shape (loadtest/discover); none had read
 * a real site when it was written, which is why discovery reports for a
 * kind of source before it saves for it (discogate.mjs).
 *
 * Pure apart from `ctx.get`.
 */
import { bodyText, feedItems, tag, unxml } from "./jobfeed.mjs";

const plain = (html) =>
  unxml(String(html ?? ""))
    .replace(/<(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

const urlOf = (raw) => { try { return new URL(String(raw ?? "").replace(/&amp;/g, "&")); } catch { return null; } };
const XML = { Accept: "application/rss+xml,application/atom+xml,application/xml,text/xml,*/*;q=0.5" };
const JSON_H = { Accept: "application/json" };

/** Why a system atsid.mjs names has no reader here. */
export const NOT_READ = {
  neogov: "its terms forbid programs (terms.mjs): never read, its feed included",
  "taleo (enterprise)": "a career section's list answers only inside the session its page opens",
  peoplesoft: "its list is a form posted back inside a session",
  brassring: "its list answers only inside the session its page opens",
  pageup: "its list is the page's own request; no published feed",
  dayforce: "its list is behind a token the page mints for the visit",
  paycom: "its list is behind a token the page mints for the visit",
  interfolio: "no public list of an institution's openings",
  avature: "its feed is cut to twenty postings with no text",
  avionte: "a feed for each firm (buildjobs_rss): a person adds it as a source",
  applitrack: "its pages are written by script, not published as data",
  cornerstone: "its list is behind a token the page mints for the visit",
  infor: "its list is a form posted back inside a session",
  healthcaresource: "its list is the page's own request; no published feed",
  phenom: "read as the employer's own site: its map, its JobPosting data and the openings its own page carries (discofocus.mjs)",
  radancy: "read as the employer's own site: its map and JobPosting data",
  "symphony talent": "read as the employer's own site: its map and JobPosting data",
  clinch: "read as the employer's own site: its map and JobPosting data",
  trakstar: "its public list carries no date a posting went up",
  rippling: "its public list carries no date a posting went up",
};

/**
 * Each reader:
 *   kind     the kind of source its postings count under
 *   basis    "feed" (published to be read) or "list" (the public list its
 *            own career page is drawn from)
 *   says     what is read, in a few words (for the coverage table)
 *   locate   ({ pageUrl, urls, html }) -> where its list is, or null
 *   read     async (where, site, ctx) -> { items, complete }
 *            items as jobfeed.mjs gives them; `complete` false where each
 *            posting's own page still holds its place or its text
 */
export const READERS = {
  peopleadmin: {
    kind: "education", basis: "feed", says: "the Atom feed of postings each site publishes",
    locate({ pageUrl, urls = [], html = "" }) {
      const page = urlOf(pageUrl);
      // The site itself, on the system's own address or on the employer's.
      if (page && (/^\/postings(\/|$)/.test(page.pathname) || /^(?!www\.)[a-z0-9-]+\.peopleadmin\.(com|net)$/i.test(page.hostname))) return { list: `${page.origin}/postings/search.atom` };
      for (const raw of urls) {
        const u = urlOf(raw);
        if (u && /^(?!www\.)[a-z0-9-]+\.peopleadmin\.(com|net)$/i.test(u.hostname)) return { list: `${u.origin}/postings/search.atom` };
      }
      // A page that says whose system it is and links to its list of postings.
      if (/peopleadmin/i.test(html)) {
        const m = html.match(/href=["'](https?:\/\/[a-z0-9.-]+)?\/postings(?:\/search|\/\d+)?["'?#/]/i);
        if (m) return { list: `${m[1] ?? page?.origin ?? ""}/postings/search.atom` };
      }
      return null;
    },
    async read(where, site, ctx) {
      const r = await ctx.list(where.list, { headers: XML });
      if (!r.text) return { items: [], complete: false, answer: r };
      return { items: feedItems(r.text).map((it) => ({ ...it, company: site.name ?? null })), complete: false, answer: r };
    },
  },

  taleo: {
    kind: "employer_system", basis: "feed", says: "the career site's RSS feed, business edition only",
    locate({ pageUrl, urls = [] }) {
      for (const raw of [pageUrl, ...urls]) {
        const u = urlOf(raw);
        if (!u || !/(^|\.)tbe\.taleo\.net$/i.test(u.hostname)) continue;
        const org = u.searchParams.get("org");
        const cws = u.searchParams.get("cws");
        const base = u.pathname.match(/^(\/[a-z0-9]+)\/ats\//i)?.[1];
        if (org && /^[A-Za-z0-9_-]{2,40}$/.test(org) && base) return { list: `${u.origin}${base}/ats/servlet/Rss?org=${encodeURIComponent(org.toUpperCase())}&cws=${/^\d{1,4}$/.test(cws ?? "") ? cws : "1"}` };
      }
      return null;
    },
    async read(where, site, ctx) {
      const r = await ctx.list(where.list, { headers: XML });
      if (!r.text) return { items: [], complete: true, answer: r };
      // An org that has gone answers a page, not a feed.
      if (!/<rss\b|<channel\b/i.test(r.text.slice(0, 2000))) return { items: [], complete: true, answer: { ...r, unreadable: true } };
      return { items: feedItems(r.text).map((it) => ({ ...it, company: site.name ?? null })), complete: true, answer: r };
    },
  },

  bullhorn: {
    kind: "staffing", basis: "list", says: "the public job list its own career portal is drawn from",
    locate({ pageUrl, urls = [], html = "" }) {
      const page = urlOf(pageUrl);
      if (!page) return null;
      const marked = /bullhornstaffing\.com|cxs\.bullhorn|bullhorn-oscp|novo-elements|bullhorn career portal/i.test(html) || urls.some((u) => /bullhorn/i.test(String(u)));
      if (!marked) return null;
      // The portal's own settings sit beside its page.
      const dir = page.pathname.endsWith("/") ? page.pathname : page.pathname.replace(/[^/]*$/, "");
      return { settings: `${page.origin}${dir}app.json`, portal: `${page.origin}${dir}` };
    },
    async read(where, site, ctx) {
      // Kept between runs: a portal whose settings have not changed is not asked for them twice.
      const s = await ctx.list(where.settings, { headers: JSON_H, keep: true });
      let conf = null;
      try { conf = JSON.parse(s.text ?? ""); } catch { /* not the portal's settings */ }
      const token = String(conf?.service?.corpToken ?? "");
      const lane = String(conf?.service?.swimlane ?? "");
      if (!/^[A-Za-z0-9]{3,12}$/.test(token) || !/^\d{1,3}$/.test(lane)) return { items: [], complete: true, answer: { ...s, unreadable: typeof s.text === "string" } };
      const fields = "id,title,publishedCategory(id,name),address(city,state,zip),employmentType,dateLastPublished,publicDescription,isOpen,isPublic,isDeleted,salary,salaryUnit";
      const q = `query=${encodeURIComponent("(isOpen:1) AND (isDeleted:0)")}&fields=${fields}&count=100&sort=-dateLastPublished&showTotalMatched=true`;
      const r = await ctx.list(`https://public-rest${lane}.bullhornstaffing.com/rest-services/${token}/search/JobOrder?${q}`, { headers: JSON_H });
      let data = null;
      try { data = JSON.parse(r.text ?? ""); } catch { /* not a list */ }
      if (!Array.isArray(data?.data)) return { items: [], complete: true, answer: r.text ? { ...r, unreadable: true } : r };
      const firm = conf.companyName && !/\[.*\]/.test(conf.companyName) ? String(conf.companyName) : site.name ?? null;
      const items = data.data.filter((j) => j && j.isPublic !== 0 && j.isPublic !== false).map((j) => ({
        title: String(j.title ?? ""), url: `${where.portal}#/jobs/${encodeURIComponent(j.id)}`, company: firm,
        location: [j.address?.city, j.address?.state].filter(Boolean).join(", ") || null, country: null,
        posted: Number.isFinite(Number(j.dateLastPublished)) ? Number(j.dateLastPublished) : null, closes: null,
        description: plain(j.publicDescription) || null, employment: j.employmentType ?? null,
        salary_min: Number(j.salary) > 0 ? j.salary : null, salary_max: Number(j.salary) > 0 ? j.salary : null, salary_unit: j.salaryUnit ?? null,
        id: j.id ?? null, remote: null,
      }));
      return { items, complete: true, answer: r };
    },
  },

  jobdiva: {
    kind: "staffing", basis: "feed", says: "the portal's own RSS feed of its newest jobs",
    locate({ pageUrl, urls = [] }) {
      for (const raw of [pageUrl, ...urls]) {
        const u = urlOf(raw);
        if (!u || !/^www\d*\.jobdiva\.com$/i.test(u.hostname)) continue;
        const key = u.searchParams.get("a") ?? new URLSearchParams(u.hash.split("?")[1] ?? "").get("a") ?? "";
        if (/^[a-z0-9]{20,}$/.test(key)) return { list: `${u.origin}/candidates/myjobs/getjobsrssfeed.jsp?a=${key}&noofjobs=200` };
      }
      return null;
    },
    async read(where, site, ctx) {
      const r = await ctx.list(where.list, { headers: XML });
      if (!r.text) return { items: [], complete: true, answer: r };
      // "Role (the firm's reference) - ST - Town": the role, its number, its place.
      const items = feedItems(r.text).map((it) => {
        const m = String(it.title).match(/^(.*\S)\s*\(([^()]{2,30})\)\s+-\s*(.*)$/s);
        const place = m ? m[3].trim() : "";
        const st = place.match(/^([A-Z]{2})\s+-\s+(.+)$/);
        return {
          ...it, title: m ? m[1].trim() : it.title, id: m ? m[2].trim() : it.id, company: site.name ?? null,
          location: st ? `${st[2].trim()}, ${st[1]}` : /^[A-Z]{2}$/.test(place) ? place : it.location,
        };
      });
      return { items, complete: true, answer: r };
    },
  },

  breezy: {
    kind: "employer_system", basis: "list", says: "the board's public list of positions",
    locate({ pageUrl, urls = [] }) {
      for (const raw of [pageUrl, ...urls]) {
        const u = urlOf(raw);
        if (u && /^[a-z0-9][a-z0-9-]*\.breezy\.hr$/i.test(u.hostname) && !/^(www|app|api|help)\./i.test(u.hostname)) return { list: `${u.origin}/json` };
      }
      return null;
    },
    async read(where, site, ctx) {
      const r = await ctx.list(where.list, { headers: JSON_H });
      let data = null;
      try { data = JSON.parse(r.text ?? ""); } catch { /* not a list */ }
      if (!Array.isArray(data)) return { items: [], complete: false, answer: r.text ? { ...r, unreadable: true } : r };
      const items = data.filter((j) => j?.name && /^https:\/\//.test(String(j.url ?? ""))).map((j) => {
        const loc = j.location ?? {};
        return {
          title: String(j.name), url: String(j.url), company: j.company?.name ?? site.name ?? null,
          location: (typeof loc.name === "string" && loc.name.trim()) || [loc.city, loc.state].filter(Boolean).join(", ") || null,
          country: loc.country?.name ?? null, posted: j.published_date ?? null, closes: null, description: null,
          employment: j.type?.name ?? null, salary: j.salary ?? null, id: j.id ?? j.friendly_id ?? null,
          remote: loc.is_remote === true && loc.remote_details?.value !== "hybrid" ? true : null,
        };
      });
      return { items, complete: false, answer: r };
    },
  },

  jibe: {
    kind: "employer_system", basis: "list", says: "the career site's public list of jobs",
    locate({ pageUrl, html = "", urls = [] }) {
      const page = urlOf(pageUrl);
      if (!page) return null;
      if (!/jibecdn\.com|jibeapply|jibe-/i.test(html) && !urls.some((u) => /jibe(cdn|apply)\.com/i.test(String(u)))) return null;
      return { list: `${page.origin}/api/jobs?page=1&limit=100&sortBy=posted_date&descending=true`, origin: page.origin };
    },
    async read(where, site, ctx) {
      const r = await ctx.list(where.list, { headers: JSON_H });
      let data = null;
      try { data = JSON.parse(r.text ?? ""); } catch { /* not a list */ }
      if (!Array.isArray(data?.jobs)) return { items: [], complete: true, answer: r.text ? { ...r, unreadable: true } : r };
      const items = data.jobs.map((x) => x?.data).filter((j) => j?.title && (j.slug || j.meta_data?.canonical_url)).map((j) => ({
        title: String(j.title), url: /^https:\/\//.test(String(j.meta_data?.canonical_url ?? "")) ? j.meta_data.canonical_url : `${where.origin}/jobs/${encodeURIComponent(j.slug)}`,
        apply_url: /^https:\/\//.test(String(j.apply_url ?? "")) ? j.apply_url : undefined,
        company: j.hiring_organization || site.name || null,
        location: j.full_location || j.location_name || [j.city, j.state].filter(Boolean).join(", ") || null, country: j.country ?? null,
        posted: j.posted_date ?? null, closes: null, description: plain(j.description) || null,
        employment: j.employment_type ?? null, salary: null, id: j.req_id ?? j.slug ?? null, remote: null,
      }));
      return { items, complete: true, answer: r };
    },
  },

  personio: {
    kind: "employer_system", basis: "feed", says: "the employer's public XML feed of positions",
    locate({ pageUrl, urls = [] }) {
      for (const raw of [pageUrl, ...urls]) {
        const u = urlOf(raw);
        if (u && /^[a-z0-9-]+\.jobs\.personio\.(com|de)$/i.test(u.hostname)) return { list: `${u.origin}/xml`, origin: u.origin };
      }
      return null;
    },
    async read(where, site, ctx) {
      const r = await ctx.list(where.list, { headers: XML });
      if (!r.text) return { items: [], complete: true, answer: r };
      if (!/<workzag-jobs\b/i.test(r.text.slice(0, 600))) return { items: [], complete: true, answer: { ...r, unreadable: true } };
      const items = [];
      for (const [, p] of r.text.matchAll(/<position\b[^>]*>([\s\S]*?)<\/position>/gi)) {
        const id = tag(p, "id");
        const name = tag(p, "name");
        if (!/^\d+$/.test(id) || !name) continue;
        const text = [...p.matchAll(/<jobDescription\b[^>]*>([\s\S]*?)<\/jobDescription>/gi)].map(([, d]) => `${tag(d, "name")}\n${plain(tag(d, "value"))}`).join("\n\n");
        items.push({
          title: name, url: `${where.origin}/job/${id}`, company: tag(p, "subcompany") || site.name || null,
          location: tag(p, "office") || null, country: null, posted: tag(p, "createdAt") || null, closes: null,
          description: text || null, employment: [tag(p, "schedule"), tag(p, "employmentType")].filter(Boolean).join(", ") || null,
          salary: null, id, remote: null,
        });
        if (items.length >= 2000) break;
      }
      return { items, complete: true, answer: r };
    },
  },
};

/** The names of the systems read here. */
export const READ_HERE = Object.keys(READERS);

/**
 * Where a named system's list is, from the employer's page: the page's own
 * address, the addresses on it that are the system's, and its markup.
 * Null where the page does not say enough (the system is then only named).
 */
export function locate(name, found) {
  const r = READERS[name];
  if (!r) return null;
  try { return r.locate(found ?? {}); } catch { return null; }
}

/** The body of an answer as text, whichever way the client handed it back. */
export const answerText = (r) => (typeof r?.text === "string" ? r.text : r?.buf ? bodyText(r.buf) : "");
