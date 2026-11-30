// Every hiring system, from the employers watched to the employer's own
// receipt: where each one's postings are lost, and why confirmations come
// mostly from one of them.
//
//   node forusers.mjs platforms.mjs        (PLATFORM_DAYS, default 30)
//
// Per hiring system (the portal a posting's application lives on):
// employers watched, postings found in the window, set aside for distance or
// place, for employment type, as closed/old/duplicate, scored below the
// person's bar, qualified, attempted, sent, confirmed by the employer, and
// confirmation emails; what stopped the rest (a person's answer, a security
// check, a sign-in, an assessment, a defect, held as maybe sent); median
// posted -> found and found -> sent. Then the confirmation emails by the
// address they came from, linked to a posting or not.
//
// Reads only. Counts and portal names only; never an employer, title,
// address or subject.
import "./quiet.mjs";
// attempts.mjs runs its own report unless told it is only being read from.
process.env.ATTEMPTS_IMPORT_ONLY = "1";
const { reasonShape } = await import("./attempts.mjs");
const { autonomous, ours, sentBy } = await import("./reporting.mjs");
const { stopItems } = await import("./formkit.mjs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAYS = Number(process.env.PLATFORM_DAYS || 30);

/** Why a posting was set aside before scoring, from its skip_reason. */
export function setAsideClass(reason) {
  const r = String(reason ?? "").toLowerCase();
  if (!r) return null;
  if (/employment type/.test(r)) return "employment type";
  // The place not read (yet): a different thing from a place read and far.
  if (/not placed yet|could not be placed|no usable location|no state given/.test(r)) return "place not read";
  if (/^outside [a-z ]{2,20}:/.test(r) && !/^outside the us\b/.test(r)) return "distance or place";
  if (/mi away|radius|outside the united states|^outside the us\b|residents of other states|no place|unplaced|commut|not in .* state/.test(r)) return "distance or place";
  if (/score below|below .*threshold|below the bar/.test(r)) return "scored below the bar";
  if (/closed|no longer|gone/.test(r)) return "closed";
  if (/posted more than|older than|no posting date/.test(r)) return "too old or undated";
  if (/already app|same role|duplicate/.test(r)) return "already applied (same role)";
  if (/title|excluded/.test(r)) return "title not wanted";
  return "other";
}

/**
 * Where a qualified posting that was never tried stands, from its record:
 * held unopened by a system-wide human-check rule (walls.mjs), held while
 * one posting is opened to see, waiting, or set aside.
 */
export function untriedClass(j) {
  const e = String(j.last_error ?? "");
  if (/^[A-Za-z]+ asks an automated visitor to prove it is a person/.test(e) && /met on \d+ opened posting/.test(e)) return "set out unopened: a system-wide human check met this week (on the by-hand list)";
  if (/held while one posting is opened to see/.test(e)) return "held while one posting is opened to see whether the check stands";
  if (j.status === "queued") return "in the queue";
  if (j.status === "new" || j.status === "review") return `waiting: ${j.status}`;
  if (j.status === "needs_help") return `set out: ${j.help_reason ?? "no reason"}`;
  if (j.status === "skipped") return `skipped: ${setAsideClass(j.skip_reason) ?? "no reason"}`;
  return String(j.status ?? "unknown");
}

/** What stopped a posting that was tried and not sent, from its record. */
export function stopClass(j) {
  const h = String(j.help_reason ?? "");
  const e = String(j.last_error ?? "").toLowerCase();
  if (h === "apply_yourself") return "job board: the person applies on it themselves";
  if (h === "unconfirmed" || /nothing confirmed it|may already have been sent|never sent again/.test(e)) return "held: Submit may have been pressed";
  if (h === "captcha" || /captcha|human check|prove it is a person|verify you are/.test(e)) return "security check (person)";
  if (h === "email_verification" || /verification code|security code/.test(e)) return "emailed code";
  if (h === "login" || /sign-in|signed-in|account/.test(e)) return "sign-in or account";
  if (h === "assessment" || /assessment/.test(e)) return "employer's assessment";
  if (h === "private_detail" || /required items? (is|are) still empty|stopped on|only you can/.test(e)) return "a person's answer";
  // A screen refused over nothing but the person's own questions (prior
  // employment, sponsorship, self-identification…) waits on the person,
  // not on a defect (faultShape below says which).
  if (/refused to move past/.test(e) && faultShape(j) === "screen refused, only over the person's own questions") return "a person's answer";
  if (/no submit button|refused to move past|gave up after|please try again later|interrupted|stopped before it finished/.test(e) || ["error", "no_form", "interrupted"].includes(h)) return "defect or portal fault";
  if (/closed|no longer|gone/.test(e) || j.status === "skipped") return "closed or skipped";
  return "other";
}

export const NAMED_SYSTEMS = ["workday", "oracle", "greenhouse", "eightfold", "successfactors", "icims", "ashby", "lever", "workable", "smartrecruiters", "ukg", "adp", "taleo", "dayforce", "avature", "brassring", "cornerstone", "jobvite", "paylocity", "bamboohr", "jazzhr", "pinpoint"];

// Kinds of item only the person can answer (formkit.mjs itemKind): a
// screen the portal refused over these waits on them, not on a defect.
const PERSON_KINDS = new Set(["previous employment", "sponsorship", "work authorisation", "citizenship or clearance", "self-identification", "age", "background", "private detail"]);

/**
 * A "defect or portal fault" (stopClass) said more narrowly, from the
 * record's own words: which of them is this program's to fix, which a
 * screen refused over the person's own questions, which the portal's.
 * Coarse labels only; nothing of the note is repeated.
 */
export function faultShape(j) {
  const h = String(j.help_reason ?? "");
  const e = String(j.last_error ?? "");
  const m = e.match(/no submit button found after filling (\d+) fields?/i);
  if (m) {
    if (m[1] !== "0") return "no submit button, after N fields";
    return /sign in with|sign in\b|create account/i.test(e) ? "no submit button, 0 fields, an account step on show" : "no submit button, 0 fields";
  }
  if (/refused to move past/i.test(e)) {
    // Relatives at the employer, a non-compete, a conflict of interest:
    // the person's own, as the kinds above are (never guessed).
    const kinds = stopItems(e.replace(/[^;|:]*\b(relatives?|non-?compete|conflict of interest|personal relationship|share a household)\b[^;|]*/gi, " previously employed "));
    if (!kinds.length) return "screen refused, nothing named";
    if (kinds.every((k) => PERSON_KINDS.has(k))) return "screen refused, only over the person's own questions";
    if (kinds.some((k) => PERSON_KINDS.has(k))) return "screen refused, the person's questions and others";
    return "screen refused, other items";
  }
  if (/please try again later/i.test(e)) return "the portal: try again later";
  if (h === "interrupted" || /interrupted|stopped before it finished/i.test(e)) return "run interrupted";
  if (/gave up after/i.test(e)) return "gave up after retries";
  if (h === "no_form") return "no form reached";
  if (/timeout|exceeded|net::|page\.goto/i.test(e)) return "page did not load";
  if (/issue|required|please enter/i.test(e)) return "the page named problems";
  return "other error";
}

/**
 * One hiring system's postings by who sent them (jobs.apply_mode,
 * reporting.mjs): tried by the engine; sent by it with nobody at the
 * keyboard; sent with the person at a human check (the extension's by-hand
 * list); and, never counted as sent by ApplyNow, applied by the person
 * themselves or found already with the employer.
 */
export function sendCounts(list) {
  const went = (list ?? []).filter((j) => j.applied_at);
  const sent = went.filter((j) => ours(j));
  const alone = sent.filter((j) => autonomous(j));
  const person = went.filter((j) => sentBy(j) === "person");
  const found = went.filter((j) => sentBy(j) === "found");
  // Tried by the engine: it took the posting in hand, or it sent it. One the
  // person applied to without the engine ever opening it was not tried.
  const tried = (list ?? []).filter((j) => (j.attempts ?? 0) > 0 || (j.applied_at && ours(j)));
  return { tried, sent, alone, assisted: sent.length - alone.length, person, found };
}

/** The counts as the report says them. */
export function sendLine(c) {
  const share = c.tried.length ? `${Math.round((100 * c.alone.length) / c.tried.length)}%` : "-";
  return `tried ${c.tried.length}; sent ${c.alone.length} (${share} of tried, with no person)${c.assisted ? `; sent with the person at a human check ${c.assisted}` : ""}${c.person.length ? `; applied by the person themselves ${c.person.length} (not sent by ApplyNow)` : ""}${c.found.length ? `; found already with the employer ${c.found.length} (not sent again)` : ""}`;
}

const VENDOR = [
  ["workday", /myworkday|workday\.com|wd\d+\.myworkday/],
  ["greenhouse", /greenhouse\.io|greenhouse-mail/],
  ["lever", /lever\.co|hire\.lever/],
  ["ashby", /ashbyhq/],
  ["smartrecruiters", /smartrecruiters/],
  ["icims", /icims/],
  ["oracle", /oraclecloud|taleo\.net|oracle\.com/],
  ["successfactors", /successfactors|sapsf/],
  ["eightfold", /eightfold/],
  ["ukg", /ultipro|ukg\.(com|net)/],
  ["adp", /adp\.com|workforcenow/],
  ["bamboohr", /bamboohr/],
  ["jazzhr", /jazzhr|applytojob/],
  ["workable", /workable/],
  ["jobvite", /jobvite/],
  ["dayforce", /dayforce|ceridian/],
  ["paylocity", /paylocity/],
  ["avature", /avature/],
  ["brassring", /brassring|kenexa/],
  ["cornerstone", /csod|cornerstone/],
  ["recruitee", /recruitee/],
  ["teamtailor", /teamtailor/],
  ["pinpoint", /pinpointhq/],
  ["linkedin", /linkedin/],
  ["indeed", /indeed/],
  ["ziprecruiter", /ziprecruiter/],
];
/** The hiring system an email came from, by its sender's address only. */
export function vendorOf(from) {
  const a = String(from ?? "").toLowerCase();
  const hit = VENDOR.find(([, re]) => re.test(a));
  return hit ? hit[0] : "the employer's own address or another";
}

const median = (xs) => {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};
const hrs = (h) => (h == null ? "-" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} d`);

if (process.env.PLATFORMS_IMPORT_ONLY !== "1") {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const all = async (path, cap = 30000) => {
    const out = [];
    for (let from = 0; from < cap; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${path.includes("?") ? "&" : "?"}offset=${from}&limit=1000`, { headers });
      if (!res.ok) break;
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const [cfg] = await all("search_config?select=auto_apply_score", 1000);
  const bar = cfg?.auto_apply_score ?? null;
  const companies = await all("companies?select=name,ats,enabled&order=id.asc");
  const candidates = await all("company_candidates?select=ats,status&order=id.asc");
  const jobs = await all(`jobs?found_at=gte.${encodeURIComponent(since)}&select=company,ats,source,status,score,skip_reason,help_reason,last_error,attempts,applied_at,confirmed_at,posted_at,found_at,apply_mode&order=id.asc`);
  const confirmations = await all(`emails?direction=eq.in&category=eq.confirmation&received_at=gte.${encodeURIComponent(since)}&select=from_addr,job_id&order=received_at.asc`, 10000);
  const linkedIds = [...new Set(confirmations.map((e) => e.job_id).filter(Boolean))];
  const linkedAts = new Map();
  for (let i = 0; i < linkedIds.length; i += 80) {
    for (const r of await all(`jobs?id=in.(${linkedIds.slice(i, i + 80).join(",")})&select=id,ats`, 1000)) linkedAts.set(r.id, r.ats ?? "none");
  }
  // Nothing of an employer is printed (no name, title or address), and a
  // reason is shown only by its shape, with any capitalised word after the
  // first (a place, an employer) taken out.

  const key = (a) => a || "none (own site or board)";
  console.log(`platforms, ${DAYS} days (postings by when found); the person's bar ${bar ?? "not set"}`);
  const watched = {};
  for (const c of companies) if (c.enabled !== false) watched[key(c.ats)] = (watched[key(c.ats)] ?? 0) + 1;
  const cand = {};
  for (const c of candidates) { const k = `${key(c.ats)}/${c.status ?? "-"}`; cand[k] = (cand[k] ?? 0) + 1; }
  const by = new Map();
  for (const j of jobs) {
    const k = key(j.ats);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(j);
  }
  for (const k of Object.keys(watched)) if (!by.has(k)) by.set(k, []);
  const confByAts = {};
  for (const e of confirmations) if (e.job_id && linkedAts.has(e.job_id)) confByAts[key(linkedAts.get(e.job_id))] = (confByAts[key(linkedAts.get(e.job_id))] ?? 0) + 1;

  const rows = [...by].sort((a, b) => sendCounts(b[1]).sent.length - sendCounts(a[1]).sent.length || b[1].length - a[1].length);
  for (const [ats, list] of rows) {
    const aside = {};
    for (const j of list) { const c = setAsideClass(j.skip_reason); if (c) aside[c] = (aside[c] ?? 0) + 1; }
    const below = list.filter((j) => setAsideClass(j.skip_reason) === "scored below the bar" || (bar != null && j.score != null && j.score < bar && !j.applied_at)).length;
    const qualified = list.filter((j) => bar != null && j.score != null && j.score >= bar && !["distance or place", "place not read", "employment type"].includes(setAsideClass(j.skip_reason))).length;
    // Who sent each: "sent" is ApplyNow's; the person's own applications
    // and those found already there are said apart (sendCounts).
    const counts = sendCounts(list);
    const { tried, sent } = counts;
    const confirmed = sent.filter((j) => j.confirmed_at);
    const stops = {};
    for (const j of tried.filter((x) => !x.applied_at)) { const c = stopClass(j); stops[c] = (stops[c] ?? 0) + 1; }
    const pf = median(list.filter((j) => j.posted_at && j.found_at).map((j) => (Date.parse(j.found_at) - Date.parse(j.posted_at)) / 3_600_000).filter((h) => h >= 0));
    const fs = median(sent.filter((j) => j.found_at).map((j) => (Date.parse(j.applied_at) - Date.parse(j.found_at)) / 3_600_000).filter((h) => h >= 0));
    console.log(`  ${ats}: employers watched ${watched[ats] ?? 0}; found ${list.length}; set aside ${JSON.stringify(aside)}; below the bar ${below}; qualified ${qualified}; ${sendLine(counts)}; confirmed by the employer ${confirmed.length} of what ApplyNow sent; confirmation emails linked ${confByAts[ats] ?? 0}`);
    if (Object.keys(stops).length) console.log(`      not sent, why: ${JSON.stringify(stops)}`);
    // The four stages apart, per system: found, attempts (each claim, not
    // each posting), submissions by ApplyNow, the employer's confirmations.
    console.log(`      tracking: discovered ${list.length}; eligible ${qualified}; attempts ${tried.reduce((n, j) => n + (j.attempts ?? 0), 0)} on ${tried.length} posting(s); submissions ${sent.length}; employer confirmations ${confirmed.length}`);
    {
      const faults = {};
      for (const j of tried.filter((x) => !x.applied_at && stopClass(x) === "defect or portal fault")) { const c = faultShape(j); faults[c] = (faults[c] ?? 0) + 1; }
      if (Object.keys(faults).length) console.log(`      defect or portal fault, by shape: ${JSON.stringify(Object.fromEntries(Object.entries(faults).sort((a, b) => b[1] - a[1])))}`);
    }
    // Qualified and never tried: where each stands, so a system whose
    // qualified postings are never opened says why.
    {
      const untried = {};
      for (const j of list) {
        if (!(bar != null && j.score != null && j.score >= bar) || (j.attempts ?? 0) > 0 || j.applied_at) continue;
        const c = untriedClass(j);
        untried[c] = (untried[c] ?? 0) + 1;
      }
      if (Object.keys(untried).length) console.log(`      qualified, never tried, where they stand: ${JSON.stringify(Object.fromEntries(Object.entries(untried).sort((a, b) => b[1] - a[1])))}`);
    }
    console.log(`      posted -> found ${hrs(pf)}; found -> sent ${hrs(fs)}`);
  }
  // The hiring systems this program names, said even where nothing was found,
  // so a system with no supply reads as zero and not as missing.
  console.log(`named hiring systems with no posting found in the window: ${JSON.stringify(NAMED_SYSTEMS.filter((s) => !(by.get(s)?.length)))}`);
  const otherShapes = {};
  for (const j of jobs) if (setAsideClass(j.skip_reason) === "other") { const sh = reasonShape(j.skip_reason).slice(0, 60); otherShapes[sh] = (otherShapes[sh] ?? 0) + 1; }
  console.log(`set aside as "other", by the shape of the reason: ${JSON.stringify(Object.fromEntries(Object.entries(otherShapes).sort((a, b) => b[1] - a[1]).slice(0, 12)))}`);
  console.log(`employers waiting to be resolved or not supported, by system and state: ${JSON.stringify(cand)}`);
  const fromVendor = {};
  for (const e of confirmations) { const v = `${vendorOf(e.from_addr)}${e.job_id ? "" : " (not linked)"}`; fromVendor[v] = (fromVendor[v] ?? 0) + 1; }
  console.log(`confirmation emails, ${DAYS} days: ${confirmations.length}; by the address they came from: ${JSON.stringify(Object.fromEntries(Object.entries(fromVendor).sort((a, b) => b[1] - a[1])))}`);
}
