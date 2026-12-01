// The hiring systems' own public job-list endpoints: where each lists an
// employer's openings, how to read the count, and the company name the
// system states (the check that a board is this employer's, not a
// namesake's).
//
// Endpoint knowledge re-implemented here from each vendor's own public
// documentation, cross-checked against two community lists:
//   - Greenhouse Job Board API (developers.greenhouse.io/job-board.html): GET, no key
//   - Lever Postings API (github.com/lever/postings-api, README): GET, no key
//   - Ashby public job posting API (developers.ashbyhq.com, "Public Job Posting API"): GET, no key
//   - SmartRecruiters Posting API (developers.smartrecruiters.com, "Posting API"): GET, no key
//   - Workable account widget (apply.workable.com/api/v1/widget/accounts/{account}): GET, no key
//   - Recruitee careers site API ({company}.recruitee.com/api/offers/): GET, no key
//   - BambooHR careers list ({company}.bamboohr.com/careers/list): GET, no key
//   - JazzHR board ({company}.applytojob.com/apply): public HTML
//   - Breezy HR positions ({company}.breezy.hr/json): GET, no key
//   - Personio XML feed ({company}.jobs.personio.de/xml): GET, no key
//   - Teamtailor RSS ({company}.teamtailor.com/jobs.rss): GET, no key
//   - Pinpoint ({company}.pinpointhq.com/postings.json): GET, no key
//   - Jobvite ({jobs.jobvite.com/{company}/jobs}): public HTML
//   - iCIMS portal search (careers-{company}.icims.com/jobs/search?ss=1&in_iframe=1): public HTML;
//     iCIMS has no public JSON list, so its own reader (icims.mjs) parses the page
//   - Workday CXS (the tenant's own careers site API, already used by resolve.mjs)
// Community lists consulted (no code taken): github.com/Mersetti/ats-job-board-apis,
// github.com/jobspipe/ats-job-apis. See docs/completion/fc-universal.md for the licence review.
//
// The parsers for BambooHR, Recruitee, JazzHR, Teamtailor, Pinpoint and
// Jobvite are boards.mjs's own, and iCIMS's is icims.mjs's: loaded, not
// copied. Each parse returns { count, jobs: [{ title, location, url }], stated }.

let BOARDS = null;
let ICIMS = null;
async function boards() {
  if (!BOARDS) { process.env.BOARDS_IMPORT_ONLY = "1"; BOARDS = await import("../boards.mjs"); }
  return BOARDS;
}
async function icims() {
  if (!ICIMS) { process.env.ICIMS_IMPORT_ONLY = "1"; ICIMS = await import("../icims.mjs"); }
  return ICIMS;
}
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
const enc = encodeURIComponent;
const place = (...p) => p.map((x) => String(x ?? "").trim()).filter(Boolean).join(", ") || null;
const rows = (list, f) => (Array.isArray(list) ? list.map(f).filter((r) => r && r.title) : []);
const subdomain = (re) => (u) => { const m = u.hostname.toLowerCase().match(re); return m && !/^(www|app|api|careers?|jobs?|cdn|static|assets?|support|help|go|info|marketing|blog)$/.test(m[1]) ? m[1] : null; };

/**
 * One entry per system: list(feed) -> { url, method?, body?, headers?, accept? },
 * parse(text, feed) -> { count, jobs, stated } | null, token(url) -> token | null,
 * byName: whether a token guessed from the employer's name may be asked.
 */
export const API_SYSTEMS = [
  {
    ats: "greenhouse", byName: true, states: true,
    token: (u) => (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(u.hostname) ? u.pathname.split("/").filter(Boolean)[0] ?? null : u.hostname === "boards-api.greenhouse.io" ? u.pathname.split("/")[3] ?? null : null),
    list: (f) => ({ url: `https://boards-api.greenhouse.io/v1/boards/${enc(f.token)}/jobs` }),
    parse: (t) => { const j = json(t); return Array.isArray(j?.jobs) ? { count: j.jobs.length, jobs: rows(j.jobs, (x) => ({ title: x.title, location: x.location?.name ?? null, url: x.absolute_url })), stated: null } : null; },
    about: (f) => ({ url: `https://boards-api.greenhouse.io/v1/boards/${enc(f.token)}` }),
    aboutName: (j) => j?.name ?? null,
  },
  {
    ats: "lever", byName: true,
    token: (u) => ((u.hostname === "jobs.lever.co" || u.hostname === "jobs.eu.lever.co") ? u.pathname.split("/").filter(Boolean)[0] ?? null : null),
    // EU-hosted accounts answer on api.eu.lever.co (the Mersetti list).
    list: (f) => ({ url: `https://api${f.eu ? ".eu" : ""}.lever.co/v0/postings/${enc(f.token)}?mode=json` }),
    parse: (t) => { const j = json(t); return Array.isArray(j) ? { count: j.length, jobs: rows(j, (x) => ({ title: x.text, location: x.categories?.location ?? null, url: x.hostedUrl, remote: /remote/i.test(String(x.workplaceType ?? "")) })), stated: null } : null; },
  },
  {
    ats: "ashby", byName: true,
    token: (u) => (u.hostname === "jobs.ashbyhq.com" ? decodeURIComponent(u.pathname.split("/").filter(Boolean)[0] ?? "") || null : null),
    list: (f) => ({ url: `https://api.ashbyhq.com/posting-api/job-board/${enc(f.token)}` }),
    parse: (t) => { const j = json(t); if (!Array.isArray(j?.jobs)) return null; const listed = j.jobs.filter((x) => x?.isListed !== false); return { count: listed.length, jobs: rows(listed, (x) => ({ title: x.title, location: x.location ?? null, url: x.jobUrl, remote: x.isRemote === true })), stated: null }; },
  },
  {
    ats: "smartrecruiters", byName: true, states: true,
    token: (u) => (/^(careers|jobs)\.smartrecruiters\.com$/.test(u.hostname) ? u.pathname.split("/").filter(Boolean)[0] ?? null : null),
    list: (f) => ({ url: `https://api.smartrecruiters.com/v1/companies/${enc(f.token)}/postings?limit=100` }),
    parse: (t) => { const j = json(t); if (!Array.isArray(j?.content)) return null; return { count: Number(j.totalFound ?? j.content.length), jobs: rows(j.content, (x) => ({ title: x.name, location: place(x.location?.city, x.location?.region), country: x.location?.country ?? null, remote: x.location?.remote === true })), stated: j.content[0]?.company?.name ?? null }; },
  },
  {
    ats: "workable", byName: true, states: true,
    token: (u) => (u.hostname === "apply.workable.com" ? (u.pathname.split("/").filter(Boolean)[0] ?? "").replace(/^(api|j)$/, "") || null : null),
    list: (f) => ({ url: `https://apply.workable.com/api/v1/widget/accounts/${enc(f.token)}` }),
    parse: (t) => { const j = json(t); return Array.isArray(j?.jobs) ? { count: j.jobs.length, jobs: rows(j.jobs, (x) => ({ title: x.title, location: place(x.city, x.state), country: x.country ?? null, remote: x.telecommuting === true, url: x.url })), stated: j.name ?? null } : null; },
  },
  {
    ats: "recruitee", byName: true, states: true,
    token: subdomain(/^([a-z0-9-]+)\.recruitee\.com$/),
    list: (f) => ({ url: `https://${f.token}.recruitee.com/api/offers/` }),
    parse: async (t) => { const j = json(t); if (!Array.isArray(j?.offers)) return null; const r = (await boards()).readRecruitee(j); return { count: r.length, jobs: r, stated: j.offers.find((o) => o?.company_name)?.company_name ?? null }; },
  },
  {
    ats: "bamboohr", byName: true,
    token: subdomain(/^([a-z0-9-]+)\.bamboohr\.com$/),
    list: (f) => ({ url: `https://${f.token}.bamboohr.com/careers/list` }),
    parse: async (t, f) => { const j = json(t); if (!Array.isArray(j?.result)) return null; const r = (await boards()).readBamboo(j, `${f.token}.bamboohr.com`); return { count: r.length, jobs: r, stated: null }; },
  },
  {
    ats: "jazzhr", byName: true, states: true,
    token: subdomain(/^([a-z0-9-]+)\.applytojob\.com$/),
    list: (f) => ({ url: `https://${f.token}.applytojob.com/apply`, accept: "text/html" }),
    parse: async (t, f, finalUrl) => {
      // A name the board does not hold sends the visitor to the vendor's own site.
      if (finalUrl && !String(finalUrl).includes(`${f.token}.applytojob.com`)) return null;
      if (!/applytojob|resumator|jazz/i.test(t)) return null;
      const r = (await boards()).readJazz(t, `${f.token}.applytojob.com`);
      const title = String(t).match(/<title>([^<]{1,120})<\/title>/i)?.[1]?.replace(/\s*[-|–]\s*(career|jobs?|employment).*$/i, "").trim() ?? null;
      return { count: r.length, jobs: r, stated: title || null };
    },
  },
  {
    ats: "breezy", byName: true, states: true,
    token: subdomain(/^([a-z0-9-]+)\.breezy\.hr$/),
    list: (f) => ({ url: `https://${f.token}.breezy.hr/json` }),
    parse: (t) => { const j = json(t); return Array.isArray(j) ? { count: j.length, jobs: rows(j, (x) => ({ title: x.name, location: x.location?.name ?? place(x.location?.city, x.location?.state?.name), country: x.location?.country?.id ?? null, remote: x.location?.is_remote === true, url: x.url })), stated: j[0]?.company?.name ?? null } : null; },
  },
  {
    ats: "personio", byName: true, states: true,
    token: subdomain(/^([a-z0-9-]+)\.jobs\.personio\.(?:de|com)$/),
    list: (f) => ({ url: `https://${f.token}.jobs.personio.de/xml?language=en`, accept: "application/xml,text/xml" }),
    parse: (t) => readPersonio(t),
  },
  {
    ats: "teamtailor", byName: true,
    token: subdomain(/^([a-z0-9-]+)\.teamtailor\.com$/),
    list: (f) => ({ url: `https://${f.token}.teamtailor.com/jobs.rss`, accept: "application/rss+xml,text/xml" }),
    parse: async (t) => { if (!/<rss\b|<channel\b/i.test(t)) return null; const r = (await boards()).readTeamtailor(t); return { count: r.length, jobs: r, stated: null }; },
  },
  {
    ats: "pinpoint", byName: true,
    token: subdomain(/^([a-z0-9-]+)\.pinpointhq\.com$/),
    list: (f) => ({ url: `https://${f.token}.pinpointhq.com/postings.json` }),
    parse: async (t) => { const j = json(t); if (!Array.isArray(j?.data)) return null; const r = (await boards()).readPinpoint(j); return { count: r.length, jobs: r, stated: null }; },
  },
  {
    ats: "jobvite", byName: false,
    token: (u) => (u.hostname === "jobs.jobvite.com" ? (u.pathname.split("/").filter(Boolean)[0] ?? "").replace(/^(api|careers?|jobs?|search|static|assets?)$/i, "") || null : null),
    list: (f) => ({ url: `https://jobs.jobvite.com/${enc(f.token)}/jobs`, accept: "text/html" }),
    parse: async (t, f) => { const r = (await boards()).readJobvite(t, f.token); return /jobvite/i.test(t) ? { count: r.length, jobs: r, stated: null } : null; },
  },
  {
    ats: "icims", byName: false,
    token: subdomain(/^(?:careers-)?([a-z0-9-]+)\.icims\.com$/),
    list: (f) => ({ url: `https://${f.host ?? `careers-${f.token}.icims.com`}/jobs/search?ss=1&in_iframe=1`, accept: "text/html" }),
    parse: async (t, f, finalUrl) => { if (!/icims/i.test(t)) return null; let host = f.host ?? `careers-${f.token}.icims.com`; try { host = new URL(finalUrl).hostname; } catch { /* as asked */ } const r = (await icims()).rowsIn(t, host); return { count: r.length, jobs: r.map((x) => ({ title: x.title, location: null, url: x.href })), stated: null }; },
  },
  {
    // Rippling's public board (ats.rippling.com/{slug}/jobs), from the Mersetti list; read defensively.
    ats: "rippling", byName: false,
    token: (u) => (u.hostname === "ats.rippling.com" ? (u.pathname.split("/").filter(Boolean)[0] ?? "").replace(/^(api|static|assets?)$/i, "") || null : null),
    list: (f) => ({ url: `https://ats.rippling.com/api/v2/board/${enc(f.token)}/jobs?page=0` }),
    parse: (t) => { const j = json(t); const items = Array.isArray(j?.items) ? j.items : Array.isArray(j?.jobs) ? j.jobs : Array.isArray(j) ? j : null; if (!items) return null; return { count: Number(j?.totalItems ?? j?.total ?? items.length), jobs: rows(items, (x) => ({ title: x.name ?? x.title, location: x.locations?.[0]?.name ?? x.location ?? null })), stated: null }; },
  },
  {
    ats: "workday", byName: false,
    token: () => null,
    list: (f) => ({ url: `https://${f.token}.${f.pod}.myworkdayjobs.com/wday/cxs/${f.token}/${f.site}/jobs`, method: "POST", body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: "" }), headers: { "Content-Type": "application/json" } }),
    parse: (t) => { const j = json(t); return typeof j?.total === "number" ? { count: j.total, jobs: rows(j.jobPostings ?? [], (x) => ({ title: x.title, location: x.locationsText ?? null })), stated: null } : null; },
  },
];

/** Personio's XML feed: <position><name/><office/><createdAt/></position>…; the subcompany is its stated name. */
export function readPersonio(xml) {
  const t = String(xml ?? "");
  if (!/<workzag-jobs\b|<position\b/i.test(t)) return null;
  const tag = (b, n) => (b.match(new RegExp(`<${n}>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${n}>`, "i"))?.[1] ?? "").trim();
  const jobs = [];
  let stated = null;
  for (const m of t.matchAll(/<position>([\s\S]*?)<\/position>/gi)) {
    const title = tag(m[1], "name");
    if (!title) continue;
    stated ??= tag(m[1], "subcompany") || null;
    jobs.push({ title, location: tag(m[1], "office") || null, url: null, posted_at: tag(m[1], "createdAt") || null });
  }
  return { count: jobs.length, jobs, stated };
}

/** A board address of a system read here, as { ats, token } (or null). */
export function apiFor(raw) {
  let u;
  try { u = new URL(String(raw).replace(/&amp;/g, "&")); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  for (const s of API_SYSTEMS) {
    let token = null;
    try { token = s.token(u); } catch { token = null; }
    if (!token || !/^[A-Za-z0-9._-]{2,80}$/.test(token)) continue;
    if (s.ats === "icims") return { ats: s.ats, token: token.toLowerCase(), host: u.hostname.toLowerCase() };
    if (s.ats === "lever" && u.hostname === "jobs.eu.lever.co") return { ats: s.ats, token, eu: true };
    return { ats: s.ats, token };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Whose board is it
// ---------------------------------------------------------------------------
const flat = (v) => String(v ?? "").toLowerCase().replace(/&/g, "and").replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|plc|lp|the)\b\.?/g, " ").replace(/[^a-z0-9]/g, "");
const words = (v) => String(v ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^(inc|llc|corp|company|group|holdings|services|solutions|center|health|care|the|and)$/.test(w));

/** The employer's own web name: "careers.acme.com" is "acme" at "acme.com". */
export function ownLabel(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^(www|careers?|jobs?|work|join|apply|hire|talent)\./, "");
    const labels = host.split(".");
    if (labels.length < 2) return null;
    const two = /^(co|com|org|net|ac)$/.test(labels.at(-2)) && labels.length >= 3;
    return labels.slice(two ? -3 : -2)[0];
  } catch {
    return null;
  }
}

/**
 * The names to ask the systems by: the employer's own web name, and its
 * name run together (the same rule as resolve.mjs's namesFor). `agree`
 * says the name and the address agree on the word, which is what lets a
 * bare token on a system be taken for this employer.
 */
export function tokensFor(name, url) {
  const label = ownLabel(url);
  const run = flat(name);
  const tokens = [];
  for (const n of [label, run]) if (n && n.length >= 4 && !tokens.includes(n)) tokens.push(n);
  const agree = Boolean(label && run && (label === run || (label.length >= 5 && (run.includes(label) || label.includes(run)))));
  return { tokens: tokens.slice(0, 2), agree, label };
}

/**
 * Do two company names agree: one inside the other, or every significant
 * word of the shorter in the longer? One shared word is not enough
 * ("Zebulon Bakery" is not "Zebulon Quartzworks").
 */
export function namesAgree(a, b) {
  const x = flat(a);
  const y = flat(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const [short, long] = words(a).length <= words(b).length ? [words(a), flat(b)] : [words(b), flat(a)];
  return short.length > 0 && short.every((w) => long.includes(w));
}

/**
 * Is this board the employer's? `stated` is the company name the system
 * gives, where it gives one; `how` is how the board was found: "page" (an
 * address on the employer's own site, sitemap, feed or the archive's copy of
 * it), "name-agree" (asked by a name its name and address agree on), or
 * "name". { ok, why, confidence }.
 */
export function ownsBoard(employer, feed, stated, how = "page") {
  const name = employer?.name ?? "";
  if (stated) {
    return namesAgree(name, stated) ? { ok: true, why: "stated name agrees", confidence: "high" } : { ok: false, why: "stated name is another company's", confidence: "high" };
  }
  if (feed.ats === "workday" && how === "page") return { ok: true, why: "a tenant reached from the employer's own site", confidence: "high" };
  const k = flat(feed.token);
  const label = ownLabel(employer?.careers_url ?? "");
  if (how === "page") {
    if (k && (k === label || namesAgree(name, feed.token))) return { ok: true, why: "named on the employer's own site and like its name", confidence: "medium" };
    return { ok: false, why: "named on the site but unlike the employer", confidence: "medium" };
  }
  if (how === "name-agree" && k && label && k === label && k.length >= 5) return { ok: true, why: "the employer's own web name, which its name agrees with", confidence: "medium" };
  return { ok: false, why: "a bare name, not shown to be this employer's", confidence: "low" };
}
