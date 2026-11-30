// The catalogue's discovery hook end to end, against the real database API
// over the production structure: postings discovery saved (one at an
// employer nothing catalogues, one on a board, one seen only on USAJOBS,
// one at an employer already catalogued) and natcat.mjs run twice as the
// workflow runs it. The first run adds each new employer to the shared list
// once; the second adds none; the postings are left exactly as they were.
// Synthetic people and employers only; the public lists are not asked.
//
//   E2E_DB=natcat_e2e E2E_GATEWAY_PORT=56781 E2E_PGRST_PORT=56782 E2E_PORTAL_PORT=56783 \
//     POSTGREST_BIN=... node loadtest/e2e/natcat.mjs
import { spawnSync } from "node:child_process";
import path from "node:path";
import { stack, psql, roundEnv, ROOT, stopAll } from "./stack.mjs";

const owner = "(select user_id from public.app_owner limit 1)";
await stack(1, 2, {
  extraSql: `
    insert into public.company_candidates (user_id, name, careers_url, status, note) values (${owner}, 'Example Catalogued Co', 'https://www.examplecatalogued.test/careers', 'ok', 'index: a list of large companies');
    insert into public.jobs (user_id, url, apply_url, title, company, location, source, score, status, found_at) values
      (${owner}, 'https://jobs.example-county.test/postings/7781', 'https://jobs.example-county.test/postings/7781', 'Library Assistant', 'Example County', 'Denver, CO', 'discover:government', 9, 'new', now()),
      (${owner}, 'https://boards.greenhouse.io/examplerobotics/jobs/1', null, 'Store Manager', 'Example Robotics', 'Denver, CO', 'sweep', 8, 'new', now()),
      (${owner}, 'https://www.usajobs.gov/job/123', null, 'Cashier', 'Department of Examples', 'Aurora, CO', 'usajobs', 7, 'new', now()),
      (${owner}, 'https://careers.examplecatalogued.test/job/5', null, 'Cashier', 'Example Catalogued Co', 'Aurora, CO', 'discover:employer_site', 7, 'new', now());`,
});
const run = () => spawnSync(process.execPath, [path.join(ROOT, "natcat.mjs")], { cwd: ROOT, encoding: "utf8", env: roundEnv({ APPLY: "true", CATALOGUE_SOURCES: "found", CATALOGUE_DAYS: "14" }) });
const before = psql("select count(*) from public.jobs");
const one = run();
const rows1 = psql("select count(*) from public.company_candidates where note like 'found: %' and status = 'pending'");
const two = run();
const rows2 = psql("select count(*) from public.company_candidates where note like 'found: %'");
const after = psql("select count(*) from public.jobs");
const dupes = psql("select count(*) from (select lower(name) from public.company_candidates group by 1 having count(*) > 1) d");
await stopAll();
const added = (t) => (String(t.stdout).match(/added (\d+) employer/) ?? [])[1] ?? "0";
const ok = one.status === 0 && two.status === 0 && rows1 === "2" && rows2 === "2" && dupes === "0" && before === after && added(one) === "2" && added(two) === "0";
console.log(`natcat e2e: first run added ${added(one)}, second ${added(two)}; found-by-discovery rows ${rows1} then ${rows2}; duplicate names ${dupes}; postings ${before} before, ${after} after: ${ok ? "PASS" : "FAIL"}`);
if (!ok) console.log(String(one.stdout + one.stderr).split("\n").filter((l) => /found by|catalogue|added|report|could not|Error|DB /.test(l)).slice(0, 12).join("\n"));
process.exit(ok ? 0 : 1);
