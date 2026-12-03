# GEN-SMOKE: consumer panel smoke and quality test

Harness: `loadtest/e2e/smoke-ui.mjs` (extends the rolesui.mjs isolated stack: vite dev of this checkout,
local Postgres 16 from cmp_tpl2 + supabase/migrations, PostgREST, fullgate.mjs; Playwright at 375x812 and
1440x900; fictional members only; every non-loopback request aborted; nothing sent to any employer).
Status words: tested (isolated) only. Nothing here is production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Sign-in page | renders; signature; Beta pill; Beta sheet exact text; Report a problem opens | tested (isolated) | smoke-ui.json case 1 |
| 2 | New-member onboarding | starts; Back/Continue; Save and exit + reload resumes; Skip only on optional; intro once; Home | tested (isolated) | case 2 |
| 3 | Completed member | not forced into onboarding | tested (isolated) | case 3 |
| 4 | Home | owner copy; Start/Stop write profile.autopilot; status follows; tiles = getHomeStats; chart; Needs your attention | tested (isolated); Start blocked by preconditions on the seeded member | case 4 |
| 5 | Applications | counts = Home; sent never "Needs you"; filters; Resolve all writes no protected answer | tested (isolated); count mismatch found | case 5 |
| 6 | Confirm these once | Yes before No; a saved answer persists after reload | tested (isolated) | case 6 |
| 7 | Eligible Roles | mode persists; approve/exclude persist; unlicensed role not offered | tested (isolated) | case 7 |
| 8 | Settings | sections open; Connected Intelligence; Administration owner-only; no extension block | tested (isolated) | case 8 |
| 9 | Inbox, Interviews, Profile, About | render, no errors | tested (isolated) | case 9 |
| 10 | Isolation | member A never sees B (and back) on any page | tested (isolated) | case 10 |
| 11 | Quality | errors, overflow, tap targets, names, alt, jargon, bottom nav | tested (isolated) | case 11 |

Re-run:

    cd /home/user/gen-smoke   # or any checkout with node_modules
    PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=<postgrest> \
    SMOKE_BASE_PORT=57700 E2E_DB=gensmoke node loadtest/e2e/smoke-ui.mjs <out-dir>

Results per run are written to `<out-dir>/smoke-ui.json`; screenshots to `<out-dir>/*.png`.
Harness exclusions (stated, not hidden): the isolated stack has no Supabase realtime server, so its
websocket errors are not counted; Vite dev dependency re-optimisation reloads ("Failed to fetch dynamically
imported module", 404 on a dev module) are counted apart as dev-server notes, never in a build.

## Operation Certification (cert/smoke)

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 12 | START end to end | a fully onboarded fictional member: Start writes autopilot ON; holds across reload and a second browser; the engine's person loop (forusers.mjs apply.mjs) says "Autopilot is on."; Stop writes OFF and the engine says "Autopilot is off — nothing will be applied to"; nothing can be sent | tested (isolated): 16/16 on main edebac35 and on cert/ui | `loadtest/e2e/startcert.mjs`; transcript.txt, engine-on.log, engine-off.log |
| 2 | Onboarding at 1440 | the same 13 checks at desktop | tested (isolated) | smoke-ui.json case 2 |
| 7 | Eligible Roles at 1440 | approve/exclude on a role still open to both, per size | tested (isolated) | case 7 |
| 4 | Start when not ready | the row stays OFF and the reasons are shown | tested (isolated) | case 4, case 12 |
| 5 | Submitted — additional information needed | a sent posting held for more shows that state | tested (isolated); passes on cert/ui only | case 5 |
| 13 | One count | Home badge = Needs your attention = Resolve all waiting = Questions total | tested (isolated) | case 13 |
| 11 | Every route | accessible names, 44px tap targets at 375 (desktop recorded), every member route and /admin | tested (isolated) | case 11 |
| 14 | Old-UI detector | no square bordered box, opaque near-black box, ALL-CAPS button, lower-case label | tested (isolated) | case 14, old-ui.jsonl |

Engine round used for case 12 (never submits: DRY_RUN=true, no RESPECT_AUTOPILOT, MAX_JOBS=0,
netguard on the engine and the panel's server, loopback-only browsers):

    SUPABASE_URL=<local gateway> APPLYPILOT_EMAIL=<synthetic owner> DRY_RUN=true MAX_JOBS=0 \
    RUN_BUDGET_MIN=3 FORUSERS_PARALLEL=1 NODE_OPTIONS=--import loadtest/e2e/netguard.mjs \
    timeout 300 node forusers.mjs apply.mjs

Re-run:

    PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=<postgrest> \
    START_BASE_PORT=58100 E2E_DB=startcert node loadtest/e2e/startcert.mjs <out-dir>
    PGHOST=/var/tmp/apn-pg PGPORT=5433 PGUSER=postgres POSTGREST_BIN=<postgrest> \
    SMOKE_BASE_PORT=57700 E2E_DB=certmain node loadtest/e2e/smoke-ui.mjs <out-dir>   # SMOKE_CASES=2,7 for a subset
