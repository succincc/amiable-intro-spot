// Recorded inputs for employer-direct discovery (empdirect.mjs, through
// discover.mjs readSite): twenty employers of the class natcat counts as
// "own page, no system recognised", each page written in the shape such
// pages take (a careers page with JSON-LD or microdata, a home page whose
// careers page is one link in, a hiring system's widget embedded by iframe,
// script or inline settings, a jobs map, a feed, a plain list, a page drawn
// by script, a robots file that forbids). Every employer, posting and host
// is made up (.test); nothing here is a real site. Served by
// loadtest/discover/world.mjs fakeFetch, so no request leaves the machine.

export const NOW = Date.parse("2026-12-03T12:00:00Z");

const LOREM = "You will lead a friendly team, keep the floor stocked and tidy, count the drawer at the end of the shift, help customers find what they need, train new colleagues, and follow every safety rule. Weekends some of the time; paid time off, health cover and a staff discount.";

/** A JobPosting object, as an employer's page writes it. */
const jp = (o) => ({
  "@context": "https://schema.org", "@type": "JobPosting",
  title: o.title, description: `<p>${o.title}. ${LOREM}</p>`, datePosted: o.posted ?? "2026-11-30", validThrough: "2027-01-15",
  employmentType: o.type ?? "FULL_TIME", hiringOrganization: { "@type": "Organization", name: o.org },
  jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: o.city ?? "Denver", addressRegion: o.region ?? "CO", addressCountry: "US" } },
  ...(o.url ? { url: o.url } : {}), ...(o.action ? { potentialAction: { "@type": "ApplyAction", target: o.action } } : {}),
});
const ld = (...xs) => xs.map((x) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join("\n");
const page = (title, body, head = "") => `<!doctype html><html><head><title>${title}</title>${head}</head><body><nav><a href="/">Home</a> <a href="/about">About us</a> <a href="/contact">Contact</a></nav>${body}<footer>(c) 2026</footer></body></html>`;
const md = (o) => `<div itemscope itemtype="https://schema.org/JobPosting">
  <h2 itemprop="title">${o.title}</h2><meta itemprop="datePosted" content="${o.posted ?? "2026-11-29"}">
  <div itemprop="hiringOrganization" itemscope itemtype="https://schema.org/Organization"><span itemprop="name">${o.org}</span></div>
  <div itemprop="jobLocation" itemscope itemtype="https://schema.org/Place"><div itemprop="address" itemscope itemtype="https://schema.org/PostalAddress"><span itemprop="addressLocality">${o.city ?? "Denver"}</span>, <span itemprop="addressRegion">${o.region ?? "CO"}</span></div></div>
  <span itemprop="employmentType">${o.type ?? "FULL_TIME"}</span>
  <div itemprop="description"><p>${o.title}. ${LOREM}</p></div>
  <a href="${o.apply ?? "#"}">Apply now</a>
</div>`;
const html = "text/html";

/** address -> [status, body, content type] */
export const PAGES = {
  // 1. JSON-LD on the careers page itself (read before this change too).
  "https://www.aspen-bakery.test/careers": [200, page("Careers", "<h1>Work at Aspen Bakery</h1>", ld(jp({ title: "Store Manager", org: "Aspen Bakery", url: "https://www.aspen-bakery.test/careers#store-manager" }))), html],
  // 2. Microdata on the careers page (new).
  "https://www.birch-hardware.test/jobs": [200, page("Jobs", `<h1>Open jobs</h1>${md({ title: "Cashier", org: "Birch Hardware", city: "Aurora", apply: "/jobs/apply?id=77" })}${md({ title: "Store Manager", org: "Birch Hardware", city: "Austin", region: "TX" })}`), html],
  // 3. Home page -> "Careers" -> a careers page with JSON-LD (new: the careers link).
  "https://www.cedar-dental.test/": [200, page("Cedar Dental", `<h1>Smiles</h1><a href="/careers/">Careers</a>`), html],
  "https://www.cedar-dental.test/careers/": [200, page("Careers", "<h1>Join Cedar Dental</h1>", ld(jp({ title: "Receptionist", org: "Cedar Dental", city: "Lakewood", action: "https://www.cedar-dental.test/careers/apply/receptionist" }))), html],
  // 4. Home page -> "Join our team" -> a list -> posting pages in microdata (new).
  "https://www.dogwood-grocers.test/": [200, page("Dogwood Grocers", `<a href="/join-our-team">Join our team</a>`), html],
  "https://www.dogwood-grocers.test/join-our-team": [200, page("Join our team", `<ul><li><a href="/jobs/store-manager-denver-co">Store Manager</a></li><li><a href="/jobs/cashier-denver-co">Cashier</a></li></ul>`), html],
  "https://www.dogwood-grocers.test/jobs/store-manager-denver-co": [200, page("Store Manager", md({ title: "Store Manager", org: "Dogwood Grocers", apply: "https://www.dogwood-grocers.test/apply/sm-1" })), html],
  "https://www.dogwood-grocers.test/jobs/cashier-denver-co": [200, page("Cashier", md({ title: "Cashier", org: "Dogwood Grocers", type: "PART_TIME" })), html],
  // 5. Greenhouse embedded by its script with ?for= (handed on before too).
  "https://www.elm-logistics.test/careers": [200, page("Careers", `<div id="grnhse_app"></div><script src="https://boards.greenhouse.io/embed/job_board/js?for=elmlogistics"></script>`), html],
  // 6. Lever through an inline settings block and a script on another host (new).
  "https://www.fir-outfitters.test/careers": [200, page("Careers", `<div id="lever-jobs-container"></div><script>window.leverJobsOptions = { accountName: 'firoutfitters', includeCss: true };</script><script src="https://static.example-embeds.test/lever-jobs-embed.js"></script>`), html],
  // 7. Workable widget by its accounts address (new: the address names "api" before the account).
  "https://www.ginkgo-clinic.test/careers": [200, page("Careers", `<div id="whr_embed_hook"></div><script src="https://apply.workable.com/api/v1/widget/accounts/ginkgoclinic?details=true"></script>`), html],
  // 8. BambooHR embed (handed on before too: the script is on the board's host).
  "https://www.hazel-homecare.test/careers": [200, page("Careers", `<div id="BambooHR" data-domain="hazelhomecare.bamboohr.com" data-version="1.0.0"></div><script src="https://hazelhomecare.bamboohr.com/js/embed.js" async defer></script>`), html],
  // 9. JazzHR widget on app.jazz.co (new).
  "https://www.ivy-print.test/careers": [200, page("Careers", `<script src="https://app.jazz.co/widgets/basic/create/ivyprint" charset="utf-8"></script>`), html],
  // 10. iCIMS in an iframe (handed on before too).
  "https://www.juniper-health.test/careers": [200, page("Careers", `<iframe src="https://careers-juniperhealth.icims.com/jobs/search?in_iframe=1" title="jobs"></iframe>`), html],
  // 11. Paylocity in an iframe (handed on before too).
  "https://www.kale-kitchens.test/careers": [200, page("Careers", `<iframe src="https://recruiting.paylocity.com/recruiting/jobs/All/0a1b2c3d-1111-2222-3333-444455556666/Kale-Kitchens"></iframe>`), html],
  // 12. Recruitee named only inside an inline script (new).
  "https://www.larch-studio.test/careers": [200, page("Careers", `<div id="offers"></div><script>fetch("https://larchstudio.recruitee.com/api/offers/").then(r => r.json()).then(show);</script>`), html],
  // 13. Teamtailor by an API key only: no board address on the page (not routable).
  "https://www.maple-cafe.test/careers": [200, page("Careers", `<div class="teamtailor-jobs-widget" data-teamtailor-api-key="k-0000"></div><script src="https://scripts.teamtailor-cdn.com/widgets/eu-pink/jobs.js"></script>`), html],
  // 14. Workday behind a "Search jobs" link (handed on before too).
  "https://www.nettle-bank.test/careers": [200, page("Careers", `<a href="https://nettlebank.wd5.myworkdayjobs.com/en-US/NettleCareers">Search jobs</a>`), html],
  // 15. A jobs map with lastmod, posting pages in JSON-LD (read before too).
  "https://www.oak-auto.test/robots.txt": [200, "User-agent: *\nAllow: /\nSitemap: https://www.oak-auto.test/jobs-sitemap.xml\n", "text/plain"],
  "https://www.oak-auto.test/careers": [200, page("Careers", "<h1>Careers at Oak Auto</h1><p>Openings are listed below as they come.</p>"), html],
  "https://www.oak-auto.test/jobs-sitemap.xml": [200, `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://www.oak-auto.test/jobs/4411-store-manager-denver</loc><lastmod>2026-12-01</lastmod></url><url><loc>https://www.oak-auto.test/jobs/4402-mechanic-denver</loc><lastmod>2026-11-20</lastmod></url></urlset>`, "application/xml"],
  "https://www.oak-auto.test/jobs/4411-store-manager-denver": [200, page("Store Manager", `<a href="https://www.oak-auto.test/apply/4411">Apply</a>`, ld(jp({ title: "Store Manager", org: "Oak Auto", posted: "2026-12-01" }))), html],
  // 16. A feed of openings the page offers (read before too).
  "https://www.pine-pets.test/careers": [200, page("Careers", "<h1>Careers</h1>", `<link rel="alternate" type="application/rss+xml" title="Jobs" href="/careers/feed.rss">`), html],
  "https://www.pine-pets.test/careers/feed.rss": [200, `<?xml version="1.0"?><rss version="2.0"><channel><title>Jobs</title><item><title>Cashier - Denver, CO</title><link>https://www.pine-pets.test/careers/cashier-denver</link><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate><description>${LOREM} ${LOREM}</description></item></channel></rss>`, "application/rss+xml"],
  // 17. A plain list, posting pages with no data (not readable as postings).
  "https://www.quince-salon.test/careers": [200, page("Careers", `<ul><li><a href="/careers/receptionist">Receptionist</a></li></ul>`), html],
  "https://www.quince-salon.test/careers/receptionist": [200, page("Receptionist", `<h1>Receptionist</h1><p>${LOREM}</p><p>Email your resume to the salon.</p>`), html],
  // 18. "Send your resume": no postings published at all.
  "https://www.rowan-law.test/careers": [200, page("Careers", "<h1>Careers</h1><p>We are always glad to hear from good people. Send your resume by email.</p>"), html],
  // 19. A page drawn by script: empty without a browser (the browser lane: jobposting.mjs).
  "https://www.sage-tech.test/careers": [200, `<!doctype html><html><head><title>Careers</title><script src="/static/app.js"></script></head><body><div id="root"></div></body></html>`, html],
  // 20. A robots file that forbids everything: never read.
  "https://www.tansy-farms.test/robots.txt": [200, "User-agent: *\nDisallow: /\n", "text/plain"],
  "https://www.tansy-farms.test/careers": [200, page("Careers", ld(jp({ title: "Cashier", org: "Tansy Farms" }))), html],
};

const S = (key, name, url) => ({ key, name, url, domain: new URL(url).hostname.replace(/^www\./, ""), note: "browser: no application system recognised after 2 page(s)" });
export const SITES = [
  S("aspen", "Aspen Bakery", "https://www.aspen-bakery.test/careers"),
  S("birch", "Birch Hardware", "https://www.birch-hardware.test/jobs"),
  S("cedar", "Cedar Dental", "https://www.cedar-dental.test/"),
  S("dogwood", "Dogwood Grocers", "https://www.dogwood-grocers.test/"),
  S("elm", "Elm Logistics", "https://www.elm-logistics.test/careers"),
  S("fir", "Fir Outfitters", "https://www.fir-outfitters.test/careers"),
  S("ginkgo", "Ginkgo Clinic", "https://www.ginkgo-clinic.test/careers"),
  S("hazel", "Hazel Homecare", "https://www.hazel-homecare.test/careers"),
  S("ivy", "Ivy Print", "https://www.ivy-print.test/careers"),
  S("juniper", "Juniper Health", "https://www.juniper-health.test/careers"),
  S("kale", "Kale Kitchens", "https://www.kale-kitchens.test/careers"),
  S("larch", "Larch Studio", "https://www.larch-studio.test/careers"),
  S("maple", "Maple Cafe", "https://www.maple-cafe.test/careers"),
  S("nettle", "Nettle Bank", "https://www.nettle-bank.test/careers"),
  S("oak", "Oak Auto", "https://www.oak-auto.test/careers"),
  S("pine", "Pine Pets", "https://www.pine-pets.test/careers"),
  S("quince", "Quince Salon", "https://www.quince-salon.test/careers"),
  S("rowan", "Rowan Law", "https://www.rowan-law.test/careers"),
  S("sage", "Sage Tech", "https://www.sage-tech.test/careers"),
  S("tansy", "Tansy Farms", "https://www.tansy-farms.test/careers"),
];
