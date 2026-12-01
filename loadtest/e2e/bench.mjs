// SYNTHETIC benchmark of the applying engine at several sizes, on the
// end-to-end stack (stack.mjs: the production structure on a throwaway
// Postgres, the real PostgREST, a stand-in sign-in, mock employers, the real
// engine under forusers.mjs). Every model provider answers 429 (netguard.mjs,
// as an exhausted free quota does), so every answer is the deterministic one.
//
// Per size, one round for everyone, measured:
//   round seconds, applications per minute, CPU seconds (the round's whole
//   process tree, from the kernel's own account of reaped children), peak
//   memory of the round's process tree, database growth (rows and bytes,
//   per person), what the appliers said they spent (model questions, PDFs,
//   browser windows), the phases of each application (phases.mjs lines,
//   medians across the people's appliers), and the employers' own record
//   against the database's (sent once, none twice, none with another
//   person's details).
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/bench.mjs [sizes] [per]
//
// Counts and seconds only: this output is public. What it does NOT say:
// anything about real employers' forms, real models, real interview rates.
import fs from "node:fs";
import os from "node:os";
import { psql, stack, round, check, stopAll, processTable, descendants } from "./stack.mjs";

const SIZES = (process.argv[2] || "1,5,10,20,30").split(",").map(Number).filter((n) => n > 0);
const PER = Number(process.argv[3] || 6);

/** This process's reaped children's CPU, in seconds (utime+stime of every waited-for descendant). */
export function childCpuSeconds(stat = fs.readFileSync("/proc/self/stat", "utf8")) {
  const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  // Fields 16 and 17 of stat (cutime, cstime), 0-based 13 and 14 after the name.
  const tick = 100;
  return (Number(f[13]) + Number(f[14])) / tick;
}

/** Rows and bytes of the public schema (counted, not estimated). */
export function dbFootprint() {
  const rows = psql(`select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint), 0)
    from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`);
  const bytes = psql("select pg_database_size(current_database())");
  return { rows: Number(rows), bytes: Number(bytes) };
}

/** Numbers the appliers printed (apply.mjs "what this run spent" and phases.mjs lines), summed or as medians across appliers. */
export function readRoundLog(log) {
  const spent = [...log.matchAll(/what this run spent: (\d+)s in all; (\d+) database call\(s\)[^;]*; (\d+) PDF\(s\) written; (\d+) browser window\(s\) opened; (\d+) \+ (\d+) question\(s\) put to the model/g)];
  const sum = (i) => spent.reduce((a, m) => a + Number(m[i]), 0);
  const phaseMed = {};
  for (const m of log.matchAll(/phases of the \d+ application\(s\) this round \(\d+ sent\): ([^\n]+)/g)) {
    for (const part of m[1].split("; ")) {
      const p = part.match(/^(.+?) median (\d+)s, p90 (\d+)s, n=(\d+)/);
      if (p) (phaseMed[p[1]] ??= []).push(Number(p[2]));
    }
  }
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
  return {
    appliers: spent.length,
    dbCalls: sum(2),
    pdfs: sum(3),
    browserWindows: sum(4),
    modelQuestions: sum(5) + sum(6),
    phaseMedianSeconds: Object.fromEntries(Object.entries(phaseMed).map(([k, v]) => [k, med(v)])),
  };
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
// "scale:30,100,500,1000" (e2e.yml's bench input): the SYNTHETIC scale
// benchmark instead (scale.mjs: the claim functions, fair share, caps,
// growth, shared discovery and isolation at those sizes; the second
// argument is its workers). docs/SCALE.md.
if (isMain && /^scale:/.test(process.argv[2] || "")) {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, [new URL("./scale.mjs", import.meta.url).pathname, process.argv[2].slice(6), process.argv[3] || "8"], { stdio: "inherit", env: process.env });
  process.exit(r.status ?? 1);
}
if (isMain) {
  const results = [];
  for (const n of SIZES) {
    await stack(n, PER);
    const before = dbFootprint();
    const cpu0 = childCpuSeconds();
    let peakTreeMB = 0;
    let peakMachineMB = 0;
    const base = os.totalmem() - os.freemem();
    const sampler = setInterval(() => {
      peakMachineMB = Math.max(peakMachineMB, Math.round((os.totalmem() - os.freemem() - base) / 1048576));
      if (!round.last) return;
      const t = processTable();
      const mb = descendants(round.last.pid, t).reduce((a, p) => a + (t.get(p)?.rssMB ?? 0), 0) + (t.get(round.last.pid)?.rssMB ?? 0);
      peakTreeMB = Math.max(peakTreeMB, Math.round(mb));
    }, 1000);
    const r = await round();
    clearInterval(sampler);
    const cpu = childCpuSeconds() - cpu0;
    const after = dbFootprint();
    const { perPerson: _, ...c } = await check(n);
    const said = readRoundLog(r.log);
    const statuses = Object.fromEntries(psql("select s || '=' || n from (select status || coalesce('/' || help_reason, '') as s, count(*) as n from jobs group by 1) t order by 1").split("\n").filter(Boolean).map((l) => l.split("=")).map(([k, v]) => [k, Number(v)]));
    const out = {
      bench: "size", synthetic: true, people: n, postingsPerPerson: PER, sideBySide: Number(process.env.E2E_PARALLEL || 3),
      roundSeconds: Math.round(r.ms / 1000), exit: r.code,
      sent: c.sent, ordinary: c.ordinary, ordinaryApplied: c.ordinaryApplied, sentTwice: c.sentTwice, wrongPersonsDetails: c.wrongPersonsDetails,
      sentWithoutResume: c.sentWithoutResume, recordedAppliedButNotReceived: c.recordedAppliedButNotReceived, receivedButNotRecorded: c.receivedButNotRecorded,
      humanChecks: c.humanChecks, broken: c.broken,
      applicationsPerMinute: Number((c.sent / (r.ms / 60000)).toFixed(2)),
      secondsPerSentApplication: c.sent ? Math.round(r.ms / 1000 / c.sent) : null,
      cpuSeconds: Math.round(cpu), cpuSecondsPerSent: c.sent ? Number((cpu / c.sent).toFixed(1)) : null,
      peakTreeMB, peakMachineMB,
      dbRowsAdded: after.rows - before.rows, dbBytesAdded: after.bytes - before.bytes,
      dbRowsPerPerson: Math.round((after.rows - before.rows) / n), dbKBPerPerson: Math.round((after.bytes - before.bytes) / 1024 / n),
      ...said,
      modelQuestionsPerSent: c.sent ? Number((said.modelQuestions / c.sent).toFixed(2)) : null,
      statuses,
    };
    if (r.code !== 0) out.tail = r.log.split("\n").slice(-4).join(" | ").replace(/person\d+@example\.test/g, "person@").slice(0, 400);
    console.log(JSON.stringify(out));
    results.push(out);
  }
  stopAll();
  const bad = results.filter((x) => x.sentTwice || x.wrongPersonsDetails || x.sentWithoutResume || x.recordedAppliedButNotReceived || x.humanChecks?.recordedSent || x.broken?.recordedSent);
  console.log(bad.length ? `bench: ${bad.length} size(s) with a fault` : `bench (SYNTHETIC): ${results.length} size(s); nothing twice, nothing to the wrong person, nothing behind a check or broken recorded as sent`);
  process.exit(bad.length ? 1 : 0);
}
