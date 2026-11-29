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

/** A fetch over PAGES, answering "not modified" to a matching validator. Every address asked is logged. */
export function fakeFetch(log = []) {
  return async (url, init = {}) => {
    const h = init.headers ?? {};
    log.push({ url, ua: h["User-Agent"], inm: h["If-None-Match"] ?? null });
    const page = PAGES[url];
    if (!page) return new Response("not here", { status: 404, headers: { "content-type": "text/html" } });
    const [status, src, type, etag] = page;
    if (etag && h["If-None-Match"] === etag) return new Response(null, { status: 304, headers: { etag } });
    const body = typeof src === "function" ? src() : /\.(txt|xml|html|rss|atom|json|gz)$/.test(src) ? file(src) : src;
    return new Response(status === 304 ? null : body, { status, headers: { "content-type": type, ...(etag ? { etag } : {}) } });
  };
}
