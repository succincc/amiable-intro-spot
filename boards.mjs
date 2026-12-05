#!/usr/bin/env node
// boards.mjs — postings from the smaller hiring systems.
//
// The resolver keeps finding employers on systems nothing read: BambooHR,
// JazzHR, Recruitee, Pinpoint, Teamtailor. Each of these publishes an
// employer's openings at a fixed, public address — the same list the
// employer's own careers page draws — and each ends in a plain application
// form: name, email, phone, resume, a handful of questions. The general
// form-filler already fills forms like that. So all that was missing was
// reading the lists.
//
// Nothing here signs in to anything or opens a browser. One request for an
// employer's list, one per wanted posting for its text, a pause between.
//
//   APPLY=true node boards.mjs
//
// Free: public addresses, and a runner in a public repository.

import { login, signInEmail } from "./enginecreds.mjs";
import { guardLogs, hideNames, shape, STATES } from "./quiet.mjs";
import { FRESH_MS } from "./fresh.mjs";
import { nearPattern, stateName } from "./near.mjs";
// Nothing this prints names an employer, a posting or a place: see quiet.mjs.
guardLogs();

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
// Whose round this is, when the runner is doing somebody else's: see forusers.mjs.
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const AP_EMAIL = signInEmail();
const AP_PASSWORD = login().password;
const APPLY = process.env.APPLY === "true"; // off: look and report, write nothing
const MAX_EMPLOYERS = Number(process.env.MAX_EMPLOYERS || 200);
const BUDGET_MS = Number(process.env.BUDGET_MINUTES || 25) * 60_000;

/** The systems read here, and the host each employer's board lives on. */
export const SYSTEMS = {
  bamboohr: /^([a-z0-9-]+)\.bamboohr\.com$/i,
  jazzhr: /^([a-z0-9-]+)\.applytojob\.com$/i,
  recruitee: /^([a-z0-9-]+)\.recruitee\.com$/i,
  pinpoint: /^([a-z0-9-]+)\.pinpointhq\.com$/i,
  teamtailor: /^([a-z0-9-]+)\.teamtailor\.com$/i,
  eightfold: /^([a-z0-9-]+)\.eightfold\.ai$/i,
  breezy: /^([a-z0-9-]+)\.breezy\.hr$/i,
  personio: /^([a-z0-9-]+)\.jobs\.personio\.(?:de|com)$/i,
  icims: /^(?:careers-|jobs-)?([a-z0-9-]+)\.icims\.com$/i,
  avature: /^([a-z0-9-]+)\.avature\.net$/i,
  cornerstone: /^([a-z0-9-]+)\.csod\.com$/i,
};

/**
 * Boards addressed by path rather than by their own host: Jobvite
 * (jobs.jobvite.com/{employer}) and Paylocity
 * (recruiting.paylocity.com/recruiting/jobs/All/{board id}). Both end in a
 * plain application form with no account, which the general form-filler
 * takes. Ranked first of the systems nothing read on 28 Nov for that reason
 * (review.mjs): Taleo and Dayforce hold more employers, but apply only
 * through an account.
 */
export function pathBoardOf(url) {
  const u = String(url ?? "");
  let m = u.match(/jobs\.jobvite\.com\/([a-z0-9][a-z0-9_-]{1,60})(?=[/?#]|$)/i);
  if (m && !/^(api|careers?|jobs?|search|static|assets?)$/i.test(m[1])) return { ats: "jobvite", sub: m[1].toLowerCase(), host: `jobs.jobvite.com/${m[1].toLowerCase()}` };
  m = u.match(/recruiting\.paylocity\.com\/recruiting\/jobs\/all\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (m) return { ats: "paylocity", sub: m[1].toLowerCase(), host: `recruiting.paylocity.com/${m[1].toLowerCase()}` };
  m = u.match(/ats\.rippling\.com\/([a-z0-9][a-z0-9_-]{1,60})\/jobs(?=[/?#]|$)/i);
  if (m && !/^(api|v1|v2|board|static|assets)$/i.test(m[1])) return { ats: "rippling", sub: m[1].toLowerCase(), host: `ats.rippling.com/${m[1].toLowerCase()}` };
  m = u.match(/workforcenow\.adp\.com\/mascsr\/default\/mdf\/recruitment\/recruitment\.html\?[^#]*cid=([0-9a-f-]{36})/i);
  if (m) {
    const cc = u.match(/ccId=([a-z0-9_-]+)/i)?.[1] ?? null;
    return { ats: "adp", sub: m[1].toLowerCase(), site: cc, host: `workforcenow.adp.com/${m[1].toLowerCase()}` };
  }
  m = u.match(/recruiting\d*\.ultipro\.com\/([a-z0-9]+)\/JobBoard\/([0-9a-f-]{36})/i);
  if (m) return { ats: "ukg", sub: m[1], site: m[2].toLowerCase(), host: `recruiting.ultipro.com/${m[1]}` };
  m = u.match(/jobs\.dayforcehcm\.com\/(?:en-[a-z]{2}\/)?([a-z0-9_-]+)\/([a-z0-9_-]+)/i);
  if (m) return { ats: "dayforce", sub: m[1].toLowerCase(), site: m[2], host: `jobs.dayforcehcm.com/${m[1].toLowerCase()}/${m[2]}` };
  m = u.match(/([a-z0-9-]+\.taleo\.net)\/([^?#\s]+)/i);
  if (m) return { ats: "taleo", sub: m[1].toLowerCase(), site: m[2], host: m[1].toLowerCase() };
  m = u.match(/sjobs\.brassring\.com\/TGnewUI\/Search\/[^#]*partnerid=(\d+)[^#]*siteid=(\d+)/i);
  if (m) return { ats: "brassring", sub: m[1], site: m[2], host: `sjobs.brassring.com/${m[1]}/${m[2]}` };
  return null;
}

/** Breezy HR: GET https://{slug}.breezy.hr/json — public JSON array of open positions. */
export function readBreezy(json, host) {
  const rows = Array.isArray(json) ? json : [];
  const out = [];
  for (const r of rows) {
    if (!r || !r.name) continue;
    const id = String(r.id ?? r.friendly_id ?? "").trim();
    const loc = r.location?.name ?? [r.location?.city, r.location?.state?.name ?? r.location?.state, r.location?.country?.name].filter(Boolean).join(", ") ?? null;
    const remote = Boolean(r.location?.is_remote || /\bremote\b/i.test(`${r.name} ${loc ?? ""}`));
    const url = r.url && /^https?:\/\//i.test(r.url) ? r.url : id ? `https://${host}/p/${id}` : null;
    if (!url) continue;
    out.push({ id: id || url, url, title: String(r.name).trim(), location: loc || null, remote, posted_at: r.published_date ?? r.creation_date ?? null });
  }
  return out;
}

/** Personio: GET https://{slug}.jobs.personio.{de|com}/xml?language=en — public XML feed. */
export function readPersonio(xml, host) {
  const out = [];
  const str = String(xml ?? "");
  const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
    if (!m) return "";
    return m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  };
  for (const m of str.matchAll(/<position>([\s\S]*?)<\/position>/gi)) {
    const block = m[1];
    const id = tag(block, "id");
    const title = tag(block, "name");
    if (!id || !title) continue;
    const office = tag(block, "office");
    const posted_at = tag(block, "createdAt") || null;
    const desc = tag(block, "jobDescriptions");
    out.push({
      id,
      url: `https://${host}/job/${encodeURIComponent(id)}`,
      title,
      location: office || null,
      remote: /\bremote\b/i.test(`${title} ${office}`),
      posted_at,
      description: desc || undefined,
    });
  }
  return out;
}

/** Rippling ATS: GET https://ats.rippling.com/api/v2/board/{slug}/jobs?page=N — public JSON list. */
export function readRippling(json, sub) {
  const rows = Array.isArray(json?.items) ? json.items : Array.isArray(json?.jobs) ? json.jobs : Array.isArray(json) ? json : [];
  const out = [];
  for (const r of rows) {
    if (!r || !r.name && !r.title) continue;
    const id = String(r.id ?? r.uuid ?? "").trim();
    const title = String(r.name ?? r.title).trim();
    const loc = typeof r.workLocation?.label === "string"
      ? r.workLocation.label
      : Array.isArray(r.locations)
        ? r.locations.map((l) => l?.name ?? l?.label ?? l).filter(Boolean).join("; ")
        : typeof r.location === "string"
          ? r.location
          : null;
    const url = r.url && /^https?:\/\//i.test(r.url) ? r.url : id ? `https://ats.rippling.com/${sub}/jobs/${id}` : null;
    if (!url) continue;
    out.push({
      id: id || url,
      url,
      title,
      location: loc || null,
      remote: Boolean(r.workLocation?.type === "REMOTE" || /\bremote\b/i.test(`${title} ${loc ?? ""}`)),
      posted_at: r.createdAt ?? r.publishedAt ?? null,
    });
  }
  return out;
}

/** Jobvite: the list is a page of rows, a link to /{employer}/job/{id} and the place beside it. */
export function readJobvite(html, sub) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href="((?:https?:\/\/jobs\.jobvite\.com)?\/[^"/]+\/job\/([A-Za-z0-9]+))[^"]*"[^>]*>([\s\S]*?)<\/a>(?=([\s\S]{0,700}))/gi;
  for (const m of String(html ?? "").matchAll(re)) {
    const id = m[2];
    if (seen.has(id)) continue;
    const title = plain(m[3]);
    if (!title || title.length > 160 || /^(apply|view|details|learn more|read more)$/i.test(title)) continue;
    seen.add(id);
    const after = plain(m[4].split(/<a\b/i)[0]);
    // The place is the row's next cell, as the board writes it ("Town, ST"
    // or "Town, State"); failing that, the first "Town, ST" in what follows.
    const cell = plain((m[4].match(/<td[^>]*>([\s\S]*?)<\/td>/i) ?? [])[1] ?? "").slice(0, 80);
    const where = (cell && /,|remote/i.test(cell) ? cell : null) ?? (after.match(/([A-Z][A-Za-z .'-]{1,40},\s*[A-Z]{2})\b/) ?? [])[1] ?? null;
    out.push({ id, url: `https://jobs.jobvite.com/${sub}/job/${id}`, title, location: where, remote: /\bremote\b/i.test(`${title} ${where ?? after}`), posted_at: null });
  }
  return out;
}

/** Paylocity: the board page carries its postings as data, window.pageData = { Jobs: [...] }. */
export function readPaylocity(html) {
  const raw = String(html ?? "").match(/window\.pageData\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:<\/script>|window\.)/i)?.[1];
  if (!raw) return [];
  let data;
  try { data = JSON.parse(raw); } catch { return []; }
  const jobs = Array.isArray(data?.Jobs) ? data.Jobs : [];
  return jobs.filter((j) => j && j.JobId != null && j.JobTitle).map((j) => {
    const loc = j.JobLocation ?? {};
    const where = [loc.City, loc.State].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ") || String(j.LocationName ?? "").trim() || null;
    return {
      id: String(j.JobId),
      url: `https://recruiting.paylocity.com/Recruiting/Jobs/Details/${encodeURIComponent(String(j.JobId))}`,
      title: String(j.JobTitle).trim(),
      location: where,
      remote: j.IsRemote === true || /\bremote\b/i.test(`${j.JobTitle} ${j.LocationName ?? ""}`),
      country: loc.Country ?? loc.CountryCode ?? null,
      posted_at: isoOr(j.PublishedDate),
    };
  });
}

/** iCIMS: public careers search HTML / JSON-LD (`https://{host}/jobs/search?in_iframe=1`). */
export function readIcims(htmlOrJson, host) {
  const out = [];
  if (htmlOrJson && typeof htmlOrJson === "object") {
    const list = Array.isArray(htmlOrJson.jobs) ? htmlOrJson.jobs : Array.isArray(htmlOrJson) ? htmlOrJson : [];
    for (const j of list) {
      const title = String(j?.title ?? j?.Title ?? "").trim();
      const id = String(j?.id ?? j?.jobId ?? "").trim();
      const url = j?.url ?? (id ? `https://${host}/jobs/${encodeURIComponent(id)}/job` : null);
      if (!title || !url) continue;
      const loc = String(j?.location ?? j?.Location ?? "").trim() || null;
      out.push({ id: id || url, url, title, location: loc, remote: /\bremote\b/i.test(`${title} ${loc ?? ""}`), country: null, posted_at: isoOr(j?.postedDate ?? j?.posted_at) });
    }
    return out;
  }
  const text = String(htmlOrJson ?? "");
  const seen = new Set();
  const re = /href="([^"]*\/jobs\/(\d+)\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of text.matchAll(re)) {
    const id = m[2];
    const title = plain(m[3]).replace(/^Job Title\s*/i, "").trim();
    if (!title || title.length < 3 || seen.has(id)) continue;
    seen.add(id);
    const rawHref = m[1].replace(/&amp;/g, "&");
    const url = /^https?:\/\//i.test(rawHref) ? rawHref : `https://${host}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
    out.push({ id, url, title, location: null, remote: /\bremote\b/i.test(title), country: null, posted_at: null });
  }
  return out;
}

/** ADP WorkforceNow: public career center requisitions JSON (`jobRequisitions`). */
export function readAdp(json, cid, ccId = "19000101_000001") {
  const rows = Array.isArray(json?.jobRequisitions) ? json.jobRequisitions : [];
  return rows.filter((r) => r && r.requisitionTitle).map((r) => {
    const id = String(r.clientRequisitionID ?? r.itemID ?? "").trim();
    const locObj = Array.isArray(r.requisitionLocations) ? r.requisitionLocations[0] : null;
    const addr = locObj?.address ?? {};
    const location = place(addr.cityName, addr.countrySubdivisionLevel1?.codeValue) || String(locObj?.nameCode?.shortName ?? "").trim() || null;
    const url = `https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=${encodeURIComponent(String(cid))}&ccId=${encodeURIComponent(String(ccId))}&jobId=${encodeURIComponent(id)}&lang=en_US`;
    const title = String(r.requisitionTitle).trim();
    return {
      id: id || title,
      url,
      title,
      location,
      remote: /\bremote\b/i.test(`${title} ${location ?? ""}`),
      country: addr.countryCode ?? null,
      posted_at: isoOr(r.postDate),
    };
  });
}

/** UKG / UltiPro: public OpportunitySearch JSON (`opportunities`). */
export function readUkg(json, host, boardId) {
  const rows = Array.isArray(json?.opportunities) ? json.opportunities : [];
  return rows.filter((r) => r && r.Id && r.Title).map((r) => {
    const locObj = Array.isArray(r.Locations) ? r.Locations[0] : null;
    const addr = locObj?.Address ?? {};
    const location = place(addr.City, addr.State?.Code) || String(locObj?.LocalizedDescription ?? "").trim() || null;
    const title = String(r.Title).trim();
    return {
      id: String(r.Id),
      url: `https://${host}/JobBoard/${encodeURIComponent(String(boardId))}/OpportunityDetail?opportunityId=${encodeURIComponent(String(r.Id))}`,
      title,
      location,
      remote: /\bremote\b/i.test(`${title} ${location ?? ""}`),
      country: addr.Country?.Code ?? null,
      posted_at: isoOr(r.PostedDate),
    };
  });
}

/** Dayforce HCM: public CandidatePortal JSON (`Data` / `Postings`) or HTML links. */
export function readDayforce(input, host) {
  if (input && typeof input === "object") {
    const rows = Array.isArray(input.Data) ? input.Data : Array.isArray(input.Postings) ? input.Postings : Array.isArray(input) ? input : [];
    return rows.filter((r) => r && (r.JobTitle || r.Title)).map((r) => {
      const id = String(r.JobPostingId ?? r.Id ?? r.RequisitionId ?? "").trim();
      const title = String(r.JobTitle ?? r.Title).trim();
      const location = String(r.Location ?? r.PrimaryLocation ?? "").trim() || null;
      const url = r.ApplyUrl ?? r.Url ?? `https://jobs.dayforcehcm.com/${host}/Posting/View/${encodeURIComponent(id)}`;
      return {
        id: id || url,
        url,
        title,
        location,
        remote: r.IsRemote === true || /\bremote\b/i.test(`${title} ${location ?? ""}`),
        country: r.Country ?? null,
        posted_at: isoOr(r.DatePosted ?? r.PostedDate),
      };
    });
  }
  const out = [];
  const seen = new Set();
  for (const m of String(input ?? "").matchAll(/href="([^"]*\/Posting\/View\/(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const id = m[2];
    const title = plain(m[3]);
    if (!title || seen.has(id)) continue;
    seen.add(id);
    const url = /^https?:\/\//i.test(m[1]) ? m[1] : `https://jobs.dayforcehcm.com${m[1].startsWith("/") ? "" : "/"}${m[1]}`;
    out.push({ id, url, title, location: null, remote: /\bremote\b/i.test(title), country: null, posted_at: null });
  }
  return out;
}

/** Taleo (Business Edition & Enterprise): public requisition list JSON or HTML. */
export function readTaleo(input, host) {
  if (input && typeof input === "object") {
    const rows = Array.isArray(input.requisitionList) ? input.requisitionList : Array.isArray(input.jobs) ? input.jobs : [];
    return rows.filter((r) => r && (r.column?.[0] || r.title)).map((r) => {
      const id = String(r.contestNo ?? r.jobId ?? r.id ?? "").trim();
      const title = String(r.title ?? r.column?.[0] ?? "").trim();
      const location = String(r.location ?? r.column?.[1] ?? "").trim() || null;
      const url = r.url ?? `https://${host}/careersection/jobdetail.ftl?job=${encodeURIComponent(id)}`;
      return { id: id || url, url, title, location, remote: /\bremote\b/i.test(`${title} ${location ?? ""}`), country: null, posted_at: isoOr(r.postedDate) };
    });
  }
  const out = [];
  const seen = new Set();
  for (const m of String(input ?? "").matchAll(/href="([^"]*(?:jobdetail\.ftl|viewRequisition)[^"]*rid=(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const id = m[2];
    const title = plain(m[3]);
    if (!title || seen.has(id)) continue;
    seen.add(id);
    const rawHref = m[1].replace(/&amp;/g, "&");
    const url = /^https?:\/\//i.test(rawHref) ? rawHref : `https://${host}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
    out.push({ id, url, title, location: null, remote: /\bremote\b/i.test(title), country: null, posted_at: null });
  }
  return out;
}

/** Avature: public `/careers/SearchJobs` HTML postings. */
export function readAvature(html, host) {
  const out = [];
  const seen = new Set();
  for (const m of String(html ?? "").matchAll(/href="([^"]*\/careers\/JobDetail\/[^"]*\/(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const id = m[2];
    const title = plain(m[3]);
    if (!title || title.length < 3 || seen.has(id)) continue;
    seen.add(id);
    const rawHref = m[1].replace(/&amp;/g, "&");
    const url = /^https?:\/\//i.test(rawHref) ? rawHref : `https://${host}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
    out.push({ id, url, title, location: null, remote: /\bremote\b/i.test(title), country: null, posted_at: null });
  }
  return out;
}

/** BrassRing / Kenexa: public `ProcessSortAndShowMoreJobs` JSON (`Jobs.Job`). */
export function readBrassRing(json) {
  const rows = Array.isArray(json?.Jobs?.Job) ? json.Jobs.Job : Array.isArray(json?.jobs) ? json.jobs : [];
  return rows.map((r) => {
    const qMap = new Map((r.Questions ?? []).map((q) => [String(q.QuestionName ?? "").toLowerCase(), String(q.Value ?? "").trim()]));
    const title = qMap.get("jobtitle") ?? r.Title ?? "";
    const url = String(r.Link ?? r.url ?? "").trim();
    if (!title || !url) return null;
    const location = qMap.get("location") ?? qMap.get("city") ?? null;
    return {
      id: String(qMap.get("reqid") ?? r.Id ?? url),
      url,
      title,
      location,
      remote: /\bremote\b/i.test(`${title} ${location ?? ""}`),
      country: qMap.get("country") ?? null,
      posted_at: isoOr(qMap.get("lastupdated") ?? r.PostedDate),
    };
  }).filter(Boolean);
}

/** Cornerstone OnDemand (CSOD): public career site JSON (`Data.Requisitions`). */
export function readCornerstone(json, host) {
  const rows = Array.isArray(json?.Data?.Requisitions) ? json.Data.Requisitions : Array.isArray(json?.requisitions) ? json.requisitions : [];
  return rows.filter((r) => r && (r.Title || r.displayJobTitle)).map((r) => {
    const id = String(r.RequisitionId ?? r.id ?? "").trim();
    const title = String(r.Title ?? r.displayJobTitle).trim();
    const locObj = Array.isArray(r.Locations) ? r.Locations[0] : null;
    const location = place(locObj?.City, locObj?.State) || String(r.Location ?? "").trim() || null;
    const url = r.ApplyUrl ?? `https://${host}/ux/ats/careersite/1/home/requisition/${encodeURIComponent(id)}`;
    return {
      id: id || url,
      url,
      title,
      location,
      remote: r.IsRemote === true || /\bremote\b/i.test(`${title} ${location ?? ""}`),
      country: locObj?.Country ?? null,
      posted_at: isoOr(r.PostingDate ?? r.PostedDate),
    };
  });
}

/** A board's host, as the system it is and the employer's name on it; null for anything else. */
export function boardOf(host) {
  const h = String(host ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "");
  for (const [ats, re] of Object.entries(SYSTEMS)) {
    const m = h.match(re);
    if (m && !/^(www|app|api|careers?|jobs?|cdn|static|assets?|support|help|go|info|marketing)$/.test(m[1])) return { ats, sub: m[1], host: h };
  }
  return null;
}

const plain = (html) =>
  String(html ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h\d|tr|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;|&apos;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*/g, "\n")
    .trim();

const place = (...parts) => parts.map((p) => String(p ?? "").trim()).filter(Boolean).join(", ") || null;
const isoOr = (v) => {
  const d = v ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d.toISOString() : null;
};

/** Does this title look like one the owner searches for? */
export function wanted(title, titles, excludes) {
  const t = String(title ?? "").toLowerCase();
  if (!t) return false;
  if (excludes.some((x) => x && t.includes(String(x).toLowerCase()))) return false;
  if (!titles.length) return true;
  return titles.some((want) => {
    const words = String(want).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    return words.length > 0 && words.filter((w) => t.includes(w)).length / words.length >= 0.5;
  });
}

// ---------------------------------------------------------------------------
// One reader per system. Each takes what its public address returned and
// gives back rows of one shape. Kept apart from the fetching so that each
// can be tested against a sample of the real thing.
// ---------------------------------------------------------------------------

/** BambooHR: /careers/list → { result: [{ id, jobOpeningName, location: { city, state }, isRemote }] } */
export function readBamboo(json, host) {
  return (json?.result ?? [])
    .filter((r) => r && r.id && r.jobOpeningName)
    .map((r) => ({
      id: String(r.id),
      url: `https://${host}/careers/${r.id}`,
      title: String(r.jobOpeningName).trim(),
      location: place(r.location?.city, r.location?.state) ?? place(r.atsLocation?.city, r.atsLocation?.state ?? r.atsLocation?.province),
      remote: r.isRemote === true || /remote/i.test(String(r.locationType ?? "")) || String(r.locationType) === "1",
      posted_at: isoOr(r.datePosted),
    }));
}

/** Recruitee: /api/offers/ → { offers: [{ title, careers_url, city, state_code, remote, published_at, description, requirements }] } */
export function readRecruitee(json) {
  return (json?.offers ?? [])
    .filter((r) => r && r.title && (r.careers_url || r.careers_apply_url))
    .filter((r) => !r.status || r.status === "published")
    .map((r) => ({
      id: String(r.id ?? r.slug ?? r.careers_url),
      url: String(r.careers_url || r.careers_apply_url),
      title: String(r.title).trim(),
      location: place(r.city, r.state_code || r.state_name) ?? (r.location ? String(r.location) : null),
      country: String(r.country_code ?? "").toUpperCase() || null,
      remote: r.remote === true,
      posted_at: isoOr(r.published_at ?? r.created_at),
      description: plain(`${r.description ?? ""}\n${r.requirements ?? ""}`).slice(0, 12000),
    }));
}

/** Pinpoint: /postings.json → { data: [{ id, title, url, location: { city, province }, workplace_type, description… }] } */
export function readPinpoint(json) {
  return (json?.data ?? [])
    .filter((r) => r && r.title && r.url)
    .map((r) => ({
      id: String(r.id ?? r.url),
      url: String(r.url),
      title: String(r.title).trim(),
      location: place(r.location?.city, r.location?.province) ?? (r.location?.name ? String(r.location.name) : null),
      remote: /remote/i.test(String(r.workplace_type ?? "")),
      posted_at: isoOr(r.published_at ?? r.created_at),
      description: plain(`${r.description ?? ""}\n${r.key_responsibilities ?? ""}\n${r.skills_knowledge_expertise ?? ""}`).slice(0, 12000),
    }));
}

/** JazzHR: the board is a page of links, /apply/{id}/{slug}, each in a row with its place. */
export function readJazz(html, host) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href="((?:https?:\/\/[^"]*)?\/apply\/([A-Za-z0-9]+)\/[^"#?]*)[^"]*"[^>]*>([\s\S]*?)<\/a>(?=([\s\S]{0,600}))/gi;
  for (const m of String(html ?? "").matchAll(re)) {
    const id = m[2];
    if (seen.has(id)) continue;
    const title = plain(m[3]);
    if (!title || title.length > 160 || /^(apply|view|details|learn more|read more)$/i.test(title)) continue;
    seen.add(id);
    // The place is the first short "Town, ST" in what follows the link.
    const after = plain(m[4].split(/<a\b/i)[0]);
    const where = (after.match(/([A-Z][A-Za-z .'-]{1,40},\s*[A-Z]{2})\b/) ?? [])[1] ?? null;
    out.push({
      id,
      url: m[1].startsWith("http") ? m[1] : `https://${host}${m[1]}`,
      title,
      location: where,
      remote: /\bremote\b/i.test(`${title} ${after}`),
      posted_at: null,
    });
  }
  return out;
}

const US_STATE_NAMES = new Set(Object.values(STATES).map((n) => n.toLowerCase()));

/**
 * Eightfold: /api/apply/v2/jobs?domain=… → { positions: [{ id, name, location,
 * locations, t_create, canonicalPositionUrl, work_location_option }], count }.
 * The place is written "Town, ST, US" or "Town, Country"; the country is
 * taken off the end so that only postings in this one are kept.
 */
export function readEightfold(json, host) {
  const out = [];
  for (const r of json?.positions ?? []) {
    const id = r?.id ?? r?.ats_job_id;
    const title = String(r?.name ?? r?.posting_name ?? "").trim();
    if (!id || !title) continue;
    const raw = String(r.location ?? (Array.isArray(r.locations) ? r.locations[0] : "") ?? "").trim();
    const parts = raw.split(",").map((x) => x.trim()).filter(Boolean);
    const last = parts.at(-1) ?? "";
    let country = null;
    if (/^(US|USA|United States( of America)?)$/i.test(last)) {
      country = "US";
      parts.pop();
    } else if (parts.length >= 2 && !/^[A-Z]{2}$/.test(last) && !US_STATE_NAMES.has(last.toLowerCase()) && !/remote|hybrid|multiple|virtual/i.test(last)) {
      country = last;
    }
    const made = Number(r.t_create ?? r.t_update ?? 0);
    out.push({
      id: String(id),
      url: typeof r.canonicalPositionUrl === "string" && r.canonicalPositionUrl.startsWith("http") ? r.canonicalPositionUrl : `https://${host}/careers/job/${id}`,
      title,
      location: parts.join(", ") || null,
      country,
      remote: /remote/i.test(`${r.work_location_option ?? ""} ${raw}`),
      description: r.job_description ? plain(r.job_description).slice(0, 12000) : "",
      posted_at: made > 0 ? new Date(made < 1e11 ? made * 1000 : made).toISOString() : null,
    });
  }
  return out;
}

/** The employer's own domain as an Eightfold careers page states it: the key its list is asked for by. */
export function eightfoldDomain(html) {
  const t = String(html ?? "");
  return (
    (t.match(/["']domain["']\s*:\s*["']([a-z0-9-]+(?:\.[a-z0-9-]+)+)["']/i) ?? [])[1] ??
    (t.match(/[?&]domain=([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i) ?? [])[1] ??
    null
  );
}

/** Teamtailor: /jobs.rss → <item><title/><link/><pubDate/><description/> and its own location tags. */
export function readTeamtailor(xml) {
  const out = [];
  for (const m of String(xml ?? "").matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const item = m[1];
    const tag = (name) => {
      const t = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
      return t ? t[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() : "";
    };
    const title = plain(tag("title"));
    const url = plain(tag("link"));
    if (!title || !/^https?:\/\//.test(url)) continue;
    out.push({
      id: url,
      url,
      title,
      location: place(plain(tag("tt:city")) || plain(tag("city")), plain(tag("tt:state")) || plain(tag("region"))) ,
      country: plain(tag("tt:country") || tag("country")) || null,
      remote: /fully|remote/i.test(tag("remoteStatus") || tag("tt:remoteStatus")),
      posted_at: isoOr(tag("pubDate")),
      description: plain(tag("description")).slice(0, 12000),
    });
  }
  return out;
}

/** A posting's own words out of its page: the JobPosting data where there is any, else the page's main text. */
export function describeFrom(html) {
  for (const m of String(html ?? "").matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      for (const node of Array.isArray(j) ? j : [j, ...(Array.isArray(j?.["@graph"]) ? j["@graph"] : [])]) {
        if (node?.["@type"] === "JobPosting" && node.description) {
          // The place too, where the posting states it: a list that names no
          // town leaves a posting that cannot be measured.
          const at = [node.jobLocation].flat().filter(Boolean)[0]?.address ?? null;
          const where = at && typeof at === "object" ? [at.addressLocality, at.addressRegion].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ") : "";
          return { description: plain(node.description).slice(0, 12000), posted_at: isoOr(node.datePosted), ...(where ? { location: where.slice(0, 80) } : {}) };
        }
      }
    } catch {
      /* not this block */
    }
  }
  const main = String(html ?? "").match(/<(main|article)[\s\S]*?<\/\1>/i)?.[0] ?? String(html ?? "").match(/<body[\s\S]*<\/body>/i)?.[0] ?? "";
  return { description: plain(main).slice(0, 12000), posted_at: null };
}

// ---------------------------------------------------------------------------
if (process.env.BOARDS_IMPORT_ONLY !== "1") {
  if (!SUPABASE_URL || !ANON_KEY || !AP_EMAIL || !AP_PASSWORD) {
    console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD.");
    process.exit(1);
  }

  let ACCESS = "";
  let REFRESH = "";
  let EXPIRES = 0;
  const auth = async (body, grant) => {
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
  };
  const db = async (path, init = {}) => {
    if (Date.now() > EXPIRES) await auth({ refresh_token: REFRESH }, "refresh_token");
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) },
    });
    if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const get = async (url, accept) => {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(20_000), redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  await auth({ email: AP_EMAIL, password: AP_PASSWORD }, "password");
  const [cfg] = (await db("search_config?id=eq.1&select=titles,exclude_titles")) ?? [{}];
  const titles = (cfg?.titles ?? []).filter(Boolean);
  const excludes = (cfg?.exclude_titles ?? []).filter(Boolean);
  // The owner's state: large boards are asked for postings there, and what
  // is plainly somewhere else is not saved. Never printed.
  const [prof] = (await db("profile?id=eq.1&select=state,home_state").catch(() => [])) ?? [];
  const HOME = prof?.home_state || prof?.state || process.env.HOME_STATE || "";
  const NEAR = nearPattern(HOME);

  // Every employer the resolver has placed on one of these systems. Its note
  // carries the board's host.
  const names = [...Object.keys(SYSTEMS), "jobvite", "paylocity", "rippling"];
  const found =
    (await db(
      `company_candidates?or=(${names.map((n) => `note.ilike.*runs%20on%20${n}%20at*`).join(",")})&select=id,name,note,careers_url,resolved_url&limit=1000`,
    )) ?? [];
  const boards = new Map();
  for (const r of found) {
    const hosts = [
      (String(r.note).match(/ at ([a-z0-9.-]+\.[a-z]{2,})/i) ?? [])[1],
      (() => { try { return new URL(r.resolved_url).hostname; } catch { return null; } })(),
      (() => { try { return new URL(r.careers_url).hostname; } catch { return null; } })(),
    ];
    let placed = false;
    for (const h of hosts) {
      const b = boardOf(h);
      if (b) placed = true;
      if (b && !boards.has(b.host)) { boards.set(b.host, { ...b, name: r.name, id: r.id, note: String(r.note ?? "") }); break; }
    }
    if (!placed) {
      const addrs = [(String(r.note).match(/way in (\S+)/i) ?? [])[1], r.resolved_url, r.careers_url];
      for (const u of addrs) {
        const b = pathBoardOf(u);
        if (b && !boards.has(b.host)) { boards.set(b.host, { ...b, name: r.name, id: r.id, note: String(r.note ?? "") }); placed = true; break; }
      }
    }
    // Eightfold is often served from the employer's own careers address,
    // and answers there the same way.
    const own = (String(r.note).match(/runs on eightfold at ([a-z0-9.-]+\.[a-z]{2,})/i) ?? [])[1]?.toLowerCase();
    if (!placed && own && !boards.has(own)) boards.set(own, { ats: "eightfold", sub: own.split(".").slice(-2, -1)[0] ?? "", host: own, name: r.name, id: r.id, note: String(r.note ?? "") });
  }
  const list = [...boards.values()].slice(0, MAX_EMPLOYERS);
  hideNames(list.map((e) => e.name));
  const by = {};
  for (const e of list) by[e.ats] = (by[e.ats] ?? 0) + 1;
  console.log(`${found.length} employer(s) placed on these systems; ${list.length} board(s) to read ${JSON.stringify(by)}; ${titles.length} title(s) wanted; ${APPLY ? "saving postings" : "report only"}.`);

  // An employer whose list cannot be read here is said so on its record,
  // so that the reader of employers' own pages takes it up instead.
  const UNREAD = "; list not read";
  const mark = async (e, read) => {
    if (!APPLY || !e.id || read === !e.note.includes(UNREAD)) return;
    const note = read ? e.note.replace(UNREAD, "") : `${e.note}${UNREAD}`.slice(0, 380);
    await db(`company_candidates?id=eq.${e.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ note }) }).catch(() => {});
  };

  const started = Date.now();
  const tally = { boards: 0, unreadable: 0, read: 0, wanted: 0, near: 0, fresh: 0, saved: 0 };
  const perSystem = {};
  const sampled = new Set();
  for (const e of list) {
    if (Date.now() - started > BUDGET_MS) break;
    tally.boards++;
    const sys = (perSystem[e.ats] ??= { boards: 0, read: 0, kept: 0, failed: 0 });
    sys.boards++;
    let rows = [];
    try {
      if (e.ats === "bamboohr") rows = readBamboo(await (await get(`https://${e.host}/careers/list`, "application/json")).json(), e.host);
      else if (e.ats === "recruitee") rows = readRecruitee(await (await get(`https://${e.host}/api/offers/`, "application/json")).json());
      else if (e.ats === "pinpoint") rows = readPinpoint(await (await get(`https://${e.host}/postings.json`, "application/json")).json());
      else if (e.ats === "jazzhr") rows = readJazz(await (await get(`https://${e.host}/apply`, "text/html")).text(), e.host);
      else if (e.ats === "teamtailor") rows = readTeamtailor(await (await get(`https://${e.host}/jobs.rss`, "application/rss+xml, text/xml")).text());
      else if (e.ats === "jobvite") rows = readJobvite(await (await get(`https://jobs.jobvite.com/${e.sub}/jobs`, "text/html")).text(), e.sub);
      else if (e.ats === "paylocity") rows = readPaylocity(await (await get(`https://recruiting.paylocity.com/recruiting/jobs/All/${e.sub}`, "text/html")).text());
      else if (e.ats === "breezy") rows = readBreezy(await (await get(`https://${e.host}/json`, "application/json")).json(), e.host);
      else if (e.ats === "personio") rows = readPersonio(await (await get(`https://${e.host}/xml?language=en`, "application/xml, text/xml")).text(), e.host);
      else if (e.ats === "rippling") rows = readRippling(await (await get(`https://ats.rippling.com/api/v2/board/${e.sub}/jobs?page=0`, "application/json")).json(), e.sub);
      else if (e.ats === "eightfold") {
        // Its list is asked for by the employer's own domain, which the
        // careers page states. Newest first, a few pages: fresh is all that
        // is wanted.
        const page = await (await get(`https://${e.host}/careers`, "text/html")).text();
        const domain = eightfoldDomain(page) ?? `${e.sub}.com`;
        e.domain = domain;
        // Asked for the owner's state where one is known: a large employer's
        // newest three hundred, taken from everywhere, may hold none nearby.
        const there = stateName(HOME) ? `&location=${encodeURIComponent(stateName(HOME))}` : "";
        let total = Infinity;
        for (let start = 0; start < Math.min(total, 300); ) {
          const j = await (await get(`https://${e.host}/api/apply/v2/jobs?domain=${encodeURIComponent(domain)}${there}&start=${start}&num=50&sort_by=timestamp`, "application/json")).json();
          const got = readEightfold(j, e.host);
          if (start === 0 && !got.length) console.log(`     eightfold answered ${JSON.stringify(shape(j)).slice(0, 300)}; domain ${eightfoldDomain(page) ? "stated on the page" : "guessed"}`);
          if (!got.length) break;
          rows.push(...got);
          total = Number(j?.count ?? rows.length);
          start += (j?.positions ?? []).length;
          await pause(400);
        }
      }
    } catch (err) {
      tally.unreadable++;
      sys.failed++;
      console.log(`  ?  ${e.name} (${e.ats}) — list not read: ${String(err?.message ?? err).slice(0, 60)}`);
      await mark(e, false);
      await pause(600);
      continue;
    }
    await mark(e, true);
    tally.read += rows.length;
    sys.read += rows.length;
    if (rows.length && !sampled.has(e.ats)) {
      sampled.add(e.ats);
      console.log(`  sample ${e.ats} row: ${JSON.stringify(shape(rows[0])).slice(0, 400)}`);
    }

    const keep = [];
    for (const r of rows) {
      if (r.country && !/^(US|USA|UNITED STATES)$/i.test(r.country)) continue;
      if (!wanted(r.title, titles, excludes)) continue;
      tally.wanted++;
      // A place that is stated and plainly elsewhere; one with no place is
      // kept and read from its own page.
      if (r.location && !r.remote && !NEAR.test(r.location)) continue;
      tally.near++;
      if (r.posted_at && new Date(r.posted_at).getTime() < Date.now() - FRESH_MS) continue;
      keep.push(r);
    }
    console.log(`  ok ${e.name} (${e.ats}) — ${rows.length} read, ${keep.length} wanted`);
    if (!keep.length) { await pause(500); continue; }

    const body = [];
    for (const r of keep.slice(0, 25)) {
      let description = r.description ?? "";
      let posted_at = r.posted_at ?? null;
      if (description.length < 200) {
        try {
          if (e.ats === "bamboohr") {
            const d = await (await get(`https://${e.host}/careers/${r.id}/detail`, "application/json")).json();
            const o = d?.result?.jobOpening ?? d?.result ?? {};
            description = plain(o.description ?? "").slice(0, 12000);
            posted_at ??= isoOr(o.datePosted);
          } else if (e.ats === "eightfold") {
            const d = await (await get(`https://${e.host}/api/apply/v2/jobs/${r.id}?domain=${encodeURIComponent(e.domain ?? "")}`, "application/json")).json();
            description = plain(d?.job_description ?? "").slice(0, 12000);
          } else {
            const got = describeFrom(await (await get(r.url, "text/html")).text());
            description = got.description;
            posted_at ??= got.posted_at;
            r.location ??= got.location ?? null;
          }
        } catch {
          /* a posting without its text is still a posting */
        }
        await pause(700);
      }
      // Fresh postings only, as everywhere else; one with no date is kept
      // undated and left for the applier to judge.
      if (posted_at && new Date(posted_at).getTime() < Date.now() - FRESH_MS) continue;
      tally.fresh++;
      sys.kept++;
      body.push({
        url: r.url,
        apply_url: r.url,
        title: r.title,
        company: e.name,
        location: r.location,
        remote: r.remote === true,
        description,
        source: e.ats,
        ats: e.ats,
        posted_at,
        status: "new",
      });
    }
    if (APPLY && body.length) {
      try {
        const saved = await db("jobs?on_conflict=user_id,url&select=id", {
          method: "POST",
          headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify(body),
        });
        tally.saved += saved?.length ?? 0;
      } catch (err) {
        console.log(`     could not save ${e.name}: ${String(err.message).slice(0, 120)}`);
      }
    }
    await pause(800);
  }

  console.log(`by system: ${JSON.stringify(perSystem)}`);
  console.log(`result: ${JSON.stringify(tally)} in ${Math.round((Date.now() - started) / 60000)} min`);
  process.exit(0);
}
