#!/usr/bin/env node
// firstread.mjs: START's first full reading, while the clock is already running (watch.yml).
//
// Owner, 5 Dec 2026 ("speed"): pressing START asks the clock for a first full reading ("backfill": every reader started
// at once, whenever it last ran). The clock is a chain that is nearly always running, so that request used to end with
// "the clock is already running; nothing to do", and a member who had just pressed START waited for each reader's own
// turn, up to twelve hours. Here every per-member reader is started now, without taking the clock: the dispatch guard
// (dispatchguard.mjs) decides whether each may start this hour, and each one's own breaker gate whether it runs at all.
// The heavy whole-catalogue readers (sweep, natcat, crawl, nearby, resolve) and the boards' own routing keep their turns.
//
//   node firstread.mjs            starts them (GH_TOKEN and REPO from the environment)
//   FIRSTREAD_DRY=1 node ...      says what it would start

import { execFileSync } from "node:child_process";
import { guardLogs } from "./quiet.mjs";

export const FIRST_READ = [
  "quick.yml", "smartrecruiters.yml", "successfactors.yml", "jobposting.yml", "icims.yml", "adp.yml", "ukg.yml",
  "boards.yml", "oracle.yml", "feeds.yml", "usajobs.yml",
];

function main() {
  guardLogs();
  const repo = process.env.REPO || process.env.GITHUB_REPOSITORY || "";
  const dry = process.env.FIRSTREAD_DRY === "1";
  console.log("START's first full reading: every member's reader is started now");
  for (const wf of FIRST_READ) {
    if (dry) { console.log(`${wf}: would start`); continue; }
    try {
      execFileSync("node", ["dispatchguard.mjs", wf], { stdio: "inherit" });
    } catch {
      console.log(`${wf}: not started now; it keeps its own turn`);
      continue;
    }
    try {
      execFileSync("gh", ["workflow", "run", wf, "--repo", repo, "-f", "apply=true"], { stdio: "ignore" });
      console.log(`${wf}: started for the first full reading`);
    } catch {
      console.log(`${wf}: could not be started; it keeps its own turn`);
    }
  }
}

if (process.env.FIRSTREAD_IMPORT_ONLY !== "1") main();
