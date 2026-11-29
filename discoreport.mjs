/**
 * What discovery beyond the known hiring systems found (discover.mjs), per
 * kind of source, over the last fourteen days: listed, set aside before any
 * page was fetched (and why), passed, the same job as another source's,
 * already in the queue, qualified, saved — and what it cost in requests and
 * in the database's allowance.
 *
 * And where the employers nothing could place stand: of the employers the
 * resolver failed on, how many sit on each known system with no reader,
 * how many on an unfamiliar one, and why the rest failed (atsid.mjs's
 * tallySystems, from the resolver's own notes). The names of unfamiliar
 * systems are struck out of this public log by quiet.mjs; they are in the
 * person's own discovery_rounds rows and company_candidates notes.
 *
 *   node forusers.mjs discoreport.mjs
 *
 * Counts only.
 */
import { guardLogs } from "./quiet.mjs";
import { tallySystems } from "./atsid.mjs";
import { allRows } from "./pages.mjs";
guardLogs();

/** The fourteen days' rounds added up, per kind of source. Pure. */
export function addUp(rounds) {
  const by = {};
  const systems = {};
  const unfamiliar = {};
  const tot = { rounds: 0, report: 0, save: 0, requests: 0, not_modified: 0, forbidden: 0, kb: 0, db_kb: 0, qualified: 0, saved: 0, minutes: 0 };
  for (const r of rounds ?? []) {
    tot.rounds++;
    tot[r.mode === "save" ? "save" : "report"]++;
    for (const k of ["requests", "not_modified", "forbidden", "kb", "db_kb", "qualified", "saved"]) tot[k] += Number(r[k] ?? 0);
    tot.minutes += Number(r.ms ?? 0) / 60_000;
    for (const [kind, t] of Object.entries(r.by_source ?? {})) {
      const b = (by[kind] ??= { sources: 0, listed: 0, listed_out: 0, fetched: 0, postings: 0, eligible: 0, merged: 0, held: 0, qualified: 0, saved: 0, out: {} });
      for (const k of Object.keys(b)) if (k !== "out") b[k] += Number(t?.[k] ?? 0);
      for (const [why, n] of Object.entries(t?.out ?? {})) b.out[why] = (b.out[why] ?? 0) + Number(n);
    }
    for (const [k, n] of Object.entries(r.systems ?? {})) systems[k] = (systems[k] ?? 0) + Number(n);
    for (const [k, n] of Object.entries(r.unfamiliar ?? {})) unfamiliar[k] = (unfamiliar[k] ?? 0) + Number(n);
  }
  tot.minutes = Math.round(tot.minutes);
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
  return { tot, by, systems: top(systems, 15), unfamiliar: top(unfamiliar, 15) };
}

async function main() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const token = (await sign.json()).access_token;
  const db = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  let rounds = null;
  try {
    rounds = await allRows(db, `discovery_rounds?started_at=gte.${encodeURIComponent(since)}&select=mode,ms,requests,not_modified,forbidden,kb,db_kb,qualified,saved,by_source,systems,unfamiliar&order=started_at.asc`, 5000);
  } catch (e) {
    console.log(`discovery: its rounds cannot be read yet (${String(e?.message ?? e).slice(0, 60)}); the migration 20261130120000 is not applied.`);
  }
  if (rounds) {
    const s = addUp(rounds);
    console.log(`discovery, 14 days: ${JSON.stringify(s.tot)}`);
    for (const [kind, t] of Object.entries(s.by)) {
      const out = Object.entries(t.out).sort((a, b) => b[1] - a[1]).slice(0, 6);
      console.log(`  ${kind}: sources ${t.sources}, listed ${t.listed} (set aside before a page was fetched ${t.listed_out}), pages fetched ${t.fetched}, postings read ${t.postings}, eligible ${t.eligible}, the same job as another source's ${t.merged}, already held ${t.held}, qualified ${t.qualified}, saved ${t.saved}; set aside for ${JSON.stringify(out)}`);
    }
    console.log(`  systems named on employers' pages, by count: ${JSON.stringify(s.systems)}`);
    console.log(`  unfamiliar systems, by count (names kept in the person's rows): ${JSON.stringify(s.unfamiliar)}`);
    if (!rounds.length) console.log("  no round in fourteen days: discover.yml has not run for this person.");
  }
  // Where the unplaced employers stand, from the resolver's notes.
  try {
    const failed = await allRows(db, "company_candidates?status=eq.failed&select=note,resolved_url,careers_url", 20000);
    const t = tallySystems(failed);
    console.log(`unplaced employers: ${failed.length}; why: ${JSON.stringify(t.reasons)}`);
    console.log(`  on a known system with no reader, by count: ${JSON.stringify(t.known)}`);
    console.log(`  on an unfamiliar system, by count: ${JSON.stringify(t.unfamiliar)}`);
  } catch (e) {
    console.log(`unplaced employers: not read (${String(e?.message ?? e).slice(0, 60)})`);
  }
}

if (process.env.DISCOREPORT_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`discoreport: ${String(e?.message ?? e).slice(0, 100)}`); process.exit(1); });
