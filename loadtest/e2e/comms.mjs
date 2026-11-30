// What cannot wait, on the real database API with the communication tables.
//
// run.mjs runs src/lib/comms.e2e.test.ts on the baseline structure
// (supabase/baseline), which has no urgent_notices, scheduling_prefs,
// booking_requests or reply_switches: there its checks find the tables
// missing and pass without running. This brings up the same stack with the
// migrations that make them (reply switches, immediate notices, scheduling
// preferences and booking requests) and runs the test for real: each
// person's urgent mail recorded under them (a message already told by the
// older notice and one not, read in one pass, both recorded), told once,
// reminded twice at most, the database's own refusals, and a booking asked
// for only where both of the person's switches are on.
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... node loadtest/e2e/comms.mjs [people]
//
// Synthetic people only; nothing real is reached. Counts only are printed.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

import "../../quiet.mjs";
import { ROOT, SECRET, REST, stack, stopAll } from "./stack.mjs";

const N = Math.max(2, Number(process.argv[2] || 2));
const MIGRATIONS = ["20261129160000_reply_categories.sql", "20261130220000_urgent_notices.sql", "20261130221000_scheduling_prefs.sql"];
const extraSql = MIGRATIONS.map((f) => fs.readFileSync(path.join(ROOT, "supabase/migrations", f), "utf8")).join("\n");

await stack(N, 2, { extraSql });
const t0 = Date.now();
const v = spawnSync("npx", ["vitest", "run", "src/lib/comms.e2e.test.ts"], {
  cwd: ROOT, encoding: "utf8",
  env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_PEOPLE: String(N), GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0" },
});
const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
const passed = Number((said.match(/Tests\s+(?:\d+ failed \| )?(\d+) passed/) ?? [])[1] ?? 0);
const failed = Number((said.match(/Tests\s+(\d+) failed/) ?? [])[1] ?? 0);
const skipped = Number((said.match(/(\d+) skipped/) ?? [])[1] ?? 0);
console.log(JSON.stringify({ test: "what cannot wait, with the communication tables", people: N, checksPassed: passed, checksFailed: failed, skipped, seconds: Math.round((Date.now() - t0) / 1000), exit: v.status }));
stopAll();
process.exit(v.status === 0 && passed > 0 && !failed ? 0 : 1);
