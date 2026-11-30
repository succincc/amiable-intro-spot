// watch.yml's one-clock rule, tested as code (SYNTHETIC; nothing on GitHub
// is called). Two halves:
//
//   shellDecides()  the decision as watch.yml writes it: the lines from
//                   `busy=` to the end of "the clock is already running",
//                   cut from the workflow itself and run under bash with a
//                   stand-in `gh` that answers from a given list of runs
//                   (through jq, as gh's --jq does);
//   decide()        the same rule in JavaScript, checked against the shell
//                   on every scenario (unit.mjs), and used by simulate();
//   simulate()      days of the chain on a random clock: hand-ons every 25
//                   minutes after a queue delay, the panel's tick 25-40 s
//                   after each clock starts, GitHub's own timer kept a few
//                   times a day, an occasional run by hand, each non-clock run
//                   alive 10-60 s. Counted: moments with two clocks, chains
//                   that died (no clock) and the minutes without one.
//
//   node clocksim.mjs [days] [seed]
import "./quiet.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WATCH = new URL("./.github/workflows/watch.yml", import.meta.url);

/** The decision's lines, from `busy=` through the `fi` that ends "already running". */
export function clockSnippet(yaml = fs.readFileSync(WATCH, "utf8")) {
  const lines = yaml.split("\n");
  const a = lines.findIndex((l) => /^\s*busy='/.test(l));
  if (a < 0) throw new Error("watch.yml: no busy= line");
  const b = lines.findIndex((l, i) => i > a && /the clock is already running \(/.test(l));
  const end = lines.findIndex((l, i) => i > b && /^\s*fi\s*$/.test(l));
  if (b < 0 || end < 0) throw new Error("watch.yml: the decision's end was not found");
  const indent = lines[a].match(/^\s*/)[0].length;
  return lines.slice(a, end + 1).map((l) => l.slice(Math.min(indent, l.match(/^\s*/)[0].length))).join("\n");
}

/**
 * The shell's verdict: "clock" or "yield". `runs` are GitHub's run records
 * ({id, status, created_at}); `looks` optionally a second list for a second
 * look (the stand-in answers the k-th call from looks[k], the last one after).
 */
export function shellDecides({ link, runId, runs, looks = null, now = Date.now(), yaml }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clocksim-"));
  try {
    const lists = looks ?? [runs];
    // GitHub writes times to the second ("2026-11-30T21:25:12Z"), as jq's fromdateiso8601 needs.
    const gh = (l) => l.map((r) => ({ ...r, created_at: String(r.created_at).replace(/\.\d+Z$/, "Z") }));
    lists.forEach((l, i) => fs.writeFileSync(path.join(dir, `runs${i}.json`), JSON.stringify({ workflow_runs: gh(l) })));
    // gh api <path> --jq <filter>: the k-th call answers from runs<k>.json.
    // jq's `now` is pinned to the scenario's time.
    fs.writeFileSync(path.join(dir, "gh"), `#!/bin/bash
f=""; while [ $# -gt 0 ]; do if [ "$1" = "--jq" ]; then f="$2"; shift; fi; shift; done
n=$(cat "${dir}/calls" 2>/dev/null || echo 0); echo $((n+1)) > "${dir}/calls"
k=$n; [ -f "${dir}/runs$k.json" ] || k=${lists.length - 1}
f=$(printf '%s' "$f" | sed 's/\\bnow\\b/${Math.floor(now / 1000)}/g')
jq -r "$f" "${dir}/runs$k.json"
`, { mode: 0o755 });
    const script = `set -uo pipefail\nsleep() { :; }\nRUN_ID=${Number(runId)}\nLINK=${link ? "true" : "false"}\nREPO=example/repo\nGITHUB_STEP_SUMMARY=/dev/null\n${clockSnippet(yaml)}\necho CLOCK\n`;
    const r = spawnSync("bash", ["-c", script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8" });
    return /CLOCK/.test(r.stdout) ? "clock" : "yield";
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const BUSY = new Set(["in_progress", "queued", "waiting", "pending", "requested"]);

/**
 * The rule in JavaScript. `secondLook` is the runs list seen after a wait
 * (null where the rule takes one look only). Mirrors watch.yml as it stands
 * (FIXED below says which version it is).
 */
export function decide({ link, runId, runs, secondLook = null, now = Date.now(), fixed = FIXED }) {
  const others = (list, younger) => list.filter((r) => r.id !== runId && BUSY.has(r.status) && (!younger || now / 1000 - Date.parse(r.created_at) / 1000 < 1200));
  if (!link) return others(runs, false).length ? "yield" : "clock";
  if (!others(runs, true).length) return "clock";
  if (!fixed) return "yield";
  // The second look: a run that was only on its way out is gone; of those
  // still running, only an older one (a lower id) keeps the clock.
  const still = others(secondLook ?? runs, true).filter((r) => r.id < runId);
  return still.length ? "yield" : "clock";
}

/** Whether watch.yml carries the second look (read from the file itself). */
export const FIXED = /second look/i.test(fs.readFileSync(WATCH, "utf8"));

/** A small seeded random source. */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/**
 * Days of the chain. Returns counts: hand-ons, timer and hand runs, moments
 * with two clocks, deaths of the chain, minutes without a clock.
 */
export function simulate({ days = 30, seed = 1, timerPerDay = 3, handPerDay = 1, fixed = FIXED } = {}) {
  const rand = rng(seed);
  const T = days * 86400;
  const runs = []; // {id, start, end, clock}
  let id = 1000;
  const ev = []; // [time, kind]
  for (let i = 0; i < timerPerDay * days; i++) ev.push([rand() * T, "timer"]);
  for (let i = 0; i < handPerDay * days; i++) ev.push([rand() * T, "hand"]);
  ev.push([0, "timer"]);
  let twoClocks = 0, deaths = 0, handOns = 0, uncovered = 0;
  const alive = (t) => runs.filter((r) => r.start <= t && t < r.end);
  const view = (t) => alive(t).map((r) => ({ id: r.id, status: "in_progress", created_at: new Date(r.start * 1000).toISOString() }));
  const start = (t, link) => {
    const me = { id: id++, start: t, end: t + 10 + rand() * 50, clock: false };
    // The decision is made a few seconds into the run (checkout, setup).
    const at = t + 5 + rand() * 10;
    runs.push(me);
    const list = view(at);
    const second = view(at + 90);
    const verdict = decide({ link, runId: me.id, runs: list, secondLook: second, now: at * 1000, fixed });
    if (verdict === "clock") {
      me.clock = true;
      // It waits until 25 minutes after it began, starts the next run and
      // ends a few seconds later; the next run starts after a queue delay.
      const handOn = t + 25 * 60;
      me.end = handOn + 2 + rand() * 8;
      // Its tick: the panel, asked once the run is the clock, starts a run that is not a link.
      ev.push([at + 25 + rand() * 15, "tick"]);
      ev.push([handOn + 3 + rand() * 40, "link"]);
    }
    return me;
  };
  ev.sort((x, y) => x[0] - y[0]);
  let lastClockEnd = 0;
  for (let i = 0; i < ev.length; i++) {
    const [t, kind] = ev[i];
    if (t > T) break;
    const before = alive(t).some((r) => r.clock);
    const r = start(t, kind === "link");
    if (kind === "link") handOns++;
    if (kind === "link" && !r.clock && !alive(t + 120).some((x) => x.clock && x.id !== r.id)) deaths++;
    if (r.clock && !before && t - lastClockEnd > 600 && lastClockEnd) uncovered += (t - lastClockEnd) / 60;
    if (r.clock) lastClockEnd = r.end;
    ev.sort((x, y) => x[0] - y[0]);
  }
  // Two clocks at once: sample every minute.
  // (Its predecessor's last seconds after the hand-on are not a second clock.)
  for (let t = 0; t < T; t += 60) if (alive(t).filter((r) => r.clock && r.end - t > 60).length > 1) twoClocks++;
  return { days, fixed: Boolean(fixed), handOns, timerRuns: timerPerDay * days, handRuns: handPerDay * days, minutesWithTwoClocks: twoClocks, chainDeaths: deaths, minutesWithoutAClockAfterADeath: Math.round(uncovered) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (isMain) {
  const days = Number(process.argv[2] || 60);
  const seed = Number(process.argv[3] || 7);
  console.log(JSON.stringify({ watchYmlHasSecondLook: FIXED, oneLook: simulate({ days, seed, fixed: false }), secondLook: simulate({ days, seed, fixed: true }) }));
}
