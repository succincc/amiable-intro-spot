// The same role on the employer's own list, at the hiring system we already
// know the employer uses.
//
// A posting found on a job board names its employer. Where that employer's
// hiring system is on record (the person's `companies`, placed there by the
// resolver, resolve.mjs, or a resolved `company_candidates` row), the
// employer's own public list of openings is asked for the same role, the
// way the readers ask it (quick.mjs, the panel's discovery): one request,
// to the employer's system, never to the board. Found there, the board
// posting goes to the employer's own application (boardroute.mjs, via
// employer_tenant); not found, or found twice over, it does not.
//
// Off unless BOARD_TENANT_LOOKUP=on (boardpass.mjs). Pure but for the
// requests, which go through the polite client the readers use
// (cadence.mjs): a pause between requests to one host, a refusal taken as
// one, and a ceiling on how many a pass makes.
import { sameRoleNear, samePlaceNear, sameEmployerNear, employerForms, roleKey, placeKey } from "./samejob.mjs";
import { boardOf, systemOf } from "./boardroute.mjs";

/** The systems whose public list can be asked for one role. */
export const LOOKUP_SYSTEMS = ["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "workable"];

const compact = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const tenantKey = (t) => `${t.ats}|${compact(t.token)}|${t.site ?? ""}`;

/**
 * The employers' hiring systems on record, by each form of the employer's
 * name (samejob.mjs employerForms). `rows` are `companies` rows and
 * resolved `company_candidates` rows: { name, ats, token, pod, site }.
 */
export function tenantIndex(rows) {
  const index = new Map();
  for (const r of rows ?? []) {
    if (!r || !LOOKUP_SYSTEMS.includes(String(r.ats ?? "")) || !String(r.token ?? "").trim()) continue;
    if (r.ats === "workday" && !String(r.site ?? "").trim()) continue;
    const t = { name: String(r.name ?? ""), ats: r.ats, token: String(r.token).trim(), pod: r.pod ?? null, site: r.site ?? null };
    for (const f of employerForms(t.name)) {
      const list = index.get(f) ?? index.set(f, []).get(f);
      if (!list.some((x) => tenantKey(x) === tenantKey(t))) list.push(t);
    }
  }
  return index;
}

/** The hiring systems on record for one employer (two at most: a name that leads to more is not one employer's). */
export function tenantsFor(company, index) {
  const out = [];
  for (const f of employerForms(company)) {
    for (const t of index.get(f) ?? []) if (!out.some((x) => tenantKey(x) === tenantKey(t))) out.push(t);
  }
  return out.length <= 2 ? out : [];
}

const where = (...parts) => parts.map((p) => String(p ?? "").trim()).filter(Boolean).join(", ");

/** A title as a list is searched for it: the role's own words, without what a board tacks on (brackets, pay, a place after a dash). */
export function searchTitle(title) {
  const t = String(title ?? "").replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\$\s?\d[\d.,]*\s*k?(\s*(\/|per|an|a)\s*\w+)?/gi, " ").replace(/\b(now hiring|hiring now|apply (now|today))\b[:!]?/gi, " ");
  const first = t.split(/\s[-–—|@]\s/).map((p) => p.trim()).find((p) => p.length >= 3) ?? t;
  return first.replace(/[^\p{L}\p{N}&/ .,'-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * One employer's openings as its own system lists them, for one wanted
 * title: { status, postings: [{ title, where, url }] }. One request. A
 * Workday list is searched for the title's words (it is too long to read
 * whole); the others answer with every opening.
 */
export async function listTenant(t, title, client) {
  const enc = encodeURIComponent;
  let r;
  if (t.ats === "workday") {
    const base = `https://${t.token}.${t.pod ?? "wd1"}.myworkdayjobs.com`;
    r = await client.get(`${base}/wday/cxs/${t.token}/${t.site}/jobs`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: searchTitle(title) }),
    });
    if (r.status !== 200 || !r.json) return { status: r.status, refused: !!r.refused, postings: [] };
    return { status: 200, postings: (r.json.jobPostings ?? []).filter((p) => p?.externalPath).map((p) => ({ title: p.title, where: String(p.locationsText ?? ""), url: `${base}/en-US/${t.site}${p.externalPath}` })) };
  }
  if (t.ats === "greenhouse") {
    r = await client.get(`https://boards-api.greenhouse.io/v1/boards/${enc(t.token)}/jobs`);
    if (r.status !== 200 || !r.json) return { status: r.status, refused: !!r.refused, postings: [] };
    return { status: 200, postings: (r.json.jobs ?? []).map((j) => ({ title: j.title, where: String(j.location?.name ?? ""), url: j.absolute_url })) };
  }
  if (t.ats === "lever") {
    r = await client.get(`https://api.lever.co/v0/postings/${enc(t.token)}?mode=json`);
    if (r.status !== 200 || !Array.isArray(r.json)) return { status: r.status, refused: !!r.refused, postings: [] };
    return { status: 200, postings: r.json.map((j) => ({ title: j.text, where: String(j.categories?.location ?? ""), url: j.hostedUrl })) };
  }
  if (t.ats === "ashby") {
    r = await client.get(`https://api.ashbyhq.com/posting-api/job-board/${enc(t.token)}`);
    if (r.status !== 200 || !r.json) return { status: r.status, refused: !!r.refused, postings: [] };
    return { status: 200, postings: (r.json.jobs ?? []).map((j) => ({ title: j.title, where: String(j.location ?? ""), url: j.jobUrl })) };
  }
  if (t.ats === "smartrecruiters") {
    r = await client.get(`https://api.smartrecruiters.com/v1/companies/${enc(t.token)}/postings?limit=50&q=${enc(searchTitle(title))}`);
    if (r.status !== 200 || !r.json) return { status: r.status, refused: !!r.refused, postings: [] };
    return { status: 200, postings: (r.json.content ?? []).filter((j) => j?.id).map((j) => ({ title: j.name, where: j.location?.remote && !j.location?.city ? "Remote" : where(j.location?.city, j.location?.region), url: `https://jobs.smartrecruiters.com/${enc(t.token)}/${enc(j.id)}` })) };
  }
  if (t.ats === "workable") {
    r = await client.get(`https://apply.workable.com/api/v1/widget/accounts/${enc(t.token)}`);
    if (r.status !== 200 || !r.json) return { status: r.status, refused: !!r.refused, postings: [] };
    return { status: 200, postings: (r.json.jobs ?? []).map((j) => ({ title: j.title, where: where(j.city, j.state), url: j.url ?? j.shortlink })) };
  }
  return { status: 0, postings: [] };
}

// "2 Locations": a place the list does not name.
const UNNAMED_PLACE = /^\s*\d+\s+locations?\s*$/i;

/**
 * The one opening on an employer's list that is the board posting's role,
 * by the wider reading (samejob.mjs), at an address that is not a board's:
 * the posting, or null where there is none, or where there are two jobs it
 * could be (the same role at two places, the place not named).
 */
export function pickSame(job, postings) {
  const ok = (postings ?? []).filter((p) => {
    const at = String(p?.url ?? "");
    if (!/^https:\/\//i.test(at) || boardOf(at)) return false;
    if (UNNAMED_PLACE.test(String(p.where ?? ""))) return false;
    return sameRoleNear(job.title, p.title, job.location, p.where) && samePlaceNear(job.location, p.where);
  });
  if (!ok.length) return null;
  const jobs = new Set(ok.map((p) => `${roleKey(p.title)}|${placeKey(p.where)}`));
  if (jobs.size > 1) return null;
  return ok[0];
}

/**
 * Each board posting whose employer's hiring system is on record, looked up
 * there. Answers { finds: Map(job id -> { url, ats }), tally }. At most
 * `budget` requests; a list is asked once however many postings want it
 * (Workday once per title); a system that refuses is not asked again in
 * the pass.
 */
export async function findAtTenants(jobs, index, client, { budget = 30 } = {}) {
  const finds = new Map();
  const tally = { postings: 0, withTenant: 0, requests: 0, answered: 0, refused: 0, failed: 0, found: 0, notListed: 0, twoJobs: 0, overBudget: 0, bySystem: {} };
  const lists = new Map();
  const refusedHosts = new Set();
  for (const job of jobs ?? []) {
    tally.postings++;
    const tenants = tenantsFor(job.company, index).filter((t) => sameEmployerNear(t.name, job.company));
    if (!tenants.length) continue;
    tally.withTenant++;
    let settled = false;
    for (const t of tenants) {
      if (settled) break;
      const key = `${tenantKey(t)}${t.ats === "workday" || t.ats === "smartrecruiters" ? `|${roleKey(job.title)}` : ""}`;
      if (!lists.has(key)) {
        if (refusedHosts.has(t.ats)) continue;
        if (tally.requests >= budget) { tally.overBudget++; continue; }
        tally.requests++;
        const got = await listTenant(t, job.title, client).catch(() => ({ status: 0, postings: [] }));
        if (got.status === 200) tally.answered++;
        else if (got.refused) { tally.refused++; refusedHosts.add(t.ats); }
        else tally.failed++;
        lists.set(key, got);
      }
      const got = lists.get(key);
      if (got.status !== 200) continue;
      const same = pickSame(job, got.postings);
      if (same) {
        // Under the system the employer's list is on, as the readers keep
        // such a posting (an employer's own page that draws that system's form).
        finds.set(job.id, { url: same.url, ats: systemOf(same.url) ?? t.ats });
        tally.found++;
        tally.bySystem[t.ats] = (tally.bySystem[t.ats] ?? 0) + 1;
        settled = true;
      } else if ((got.postings ?? []).some((p) => sameRoleNear(job.title, p.title, job.location, p.where))) tally.twoJobs++;
      else tally.notListed++;
    }
  }
  return { finds, tally };
}
