// How fast postings are found, per hiring system, and what the finding
// costs: the evidence for the quick reader (quick.mjs).
//
//   node forusers.mjs discospeed.mjs        (DISCOSPEED_DAYS, default 14)
//
// From each person's own postings:
//   posted -> found, per system, for postings found within 48 h of going up,
//   before the quick reader's first run and after it, with how many; and
//   how the system dates its postings: in whole days (Workday's "Posted
//   Today", whose hours say nothing), at midnight (a date only), or to the
//   minute. Only to-the-minute dates measure the wait itself.
//   Each employer's relevant postings a week (saved for the person over 28
//   days) and qualified ones (at or above the person's bar): how many
//   employers post often enough to be read every hour.
//
// From the quick reader's own rows (discovery_sweeps, the owner's):
//   runs and their spacing, requests a run, employers read and left for the
//   next run, validators sent and "not modified" answers (the conditional
//   hit rate), answers asking to wait, per system; and, for each posting new
//   to the reader, where its time went: waiting for our next read, or the
//   system showing it late (see cadence.mjs splitLatency).
//
// Reads only; counts and hours only. No employer, title or address.
import "./quiet.mjs";
import { DAY, gapH, median, quantile, share, signedIn, since, spread } from "./reporting.mjs";

const HOUR = 3_600_000;
const FRESH_H = 48;

/** How a posting's date was given: "days" (whole days back from when it was read), "date" (midnight), "exact", or "undated". */
export function precisionOf(job) {
  const posted = Date.parse(job?.posted_at ?? "");
  const found = Date.parse(job?.found_at ?? "");
  if (!Number.isFinite(posted)) return "undated";
  const sys = String(job?.ats ?? job?.source ?? "");
  if (sys === "workday") return "days";
  const d = new Date(posted);
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) return "date";
  if (Number.isFinite(found)) {
    const days = (found - posted) / DAY;
    if (days >= 0.5 && Math.abs(days - Math.round(days)) * 24 < 0.1) return "days";
  }
  return "exact";
}

/** The report's lines. Pure, so it is tested. */
export function report({ jobs, sweeps, bar = null, now = Date.now(), days = 14 }) {
  const lines = [];
  const b = bar === null || bar === undefined || bar === "" || !Number.isFinite(Number(bar)) ? null : Number(bar);
  const rows = (sweeps ?? []).filter((s) => Number.isFinite(Date.parse(s.started_at ?? ""))).sort((a, c) => Date.parse(a.started_at) - Date.parse(c.started_at));
  const firstQuick = rows.length ? Date.parse(rows[0].started_at) : null;
  const inWin = (t) => Number.isFinite(t) && now - t <= days * DAY && t <= now;
  const sys = (j) => String(j.ats ?? j.source ?? "unknown");
  lines.push(`discovery speed, ${days} days: posted -> found for postings found within ${FRESH_H} h of going up, per system; ${firstQuick === null ? "the quick reader has not run yet (no rows)" : `split at the quick reader's first run, ${Math.round((now - firstQuick) / HOUR)} h ago`}`);
  const by = {};
  for (const j of jobs ?? []) {
    const found = Date.parse(j.found_at ?? "");
    if (!inWin(found)) continue;
    const s = (by[sys(j)] ??= { n: 0, kinds: {}, before: [], after: [], exactBefore: [], exactAfter: [] });
    s.n++;
    const kind = precisionOf(j);
    s.kinds[kind] = (s.kinds[kind] ?? 0) + 1;
    const posted = Date.parse(j.posted_at ?? "");
    if (!Number.isFinite(posted)) continue;
    const h = gapH(posted, found);
    if (!(h >= -1 && h <= FRESH_H)) continue;
    const after = firstQuick !== null && found >= firstQuick;
    (after ? s.after : s.before).push(Math.max(0, h));
    if (kind === "exact") (after ? s.exactAfter : s.exactBefore).push(Math.max(0, h));
  }
  if (!Object.keys(by).length) lines.push("  none found in the window");
  for (const [name, s] of Object.entries(by).sort((x, y) => y[1].n - x[1].n)) {
    const kinds = Object.entries(s.kinds).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${share(v, s.n)}`).join(", ");
    lines.push(`  ${name}: ${s.n} found; dated ${kinds}`);
    lines.push(`    posted -> found, every date: before ${spread(s.before)}; after ${spread(s.after)}`);
    if (s.exactBefore.length + s.exactAfter.length) lines.push(`    posted -> found, dated to the minute only: before ${spread(s.exactBefore)}; after ${spread(s.exactAfter)}`);
    else if (s.kinds.days) lines.push("    dated in whole days only: the hours above are the date's rounding, not the wait (see the quick reader's samples below)");
  }
  // How often each employer has something for this person.
  {
    const per = new Map();
    for (const j of jobs ?? []) {
      const found = Date.parse(j.found_at ?? "");
      if (!(Number.isFinite(found) && now - found <= 28 * DAY && found <= now) || !j.company) continue;
      const k = `${sys(j)}|${String(j.company).trim().toLowerCase()}`;
      const e = per.get(k) ?? { saved: 0, qualified: 0 };
      e.saved++;
      if (b !== null && Number(j.score) >= b) e.qualified++;
      per.set(k, e);
    }
    const weekly = [...per.values()].map((e) => e.saved / 4);
    const band = (xs) => `${xs.filter((x) => x >= 4).length} at four or more a week, ${xs.filter((x) => x >= 1 && x < 4).length} at one to four, ${xs.filter((x) => x < 1).length} under one`;
    lines.push(`  employers with something saved for this person in 28 days: ${per.size}; relevant postings a week each: median ${median(weekly)?.toFixed(2) ?? "-"}, p90 ${quantile(weekly, 0.9)?.toFixed(2) ?? "-"}; ${band(weekly)}`);
    if (b !== null) {
      const q = [...per.values()].map((e) => e.qualified / 4).filter((x) => x > 0);
      lines.push(`    with something qualified (at or above the bar ${b}): ${q.length}; qualified a week each: median ${median(q)?.toFixed(2) ?? "-"}; ${band(q)}`);
    }
  }
  // The quick reader's own rows.
  const recent = rows.filter((s) => inWin(Date.parse(s.started_at)));
  if (!recent.length) {
    lines.push(`quick reader, ${days} days: no rows${sweeps === null ? " (the table cannot be read: not there yet, or not this person's)" : " (none recorded in the window for this person: the quick reader's rows are written under the owner, one a run)"}`);
    return lines;
  }
  const starts = recent.map((s) => Date.parse(s.started_at));
  const spacing = starts.slice(1).map((t, i) => (t - starts[i]) / HOUR);
  const sum = (k) => recent.reduce((a, s) => a + (Number(s[k]) || 0), 0);
  const per = (k) => recent.map((s) => Number(s[k]) || 0);
  lines.push(`quick reader, ${days} days: ${recent.length} runs (${recent.filter((s) => s.cold).length} cold), every ${spread(spacing)}; run time ${spread(recent.map((s) => (Number(s.ms) || 0) / HOUR))}`);
  lines.push(`  a run: requests median ${median(per("requests"))}, p90 ${quantile(per("requests"), 0.9)}; employers read median ${median(per("read"))} of ${median(per("employers"))} (due ${median(per("due"))}, left for the next run ${median(per("deferred"))})`);
  lines.push(`  validators sent ${sum("conditional")} times; answered "not modified" ${share(sum("not_modified"), sum("conditional"))} of them (${share(sum("not_modified"), sum("requests"))} of all requests); asked to wait ${sum("limited")}; failed ${sum("errors")}; saved ${sum("saved")} postings in all`);
  const sysTally = {};
  for (const s of recent) for (const [name, t] of Object.entries(s.by_system ?? {})) {
    const x = (sysTally[name] ??= { employers: 0, requests: 0, conditional: 0, not_modified: 0, limited: 0, errors: 0, refused: 0, new: 0, relevant: 0, saved: 0 });
    for (const k of Object.keys(x)) x[k] += Number(t?.[k]) || 0;
  }
  for (const [name, t] of Object.entries(sysTally).sort((x, y) => y[1].requests - x[1].requests)) {
    lines.push(`  ${name}: ${t.employers} reads, ${t.requests} requests (${t.employers ? (t.requests / t.employers).toFixed(2) : "-"} a read); not modified ${share(t.not_modified, t.conditional)} of conditional; asked to wait ${t.limited}; failed ${t.errors}; refused ${t.refused}; new ${t.new} (relevant ${t.relevant}), saved ${t.saved}`);
  }
  // Where the time went, from the samples: [system, precision, wait, late, gap, days, relevant].
  const groups = {};
  for (const s of recent) for (const x of Array.isArray(s.samples) ? s.samples : []) {
    if (!Array.isArray(x)) continue;
    const [name, prec, wait, late, gap, d, rel] = x;
    const g = (groups[`${name} (${prec === "exact" ? "dated to the minute" : prec === "days" ? "dated in whole days" : `dated: ${prec}`})`] ??= { wait: [], late: [], lateN: 0, gap: [], n: 0, rel: 0, back: 0, backOf: 0 });
    g.n++;
    if (rel) g.rel++;
    if (Number.isFinite(wait)) g.wait.push(wait);
    if (Number.isFinite(gap)) g.gap.push(gap);
    if (Number.isFinite(late)) { g.late.push(late); if (late > 0.05) g.lateN++; }
    if (prec === "days" && Number.isFinite(gap) && gap <= 24) { g.backOf++; if (Number(d) >= 2) g.back++; }
  }
  lines.push("  where the time went, postings new to the reader (all titles; relevant ones counted apart):");
  if (!Object.keys(groups).length) lines.push("    no new postings in the window");
  for (const [name, g] of Object.entries(groups).sort((x, y) => y[1].n - x[1].n)) {
    if (name.includes("whole days")) {
      lines.push(`    ${name}: ${g.n} (relevant ${g.rel}); our wait at most the gap since the read before: ${spread(g.gap)}; dated two or more days back though a read within the day before did not show it: ${share(g.back, g.backOf)} (the system showing it late)`);
    } else {
      lines.push(`    ${name}: ${g.n} (relevant ${g.rel}); our wait ${spread(g.wait)}; shown late by the system ${share(g.lateN, g.late.length)}, by ${spread(g.late.filter((h) => h > 0.05))}`);
    }
  }
  const last = recent[recent.length - 1];
  lines.push(`  employers by hours between reads, last run: ${JSON.stringify(last.tiers ?? {})}`);
  return lines;
}

async function main() {
  const days = Math.max(1, Math.min(30, Number(process.env.DISCOSPEED_DAYS || 14) || 14));
  const { all, rows } = await signedIn();
  const jobs = await all(`jobs?select=ats,source,company,posted_at,found_at,score&found_at=gte.${since(Math.max(days, 28))}&order=id.asc`);
  if (!jobs) throw new Error("the postings cannot be read");
  const sweeps = await all(`discovery_sweeps?select=started_at,ms,people,employers,due,read,deferred,requests,conditional,not_modified,limited,errors,saved,cold,by_system,tiers,samples&started_at=gte.${since(days)}&order=started_at.asc`);
  const [cfg] = (await rows("search_config?select=auto_apply_score&limit=1")) ?? [];
  for (const line of report({ jobs, sweeps, bar: cfg?.auto_apply_score, days })) console.log(line);
}

if (process.argv[1]?.endsWith("discospeed.mjs")) main().catch((e) => { console.error(`discospeed: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
