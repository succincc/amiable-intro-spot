# Internet-wide discovery (mx/disco) — completion tracker

Branch `mx/disco` from main f27c370. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers are from public Actions logs
(counts only); synthetic numbers from unit.mjs. No migration. Shared discovery
modules (discover.mjs, discogate.mjs, discofocus.mjs, catalogue.mjs) untouched.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Baseline from production, per source kind | read, eligible, additional eligible, age when found, applications that followed | production-verified (reporters) | "Baseline" below: discover.yml 46479590027; verify 46487607109 (main reporters); verify 46496533302 and 46499100606 on mx/disco (new step: placeleft.mjs + the existing supply.mjs, never run in production before: audit.yml had no run). |
| 2 | Regional supply beyond the catalogue | legitimate sources for the person's region, code-supported | existing path verified; research | Regional employers come from the open map (nearby.mjs, already covering shops, offices incl. insurance and staffing agencies, banks incl. credit unions, clinics, hospitals, colleges, universities, schools, town halls, industrial). 08:00 run 46378129287: 4529 places, 2618 employers, 1351 held, 1000 added; 18:00 run 46479666202: both map hosts 502/timeout (external; next 72 h turn). supply: from the map 1705 named, 1667 looked at, 62 placed on a system, 7 with a qualified posting in 30 days. `discovery_sources` (person-added feeds incl. education/health/staffing) has 0 rows for both people ("feeds":0): a person's own row (RLS), never a list in this public repository. Bulk catalogue now agent I's. |
| 3 | Precision: cheap filters, and "place not read" | savings measured; no eligible dropped; held postings measured | production-verified (report) + tested-synthetic | Production, 14 days, employer sites: 3065 set aside before a fetch vs 333 pages fetched (owner), 1478 vs 277 (person 2). unit "precision": 15 of 26 real-shaped postings set aside before a fetch, 0 of 11 possibly eligible lost (incl. a far place "+2 more", now kept for its page). Place not read: see "Place not read" below. geo.mjs reads four more shapes (town + state's whole name, "+N more" kept as unread, store number before a town, foreign postal codes abroad); measured in production: owner abroad 9 -> 48, still unread 835 -> 796, in reach 0 -> 0. |
| 4 | Monitoring frequency | productive sources re-read more often; cost in runs/day | implemented | `discover.yml` `DISCOVER_SITES` 60 (was 40): the near-home rotation comes round 1.5x as often; runs/day unchanged (12); ~+1.5 min a run (~+18 Actions min/day per person, public repo: free; 1 job at a time). Sites that showed a wanted posting already re-read every 2 h (hot tiers, cap 40); empty sites rest 2 weeks. Quick reader already hourly; Workday's 24 h "age when found" at employers already read is its whole-day dates, not the wait (discospeed: posted -> found median 1 min after the quick reader). |
| 5 | USAJOBS one step | one paste; code ready | tested-synthetic | `usajobs.mjs` `keyEmail`: USAJOBS_EMAIL where set, else the sign-in email secret already there. unit "usajobs: the key alone is enough" (header carries the sign-in email; nothing secret printed). docs/USAJOBS.md. Production: "No USAJOBS key is set" (46479642840). |
| 6 | Genuinely additional eligible, freshness, applications | no inflation | production-verified (reporters) | Discovery: owner 4 additional and eligible in 14 days, person 2: 6; applied 0, confirmed 0 (too few to tell). |

## Baseline (production, counts only)

Discovery beyond the known systems (discoreport, verify 46487607109, 14 days):

| | owner | person 2 |
|---|---|---|
| rounds (report / save) | 7 (5 / 2) | 7 (6 / 1) |
| sites asked | 952 | 334 |
| listed / set aside before a fetch / pages fetched | 37840 / 3065 / 333 | 18412 / 1478 / 277 |
| postings read / eligible | 63 / 6 | 94 / 16 |
| additional (no other source holds it) and eligible | 4 | 6 |
| saved / scored / at or above bar / applied | 1 / 1 / 1 / 0 | 7 / 5 / 4 / 0 |
| age of an eligible posting when met (median) | 7 h (1 round) | 7 h (2 rounds); saved posted->found 9.1 h (n=7) |

Per source, owner, 7 days (supply.mjs on mx/disco; found / in reach or remote /
qualified / sent): workday 3905/279/351/134; smartrecruiters 175/119/124/0
(every one a human check); greenhouse 145/53/69/46; eightfold 33/32/29/6;
oracle 44/26/27/13; ashby 43/21/19/0; jobposting (schema.org) 21/18/15/2;
successfactors 17/13/14/3; ukg 13/11/11/0; icims 20/8/7/0. 30 days: 736
qualified, 243 sent, 169 confirmed, 35 employer decisions. Qualified by age
when found (7 days): under a day 218, 1-3 days 76, 3-7 days 119, over a week
252 (mostly employers newly read: their standing postings), no date 25; from
employers already read a week before: median 24 h (whole-day dates), 36% within
a day. Set aside in 7 days: too far 1934, location not placed 652, under the
bar 643, the same-state rule 269, abroad 165.

Remote boards (feeds.yml 46479565788): read 1061, wanted and fresh 119; 17 new
employers to the resolver. USAJOBS: no key.

Interviews: 2 in ~243 applications overall: too few to tell anything by source.

## Place not read (placeleft.mjs, verify 46499100606, field reading only)

Owner, 30 days: 1122 held (502 over the bar): "location not placed yet" 690,
"no state given" 320, "no usable location" 112; Workday 1039.

| reason on record | still unread | too far | abroad | a state alone | remote | in reach |
|---|---|---|---|---|---|---|
| location not placed yet (690) | 609 | 0 | 39 | 30 | 12 | 0 |
| no state given (320) | 79 | 211 | 9 | 19 | 2 | 0 |
| no usable location (112) | 108 | 0 | 0 | 4 | 0 | 0 |

- Of the 796 still unread, 775 name no town at all (site, store, building
  names: "a", "a a a", "9 a", "(a)"), 19 a town in several states (none the
  person's), 2 a town in several states including the person's. Recoverable
  only from the posting's own page/system, which measure.mjs tries; the
  geo.mjs change re-arms that try for every held posting at measure's next run
  (MAP_READING hashes geo.mjs).
- The 211 "no state given" that the field places too far (201 over the bar)
  were set aside by the same-state rule while it was on; they are far, not
  unread. They come back to an honest reason only by the owner's decision
  (measure.yml input `revisit_state_rule`, added off).
- Person 2: 254 held, 238 still unread (all name no town), 0 in reach.
- Conclusion: "place not read" is not a large pool of eligible postings: by
  the field, 0 in reach for either person; the coordinator's 465 qualified
  never tried are mostly far (no-state-given) or name no town.

## Tests

- `node unit.mjs`: 703 passed (baseline 698; 5 new checks: precision,
  place-not-read tally, two place-reading checks, USAJOBS key alone).
- eslint (engine config) on changed .mjs: clean. No TS, SQL or UI touched.
