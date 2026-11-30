# Internet-wide discovery (mx/disco) — completion tracker

Branch `mx/disco` from main f27c370. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers are from public Actions logs
(counts only); synthetic numbers from unit.mjs. No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Baseline from production, per source kind | read, eligible, additional eligible, age when found, applications that followed | production-verified (reporters) | See "Baseline" below: discover.yml 46479590027 (18:00), verify 46487607109 (coverage, discoreport, freshness, discospeed), feeds 46479565788, usajobs 46479642840, nearby 46479666202/46378129287; supply.mjs and placeleft.mjs added to verify (run on mx/disco: see row 3). |
| 2 | Regional supply beyond the catalogue | legitimate sources for the person's region, code-supported | research + existing path verified | Regional employers come from the open map (nearby.mjs: shops, offices incl. insurance and staffing agencies, banks incl. credit unions, clinics, hospitals, colleges, universities, schools, town halls, industrial; 08:00 run: 4529 places, 2618 employers, 1351 held, 1000 added); the 18:00 run got 502 + timeout from both map hosts (external, retried at its next 72 h turn). They go to the resolver, then to the system readers or to discover.mjs's site rotation. `discovery_sources` (feeds a person adds, kinds education/health/staffing) holds 0 rows for both people ("feeds":0): adding one is the person's own row (RLS own_rows), never a list in this public repository. Government: USAJOBS (row 5). Not readable within the rules (unchanged): NEOGOV (terms), Dayforce/Cornerstone/Paycom (token per visit), BrassRing (session). |
| 3 | Precision: cheap filters before costly work, and "place not read" | savings measured; no eligible dropped; held-for-place postings measured | tested-synthetic; production report wired | unit "precision": 15 of 25 real-shaped postings set aside from the list's own words before a fetch (60% of fetches), 0 of 10 eligible lost. Production, 14 days of employer sites: 3065 set aside before a fetch vs 333 pages fetched (owner), 1478 vs 277 (person 2). `placeleft.mjs` (verify step) judges the postings held for a place not read by the current reading and the person's own radius (never changed). |
| 4 | Monitoring frequency | productive sources re-read more often, cost in runs/day | implemented | `discover.yml` `DISCOVER_SITES` 60 (was 40): the near-home rotation comes round 1.5x as often; runs/day unchanged (12); ~+1.5 min a run (18:00: 185 s / 165 s at 40 sites; 176/161 of 1200 requests; 37861/11079 of 80000 KB). Sites that showed a wanted posting already re-read every 2 h (hot tiers); empty sites rest 2 weeks. |
| 5 | USAJOBS one step | one paste; code ready | tested-synthetic | `usajobs.mjs` `keyEmail`: USAJOBS_EMAIL where set, else the sign-in email secret already there. unit "usajobs: the key alone is enough". docs/USAJOBS.md: request the key with the sign-in email, paste it as secret `USAJOBS_KEY`. Production: "No USAJOBS key is set" (46479642840). |
| 6 | Genuinely additional eligible, freshness, applications | no inflation | production-verified (reporters) | See "Baseline". |

## Baseline (production, counts only)

Discovery beyond the known systems (discoreport, verify 46487607109, 14 days):

| | owner | person 2 |
|---|---|---|
| rounds (report / save) | 7 (5 / 2) | 7 (6 / 1) |
| sites asked | 952 | 334 |
| listed / set aside before a fetch / pages fetched | 37840 / 3065 / 333 | 18412 / 1478 / 277 |
| postings read | 63 | 94 |
| eligible | 6 | 16 |
| additional (no other source holds it) and eligible | 4 | 6 |
| saved / scored / at or above bar | 1 / 1 / 1 | 7 / 5 / 4 |
| applied / confirmed | 0 / 0 | 0 / 0 |
| age of an eligible posting when met (median) | 7 h (n=1 round) | 7 h (2 rounds); saved posted->found 9.1 h (n=7) |

Latest round (discover.yml 46479590027, 18:00): owner 40 sites, listed 1133,
postings read 6, eligible 0; person 2 listed 572, read 64, eligible 12,
additional and eligible 2, saved 7, median age when met 121.5 h.

Known-system readers (coverage, 30 days, found / tried / sent / confirmed):
owner workday 4031/387/169/125, greenhouse 362/87/52/33, oracle 46/23/13/7,
eightfold 33/11/6/6, successfactors 17/15/3/1, own form 35/13/2/0, ashby
60/11/1/0, icims 20/6/0/0, smartrecruiters 175/2/0/0; person 2: greenhouse
1618/9/9/7, the rest untried (autopilot off). Readers with no posting for
the owner in 30 days: workable, recruitee, teamtailor, paylocity, usajobs,
taleo, jibe, peopleadmin, breezy, personio, bullhorn, jobdiva.

Remote boards (feeds.yml 46479565788): read 1061, matching titles and fresh
119 (remotive 25, jobicy 18, remoteok 22, himalayas 40, weworkremotely 12,
workingnomads 2); 17 new employers handed to the resolver.

Interviews: 2 in ~243 applications overall; none traceable to discovery
saves (0 applied from them so far): too few to tell.
