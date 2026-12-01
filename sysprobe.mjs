// What ADP's other career sites and Paylocity's application pages ask of an
// applicant, read from their public pages by shape (research, read-only).
//
// The resolver names many employers on ADP and Paylocity. ADP's Workforce
// Now centres are read by adp.mjs; ADP's two other career products
// (myjobs.adp.com, recruiting.adp.com) are named and nothing reads them; a
// Paylocity board is read by boards.mjs, and its application page has not
// been looked at. This asks a few of each, once, by plain request: no
// browser, nothing typed, nothing pressed, no sign-in, no account. What is
// printed is shape only: answer codes, sizes, counts of boxes by kind, and
// whether known markers are there (a sign-in, a password box, a human
// check, a third party's apply button, the data the page draws from).
// Employers are never named.
//
// SYSPROBE_EACH (default 3) employers per kind; a pause between requests.

import { guardLogs, hideNames } from "./quiet.mjs";
guardLogs();
process.env.BOARDS_IMPORT_ONLY = "1";
const { pathBoardOf, readPaylocity } = await import("./boards.mjs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const EACH = Math.max(1, Math.min(6, Number(process.env.SYSPROBE_EACH || 3)));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** The markers looked for on a page, by name; each a pattern over its HTML. */
export const MARKERS = {
  signIn: /\b(sign[ -]?in|log[ -]?in)\b/i,
  createAccount: /\b(create (an )?account|register|sign[ -]?up)\b/i,
  passwordBox: /<input[^>]+type=["']?password/i,
  recaptcha: /g-recaptcha|grecaptcha|recaptcha\/api/i,
  hcaptcha: /hcaptcha/i,
  turnstile: /turnstile/i,
  indeedApply: /apply with indeed|indeed-apply|indeedApply/i,
  linkedinApply: /apply with linkedin|linkedin\.com\/oauth/i,
  resumeUpload: /type=["']?file|resume/i,
  selfId: /veteran|disability|race|ethnicity|gender/i,
  esignature: /electronic signature|e-?signature|signature/i,
  pageData: /window\.pageData\s*=/,
  nextData: /__NEXT_DATA__/,
  srccar: /\/srccar\/public\//i,
  staffingApi: /\/public\/staffing\/v\d\//i,
  jobRequisitions: /job-requisitions/i,
  careerSite: /career-?site/i,
};

/** A page's shape: sizes, boxes by kind, forms, and the markers found. */
export function pageShape(html, status = 200) {
  const s = String(html ?? "");
  const inputs = {};
  for (const m of s.matchAll(/<input\b[^>]*>/gi)) {
    const kind = (m[0].match(/type=["']?([a-z-]+)/i)?.[1] ?? "text").toLowerCase();
    if (kind === "hidden") continue;
    inputs[kind] = (inputs[kind] ?? 0) + 1;
  }
  const markers = Object.entries(MARKERS).filter(([, re]) => re.test(s)).map(([k]) => k);
  return {
    status,
    bytes: s.length,
    forms: (s.match(/<form\b/gi) ?? []).length,
    inputs,
    selects: (s.match(/<select\b/gi) ?? []).length,
    textareas: (s.match(/<textarea\b/gi) ?? []).length,
    scripts: (s.match(/<script\b/gi) ?? []).length,
    markers,
  };
}

/** Paylocity's own data behind a page, by its top-level key count and the known parts it holds. */
export function paylocityData(html) {
  const raw = String(html ?? "").match(/window\.pageData\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:<\/script>|window\.)/i)?.[1];
  if (!raw) return null;
  let d;
  try { d = JSON.parse(raw); } catch { return { parsed: false }; }
  const keys = Object.keys(d ?? {});
  const flat = JSON.stringify(d).slice(0, 400_000);
  const parts = {
    questions: /"Questions?"\s*:/i.test(flat) || /"ScreeningQuestions"/i.test(flat),
    eeo: /"Eeo|"EEO|"VoluntarySelfIdentification|"Veteran|"Disability/i.test(flat),
    resume: /"Resume/i.test(flat),
    coverLetter: /"CoverLetter/i.test(flat),
    signature: /"(Electronic)?Signature/i.test(flat),
    account: /"(Account|Login|Password|SignIn)/i.test(flat),
    captcha: /captcha/i.test(flat),
    workHistory: /"(WorkHistory|Employment|Experience)/i.test(flat),
    education: /"Education/i.test(flat),
    references: /"References?"/i.test(flat),
  };
  return { parsed: true, keys: keys.length, parts: Object.entries(parts).filter(([, v]) => v).map(([k]) => k) };
}

// Path parts printed as they are; any other part (an employer's own slug, an
// id) is printed as "#".
const KNOWN_PARTS = new Set(["srccar", "public", "RTI.home", "nghome.guid", "cx", "job-listing", "job-details", "recruiting", "Recruiting", "jobs", "Jobs", "Apply", "Details", "All", "mascsr", "default", "mdf", "recruitment", "recruitment.html", "careercenter", "staffing", "v1", "login", "signin", "Account", "Login"]);
export function pathShape(u) {
  try { return new URL(u).pathname.split("/").filter(Boolean).map((x) => (KNOWN_PARTS.has(x) ? x : "#")).slice(0, 6).join("/"); } catch { return ""; }
}

async function get(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/json", "Accept-Language": "en-US" }, redirect: "follow", signal: AbortSignal.timeout(25_000) });
  const text = await res.text();
  let landed = "";
  try { landed = new URL(res.url).hostname.split(".").slice(-2).join("."); } catch { /* none */ }
  return { status: res.status, text, landed, path: pathShape(res.url) };
}

if (process.env.SYSPROBE_IMPORT_ONLY !== "1") {
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) { console.error("Missing sign-in settings."); process.exit(1); }
  if (process.env.AP_ACT_AS) { console.log("sysprobe: the owner's round only (the catalogue is shared)"); process.exit(0); }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const got = await (await fetch(`${SUPABASE_URL}/rest/v1/company_candidates?or=(note.ilike.*runs%20on%20adp*,note.ilike.*runs%20on%20paylocity*)&select=name,note,careers_url,resolved_url&limit=1000`, { headers })).json().catch(() => []);
  const rows = Array.isArray(got) ? got : [];
  hideNames(rows.map((r) => r.name));
  const adpOther = [];
  const paylocity = new Map();
  for (const r of rows) {
    const text = `${r.note ?? ""} ${r.resolved_url ?? ""} ${r.careers_url ?? ""}`;
    const other = text.match(/https?:\/\/(?:myjobs|recruiting)\.adp\.com\/[^\s"'<>]+/i)?.[0];
    if (other && !/[?&]cid=/i.test(other)) adpOther.push(other);
    for (const u of [(String(r.note).match(/way in (\S+)/i) ?? [])[1], r.resolved_url, r.careers_url]) {
      const b = pathBoardOf(u);
      if (b?.ats === "paylocity" && !paylocity.has(b.sub)) { paylocity.set(b.sub, b); break; }
    }
  }
  console.log(`sysprobe: ADP other career products named ${adpOther.length} (myjobs ${adpOther.filter((u) => /myjobs\./i.test(u)).length}, recruiting ${adpOther.filter((u) => /\/\/recruiting\./i.test(u)).length}); Paylocity boards ${paylocity.size}; looking at up to ${EACH} of each`);
  for (const u of adpOther.slice(0, EACH)) {
    try {
      const g = await get(u);
      console.log(`  adp ${/myjobs\./i.test(u) ? "myjobs" : "recruiting"}: landed ${g.landed} /${g.path} ${JSON.stringify(pageShape(g.text, g.status))}`);
    } catch (e) { console.log(`  adp other: not read (${String(e?.message ?? e).slice(0, 40)})`); }
    await pause(1500);
  }
  for (const b of [...paylocity.values()].slice(0, EACH)) {
    try {
      const board = await get(`https://recruiting.paylocity.com/recruiting/jobs/All/${b.sub}`);
      const jobs = readPaylocity(board.text);
      console.log(`  paylocity board: ${board.status}, ${jobs.length} posting(s)`);
      if (!jobs.length) continue;
      await pause(1500);
      const details = await get(jobs[0].url);
      console.log(`    details page: /${details.path} ${JSON.stringify(pageShape(details.text, details.status))} data ${JSON.stringify(paylocityData(details.text))}`);
      const applyLink = details.text.match(/href=["']([^"']*\/Recruiting\/Jobs\/Apply\/[^"']+)["']/i)?.[1];
      console.log(`    an Apply link to the application page: ${applyLink ? "yes" : "no"}`);
      await pause(1500);
      const apply = await get(`https://recruiting.paylocity.com/Recruiting/Jobs/Apply/${encodeURIComponent(jobs[0].id)}`);
      console.log(`    application page: landed ${apply.landed} /${apply.path} ${JSON.stringify(pageShape(apply.text, apply.status))} data ${JSON.stringify(paylocityData(apply.text))}`);
    } catch (e) { console.log(`  paylocity: not read (${String(e?.message ?? e).slice(0, 40)})`); }
    await pause(1500);
  }
  console.log("sysprobe: done (read-only; nothing typed, pressed or signed in to)");
}
