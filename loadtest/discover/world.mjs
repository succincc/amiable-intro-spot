// A synthetic web for discover.mjs's checks: every address below answers
// from a file in this folder, through a fetch that never leaves the machine.
// Hosts are under .test; employers and postings are made up.
import fs from "node:fs";
import zlib from "node:zlib";

const here = new URL("./", import.meta.url);
const file = (n) => fs.readFileSync(new URL(n, here));

const A = "https://www.alpha-hardware.test";
/** address -> [status, file or body, content type, etag] */
export const PAGES = {
  [`${A}/robots.txt`]: [200, "alpha-robots.txt", "text/plain", '"r1"'],
  [`${A}/sitemap_index.xml`]: [200, "alpha-sitemap-index.xml", "application/xml", '"i1"'],
  [`${A}/sitemap.xml`]: [404, "", "text/html"],
  [`${A}/sitemaps/jobs.xml.gz`]: [200, () => zlib.gzipSync(file("alpha-jobs-sitemap.xml")), "application/x-gzip", '"j1"'],
  [`${A}/sitemaps/blog-posts.xml`]: [200, "<urlset></urlset>", "application/xml"],
  [`${A}/sitemaps/products-1.xml`]: [200, "<urlset></urlset>", "application/xml"],
  [`${A}/careers/`]: [200, "alpha-careers.html", "text/html"],
  [`${A}/careers/jobs/10421-store-manager-boulder`]: [200, "alpha-job-10421.html", "text/html"],
  [`${A}/careers/jobs/10423-forklift-operator-denver`]: [200, "alpha-job-10423.html", "text/html"],
  [`${A}/careers/jobs/10431`]: [200, "alpha-job-10431.html", "text/html"],
  [`${A}/careers/internal/10430-store-manager-denver`]: [200, "alpha-job-10421.html", "text/html"],
  "https://www.example-university.test/robots.txt": [404, "", "text/html"],
  "https://www.example-university.test/employment": [200, "peoplesoft-careers.html", "text/html"],
  "https://www.example-university.test/sitemap.xml": [404, "", "text/html"],
  "https://www.example-health.test/robots.txt": [200, "User-agent: *\nAllow: /\n", "text/plain"],
  "https://www.example-health.test/careers": [200, "brassring-careers.html", "text/html"],
  "https://www.example-health.test/sitemap.xml": [404, "", "text/html"],
  "https://careers.example-retail.test/robots.txt": [404, "", "text/html"],
  "https://careers.example-retail.test/": [200, "phenom-careers.html", "text/html"],
  "https://careers.example-retail.test/sitemap.xml": [404, "", "text/html"],
  "https://www.gammaclinics.test/robots.txt": [404, "", "text/html"],
  "https://www.gammaclinics.test/careers": [200, "unknown-careers.html", "text/html"],
  "https://www.gammaclinics.test/sitemap.xml": [404, "", "text/html"],
  "https://www.delta-foods.test/robots.txt": [404, "", "text/html"],
  "https://www.delta-foods.test/jobs": [200, "unknown2-careers.html", "text/html"],
  "https://www.delta-foods.test/sitemap.xml": [404, "", "text/html"],
  // A site whose robots file cannot be had: nothing more is asked of it.
  "https://www.epsilon-motors.test/robots.txt": [503, "", "text/html"],
  "https://www.epsilon-motors.test/careers": [200, "alpha-careers.html", "text/html"],
  // A site that forbids everything to every agent.
  "https://www.zeta-shop.test/robots.txt": [200, "User-agent: *\nDisallow: /\n", "text/plain"],
  "https://www.zeta-shop.test/careers": [200, "alpha-careers.html", "text/html"],
  // Feeds
  "https://jobs.example-county.test/robots.txt": [404, "", "text/html"],
  "https://jobs.example-county.test/feed.rss": [200, "gov-feed.rss", "application/rss+xml", '"g1"'],
  "https://board.example-assoc.test/robots.txt": [404, "", "text/html"],
  "https://board.example-assoc.test/jobs.atom": [200, "assoc-feed.atom", "application/atom+xml", '"a1"'],
  "https://feeds.example-staffing.test/robots.txt": [404, "", "text/html"],
  "https://feeds.example-staffing.test/jobs.xml": [200, "xml-jobfeed.xml", "application/xml", '"x1"'],
  "https://data.example-city.test/robots.txt": [404, "", "text/html"],
  "https://data.example-city.test/resource/jobs.json": [200, "open-data.json", "application/json", '"d1"'],
};

/** The sites and feeds a person's round is given. */
export const SITES = [
  { key: "alpha", name: "Alpha Hardware", url: `${A}/careers/`, domain: "alpha-hardware.test" },
  { key: "uni", name: "University of Example", url: "https://www.example-university.test/employment", domain: "example-university.test" },
  { key: "health", name: "Example Health", url: "https://www.example-health.test/careers", domain: "example-health.test" },
  { key: "retail", name: "Example Retail", url: "https://careers.example-retail.test/", domain: "example-retail.test" },
  { key: "gamma", name: "Gamma Clinics", url: "https://www.gammaclinics.test/careers", domain: "gammaclinics.test" },
  { key: "delta", name: "Delta Foods", url: "https://www.delta-foods.test/jobs", domain: "delta-foods.test" },
  { key: "epsilon", name: "Epsilon Motors", url: "https://www.epsilon-motors.test/careers", domain: "epsilon-motors.test" },
  { key: "zeta", name: "Zeta Shop", url: "https://www.zeta-shop.test/careers", domain: "zeta-shop.test" },
];
export const FEEDS = [
  { url: "https://jobs.example-county.test/feed.rss", kind: "rss", source_kind: "government" },
  { url: "https://board.example-assoc.test/jobs.atom", kind: "atom", source_kind: "association" },
  { url: "https://feeds.example-staffing.test/jobs.xml", kind: "xml", source_kind: "board" },
  { url: "https://data.example-city.test/resource/jobs.json", kind: "json", source_kind: "government", map: { title: "business_title", company: "agency", location: "work_location", posted: "posting_date", closes: "post_until", salary_min: "salary_range_from", salary_max: "salary_range_to", salary_unit: "salary_frequency", employment: "full_time_part_time_indicator", qualifications: "minimum_qual_requirements", description: "job_description", id: "job_id" } },
];

// ---------------------------------------------------------------------------
// A second synthetic web, for what discovery learned to read after its first
// production run (29 Nov): hiring systems that publish their own lists
// (sysread.mjs), a careers page that answers from another address, a landing
// page whose list is one press further in, a map of maps that names none for
// jobs, the employer's own careers address named on its page, a host whose
// terms forbid programs, and a posting on a board a known reader reads.
// Two addresses below are the systems' real ones, because the readers build
// them (Bullhorn's public list, JobDiva's feed); nothing is asked of them:
// every answer comes from this folder.

const JOB = (title, town, id, posted = "2026-11-27", extra = "") => `<!doctype html><html><head><title>${title}</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"${title}","datePosted":"${posted}","employmentType":"FULL_TIME","identifier":{"@type":"PropertyValue","value":"${id}"},"hiringOrganization":{"@type":"Organization","name":"EMPLOYER"},"jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"${town}","addressRegion":"CO","addressCountry":"US"}},"description":"<p>${title} for our ${town} location: lead the daily work of the team, serve customers well, keep the place stocked, clean and safe, handle the till and the paperwork at open and close, and train the people who join. A year or more of the same work wanted.</p>"${extra}}</script></head><body><h1>${title}</h1></body></html>`;
const job = (employer, ...a) => JOB(...a).replace("EMPLOYER", employer);
const LIST_Q = "https://public-rest91.bullhornstaffing.com/rest-services/EX4MPL/search/JobOrder?";
const DIVA = "https://www1.jobdiva.com/candidates/myjobs/getjobsrssfeed.jsp?a=abcdefghij0123456789klmnop&noofjobs=200";

/** address -> [status, file or body, content type, etag, location]; a key ending in "*" answers every address that starts with it */
export const PAGES2 = {
  // A university on PeopleAdmin: its page names the system and links to its postings.
  "https://www.example-college.test/robots.txt": [404, "", "text/html"],
  "https://www.example-college.test/employment": [200, '<html><body><a href="https://jobs.example-college.test/postings/search">Search postings</a><p>Powered by <a href="https://www.peopleadmin.com/">PeopleAdmin</a></p></body></html>', "text/html"],
  "https://jobs.example-college.test/robots.txt": [200, "User-agent: *\nDisallow: /hr/\nCrawl-delay: 2\n", "text/plain"],
  "https://jobs.example-college.test/postings/search.atom": [200, "sys-peopleadmin.atom", "application/atom+xml", '"pa1"'],
  "https://jobs.example-college.test/postings/4411": [200, "sys-peopleadmin-posting.html", "text/html"],
  // A hospital on Taleo Business Edition: the careers address is the system's own.
  "https://phg.tbe.taleo.net/robots.txt": [404, "", "text/html"],
  "https://phg.tbe.taleo.net/phg02/ats/careers/v2/searchResults?org=EXAMPLEHOSP&cws=37": [200, "<html><body>Open positions</body></html>", "text/html"],
  "https://phg.tbe.taleo.net/phg02/ats/servlet/Rss?org=EXAMPLEHOSP&cws=37": [200, "sys-taleo.rss", "application/rss+xml", '"t1"'],
  // A staffing firm whose careers page is Bullhorn's own portal.
  "https://www.example-staffing.test/robots.txt": [404, "", "text/html"],
  "https://www.example-staffing.test/careers/": [200, '<html><head><link rel="preconnect" href="https://public-rest91.bullhornstaffing.com"></head><body><novo-loading></novo-loading></body></html>', "text/html"],
  "https://www.example-staffing.test/careers/app.json": [200, "sys-bullhorn-app.json", "application/json", '"b0"'],
  "https://public-rest91.bullhornstaffing.com/robots.txt": [404, "", "text/html"],
  [`${LIST_Q}*`]: [200, "sys-bullhorn.json", "application/json", '"b1"'],
  // A small employer on Breezy: the list, then the one wanted posting's page.
  "https://example-bakery.breezy.hr/robots.txt": [404, "", "text/html"],
  "https://example-bakery.breezy.hr/": [200, "<html><body>Example Bakery</body></html>", "text/html"],
  "https://example-bakery.breezy.hr/json": [200, "sys-breezy.json", "application/json", '"z1"'],
  "https://example-bakery.breezy.hr/p/abc123-store-manager": [200, "sys-breezy-posting.html", "text/html"],
  // A hospital's career site in front of iCIMS (Jibe).
  "https://careers.example-hospital.test/robots.txt": [404, "", "text/html"],
  "https://careers.example-hospital.test/": [200, '<html><head><script src="https://assets.jibecdn.com/prod/example/app.js"></script></head><body></body></html>', "text/html"],
  "https://careers.example-hospital.test/api/jobs?page=1&limit=100&sortBy=posted_date&descending=true": [200, "sys-jibe.json", "application/json", '"j9"'],
  // An employer on Personio.
  "https://example-gmbh.jobs.personio.de/robots.txt": [404, "", "text/html"],
  "https://example-gmbh.jobs.personio.de/": [200, "<html><body>Jobs</body></html>", "text/html"],
  "https://example-gmbh.jobs.personio.de/xml": [200, "sys-personio.xml", "application/xml", '"p1"'],
  // A careers address that answers from another site, whose robots file forbids everything.
  "https://www.example-movers.test/robots.txt": [404, "", "text/html"],
  "https://www.example-movers.test/careers": [301, "", "text/html", null, "https://careers.example-movers.test/"],
  "https://careers.example-movers.test/robots.txt": [200, "User-agent: *\nDisallow: /\n", "text/plain"],
  "https://careers.example-movers.test/": [200, job("Example Movers", "Store Manager", "Denver", "M-1"), "text/html"],
  // A landing page (reached by a redirect) whose list is one press further in.
  "https://www.example-florist.test/robots.txt": [404, "", "text/html"],
  "https://www.example-florist.test/jobs": [302, "", "text/html", null, "/careers/"],
  "https://www.example-florist.test/careers/": [200, '<html><body><h1>Grow with us</h1><a href="openings">View all openings</a></body></html>', "text/html"],
  "https://www.example-florist.test/careers/openings": [200, '<html><body><a href="/careers/openings/shop-cashier-boulder-3301">Cashier</a><a href="/careers/openings/floral-designer-3302">Floral Designer</a></body></html>', "text/html", '"fl1"'],
  "https://www.example-florist.test/careers/openings/shop-cashier-boulder-3301": [200, job("Example Florist", "Cashier", "Boulder", "3301"), "text/html"],
  "https://www.example-florist.test/sitemap.xml": [404, "", "text/html"],
  // A map of maps that names none for jobs: its pages are in a map with a plain name.
  "https://www.example-diner.test/robots.txt": [200, "User-agent: *\nAllow: /\nSitemap: https://www.example-diner.test/sitemap_index.xml\n", "text/plain"],
  "https://www.example-diner.test/careers": [200, "<html><body><h1>Work here</h1></body></html>", "text/html"],
  "https://www.example-diner.test/sitemap_index.xml": [200, '<sitemapindex><sitemap><loc>https://www.example-diner.test/sitemap-blog.xml</loc><lastmod>2026-11-28</lastmod></sitemap><sitemap><loc>https://www.example-diner.test/sitemap-0.xml</loc><lastmod>2026-11-28</lastmod></sitemap></sitemapindex>', "application/xml", '"di"'],
  "https://www.example-diner.test/sitemap-0.xml": [200, '<urlset><url><loc>https://www.example-diner.test/menu</loc></url><url><loc>https://www.example-diner.test/careers/jobs/771-cashier-denver</loc><lastmod>2026-11-27</lastmod></url></urlset>', "application/xml", '"d0"'],
  "https://www.example-diner.test/sitemap.xml": [404, "", "text/html"],
  "https://www.example-diner.test/careers/jobs/771-cashier-denver": [200, job("Example Diner", "Cashier", "Denver", "771"), "text/html"],
  // The employer's own careers address, named on its page: its map is read too.
  "https://www.example-outfitters.test/robots.txt": [404, "", "text/html"],
  "https://www.example-outfitters.test/about/careers": [200, '<html><body><a href="https://careers.example-outfitters.test/">Careers site</a><a href="https://shop.example-outfitters.test/">Shop</a></body></html>', "text/html"],
  "https://www.example-outfitters.test/sitemap.xml": [404, "", "text/html"],
  "https://careers.example-outfitters.test/robots.txt": [404, "", "text/html"],
  "https://careers.example-outfitters.test/sitemap.xml": [200, '<urlset><url><loc>https://careers.example-outfitters.test/jobs/5150-store-manager-lakewood</loc><lastmod>2026-11-28</lastmod></url></urlset>', "application/xml", '"o1"'],
  "https://careers.example-outfitters.test/jobs/5150-store-manager-lakewood": [200, job("Example Outfitters", "Store Manager", "Lakewood", "5150"), "text/html"],
  // A posting whose application is on a board a known reader reads for this person.
  "https://www.example-corp.test/robots.txt": [404, "", "text/html"],
  "https://www.example-corp.test/careers": [200, job("Example Corp", "Store Manager", "Denver", "123", "2026-11-27", ',"url":"https://boards.greenhouse.io/examplecorp/jobs/123"'), "text/html"],
  "https://www.example-corp.test/sitemap.xml": [404, "", "text/html"],
  // Feeds: a staffing firm's JobDiva portal (read by its own feed), an
  // open-data portal asked newest first, and a host never read.
  "https://www1.jobdiva.com/robots.txt": [200, "User-agent: *\nAllow: /\n", "text/plain"],
  [DIVA]: [200, "sys-jobdiva.rss", "application/rss+xml", '"jd1"'],
  "https://data.example-state.test/robots.txt": [404, "", "text/html"],
  "https://data.example-state.test/resource/abcd-1234.json?%24order=posting_date+DESC&%24limit=500": [200, "open-data.json", "application/json", '"s1"'],
  "https://www.governmentjobs.com/robots.txt": [200, "User-agent: *\nAllow: /\n", "text/plain"],
  "https://www.governmentjobs.com/SearchEngine/JobsFeed?agency=examplecounty": [200, "gov-feed.rss", "application/rss+xml"],
};

export const SITES2 = [
  { key: "college", name: "Example College", url: "https://www.example-college.test/employment", domain: "example-college.test" },
  { key: "hospital-tbe", name: "Example Hospital", url: "https://phg.tbe.taleo.net/phg02/ats/careers/v2/searchResults?org=EXAMPLEHOSP&cws=37", domain: "phg.tbe.taleo.net" },
  { key: "staffing", name: "Example Staffing", url: "https://www.example-staffing.test/careers/", domain: "example-staffing.test" },
  { key: "bakery", name: "Example Bakery", url: "https://example-bakery.breezy.hr/", domain: "example-bakery.breezy.hr" },
  { key: "hospital-jibe", name: "Example Hospital", url: "https://careers.example-hospital.test/", domain: "careers.example-hospital.test" },
  { key: "gmbh", name: "Example GmbH", url: "https://example-gmbh.jobs.personio.de/", domain: "example-gmbh.jobs.personio.de" },
  { key: "movers", name: "Example Movers", url: "https://www.example-movers.test/careers", domain: "example-movers.test" },
  { key: "florist", name: "Example Florist", url: "https://www.example-florist.test/jobs", domain: "example-florist.test" },
  { key: "diner", name: "Example Diner", url: "https://www.example-diner.test/careers", domain: "example-diner.test" },
  { key: "outfitters", name: "Example Outfitters", url: "https://www.example-outfitters.test/about/careers", domain: "example-outfitters.test" },
  { key: "corp", name: "Example Corp", url: "https://www.example-corp.test/careers", domain: "example-corp.test" },
];
export const FEEDS2 = [
  { url: "https://www1.jobdiva.com/portal/?a=abcdefghij0123456789klmnop#/", kind: "rss", source_kind: "feed", company: "Example Tech Staffing" },
  { url: "https://data.example-state.test/resource/abcd-1234.json", kind: "json", source_kind: "government", map: FEEDS[3].map },
  { url: "https://www.governmentjobs.com/SearchEngine/JobsFeed?agency=examplecounty", kind: "rss", source_kind: "government" },
];

/** A fetch over PAGES (or another set), answering "not modified" to a matching validator. Every address asked is logged. */
export function fakeFetch(log = [], pages = PAGES) {
  const starts = Object.keys(pages).filter((k) => k.endsWith("*"));
  return async (url, init = {}) => {
    const h = init.headers ?? {};
    log.push({ url, ua: h["User-Agent"], inm: h["If-None-Match"] ?? null });
    const page = pages[url] ?? pages[starts.find((k) => url.startsWith(k.slice(0, -1)))];
    if (!page) return new Response("not here", { status: 404, headers: { "content-type": "text/html" } });
    const [status, src, type, etag, location] = page;
    if (etag && h["If-None-Match"] === etag) return new Response(null, { status: 304, headers: { etag } });
    const body = typeof src === "function" ? src() : /^[\w.-]+\.(txt|xml|html|rss|atom|json|gz)$/.test(src) ? file(src) : src;
    return new Response(status === 304 || (status > 300 && status < 400) ? null : body, { status, headers: { "content-type": type, ...(etag ? { etag } : {}), ...(location ? { location } : {}) } });
  };
}
