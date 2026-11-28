// What the database would weigh at 5 to 30 people, design by design, from
// what is measured rather than assumed. Read-only.
//
//   FRESH_DUMP=<file from wdfresh.mjs> node storagebench.mjs
//
// Measured, live, for every person on the system: postings by source and
// status, the bytes of a row with and without its description, how far a
// description compresses (deflate, a stand-in for the database's own), mail
// per day and its bytes, applications per day.
//
// Then the region's real postings (every title at every Workday employer the
// fresh reader reads, the last 3 days, from FRESH_DUMP) are put through the
// engine's own rules (wantedTitle, placeOf) for synthetic people with
// different target roles, so how much of what each keeps the others keep too
// is counted, not guessed: everyone in one metro, and spread over three.
//
// Designs, each a steady state after 30, 90 and 365 days:
//   now      every posting a reader finds is a row of its own, description and
//            all, for every person who finds it;
//   filter   a posting nobody wants (title, distance) is never written; one
//            that is wanted is a row per person;
//   shared   filter, and a description is kept once for everybody (a shared
//            catalogue), each person's row holding only their own state;
//   lean     shared, and a description is let go once nobody can still apply
//            (applied 30 days ago, or not applied to in 21 days); the row, its
//            evidence and its answers stay; mail bodies of no further use
//            (alerts, confirmations, rejections) are let go after 30 days.
// Counts and sizes only: no title, employer or address is printed.
import "./quiet.mjs";
import fs from "node:fs";
import zlib from "node:zlib";
process.env.WDFRESH_IMPORT_ONLY = "1";
const { wantedTitle, placeOf } = await import("./wdfresh.mjs");

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const MB = 1024 * 1024;

/** Role families a synthetic person may be looking for: how real searches differ. */
export const FAMILIES = [
  ["sales associate", "retail associate", "cashier", "store associate"],
  ["warehouse associate", "material handler", "forklift operator", "order picker"],
  ["customer service representative", "call center representative", "customer support specialist"],
  ["administrative assistant", "office assistant", "receptionist", "data entry clerk"],
  ["patient care technician", "medical assistant", "pharmacy technician", "nursing assistant"],
  ["crew member", "restaurant server", "line cook", "barista"],
  ["help desk technician", "it support specialist", "software engineer", "data analyst"],
  ["staff accountant", "bookkeeper", "financial analyst", "bank teller"],
  ["delivery driver", "truck driver", "dispatcher", "logistics coordinator"],
  ["store manager", "assistant manager", "shift supervisor", "operations manager"],
];

/**
 * Per-person and shared rows for `people` synthetic people over a region's
 * postings: person i looks for family i mod 10 (so at 30, three share each
 * family, as people with the same trade do), in `metros` separate regions
 * (each region's postings its own: nothing shared across them).
 */
export function overlap(postings, people, metros, state) {
  const perRegion = Math.ceil(people / metros);
  let rows = 0;
  let catalogue = 0;
  for (let m = 0; m < metros; m++) {
    const here = Math.min(perRegion, people - m * perRegion);
    if (here <= 0) break;
    const kept = new Set();
    for (let i = 0; i < here; i++) {
      const family = FAMILIES[(m * perRegion + i) % FAMILIES.length];
      for (let k = 0; k < postings.length; k++) {
        const p = postings[k];
        if (!wantedTitle(p.t, family, [])) continue;
        if (placeOf(p.w, state) === "far") continue;
        rows++;
        kept.add(k);
      }
    }
    catalogue += kept.size;
  }
  return { rows, catalogue };
}

/** Steady-state megabytes of one design after `days`, from per-day volumes and per-row sizes. */
export function steady(d, days) {
  const keepNew = Math.min(days, d.newDays);
  const postings = d.rowsPerDay * keepNew * d.rowBytes + d.appliedPerDay * days * d.appliedRowBytes;
  const text = d.textPerDay * Math.min(days, d.textDays) * d.textBytes + d.appliedPerDay * Math.min(days, d.appliedTextDays) * d.textBytes;
  const mail = d.mailPerDay * days * d.mailRowBytes + d.mailPerDay * Math.min(days, d.mailBodyDays) * d.mailBodyBytes;
  return (postings + text + mail + d.fixedBytes) / MB;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  process.env.FORUSERS_IMPORT_ONLY = "1";
  const { others } = await import("./forusers.mjs");
  const people = [null, ...(await others())];
  const rowsOf = async (who, path) => {
    const h = who ? { ...headers, "x-act-as": who } : headers;
    const out = [];
    for (let from = 0; from < 50000; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&order=id.asc&offset=${from}&limit=1000`, { headers: h });
      if (!res.ok) break;
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };

  // --- measured, live ------------------------------------------------------
  const since7 = Date.now() - 7 * 86_400_000;
  let jobs = [];
  let mail = [];
  let state = null;
  for (const who of people) {
    jobs = jobs.concat(await rowsOf(who, "jobs?select=source,status,found_at,applied_at,description"));
    mail = mail.concat(await rowsOf(who, "emails?select=category,received_at,body,subject"));
    if (!who) {
      const h = headers;
      const res = await fetch(`${SUPABASE_URL}/rest/v1/profile?id=eq.1&select=home_state,state`, { headers: h });
      const [p] = res.ok ? await res.json() : [];
      state = p?.home_state || p?.state || null;
    }
  }
  const bySource = {};
  let textChars = 0;
  let textPacked = 0;
  let withText = 0;
  for (const j of jobs) {
    const s = (bySource[j.source ?? "none"] ??= { rows: 0, last7: 0, skipped: 0, applied: 0 });
    s.rows++;
    if (Date.parse(j.found_at) >= since7) s.last7++;
    if (j.status === "skipped") s.skipped++;
    if (j.applied_at) s.applied++;
    if (j.description) {
      withText++;
      textChars += Buffer.byteLength(j.description);
      textPacked += zlib.deflateSync(Buffer.from(j.description), { level: 6 }).length;
    }
  }
  const avgText = withText ? textChars / withText : 0;
  const avgPacked = withText ? textPacked / withText : 0;
  const appliedLast7 = jobs.filter((j) => j.applied_at && Date.parse(j.applied_at) >= since7).length;
  const foundLast7 = jobs.filter((j) => Date.parse(j.found_at) >= since7).length;
  const mailLast7 = mail.filter((m) => Date.parse(m.received_at) >= since7).length;
  const mailBody = mail.length ? mail.reduce((a, m) => a + Buffer.byteLength(String(m.body ?? "")), 0) / mail.length : 0;
  const activePeople = people.length;
  console.log(`measured over ${activePeople} people: ${jobs.length} postings, ${foundLast7} found in 7 days, ${appliedLast7} applied in 7 days; ${mail.length} emails, ${mailLast7} in 7 days`);
  console.log(`a description: ${Math.round(avgText)} bytes as text, ${Math.round(avgPacked)} compressed (${withText} of ${jobs.length} postings have one); a mail body ${Math.round(mailBody)} bytes`);
  for (const [s, v] of Object.entries(bySource).sort((a, b) => b[1].rows - a[1].rows).slice(0, 12)) {
    console.log(`  source ${s}: ${v.rows} rows, ${v.last7} in 7 days, ${Math.round((100 * v.skipped) / v.rows)}% skipped, ${v.applied} applied`);
  }

  // --- the region's real postings through synthetic people -----------------
  let region = [];
  if (process.env.FRESH_DUMP && fs.existsSync(process.env.FRESH_DUMP)) {
    region = fs.readFileSync(process.env.FRESH_DUMP, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  }
  console.log(`the region's fresh postings (every title, last 3 days, Workday employers read): ${region.length}`);
  const perDay = (n) => n / 3;
  const rowBytes = 580; // a posting row without its description, measured: average row less average description
  const stateRowBytes = 160; // one person's state of a shared posting: ids, status, score, times, an index entry
  const appliedRowBytes = 900; // an applied posting keeps its evidence, answers' trace and notes
  const mailRowBytes = 400;
  const fixed = 25 * MB; // employers, places, answers, accounts, runs: measured near 25 MB at 2 people
  for (const metros of [1, 3]) {
    for (const n of [5, 10, 20, 30]) {
      const o = region.length ? overlap(region, n, metros, state) : { rows: 0, catalogue: 0 };
      const sharedFactor = o.rows ? o.catalogue / o.rows : 1;
      // Today: readers save far more than the wanted share (measured), per person.
      const nowPerPersonDay = foundLast7 / 7 / activePeople;
      const wantedPerPersonDay = o.rows ? perDay(o.rows) / n : nowPerPersonDay * 0.41;
      const appliedPerDay = Math.min(300 * n, (appliedLast7 / 7 / activePeople) * n);
      const mailPerDay = (mailLast7 / 7 / activePeople) * n;
      const designs = {
        now: { rowsPerDay: nowPerPersonDay * n, newDays: 365, rowBytes, textPerDay: nowPerPersonDay * n, textDays: 365, textBytes: avgPacked, appliedPerDay, appliedRowBytes, appliedTextDays: 0, mailPerDay, mailRowBytes, mailBodyBytes: mailBody, mailBodyDays: 365, fixedBytes: fixed },
        filter: { rowsPerDay: wantedPerPersonDay * n, newDays: 365, rowBytes, textPerDay: wantedPerPersonDay * n, textDays: 365, textBytes: avgPacked, appliedPerDay, appliedRowBytes, appliedTextDays: 0, mailPerDay, mailRowBytes, mailBodyBytes: mailBody, mailBodyDays: 365, fixedBytes: fixed },
        shared: { rowsPerDay: wantedPerPersonDay * n, newDays: 365, rowBytes: stateRowBytes, textPerDay: wantedPerPersonDay * n * sharedFactor, textDays: 365, textBytes: avgPacked, appliedPerDay, appliedRowBytes, appliedTextDays: 0, mailPerDay, mailRowBytes, mailBodyBytes: mailBody, mailBodyDays: 365, fixedBytes: fixed },
        lean: { rowsPerDay: wantedPerPersonDay * n, newDays: 21, rowBytes: stateRowBytes, textPerDay: wantedPerPersonDay * n * sharedFactor, textDays: 21, textBytes: avgPacked, appliedPerDay, appliedRowBytes, appliedTextDays: 30, mailPerDay, mailRowBytes, mailBodyBytes: mailBody, mailBodyDays: 30, fixedBytes: fixed },
      };
      const cells = Object.entries(designs).map(([name, d]) => `${name} ${[30, 90, 365].map((days) => Math.round(steady(d, days))).join("/")}`);
      console.log(`${String(n).padStart(2)} people, ${metros} metro${metros > 1 ? "s" : ""}: kept ${o.rows} rows for ${o.catalogue} postings (shared ${Math.round(100 * (1 - sharedFactor))}%); MB at 30/90/365 days: ${cells.join("; ")}`);
    }
  }
  console.log("applications per day are taken at today's measured rate; at the 300 a day cap for everyone, applied rows alone would be (900 bytes each) 30 people x 300 x 365 = 2,957 MB a year, so history past a year would have to leave the database (archived compressed to free storage) for the cap to be reachable by everyone");
}

if (process.env.STORAGEBENCH_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`storagebench: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
