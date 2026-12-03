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
