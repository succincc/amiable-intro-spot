// Queued postings with no measured distance: why measure.mjs cannot place
// them, so a claim (which takes only remote postings or those within the
// radius) never reaches them.
//
//   node forusers.mjs unplaced.mjs        (UNPLACED_READS, default 40)
//
// For each queued posting with no distance and not open to remote work: its
// hiring system, its location by shape only (a = a word, 9 = a number, ST =
// a state code), whether the field names a place at all, whether the
// posting's own system can be asked for its places (placing.mjs), and how
// long ago it was posted. Then, for up to UNPLACED_READS Workday postings,
// what the posting's own public data says (the request measure.mjs makes):
// its HTTP status, whether it carries the posting, how many places it
// names, whether those place on this machine's map (geo.mjs), and whether it
// still takes applications. Public data only, a quarter-second apart;
// nothing is written.
//
// Reads only. Counts and shapes only: never an employer, a title, an
// address or a link.
import "./quiet.mjs";
process.env.MEASURE_IMPORT_ONLY = "1";
import { vague, workdayDetailUrl, greenhouseDetailUrl, leverDetailUrl, workdayPlaces } from "./placing.mjs";
import { readLocation } from "./geo.mjs";

const STATES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR".split(" "));

/** A location by its shape only. */
export function placeShape(s) {
  const t = String(s ?? "").trim();
  if (!t) return "(empty)";
  return t
    .replace(/\b[A-Z]{2}\b/g, (m) => (STATES.has(m) ? "§" : m))
    .replace(/[A-Za-z]+/g, "a")
    .replace(/\d+/g, "9")
    .replace(/§/g, "ST")
    .replace(/\s+/g, " ")
    .slice(0, 40);
}

/** What can be said of one unplaced posting without asking anyone. Pure. */
export function unplacedFacts(job, now = Date.now()) {
  const url = String(job?.url ?? "");
  const apply = String(job?.apply_url ?? "");
  const detail = workdayDetailUrl(url) ?? workdayDetailUrl(apply) ?? greenhouseDetailUrl(url) ?? leverDetailUrl(url);
  const host = (() => { try { return new URL(url || apply).hostname.toLowerCase(); } catch { return ""; } })();
  const urlKind = /\.myworkdayjobs\.com$/.test(host) ? "myworkdayjobs" : /\.myworkdaysite\.com$/.test(host) ? "myworkdaysite" : host ? "other host" : "no link";
  const read = readLocation(job?.location ?? "", { title: job?.title });
  const days = job?.posted_at ? Math.floor((now - Date.parse(job.posted_at)) / 86_400_000) : null;
  return {
    ats: String(job?.ats ?? "none"),
    shape: placeShape(job?.location),
    vague: vague(job?.location),
    placesOnMap: read.places.length,
    detail: detail ? "own system can be asked" : "no way to ask its own system",
    urlKind,
    applyPath: /\/apply(\/|$|\?)/i.test(url) ? "link ends in /apply" : "posting link",
    posted: days == null ? "undated" : days <= 7 ? "0-7 d" : days <= 14 ? "8-14 d" : days <= 30 ? "15-30 d" : "over 30 d",
  };
}

/** What a Workday posting's own public data says, by kind only. Pure. */
export function workdayAnswer(status, json) {
  if (status !== 200) return { status: String(status), posting: false, places: 0, placed: 0, canApply: "-" };
  const info = json?.jobPostingInfo;
  if (!info) return { status: "200", posting: false, places: 0, placed: 0, canApply: "-" };
  const got = workdayPlaces(json);
  const placed = got.places.filter((p) => readLocation(p).places.length > 0).length;
  return { status: "200", posting: true, places: got.places.length, placed, canApply: info.canApply === true ? "yes" : info.canApply === false ? "no" : "not said", country: got.country ? (/united states/i.test(got.country) ? "US" : "abroad") : "none" };
}

const tally = (rows, key) => {
  const o = {};
  for (const r of rows) { const k = key(r); o[k] = (o[k] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
};

if (process.env.UNPLACED_IMPORT_ONLY !== "1" && process.argv[1]?.endsWith("unplaced.mjs")) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const READS = Math.min(80, Number(process.env.UNPLACED_READS || 40));
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?status=eq.queued&distance_miles=is.null&or=(remote.is.null,remote.is.false)&select=ats,title,location,url,apply_url,posted_at,attempts&order=id.asc&limit=2000`, { headers });
  const rows = res.ok ? await res.json() : [];
  if (!res.ok) console.log(`unplaced: the queue could not be read (${res.status})`);
  const facts = rows.map((j) => ({ ...unplacedFacts(j), attempts: j.attempts ?? 0, job: j }));
  console.log(`queued, no distance, not remote: ${facts.length} ${JSON.stringify(tally(facts, (f) => f.ats))}`);
  for (const ats of [...new Set(facts.map((f) => f.ats))]) {
    const mine = facts.filter((f) => f.ats === ats);
    console.log(`  ${ats}: by location shape ${JSON.stringify(Object.fromEntries(Object.entries(tally(mine, (f) => f.shape)).slice(0, 8)))}`);
    console.log(`  ${ats}: field ${JSON.stringify(tally(mine, (f) => (f.vague ? "names no place (vague or count only)" : f.placesOnMap ? "names a place on the map" : "names no place on the map")))}; ${JSON.stringify(tally(mine, (f) => f.detail))}; ${JSON.stringify(tally(mine, (f) => `${f.urlKind}, ${f.applyPath}`))}; posted ${JSON.stringify(tally(mine, (f) => f.posted))}`);
  }
  // The Workday ones: what their own public data says.
  const wd = facts.filter((f) => f.ats === "workday" && f.detail === "own system can be asked").slice(0, READS);
  // Paced as measure.mjs now paces it: one host at most once in 1.5 s, a
  // 429 waited out (Retry-After, at most 15 s) and asked again, twice at most.
  const { waitAfter } = await import("./measure.mjs");
  const answers = [];
  const lastAsked = new Map();
  let waited = 0;
  for (const f of wd) {
    const api = workdayDetailUrl(f.job.url) ?? workdayDetailUrl(f.job.apply_url);
    if (!api) continue;
    const host = new URL(api).host;
    let status = "error";
    let json = null;
    for (let attempt = 0; ; attempt++) {
      const gap = (lastAsked.get(host) ?? 0) + 1500 - Date.now();
      if (gap > 0) await new Promise((r) => setTimeout(r, gap));
      lastAsked.set(host, Date.now());
      try {
        const r = await fetch(api, { signal: AbortSignal.timeout(15_000), headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" } });
        status = r.status;
        const wait = waitAfter(r.status, r.headers.get("retry-after"), attempt);
        if (wait != null) { waited++; await new Promise((res) => setTimeout(res, wait)); continue; }
        if (r.ok) { try { json = JSON.parse((await r.text()).slice(0, 3_000_000)); } catch { json = null; } }
      } catch { status = "no answer"; }
      break;
    }
    answers.push(workdayAnswer(status, json));
  }
  if (waited) console.log(`  workday: "too many requests" waited out ${waited} time(s)`);
  if (wd.length) {
    console.log(`  workday, own public data of ${wd.length}: status ${JSON.stringify(tally(answers, (a) => a.status))}; carries the posting ${JSON.stringify(tally(answers, (a) => String(a.posting)))}; places named ${JSON.stringify(tally(answers, (a) => String(Math.min(a.places, 5))))}; of them on the map ${JSON.stringify(tally(answers, (a) => (a.places ? (a.placed === a.places ? "all" : a.placed ? "some" : "none") : "-")))}; takes applications ${JSON.stringify(tally(answers, (a) => a.canApply))}; country ${JSON.stringify(tally(answers, (a) => a.country ?? "-"))}`);
  }
  console.log(`  attempts so far ${JSON.stringify(tally(facts, (f) => String(Math.min(f.attempts, 3))))}`);
}
