/**
 * Which recruitment systems this program covers, and how far, in three
 * tiers, worked out from the code itself and from evidence, never written
 * by hand:
 *
 *   1  recognised only     atsid.mjs names it on an employer's page
 *   2  working reader      a program here reads its postings (which one)
 *   3  working application an application has gone through on it: a
 *      workflow            selftest form on which the engine's application
 *                          is sent, or applications sent in production
 *
 * For every system in atsid.mjs's catalogue:
 *   - the reader, from the catalogue (and what sysread.mjs says of the
 *     ones it reads, or why a system named is not read);
 *   - the reader's evidence: a made-up answer it is checked against
 *     (loadtest/discover/sys-<name>.*), the unit checks that load its
 *     module, and postings found in production;
 *   - the application path: the functions apply.mjs has for the system by
 *     name, or the general form engine;
 *   - the application's evidence: selftest cases for the system whose right
 *     ending is "sent" (a case that says its own right ending is something
 *     else, such as a sign-in set out for the person, is not one), and
 *     applications sent and confirmed in production.
 *
 * Production numbers in the written table are a dated copy of what the
 * public verify run printed (docs/coverage-evidence.json says which run);
 * run with a person's database behind it, this prints the same per tier
 * from their own rows as they stand.
 *
 *   node coverage.mjs                  the table (markdown)
 *   node coverage.mjs write            writes it into docs/COVERAGE.md
 *   node coverage.mjs check            fails where docs/COVERAGE.md is not what the code says
 *   node forusers.mjs coverage.mjs     per person: postings found, tried, sent and confirmed per tier (counts only)
 */
import { guardLogs } from "./quiet.mjs";
import fs from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CATALOGUE } from "./atsid.mjs";
import { READERS, NOT_READ } from "./sysread.mjs";
import { NEVER_READ } from "./terms.mjs";
import { allRows } from "./pages.mjs";
guardLogs();

const HERE = new URL("./", import.meta.url);
const read = (f) => { try { return fs.readFileSync(new URL(f, HERE), "utf8"); } catch { return ""; } };

/** The key a system's name is looked for by in function names: letters only. */
const keyOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, "");

/** The functions a source has for a system by name: the name, then a capital or the end ("workdaySigning", never "leverage"). */
export function ownFunctions(source, name) {
  const key = keyOf(name);
  if (key.length < 3) return [];
  const out = [];
  for (const m of String(source).matchAll(/^(?:export )?(?:async )?function (\w+)\(/gm)) {
    const fn = m[1];
    if (!fn.toLowerCase().startsWith(key)) continue;
    const next = fn[key.length];
    if (next === undefined || /[A-Z0-9_]/.test(next)) out.push(fn);
  }
  return out;
}

/**
 * Selftest cases by system: { system: { sent: [names], other: [names] } }.
 * A case is a system's when its job says so (`ats: "…"`); its right ending
 * is "sent" unless it gives its own (`expect:`).
 */
export function selftestCases(source) {
  const by = {};
  const text = String(source);
  const starts = [...text.matchAll(/^\s*name: "((?:[^"\\]|\\.)*)",?\s*$/gm)].map((m) => ({ at: m.index, name: m[1] }));
  starts.forEach((s, i) => {
    const block = text.slice(s.at, starts[i + 1]?.at ?? text.length);
    const ats = block.match(/\bjob: \{[^\n]*?\bats: "([a-z]+)"/)?.[1] ?? block.match(/^\s*ats: "([a-z]+)",?\s*$/m)?.[1];
    if (!ats) return;
    const own = /^\s*expect: /m.test(block);
    const b = (by[ats] ??= { sent: [], other: [] });
    (own ? b.other : b.sent).push(s.name);
  });
  return by;
}

/**
 * The rows of the table. Pure: everything it reads is handed in.
 *
 *   catalogue   atsid.mjs's
 *   readers     sysread.mjs's READERS; notRead its NOT_READ
 *   apply       apply.mjs's text; selftest selftest.mjs's
 *   unit        unit.mjs's text (which modules its checks load)
 *   fixtures    the names of the files in loadtest/discover
 *   evidence    { systems: { name: { found, tried, sent, confirmed } } }
 */
export function coverageRows({ catalogue = CATALOGUE, readers = READERS, notRead = NOT_READ, apply = "", selftest = "", unit = "", fixtures = [], evidence = {} } = {}) {
  const cases = selftestCases(selftest);
  const rows = [];
  for (const e of catalogue) {
    const key = keyOf(e.name);
    const prod = evidence.systems?.[e.name] ?? null;
    const never = NEVER_READ.some(([who]) => who === e.name);
    const mine = readers[e.name] ?? null;
    const fix = fixtures.filter((f) => f.startsWith(`sys-${key}`)).sort();
    const loaded = e.reader && /\.mjs$/.test(e.reader) ? new RegExp(`import\\("\\./${e.reader.replace(".", "\\.")}"\\)`).test(unit) : false;
    const fns = ownFunctions(apply, e.name);
    const sent = cases[key]?.sent ?? [];
    const other = cases[key]?.other ?? [];
    const sends = prod?.sent ?? 0;
    const tier = sent.length || sends > 0 ? 3 : e.reader ? 2 : 1;
    rows.push({
      system: e.name, who: e.kind, tier,
      reader: e.reader ?? null,
      reads: mine ? `${mine.says} (counts as ${mine.kind.replace(/_/g, " ")})` : e.reader ? null : never ? "never read: its terms forbid programs" : notRead[e.name] ?? notRead[`${e.name} (enterprise)`] ?? null,
      reader_note: mine && notRead[`${e.name} (enterprise)`] ? `enterprise: ${notRead[`${e.name} (enterprise)`]}` : null,
      reader_evidence: { fixtures: fix, unit_loads_it: loaded, found: prod?.found ?? 0, seen: !!prod },
      path: fns.length ? { own: fns.length, names: fns.slice(0, 3) } : sent.length || (prod?.tried ?? 0) > 0 ? { own: 0, general: true } : null,
      apply_evidence: { selftest_sent: sent.length, selftest_other: other.length, tried: prod?.tried ?? 0, sent: sends, confirmed: prod?.confirmed ?? 0 },
    });
  }
  // Employers on no named system: their own form, read from their own site.
  const none = evidence.systems?.["none (own site or board)"] ?? null;
  rows.push({
    system: "no system named (the employer's own form)", who: "any", tier: (cases.none?.sent.length ?? 0) || (none?.sent ?? 0) > 0 ? 3 : 2,
    reader: "jobposting.mjs, discover.mjs", reads: "the employer's own pages: their map and JobPosting data", reader_note: null,
    reader_evidence: { fixtures: fixtures.filter((f) => /^alpha-(careers|job-10421|jobs-sitemap)/.test(f)).sort(), unit_loads_it: /import\("\.\/discover\.mjs"\)/.test(unit), found: none?.found ?? 0, seen: !!none },
    path: { own: 0, general: true },
    apply_evidence: { selftest_sent: cases.none?.sent.length ?? 0, selftest_other: cases.none?.other.length ?? 0, tried: none?.tried ?? 0, sent: none?.sent ?? 0, confirmed: none?.confirmed ?? 0 },
  });
  return rows;
}

const TIER = { 1: "1 recognised only", 2: "2 working reader", 3: "3 working application" };

/** The table as markdown, with what it was made from said above it. */
export function coverageMarkdown(rows, evidence = {}) {
  const lines = [];
  const count = (t) => rows.filter((r) => r.tier === t).length;
  const read = rows.filter((r) => r.tier === 2);
  const seen = read.filter((r) => r.reader_evidence.found > 0).length;
  lines.push(`${rows.length} systems: ${count(3)} with a working application workflow, ${count(2)} with a reader and no application proven (${seen} of them seen finding postings in production, ${read.length - seen} checked against made-up answers only), ${count(1)} recognised only.`);
  lines.push("");
  lines.push(`Production numbers: ${evidence.source ?? "none on file"}${evidence.as_of ? `, as of ${evidence.as_of}` : ""}${evidence.people ? `, ${evidence.people} people together, ${evidence.window ?? "30 days"}` : ""}. A reader or a path with no production number has not been seen working in production.`);
  lines.push("");
  lines.push("| System | Mostly run by | Tier | Reader | What it reads, or why it is not read | Reader evidence | Application path | Application evidence |");
  lines.push("|---|---|---|---|---|---|---|---|");
  const order = [...rows].sort((a, b) => b.tier - a.tier || b.apply_evidence.sent - a.apply_evidence.sent || b.reader_evidence.found - a.reader_evidence.found || (a.system < b.system ? -1 : 1));
  for (const r of order) {
    const re = r.reader_evidence;
    const ae = r.apply_evidence;
    const readerEv = [re.fixtures.length ? `fixture ${re.fixtures.map((f) => `\`${f}\``).join(", ")}` : null, re.unit_loads_it ? "unit checks load it" : null, re.seen ? `production: ${re.found} found` : "production: none yet"].filter(Boolean).join("; ");
    const path = !r.path ? "none proven" : r.path.own ? `\`apply.mjs\`: ${r.path.own} function(s) of its own (${r.path.names.map((n) => `\`${n}\``).join(", ")}${r.path.own > 3 ? ", …" : ""})` : "the general form engine (`apply.mjs`, `formkit.mjs`)";
    const applyEv = [ae.selftest_sent ? `selftest: ${ae.selftest_sent} form(s) sent` : null, ae.selftest_other ? `selftest: ${ae.selftest_other} form(s) that end with the person, not a send` : null, re.seen ? `production: ${ae.tried} tried, ${ae.sent} sent, ${ae.confirmed} confirmed` : "production: none yet"].filter(Boolean).join("; ");
    const tier = r.tier === 2 && !(re.found > 0) ? "2 reader, not yet seen working in production" : TIER[r.tier];
    lines.push(`| ${r.system} | ${r.who} | ${tier} | ${r.reader ? `\`${r.reader}\`` : "none"} | ${[r.reads, r.reader_note].filter(Boolean).join("; ") || (r.reader ? "its public list of postings" : "named only")} | ${r.reader ? readerEv : re.seen ? `production: ${re.found} found` : "none"} | ${path} | ${applyEv} |`);
  }
  return lines.join("\n");
}

const BEGIN = "<!-- coverage:begin (written by coverage.mjs; do not edit by hand) -->";
const END = "<!-- coverage:end -->";

/** A document with the table put between its marks. */
export function embed(doc, table) {
  const a = doc.indexOf(BEGIN);
  const b = doc.indexOf(END);
  if (a < 0 || b < a) return `${doc.replace(/\s*$/, "")}\n\n${BEGIN}\n${table}\n${END}\n`;
  return `${doc.slice(0, a)}${BEGIN}\n${table}\n${doc.slice(b)}`;
}

/** The rows from this checkout's own files. */
export function rowsFromHere() {
  let evidence = {};
  try { evidence = JSON.parse(read("docs/coverage-evidence.json") || "{}"); } catch { /* none on file */ }
  let fixtures = [];
  try { fixtures = fs.readdirSync(new URL("loadtest/discover/", HERE)); } catch { /* none */ }
  return { rows: coverageRows({ apply: read("apply.mjs"), selftest: read("selftest.mjs"), unit: read("unit.mjs"), fixtures, evidence }), evidence };
}

/**
 * A person's own rows per tier: { tier: { systems, found, tried, sent,
 * confirmed } } and per system, from the queue ({ ats, attempts,
 * applied_at, confirmed_at }). A system with applications sent for this
 * person counts in tier 3 here whatever the written table says. Pure.
 */
export function tiersFromJobs(rows, jobs) {
  const tierOf = new Map(rows.map((r) => [r.system, r.tier]));
  const by = {};
  for (const j of jobs ?? []) {
    const k = j.ats && tierOf.has(j.ats) ? j.ats : j.ats ? `${j.ats} (not in the catalogue)` : "no system named (the employer's own form)";
    const t = (by[k] ??= { found: 0, tried: 0, sent: 0, confirmed: 0 });
    t.found++;
    if ((j.attempts ?? 0) > 0 || j.applied_at) t.tried++;
    if (j.applied_at) t.sent++;
    if (j.confirmed_at) t.confirmed++;
  }
  const tiers = { 1: { systems: 0, found: 0, tried: 0, sent: 0, confirmed: 0 }, 2: { systems: 0, found: 0, tried: 0, sent: 0, confirmed: 0 }, 3: { systems: 0, found: 0, tried: 0, sent: 0, confirmed: 0 } };
  const systems = [];
  for (const [k, t] of Object.entries(by)) {
    const written = tierOf.get(k) ?? 1;
    const tier = t.sent > 0 ? 3 : written;
    tiers[tier].systems++;
    for (const f of ["found", "tried", "sent", "confirmed"]) tiers[tier][f] += t[f];
    systems.push([k, tier, written, t]);
  }
  systems.sort((a, b) => b[1] - a[1] || b[3].sent - a[3].sent || b[3].found - a[3].found);
  return { tiers, systems };
}

async function report() {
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
  const { rows } = rowsFromHere();
  const count = (t) => rows.filter((r) => r.tier === t).length;
  console.log(`coverage, from the code: ${rows.length} systems; tier 3 (working application workflow) ${count(3)}, tier 2 (a reader, no application proven) ${count(2)}, tier 1 (recognised only) ${count(1)}`);
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const jobs = await allRows(db, `jobs?found_at=gte.${encodeURIComponent(since)}&select=ats,attempts,applied_at,confirmed_at`, 60000);
  const got = tiersFromJobs(rows, jobs);
  console.log(`coverage, this person's postings found in 30 days, per tier: ${JSON.stringify(got.tiers)}`);
  for (const [name, tier, written, t] of got.systems) console.log(`  tier ${tier}${tier !== written ? ` (written as ${written}: sent here)` : ""}, ${name}: found ${t.found}, tried ${t.tried}, sent ${t.sent}, confirmed ${t.confirmed}`);
  const quiet = rows.filter((r) => r.reader && CATALOGUE.some((e) => e.name === r.system) && !got.systems.some(([n]) => n === r.system)).map((r) => r.system);
  console.log(`  systems with a reader and no posting found for this person in 30 days: ${quiet.length} ${JSON.stringify(quiet)}`);
}

const startedHere = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (startedHere && process.env.COVERAGE_IMPORT_ONLY !== "1") {
  const what = process.argv[2] ?? (process.env.SUPABASE_URL && process.env.APPLYPILOT_EMAIL ? "report" : "table");
  if (what === "report") report().catch((e) => { console.error(`coverage: ${String(e?.message ?? e).slice(0, 100)}`); process.exit(1); });
  else {
    const { rows, evidence } = rowsFromHere();
    const table = coverageMarkdown(rows, evidence);
    const file = new URL("docs/COVERAGE.md", HERE);
    if (what === "write") {
      fs.writeFileSync(file, embed(read("docs/COVERAGE.md"), table));
      console.log(`coverage: table of ${rows.length} systems written.`);
    } else if (what === "check") {
      const same = read("docs/COVERAGE.md") === embed(read("docs/COVERAGE.md"), table) && read("docs/COVERAGE.md").includes(BEGIN);
      console.log(same ? "coverage: the written table is what the code says." : "coverage: the written table is not what the code says; run: node coverage.mjs write");
      if (!same) process.exit(1);
    } else process.stdout.write(`${table}\n`);
  }
}
