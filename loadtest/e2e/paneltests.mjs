// brk-req: the panel's env-gated tests that no workflow ran (docs/APEX-HISTORY.md section 4):
// src/lib/journey.e2e.test.ts (6), src/lib/assessments.e2e.test.ts (3) and
// src/lib/assess-permitted.e2e.test.ts (1). They need the real database
// API (PostgREST behind the stand-in sign-in), the signing secret and the database's name (they seed
// their own made-up people with psql). This brings up the same stack the other e2e drivers use, with
// every migration (E2E_MIGRATIONS=1: the production structure), and runs each file for real.
// A file that skips a test, or runs none, FAILS here: skipped is never reported as passed.
//
//   PGHOST=... PGPORT=... POSTGREST_BIN=... E2E_MIGRATIONS=1 node loadtest/e2e/paneltests.mjs
//
// Synthetic people only; nothing real is reached. Counts only are printed.
import { spawnSync } from "node:child_process";

import "../../quiet.mjs";
import { DB, PORTAL, ROOT, SECRET, REST, psql, stack, stopAll } from "./stack.mjs";

// assess-permitted (1) was only ever run by mock2.mjs (E2E_MOCK2=1), which needs the panel's dev server and a
// local-only database template. What the test itself needs is an approved member, the mock employers' portal
// and the database: the stack has all three (person 2 is an approved member), so it runs here unchanged.
const MEMBER = "00000000-0000-4000-8000-000000000002";
const FILES = [
  ["src/lib/assessments.e2e.test.ts", 3, {}],
  ["src/lib/assess-permitted.e2e.test.ts", 1, { E2E_MOCK2: "1", M2_UID: MEMBER, M2_PORTAL: PORTAL, SEAL_KEY: "" }],
  // asr/life: one click on a structured answer (idempotent, compare-and-set, legal answers confirmed, per person).
  ["src/lib/oneclick.e2e.test.ts", 7, {}],
  // asr/life: the Inbox reads headers only, a page at a time; a message opened is marked read; per person.
  ["src/lib/inbox.e2e.test.ts", 3, {}],
  ["src/lib/journey.e2e.test.ts", 6, {}],
];
await stack(2, 1, {});
const results = [];
for (const [file, expected, extra] of FILES) {
  // journey seeds its own owner ("where not exists (select 1 from app_owner)"): it is written for a database
  // with no owner yet, so the stack's synthetic owner steps down first. The test itself is unchanged.
  if (/journey/.test(file)) psql("delete from public.app_owner");
  const t0 = Date.now();
  const v = spawnSync("npx", ["vitest", "run", file], {
    cwd: ROOT, encoding: "utf8",
    env: { ...process.env, E2E_REST_URL: REST, E2E_JWT_SECRET: SECRET, E2E_DB: DB, GEMINI_API_KEY: "", GROQ_API_KEY: "", NO_COLOR: "1", FORCE_COLOR: "0", ...extra },
  });
  const said = `${v.stdout}\n${v.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  const tests = said.match(/^\s*Tests\s+.*$/m)?.[0] ?? "";
  const passed = Number((tests.match(/(\d+) passed/) ?? [])[1] ?? 0);
  const failed = Number((tests.match(/(\d+) failed/) ?? [])[1] ?? 0);
  const skipped = Number((tests.match(/(\d+) skipped/) ?? [])[1] ?? 0);
  const ok = v.status === 0 && passed === expected && !failed && !skipped;
  results.push({ file, expected, passed, failed, skipped, seconds: Math.round((Date.now() - t0) / 1000), exit: v.status, ok });
  if (!ok) console.log(said.split("\n").filter((l) => /FAIL|Error|expected|✗|×/.test(l)).slice(0, 20).join("\n"));
}
console.log(JSON.stringify({ test: "panel tests that were run by no workflow (assessments, assess-permitted, journey)", results }));
await stopAll();
process.exit(results.every((r) => r.ok) ? 0 : 1);
