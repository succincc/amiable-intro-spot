/**
 * What discovery beyond the known hiring systems found (discover.mjs), per
 * kind of source, over the last fourteen days: listed, set aside before any
 * page was fetched (and why), passed, the same job as another source's,
 * already in the queue, qualified, saved — and what it cost in requests and
 * in the database's allowance.
 *
 * What of it was genuinely additional (additional.mjs): of the postings
 * read, how many another source already held (in the queue, or on a board
 * a known-system reader reads for this person), how many were discovery's
 * own from an earlier round, how many were the same job twice in a round,
 * and how many nobody else had — and of those, how many this person could
 * want (title, age, type, place). Then, from the queue's own rows, what
 * became of what discovery saved: scored, at or above the person's bar,
 * applied, confirmed by the employer.
 *
 * Whether each kind of source may save, by the gate (discogate.mjs), with
 * what it lacks where it may not; and whether each run kept to the rules it
 * runs under (robots files, hosts never read, budgets), in counts.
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
import { CATALOGUE, tallySystems } from "./atsid.mjs";
import { allRows } from "./pages.mjs";
import { outcomes } from "./additional.mjs";
import { decideMode, gateFor, WHEN_VALIDATED } from "./discogate.mjs";
import { NOT_READ } from "./sysread.mjs";
import { speedOf } from "./discofocus.mjs";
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

/**
 * The same rounds added up for what was additional, per kind of source,
 * and for how each run kept to its rules. Pure.
 *
 *   by    kind -> { rounds, found, another_source, ours_already,
 *         twice_in_a_round, counted_before, additional,
 *         additional_eligible, asked, failed, not_there, refused, limited,
 *         unreadable, crashed, kb, sites: { where a site's reading ended: n } }
 *   run   { rounds with the run's own audit, violations, robots_asked,
 *         forbidden, unreachable, terms, over_budget, shared, redirects,
 *         max_per_host, stopped }
 */
export function additionalUp(rounds) {
  const by = {};
  const run = { audited: 0, violations: 0, robots_asked: 0, forbidden: 0, unreachable: 0, terms: 0, over_budget: 0, shared: 0, redirects: 0, max_per_host: 0, stopped: 0 };
  const n = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  for (const r of rounds ?? []) {
    // Each kind's count carries the run's own audit: the same for every kind of one round.
    const audit = Object.values(r.by_source ?? {}).map((t) => t?.run).find((a) => a && typeof a === "object");
    if (audit) {
      run.audited++;
      for (const k of ["violations", "robots_asked", "forbidden", "unreachable", "terms", "over_budget", "shared", "redirects"]) run[k] += n(audit[k]);
      run.max_per_host = Math.max(run.max_per_host, n(audit.max_per_host));
    }
    run.stopped += n(r.by_source?.stopped?.crashed);
    for (const [kind, t] of Object.entries(r.by_source ?? {})) {
      if (kind === "stopped" || !t || typeof t !== "object") continue;
      const b = (by[kind] ??= { rounds: 0, found: 0, another_source: 0, ours_already: 0, twice_in_a_round: 0, counted_before: 0, additional: 0, additional_eligible: 0, asked: 0, failed: 0, not_there: 0, refused: 0, limited: 0, unreadable: 0, crashed: 0, kb: 0, sites: {} });
      b.rounds++;
      b.found += n(t.postings);
      b.another_source += n(t.dup_source);
      b.ours_already += n(t.dup_own);
      b.twice_in_a_round += n(t.dup_round);
      b.counted_before += n(t.counted_before);
      b.additional += n(t.additional);
      b.additional_eligible += n(t.additional_eligible);
      b.asked += n(t.asked);
      b.failed += n(t.failed);
      b.not_there += n(t.missing);
      b.refused += n(t.refused);
      b.limited += n(t.limited);
      b.unreadable += n(t.unreadable);
      b.crashed += n(t.crashed);
      b.kb += n(t.kb);
      for (const [why, c] of Object.entries(t.sites ?? {})) b.sites[why] = (b.sites[why] ?? 0) + n(c);
    }
  }
  return { by, run };
}

/** The unplaced employers on a named system, split by whether anything here reads that system's list. Pure. */
export function byReader(known) {
  const read = [];
  const unread = [];
  for (const [name, count] of known ?? []) {
    const e = CATALOGUE.find((c) => c.name === name);
    if (e?.reader) read.push([name, count, e.reader]);
    else unread.push([name, count, NOT_READ[name] ?? (e ? "named only" : "not in the catalogue")]);
  }
  return { read, unread };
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
    rounds = await allRows(db, `discovery_rounds?started_at=gte.${encodeURIComponent(since)}&select=started_at,mode,ms,requests,not_modified,forbidden,kb,db_kb,qualified,saved,by_source,systems,unfamiliar&order=started_at.asc`, 5000);
  } catch (e) {
    console.log(`discovery: its rounds cannot be read yet (${String(e?.message ?? e).slice(0, 60)}); the migration 20261130120000 is not applied.`);
  }
  if (rounds) {
    const s = addUp(rounds);
    console.log(`discovery, 14 days: ${JSON.stringify(s.tot)}`);
    for (const [kind, t] of Object.entries(s.by)) {
      if (kind === "stopped") continue;
      const out = Object.entries(t.out).sort((a, b) => b[1] - a[1]).slice(0, 6);
      console.log(`  ${kind}: sources ${t.sources}, listed ${t.listed} (set aside before a page was fetched ${t.listed_out}), pages fetched ${t.fetched}, postings read ${t.postings}, eligible ${t.eligible}, the same job as another source's ${t.merged}, already held ${t.held}, qualified ${t.qualified}, saved ${t.saved}; set aside for ${JSON.stringify(out)}`);
    }
    console.log(`  systems named on employers' pages, by count: ${JSON.stringify(s.systems)}`);
    console.log(`  unfamiliar systems, by count (names kept in the person's rows): ${JSON.stringify(s.unfamiliar)}`);
    if (!rounds.length) console.log("  no round in fourteen days: discover.yml has not run for this person.");
    // What was additional, and what became of what was saved.
    const add = additionalUp(rounds);
    let saved = {};
    let speed = speedOf([], rounds);
    let bar = null;
    try {
      const [cfg] = (await db("search_config?select=auto_apply_score&limit=1")) ?? [];
      bar = cfg?.auto_apply_score ?? null;
      const mine = await allRows(db, `jobs?source=like.discover:*&found_at=gte.${encodeURIComponent(new Date(Date.now() - 30 * 86_400_000).toISOString())}&select=source,score,applied_at,confirmed_at,posted_at,found_at`, 20000);
      saved = outcomes(mine, bar);
      speed = speedOf(mine, rounds);
    } catch (e) {
      console.log(`  what became of what discovery saved: not read (${String(e?.message ?? e).slice(0, 60)})`);
    }
    console.log(`additional, 14 days, per kind of source (a posting is additional only where no other source holds the same job); then, of what was saved in 30 days, against the person's bar ${bar ?? "not set"}:`);
    for (const kind of new Set([...Object.keys(add.by), ...Object.keys(saved)])) {
      const b = add.by[kind] ?? { rounds: 0, found: 0, another_source: 0, ours_already: 0, twice_in_a_round: 0, counted_before: 0, additional: 0, additional_eligible: 0, asked: 0, failed: 0, not_there: 0, refused: 0, limited: 0, unreadable: 0, crashed: 0, kb: 0, sites: {} };
      const o = saved[kind] ?? { saved: 0, scored: 0, qualified: 0, applied: 0, confirmed: 0 };
      console.log(`  ${kind}: found ${b.found}; another source's already ${b.another_source}; the same job twice in a round ${b.twice_in_a_round}; ours from an earlier round ${b.ours_already}; counted on an earlier round ${b.counted_before}; additional ${b.additional}; additional and eligible ${b.additional_eligible}; saved ${o.saved}, scored ${o.scored}, additional and qualified (at or above the bar) ${o.qualified}, applied ${o.applied}, confirmed ${o.confirmed}`);
      console.log(`      asked of sites ${b.asked} (${b.kb} KB): failed ${b.failed}, not there ${b.not_there}, refused ${b.refused}, asked to slow down ${b.limited}, lists not readable ${b.unreadable}, readers stopped ${b.crashed}`);
      if (Object.keys(b.sites).length) console.log(`      where each site's reading ended: ${JSON.stringify(Object.fromEntries(Object.entries(b.sites).sort((x, y) => y[1] - x[1])))}`);
      const v = speed[kind] ?? { met_h: null, rounds: 0, posted_found_h: null, n_found: 0, found_applied_h: null, n_applied: 0 };
      console.log(`      how fast: an eligible posting's age when met, the rounds' median ${v.met_h ?? "-"} h over ${v.rounds} round(s) that recorded it; of what was saved, posted -> found median ${v.posted_found_h ?? "-"} h (n=${v.n_found}), found -> applied median ${v.found_applied_h ?? "-"} h (n=${v.n_applied})`);
    }
    if (!Object.keys(add.by).length) console.log("  nothing recorded yet by a run that counts it.");
    console.log(`the rules each run kept, 14 days: rounds with their own audit ${add.run.audited} of ${rounds.length}; addresses asked against a robots file ${add.run.violations}; robots files consulted ${add.run.robots_asked}; addresses left unasked because a robots file forbade them ${add.run.forbidden} (of those, the file could not be had ${add.run.unreachable}); hosts whose terms forbid programs, never asked ${add.run.terms}; left unasked over a budget ${add.run.over_budget}; answered from another person's round ${add.run.shared}; redirects followed, each site's file asked first ${add.run.redirects}; most requests at once to a host ${add.run.max_per_host}; runs stopped by an error ${add.run.stopped}`);
    // Whether each kind may save, by the gate, and what the next scheduled run does.
    const gate = gateFor(rounds);
    const next = decideMode({ asked: "auto", gate });
    for (const [kind, v] of Object.entries(gate.kinds)) console.log(`  gate, ${kind}: ${v.pass ? "passes" : "does not pass"}${v.saving ? " (saving)" : ""} over ${v.rounds} round(s): eligible ${v.eligible}, asked ${v.asked}, failures ${Math.round(v.fail_share * 100)}%${v.why.length ? `; lacks ${JSON.stringify(v.why)}` : ""}`);
    console.log(`  the next scheduled run: ${next.mode === "save" ? `saves for ${JSON.stringify(next.saves)}` : "reports only"} (${next.why}); the shipped setting is "${WHEN_VALIDATED}" (discogate.mjs), the off switch is DISCOVER_SAVE=false`);
  }
  // Where the unplaced employers stand, from the resolver's notes.
  try {
    const failed = await allRows(db, "company_candidates?status=eq.failed&select=note,resolved_url,careers_url", 20000);
    const t = tallySystems(failed);
    console.log(`unplaced employers: ${failed.length}; why: ${JSON.stringify(t.reasons)}`);
    console.log(`  on a known system with no reader, by count: ${JSON.stringify(t.known)}`);
    const split = byReader(t.known);
    console.log(`      of those, on a system something here reads: ${JSON.stringify(split.read.map(([name, count, reader]) => [name, count, reader]))}`);
    console.log(`      on a system named and not read, and why: ${JSON.stringify(split.unread)}`);
    console.log(`  on an unfamiliar system, by count: ${JSON.stringify(t.unfamiliar)}`);
  } catch (e) {
    console.log(`unplaced employers: not read (${String(e?.message ?? e).slice(0, 60)})`);
  }
}

if (process.env.DISCOREPORT_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`discoreport: ${String(e?.message ?? e).slice(0, 100)}`); process.exit(1); });
