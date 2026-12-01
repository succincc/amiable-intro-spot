/**
 * Which hiring system a careers page runs on, from what the page itself
 * shows: the addresses it links to and posts its forms to, the scripts and
 * frames it loads, its meta tags, and the marks a system leaves in markup.
 *
 * resolve.mjs names a system from an address alone (atsFrom). That leaves
 * an employer unplaced when its careers page is on its own domain and only
 * the page's insides say what drives it: a PeopleSoft "HRS_CE" component,
 * a Taleo "careersection", a Phenom or Radancy script, a BrassRing form.
 * This reads those too, and where nothing known is found it says what the
 * page sends applicants to that is not the employer's own site: the host
 * of an unfamiliar system, which a count across employers turns into the
 * list of what is worth teaching next.
 *
 * The catalogue covers what large employers, universities, hospitals,
 * governments, staffing firms and small businesses run. Each entry says
 * which reader here can read the system's list (`reader`), or null.
 *
 * Pure: page text in, names out. Nothing here is printed.
 */

// kind: who mostly runs it (ats: anyone; gov, edu, health, staffing, hourly)
// reader: the program here that reads its postings, or null
export const CATALOGUE = [
  // Read by the quick reader and the sweep
  { name: "workday", host: /(^|\.)myworkdayjobs\.com$|(^|\.)myworkdaysite\.com$/, markup: /myworkdayjobs\.com|wd\d+\.myworkday(?:jobs|site)\.com/, kind: "ats", reader: "quick.mjs" },
  { name: "greenhouse", host: /(^|\.)greenhouse\.io$/, markup: /boards\.greenhouse\.io\/embed|job-boards\.greenhouse\.io|grnhse_app|greenhouse\.io\/embed\/job_board/, kind: "ats", reader: "quick.mjs" },
  { name: "lever", host: /(^|\.)lever\.co$/, markup: /jobs\.lever\.co\/|api\.lever\.co\/v0\/postings/, kind: "ats", reader: "quick.mjs" },
  { name: "ashby", host: /(^|\.)ashbyhq\.com$/, markup: /jobs\.ashbyhq\.com|ashby_embed|api\.ashbyhq\.com/, kind: "ats", reader: "quick.mjs" },
  { name: "smartrecruiters", host: /(^|\.)smartrecruiters\.com$/, markup: /smartrecruiters\.com/, kind: "ats", reader: "smartrecruiters.mjs" },
  { name: "workable", host: /(^|\.)workable\.com$/, markup: /apply\.workable\.com|workable\.com\/api/, kind: "ats", reader: "sweep" },
  // Read by their own jobs
  { name: "oracle", host: /(^|\.)oraclecloud\.com$/, path: /hcmUI|CandidateExperience|\/sites\//i, markup: /hcmUI\/CandidateExperience|oraclecloud\.com\/hcmRestApi/, kind: "ats", reader: "oracle.mjs" },
  { name: "successfactors", host: /(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu)|jobs2web\.com)$/, markup: /successfactors\.(com|eu)|jobs2web|rmkcdn\.successfactors/, kind: "ats", reader: "successfactors.mjs" },
  { name: "icims", host: /(^|\.)icims\.com$/, markup: /\.icims\.com|icims_content_iframe|iCIMS_/, kind: "ats", reader: "icims.mjs" },
  { name: "adp", host: /(^|\.)(workforcenow\.adp\.com|myjobs\.adp\.com|recruiting\.adp\.com)$/, markup: /workforcenow\.adp\.com|myjobs\.adp\.com/, kind: "ats", reader: "adp.mjs" },
  { name: "ukg", host: /(^|\.)(ultipro\.com|ukg\.com|ukg\.net)$/, markup: /recruiting\d*\.ultipro\.com|JobBoard\/[0-9a-f-]{36}/, kind: "ats", reader: "ukg.mjs" },
  { name: "bamboohr", host: /(^|\.)bamboohr\.com$/, markup: /\.bamboohr\.com\/(careers|jobs|js\/embed)/, kind: "ats", reader: "boards.mjs" },
  { name: "jazzhr", host: /(^|\.)(applytojob\.com|jazzhr\.com|resumator\.com)$/, markup: /applytojob\.com|resumator/, kind: "ats", reader: "boards.mjs" },
  { name: "recruitee", host: /(^|\.)recruitee\.com$/, markup: /recruitee\.com/, kind: "ats", reader: "boards.mjs" },
  { name: "pinpoint", host: /(^|\.)pinpointhq\.com$/, markup: /pinpointhq\.com/, kind: "ats", reader: "boards.mjs" },
  { name: "teamtailor", host: /(^|\.)teamtailor\.com$/, markup: /teamtailor\.com|teamtailor-cdn/, kind: "ats", reader: "boards.mjs" },
  { name: "eightfold", host: /(^|\.)eightfold\.ai$/, markup: /eightfold\.ai|pcsx/, kind: "ats", reader: "boards.mjs" },
  { name: "jobvite", host: /(^|\.)jobvite\.com$/, markup: /jobs\.jobvite\.com|jobvite\.com\/(CompanyJobs|__assets__)/, kind: "ats", reader: "boards.mjs" },
  { name: "paylocity", host: /(^|\.)paylocity\.com$/, markup: /recruiting\.paylocity\.com/, kind: "ats", reader: "boards.mjs" },
  // Named, never read: its terms forbid programs (terms.mjs).
  { name: "neogov", host: /(^|\.)(governmentjobs\.com|schooljobs\.com|neogov\.com)$/, markup: /governmentjobs\.com|schooljobs\.com|neogov/, kind: "gov", reader: null },
  { name: "usajobs", host: /(^|\.)usajobs\.gov$/, markup: /usajobs\.gov/, kind: "gov", reader: "usajobs.mjs" },
  // Named, no reader yet
  // Business edition by its feed (sysread.mjs); an enterprise career section is named only.
  { name: "taleo", host: /(^|\.)taleo\.net$/, markup: /taleo\.net|careersection\/|TALEO_|tbe\.taleo/, kind: "ats", reader: "sysread.mjs" },
  { name: "peoplesoft", host: null, path: /\/(psc|psp)\/[^/]+\/[^/]+\/[^/]+\/c\/HRS_HRAM|HRS_CE|HRS_APP_SCHJOB|HRS_APPL/i, markup: /HRS_CE(_GBL)?|HRS_APP_SCHJOB|HRS_HRAM(_FL)?|\/psc\/[A-Za-z0-9_]+\/EMPLOYEE\/HRMS|PeopleSoft|ptifrmtgtframe|PT_PAGESCRIPT/, kind: "ats", reader: null },
  { name: "brassring", host: /(^|\.)(brassring\.com|kenexa\.com)$/, markup: /brassring\.com|kenexa\.com|TGnewUI|tgwebhost|partnerid=\d+&siteid=\d+/i, kind: "ats", reader: null },
  { name: "dayforce", host: /(^|\.)dayforcehcm\.com$/, markup: /dayforcehcm\.com/, kind: "ats", reader: null },
  { name: "avature", host: /(^|\.)avature\.net$/, markup: /avature\.net|avature/i, kind: "ats", reader: null },
  { name: "cornerstone", host: /(^|\.)(csod\.com|cornerstoneondemand\.com)$/, markup: /\.csod\.com|csod\.careersite/, kind: "ats", reader: null },
  { name: "phenom", host: /(^|\.)(phenompeople\.com|phenom\.com)$/, markup: /cdn\.phenompeople\.com|phenompeople|"phApp"|phApp\.ddo|ph-widget/, kind: "ats", reader: null },
  { name: "radancy", host: /(^|\.)(radancy\.(com|net)|tmpwebeng\.com|talentbrew\.com|careerarc\.com)$/, markup: /tbcdn\.talentbrew\.com|tmpwebeng\.com|radancy|talentbrew/i, kind: "ats", reader: null },
  { name: "symphony talent", host: /(^|\.)(smashfly\.com|symphonytalent\.com)$/, markup: /smashfly|symphonytalent/i, kind: "ats", reader: null },
  { name: "jibe", host: /(^|\.)(jibeapply\.com|jibecdn\.com)$/, markup: /jibecdn\.com|jibeapply/, kind: "ats", reader: "sysread.mjs" },
  { name: "clinch", host: /(^|\.)clinchtalent\.com$/, markup: /clinchtalent/, kind: "ats", reader: null },
  { name: "pageup", host: /(^|\.)(pageuppeople\.com|pageup\.com)$/, markup: /pageuppeople\.com/, kind: "edu", reader: null },
  { name: "peopleadmin", host: /(^|\.)(peopleadmin\.com|peopleadmin\.net)$/, markup: /peopleadmin\.com|pa-hrms/, kind: "edu", reader: "sysread.mjs" },
  { name: "interfolio", host: /(^|\.)interfolio\.com$/, markup: /apply\.interfolio\.com/, kind: "edu", reader: null },
  { name: "interview exchange", host: /(^|\.)interviewexchange\.com$/, markup: /interviewexchange\.com/, kind: "edu", reader: null },
  { name: "applitrack", host: /(^|\.)(applitrack\.com|frontlineeducation\.com)$/, markup: /applitrack\.com/, kind: "edu", reader: null },
  { name: "healthcaresource", host: /(^|\.)(healthcaresource\.com|symplr\.com)$/, markup: /healthcaresource\.com/, kind: "health", reader: null },
  { name: "infor", host: /(^|\.)(inforcloudsuite\.com|infor\.com)$/, path: /\/hcm\/(Jobs|CandidateSelfService)|\/lawson\//i, markup: /inforcloudsuite\.com|CandidateSelfService|\/hcm\/Jobs\/form/, kind: "health", reader: null },
  { name: "peoplefluent", host: /(^|\.)(peoplefluent\.com|silkroad\.com)$/, markup: /peoplefluent\.com|silkroad\.com/, kind: "ats", reader: null },
  { name: "jobaps", host: /(^|\.)jobaps\.com$/, markup: /jobaps\.com/, kind: "gov", reader: null },
  { name: "paycom", host: /(^|\.)paycomonline\.net$/, markup: /paycomonline\.net/, kind: "ats", reader: null },
  { name: "paycor", host: /(^|\.)(recruitingbypaycor\.com|paycor\.com)$/, markup: /recruitingbypaycor\.com/, kind: "ats", reader: null },
  { name: "isolved", host: /(^|\.)isolvedhire\.com$/, markup: /isolvedhire\.com/, kind: "ats", reader: null },
  { name: "applicantpro", host: /(^|\.)applicantpro\.com$/, markup: /applicantpro\.com/, kind: "ats", reader: null },
  { name: "applicantstack", host: /(^|\.)applicantstack\.com$/, markup: /applicantstack\.com/, kind: "ats", reader: null },
  { name: "hireology", host: /(^|\.)hireology\.com$/, markup: /hireology\.com/, kind: "hourly", reader: null },
  { name: "harri", host: /(^|\.)harri\.com$/, markup: /harri\.com/, kind: "hourly", reader: null },
  { name: "talentreef", host: /(^|\.)(talentreef\.com|jobappnetwork\.com)$/, markup: /talentreef\.com|jobappnetwork\.com/, kind: "hourly", reader: null },
  { name: "fountain", host: /(^|\.)fountain\.com$/, markup: /fountain\.com\/apply/, kind: "hourly", reader: null },
  { name: "workstream", host: /(^|\.)workstream\.(us|is)$/, markup: /workstream\.(us|is)/, kind: "hourly", reader: null },
  { name: "paradox", host: /(^|\.)paradox\.ai$/, markup: /paradox\.ai/, kind: "hourly", reader: null },
  { name: "breezy", host: /(^|\.)breezy\.hr$/, markup: /breezy\.hr/, kind: "ats", reader: "sysread.mjs" },
  { name: "rippling", host: /^ats\.rippling\.com$/, markup: /ats\.rippling\.com/, kind: "ats", reader: null },
  { name: "clearcompany", host: /(^|\.)clearcompany\.com$/, markup: /clearcompany\.com/, kind: "ats", reader: null },
  { name: "zoho recruit", host: /(^|\.)zohorecruit\.(com|eu|in)$/, markup: /zohorecruit\./, kind: "ats", reader: null },
  { name: "personio", host: /(^|\.)jobs\.personio\.(com|de)$/, markup: /jobs\.personio\./, kind: "ats", reader: "sysread.mjs" },
  { name: "freshteam", host: /(^|\.)freshteam\.com$/, markup: /freshteam\.com/, kind: "ats", reader: null },
  { name: "trakstar", host: /(^|\.)(hire\.trakstar\.com|recruiterbox\.com)$/, markup: /hire\.trakstar\.com|recruiterbox/, kind: "ats", reader: null },
  { name: "cats", host: /(^|\.)catsone\.com$/, markup: /catsone\.com/, kind: "ats", reader: null },
  { name: "comeet", host: /(^|\.)comeet\.(co|com)$/, markup: /comeet\.co/, kind: "ats", reader: null },
  { name: "gem", host: /^jobs\.gem\.com$/, markup: /jobs\.gem\.com/, kind: "ats", reader: null },
  { name: "dover", host: /^app\.dover\.(io|com)$/, markup: /app\.dover\.(io|com)\/.*jobs/, kind: "ats", reader: null },
  { name: "hirebridge", host: /(^|\.)hirebridge\.com$/, markup: /hirebridge\.com/, kind: "ats", reader: null },
  { name: "tal.net", host: /(^|\.)tal\.net$/, markup: /\.tal\.net/, kind: "ats", reader: null },
  { name: "selectminds", host: /(^|\.)selectminds\.com$/, markup: /selectminds\.com/, kind: "ats", reader: null },
  // Staffing firms' systems: their postings are other employers' jobs
  { name: "bullhorn", host: /(^|\.)(bullhornstaffing\.com|bullhorn\.com)$/, markup: /bullhornstaffing\.com|cxs\.bullhorn|bullhorn-oscp/i, kind: "staffing", reader: "sysread.mjs" },
  { name: "jobdiva", host: /(^|\.)jobdiva\.com$/, markup: /jobdiva\.com/, kind: "staffing", reader: "sysread.mjs" },
  { name: "avionte", host: /(^|\.)(avionte\.com|myavionte\.com|aviontego\.com)$/, markup: /avionte\.com|myavionte\.com|aviontego\.com/, kind: "staffing", reader: null },
  { name: "tempworks", host: /(^|\.)tempworks\.com$/, markup: /tempworks\.com/, kind: "staffing", reader: null },
  { name: "ceipal", host: /(^|\.)ceipal\.com$/, markup: /ceipal\.com/, kind: "staffing", reader: null },
  { name: "crelate", host: /(^|\.)crelate\.com$/, markup: /crelate\.com/, kind: "staffing", reader: null },
  // The person's own sign-in pages: named, never followed
  { name: "workday (sign-in only)", host: /(^|\.)myworkday\.com$/, markup: null, kind: "ats", reader: null },
];

// Hosts every page loads that say nothing about hiring.
const NOT_A_SYSTEM = /(^|\.)(google|googleapis|gstatic|googletagmanager|google-analytics|doubleclick|facebook|fbcdn|twitter|x|linkedin|licdn|instagram|youtube|ytimg|vimeo|cloudflare|cloudfront|akamai(hd)?|akamaized|jsdelivr|unpkg|jquery|bootstrapcdn|fontawesome|typekit|adobe|adobedtm|hotjar|newrelic|nr-data|segment|optimizely|onetrust|cookielaw|cookiebot|trustarc|hubspot|hs-scripts|hsforms|marketo|pardot|salesforce|zendesk|intercom|drift|qualtrics|recaptcha|hcaptcha|wp|wordpress|wixstatic|wix|squarespace|shopify|godaddy|gravatar|bing|yahoo|apple|microsoft|office|sharepoint|addthis|sharethis|tiktok|pinterest|glassdoor|indeed|ziprecruiter|monster|careerbuilder|simplyhired|mapbox|maps|here|w3|schema|gov)\.[a-z.]+$/i;

const APPLYISH = /\b(apply|application|applicant|candidate|career|careers|jobs?|job-?board|requisition|req|vacanc|opening|position|recruit|talent|hiring|hire|employment|posting)s?\b/i;

/** The registrable part of a host: "careers.acme.co.uk" is "acme.co.uk". */
export function baseDomain(host) {
  const labels = String(host ?? "").toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (labels.length < 2) return labels.join(".");
  const two = /^(co|com|org|net|ac|gov|edu)$/.test(labels.at(-2)) && labels.at(-1).length === 2 && labels.length >= 3;
  return labels.slice(two ? -3 : -2).join(".");
}

/** The catalogue's entry for one address, or null. */
export function systemOfUrl(raw) {
  let u;
  try {
    u = new URL(String(raw).replace(/&amp;/g, "&"));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  for (const e of CATALOGUE) {
    if (e.host && e.host.test(host) && (!e.path || e.path.test(u.pathname + u.search))) return e;
  }
  // Systems known by their paths on the employer's own host.
  for (const e of CATALOGUE) if (!e.host && e.path && e.path.test(u.pathname + u.search)) return e;
  return null;
}

const ATTR_URL = /<(a|form|iframe|script|link|img|meta)\b[^>]*?\s(href|action|src|content|data-src|data-url)\s*=\s*["']([^"']+)["']/gi;

/** Every address a page names in an attribute, with the tag it is in: [{ tag, url }]. */
export function addressesIn(html, base) {
  const out = [];
  const seen = new Set();
  for (const m of String(html ?? "").matchAll(ATTR_URL)) {
    const tag = m[1].toLowerCase();
    let url;
    try {
      url = new URL(m[3].replace(/&amp;/g, "&").trim(), base).href;
    } catch {
      continue;
    }
    if (!/^https?:/i.test(url)) continue;
    const k = `${tag}|${url}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ tag, url });
    if (out.length >= 4000) break;
  }
  return out;
}

/**
 * What a page says about the hiring system behind it.
 *
 *   { systems: [{ name, kind, reader, evidence: [kinds of signal], score, urls: [the addresses that named it] }],
 *     best: the strongest of them or null,
 *     unfamiliar: [{ host, evidence }]  — where the page sends applicants
 *                 that is neither the employer's site nor anything known }
 *
 * Evidence, strongest first: a form posting to the system ("form"), a frame
 * of it ("frame"), the page's own address ("address"), a link to it
 * ("link"), a script of it ("script"), a meta tag ("meta"), a mark in the
 * markup ("markup").
 */
const WEIGHT = { form: 6, frame: 5, address: 5, link: 4, script: 3, meta: 3, markup: 2 };
export function identify({ url = "", html = "", extra = [] } = {}) {
  const found = new Map();
  const add = (e, how, at = null) => {
    if (!e) return;
    const f = found.get(e.name) ?? { name: e.name, kind: e.kind, reader: e.reader, evidence: [], score: 0, urls: [] };
    if (!f.evidence.includes(how)) {
      f.evidence.push(how);
      f.score += WEIGHT[how] ?? 1;
    }
    // The addresses that named it: where a reader of its list starts (sysread.mjs).
    if (at && f.urls.length < 6 && !f.urls.includes(at)) f.urls.push(at);
    found.set(e.name, f);
  };
  add(systemOfUrl(url), "address", url);
  for (const x of extra) add(systemOfUrl(x), "address", x);
  const page = String(html ?? "");
  const addrs = addressesIn(page, url || "https://example.invalid/");
  const own = (() => { try { return baseDomain(new URL(url).hostname); } catch { return ""; } })();
  const odd = new Map();
  for (const { tag, url: a } of addrs) {
    const how = tag === "form" ? "form" : tag === "iframe" ? "frame" : tag === "script" ? "script" : tag === "meta" ? "meta" : tag === "a" ? "link" : "markup";
    const e = systemOfUrl(a);
    if (e) { add(e, how, a); continue; }
    // Not known: is it somewhere an applicant is sent, off the employer's site?
    if (!["form", "frame", "link", "script"].includes(how)) continue;
    let h;
    try { h = new URL(a).hostname.toLowerCase(); } catch { continue; }
    const b = baseDomain(h);
    if (!b || b === own || NOT_A_SYSTEM.test(b) || /\.(gov|mil|edu)$/.test(b)) continue;
    const path = new URL(a).pathname + new URL(a).search;
    // A script or frame is named by its host; a link or form only where it
    // reads like an application, and not a page of news about one.
    if ((how === "link" || how === "form") && !(APPLYISH.test(path) || APPLYISH.test(h.split(".")[0]))) continue;
    if (how === "script" && !APPLYISH.test(h + path)) continue;
    const o = odd.get(b) ?? { host: b, evidence: [] };
    if (!o.evidence.includes(how)) o.evidence.push(how);
    odd.set(b, o);
  }
  // Marks in the markup itself, for systems drawn by script.
  const generator = page.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i)?.[1] ?? "";
  for (const e of CATALOGUE) {
    if (e.markup && e.markup.test(page)) add(e, "markup");
    if (generator && e.markup && e.markup.test(generator)) add(e, "meta");
  }
  const systems = [...found.values()].sort((a, b) => b.score - a.score);
  // An unfamiliar host counts only when nothing known explains the page.
  const unfamiliar = systems.length ? [] : [...odd.values()].sort((a, b) => b.evidence.length - a.evidence.length).slice(0, 5);
  return { systems, best: systems[0] ?? null, unfamiliar };
}

/**
 * The unfamiliar hosts among a set of plain addresses (a browser's links
 * and the requests it made), by the same rule as identify(): off the
 * employer's site, not a known system, not a page's usual furniture, and
 * reading like an application. Empty where a known system is among them.
 */
export function unfamiliarIn(urls, pageUrl) {
  const list = [...(urls ?? [])];
  if (list.some((u) => systemOfUrl(u))) return [];
  const html = list.map((u) => `<a href="${String(u).replace(/"/g, "&quot;")}"></a>`).join("");
  return identify({ url: pageUrl, html }).unfamiliar;
}

/**
 * Counts across many employers' notes, for the report: which systems hold
 * the unplaced, and which unfamiliar hosts recur. Notes are the resolver's
 * (`runs on X`, `unfamiliar: host`) and the discovery reader's.
 */
export function tallySystems(rows) {
  const known = {};
  const unfamiliar = {};
  const reasons = {};
  for (const r of rows ?? []) {
    const note = String(r?.note ?? "");
    const on = note.match(/runs on ([a-z0-9 .()-]+?)(?: at |,|;|$)/i)?.[1]?.toLowerCase().trim();
    const fromUrl = systemOfUrl(r?.resolved_url ?? "") ?? systemOfUrl(r?.careers_url ?? "");
    const sys = on ?? fromUrl?.name ?? null;
    if (sys) known[sys] = (known[sys] ?? 0) + 1;
    for (const h of (note.match(/unfamiliar: ([a-z0-9., -]+)/i)?.[1] ?? "").split(/,\s*/)) {
      const k = h.trim().toLowerCase();
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(k)) unfamiliar[k] = (unfamiliar[k] ?? 0) + 1;
    }
    const why = /name does not resolve|could not be reached|secure connection failed/i.test(note) ? "unreachable" : /refused the visit/i.test(note) ? "refused" : /no application system recognised/i.test(note) ? "nothing recognised" : /did not finish loading/i.test(note) ? "too slow" : /returned nothing|its list empty/i.test(note) ? "board empty" : /does not look like/i.test(note) ? "not this employer's board" : sys ? "known system, no reader" : note ? "other" : "no note";
    reasons[why] = (reasons[why] ?? 0) + 1;
  }
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
  return { known: top(known, 25), unfamiliar: top(unfamiliar, 25), reasons };
}
