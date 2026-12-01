// Postings from employers whose careers site is ADP's "myjobs"
// (myjobs.adp.com/<site>/cx/job-listing).
//
// The resolver names 23–25 employers on it and nothing read them: the page is
// a 2.6 KB shell drawn by script (sysprobe.mjs, 30 Nov). Read in a browser on
// a runner (platxprobe.mjs, icims.yml runs 46548678006 and 46549485028, read
// only), the shell asks ADP's public address
//   .../public/staffing/<v>/job-requisitions/apply-custom-filters?$select=…&$top=10…
// with no cookie and no sign-in, and is answered { count, jobRequisitions:
// [{ reqId, jobTitle, publishedJobTitle, postingDate, requisitionLocations:
// [{ address: { cityName, countrySubdivisionLevel1: { codeValue },
// postalCode } }], jobDescription, canApply, … }] }; the same request asked
// again with the next $skip answers the next page.
//
// So this reader opens the employer's page once, takes the list request the
// page itself makes (its address and its own headers, never a cookie), and
// asks it again page by page. Nothing is typed, pressed or signed in to.
//
// The application on myjobs is ADP's: its posting offers the person's ADP
// sign-in (a one-time code by email: `isOtpLoginEnabled`), which stays the
// person's (fc-plat row 5). Owner's decision 4: eligible postings are queued
// (ADP_MYJOBS_SAVE on unless set to "0", with APPLY=true), each marked with
// its route (myjobsRoute): automatically actionable goes to the queue as any
// posting; one that needs the person's sign-in or intervention goes straight
// to their "apply yourself" list (needs_help / apply_yourself, the hand-off
// path boardroute.mjs uses), with the reason, never into an attempt.
//
// Free: a public-repo runner and public pages. Logs: counts only.

import { guardLogs, hideNames } from "./quiet.mjs";
import { FRESH_MS } from "./fresh.mjs";
import { nearPattern } from "./near.mjs";
guardLogs();

const LIST = /\/job-requisitions\/apply-custom-filters/;

/** The site's own address part: "https://myjobs.adp.com/acme/cx/job-listing" -> "https://myjobs.adp.com/acme". */
export function siteBase(u) {
  try {
    const url = new URL(u);
    if (!/^myjobs\.adp\.com$/i.test(url.hostname)) return null;
    const first = url.pathname.split("/").filter(Boolean)[0];
    return first && /^[a-z0-9_-]{2,80}$/i.test(first) ? `https://myjobs.adp.com/${first}` : null;
  } catch {
    return null;
  }
}

/** The posting's own page on the site, by its reqId. */
export const detailsUrl = (site, reqId) => `${site}/cx/job-details?reqId=${encodeURIComponent(String(reqId))}`;

const strip = (html) => String(html ?? "").replace(/<(br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n\s*\n+/g, "\n").trim();

/** One requisition as a row for the queue, or null where it has no id or title. */
export function myjobsRow(r, site) {
  const id = r?.reqId;
  const title = String(r?.publishedJobTitle || r?.jobTitle || "").trim();
  if (!id || !title || !site) return null;
  const locs = r.requisitionLocations ?? r.postingLocations ?? r.workLocations ?? [];
  const at = locs.find((l) => l?.primaryIndicator) ?? locs[0] ?? {};
  const city = at.address?.cityName ?? null;
  const st = at.address?.countrySubdivisionLevel1?.codeValue ?? null;
  const location = city && st ? `${city}, ${st}` : (at.nameCode?.shortName ?? city ?? st ?? null);
  const posted = r.postingDate ? new Date(r.postingDate) : null;
  return {
    id: String(id),
    title,
    location,
    posted_at: posted && !isNaN(posted) ? posted.toISOString() : null,
    href: detailsUrl(site, id),
    remote: /\bremote\b/i.test(`${title} ${location ?? ""}`),
    can_apply: r.canApply !== false,
    description: strip(r.jobDescription).slice(0, 12000),
    route: myjobsRoute(r),
  };
}

/**
 * A requisition's route (owner's decision 4):
 *   { route: "auto" }    the engine can apply without the person: an
 *                        application off ADP, on a hiring system the engine
 *                        applies on, by the address's own host (the
 *                        requisition's external apply address);
 *   { route: "person", reason }  everything else: ADP's own Apply is the
 *                        person's ADP sign-in (a one-time code by email), or
 *                        the posting takes no application online. iCIMS is
 *                        not "auto": its portals answer a runner with a human
 *                        check, which the engine never passes.
 * The requisition is ADP's data about the employer's page: only its address
 * is read, never followed as an instruction. Nothing here signs in or
 * presses anything.
 */
export const MYJOBS_AUTO_HOSTS = /(^|\.)(myworkdayjobs\.com|greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|successfactors\.(com|eu)|oraclecloud\.com|paylocity\.com)$/i;
export function myjobsRoute(r, { known = MYJOBS_AUTO_HOSTS } = {}) {
  if (r?.canApply === false) return { route: "person", reason: "this posting takes no application online on the employer's ADP site" };
  const ext = [r?.externalApplyUrl, r?.applyUrl, r?.links?.find?.((l) => /apply/i.test(String(l?.rel ?? "")))?.href].find((u) => typeof u === "string" && /^https:\/\//i.test(u));
  let host = "";
  try { host = ext ? new URL(ext).hostname : ""; } catch { host = ""; }
  if (host && !/(^|\.)adp\.com$/i.test(host) && known.test(host)) return { route: "auto", url: ext };
  return { route: "person", reason: "ADP's Apply on this site asks for the person's own ADP sign-in (a one-time code sent by email)" };
}

/** The note on a posting set out for the person (its last_error). */
export const myjobsHandoffNote = (why) => `This employer's ADP career site: ${why}. Open the posting and apply yourself; your resume for it and the answers you verified are ready on the posting.`.slice(0, 300);

/** The list asked again page by page: `ask(url)` -> { count, jobRequisitions }; at most `cap` requisitions. */
export async function pageThrough(firstUrl, first, ask, { cap = 300 } = {}) {
  const all = [...(first?.jobRequisitions ?? [])];
  const total = Number(first?.count ?? all.length);
  const url = new URL(firstUrl);
  const top = Number(url.searchParams.get("$top") || all.length || 10) || 10;
  let asked = 0;
  for (let skip = all.length; skip < Math.min(total, cap); skip += top) {
    url.searchParams.set("$skip", String(skip));
    const j = await ask(url.toString());
    asked++;
    const list = j?.jobRequisitions;
    if (!Array.isArray(list) || !list.length) break;
    all.push(...list);
  }
  const seen = new Set();
  return { asked, total, requisitions: all.filter((r) => r?.reqId && !seen.has(r.reqId) && seen.add(r.reqId)) };
}

if (process.env.ADPMYJOBS_IMPORT_ONLY !== "1") {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const SAVE = process.env.APPLY === "true" && process.env.ADP_MYJOBS_SAVE !== "0";
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) { console.error("Missing sign-in settings."); process.exit(1); }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
  process.env.ICIMS_IMPORT_ONLY = "1";
  const { wanted } = await import("./icims.mjs");
  const [cfg] = (await db("search_config?id=eq.1&select=titles,exclude_titles")) ?? [{}];
  const titles = (cfg?.titles ?? []).filter(Boolean);
  const excludes = (cfg?.exclude_titles ?? []).filter(Boolean);
  const [prof] = (await db("profile?id=eq.1&select=state,home_state").catch(() => [])) ?? [];
  const NEAR = nearPattern(prof?.home_state || prof?.state || process.env.HOME_STATE);
  const found = (await db("company_candidates?or=(note.ilike.*myjobs.adp.com*,resolved_url.ilike.*myjobs.adp.com*,careers_url.ilike.*myjobs.adp.com*)&select=id,name,note,careers_url,resolved_url&limit=200")) ?? [];
  hideNames(found.map((r) => r.name));
  const sites = new Map();
  for (const e of found) {
    for (const u of [String(e.note ?? "").match(/https?:\/\/myjobs\.adp\.com\/[^\s"'<>;,]+/i)?.[0], e.resolved_url, e.careers_url]) {
      const s = u && siteBase(u);
      if (s && !sites.has(s)) { sites.set(s, { name: e.name, page: /\/cx\//.test(u) ? u : `${s}/cx/job-listing` }); break; }
    }
  }
  const tally = { employers: found.length, sites: sites.size, listSeen: 0, noList: 0, pagesAsked: 0, read: 0, rows: 0, canApply: 0, wanted: 0, fresh: 0, near: 0, auto: 0, person: 0, saved: 0 };
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", locale: "en-US" });
  for (const [site, { name, page: start }] of [...sites].slice(0, Number(process.env.MAX_EMPLOYERS || 40))) {
    const page = await context.newPage();
    try {
      const listed = page.waitForResponse((r) => LIST.test(r.url()) && r.request().method() === "GET", { timeout: 40_000 }).catch(() => null);
      await page.goto(start, { waitUntil: "domcontentloaded", timeout: 40_000 }).catch(() => {});
      const first = await listed;
      if (!first) { tally.noList++; console.log(`  ?  ${name} — the page made no list request`); continue; }
      tally.listSeen++;
      const headers = Object.fromEntries(Object.entries(first.request().headers()).filter(([k]) => !/^(cookie|authorization|host|content-length)$/i.test(k)));
      const ask = async (u) => { await new Promise((r) => setTimeout(r, 1200)); const r = await context.request.get(u, { headers, timeout: 30_000 }); return r.ok() ? r.json() : null; };
      const got = await pageThrough(first.url(), await first.json().catch(() => null), ask);
      tally.pagesAsked += got.asked;
      const rows = got.requisitions.map((r) => myjobsRow(r, site)).filter(Boolean);
      tally.read++;
      tally.rows += rows.length;
      tally.canApply += rows.filter((r) => r.can_apply).length;
      const keep = [];
      for (const r of rows) {
        if (!wanted(r.title, titles, excludes)) continue;
        tally.wanted++;
        if (r.posted_at && new Date(r.posted_at).getTime() < Date.now() - FRESH_MS) continue;
        tally.fresh++;
        if (r.location && !NEAR.test(r.location) && !r.remote) continue;
        tally.near++;
        keep.push(r);
      }
      console.log(`  ok ${name} — ${rows.length} of ${got.total} read (${got.asked} more page(s) asked), ${keep.length} wanted, fresh and in reach`);
      if (!SAVE) { for (const r of keep) tally[r.route.route === "auto" ? "auto" : "person"]++; continue; }
      if (!keep.length) continue;
      for (const r of keep) tally[r.route.route === "auto" ? "auto" : "person"]++;
      // Each saved with its route: actionable to the queue, the rest straight to the person's list with why.
      const body = keep.slice(0, 25).map((r) => ({
        url: r.href, apply_url: r.route.route === "auto" ? r.route.url : r.href, title: r.title, company: name, location: r.location, remote: r.remote, description: r.description, source: "adp-myjobs", ats: r.route.route === "auto" ? null : "adp", posted_at: r.posted_at,
        ...(r.route.route === "auto" ? { status: "new" } : { status: "needs_help", help_reason: "apply_yourself", last_error: myjobsHandoffNote(r.route.reason) }),
      }));
      const saved = await db("jobs?on_conflict=user_id,url", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(body) }).catch(() => []);
      tally.saved += saved?.length ?? 0;
    } catch (e) {
      console.log(`  ?  ${name} — not read (${String(e?.message ?? e).slice(0, 50)})`);
    } finally {
      await page.close().catch(() => {});
    }
  }
  await browser.close().catch(() => {});
  console.log(`adp myjobs: ${SAVE ? "saving postings, each with its route (actionable to the queue; the person's sign-in to their own list)" : "report only (APPLY off, or ADP_MYJOBS_SAVE=0)"}`);
  console.log(`result: ${JSON.stringify(tally)}`);
  process.exit(0);
}
