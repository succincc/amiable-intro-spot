# Discovery and job boards (ov/disc) — completion tracker

Branch `ov/disc` from main d677e18. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers are from public Actions
logs (counts only); synthetic numbers are from unit.mjs and loadtest.
No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | Diagnose why the wider source set yields nothing eligible | Causes per production round, by kind | done | `docs/DISCOVERY.md` "Production evidence, 30 Nov": 4 rounds, person 1 160 sites, 21,099 listed, 47 read, 5 eligible, 3 additional eligible; 32 of 47 read set aside as far/abroad/another state; a site came round once in 12 days; 20 of 320 site-reads ended on a system another job reads; the gate failed a sound kind on the 29 Nov unaudited round |
| 1b | Gate: an unaudited round is not counted either way | Person 1's employer sites pass on their audited rounds | production-verified (reporter) | `verify.yml` 46426121566 on ov/disc: "gate, employer_site: passes over 3 round(s): eligible 5, asked 496, failures 0%"; "the next scheduled run: saves for [employer_site]". Before (46424013936, same data, main's gate): "lacks [a round without the run's own audit]". unit: the production round alone still fails |
| 1c | Region and titles first; filters before fetching | Near share, rest for far sites, place from the address, employment type from the list | tested-synthetic | `DISCOVER_NEAR_SHARE` 0.75; `resting` (2 reads all out of reach -> 2 weeks); `slugPlace` (town+state from the gazetteer, countries abroad) applied to map entries and links before a fetch; list's own type in `listing`. unit: 3 entries, only the Denver page fetched (Miami too far, India abroad) |
| 1d | Speed: sites that showed something read on their own cadence | Hot sites every 2-12 h, first in the run | tested-synthetic | `hotSites`/`noteRound` (cadence.mjs rate); unit + e2e "sites on each cadence {2h: 9}" |
| 1e | Dedupe across all sources | samejob/additional unchanged | unchanged | `mergeSame`, `holderOf` as before |
| 2a | "A known system with no reader here" made readable | Site handed to the job that reads its system | tested-synthetic | `handOn`: companies row (quick.mjs, smartrecruiters.mjs, sweep; only a board whose name looks like the employer's) or the resolver's note "runs on X at host; way in ..." (adp, ukg, icims, oracle, successfactors, boards.mjs). Only in a round that saves for employer sites; `DISCOVER_HANDON=false` off. The shared list's note is written in the owner's round only (its RLS: `catalogue_owner`); a board row is the person's own (`companies` `own_rows`). e2e against the production structure: report rounds write nothing ("would hand on 2"), the saving round adds the owner's and the member's board rows and the owner's note, the next round reads both as "read". Production systems named: phenom 5, adp 4, ukg 3, taleo 2, workday 1, others 1 each |
| 2b | Phenom (5 of the 12) | Read from its own page's data and its own search | tested-synthetic | `phenomJobs` (phApp.ddo eagerLoadRefineSearch), keywords = person's titles (2 max). Shape from public knowledge of Phenom pages: not seen against a real site here (the build machine cannot reach one) |
| 2c | "Nothing listed" split | Pages with posting links for other titles told apart | tested-synthetic | outcome "links to postings, none for a wanted title" (`postingLinks`) |
| 3a | Latency measured | found -> qualified -> submitted from verify logs | done | `verify.yml` 46424013936, person 1, 14 days, fresh: posted->found median 2.6 h (p90 24 h); found->qualified 12 min (p90 4.1 h); qualified->claimed 2 min (p90 1.0 h); claimed->sent 4 min; found->sent 5.0 h (p90 2.5 d); fast lane within an hour of qualifying 17 of 390 (4%), 276 closed otherwise. Quick reader: Workday wait median 3.0 h, p90 4.0 h; 901 employers every 3 h. Discovery beyond known systems: a site once in 12 days |
| 3b | Cadence changed (applications untouched) | Exact changes written | implemented | `watch.yml` `discover.yml|2` (was 6); `discover.yml` `DISCOVER_RUNS_A_DAY` 12 (rotation one turn a run); `quick.yml` `QUICK_CADENCE_K` 1.4 (was 2 in code: 3 h tier -> 2 h); `discover.yml` hands a saving round's saves to `measure.yml` (apply, then_score, then_apply=false). Apply schedule unchanged |
| 3c | Report per kind with latency | listed, eligible, additional eligible, saved, age | tested-synthetic | discover log "result, <kind>: ..."; discoreport "how fast: ..." (`speedOf`) |
| 4 | Production measurement | verify on ov/disc (max 3); discover report inputs | production-verified (one report round) | verify 46424013936 (baseline), 46426121566 (gate passes). Discover report round on ov/disc by the coordinator, run 46431728436 (13:46 UTC, e29ab40): both people 40 sites, listed 10, set aside before a fetch 10 (title 5-6, older 4-5), postings read 0, eligible 0, additional eligible 0, saved 0; robots violations 0, at most 1 request at once to a host; new reasons seen: "on a system nothing here reads" 4/3, "on a system another job reads: a board not the employer's" 1, "links to postings, none for a wanted title" 1, "nothing listed" 22; hot sites 0 (none has shown an eligible posting under this code yet). That turn's 40 sites held nothing eligible |
| 5 | Job boards | ZipRecruiter value, official integrations, niche feeds, BOARD_WIDER | done (research) | `docs/BOARDS.md` "counted-only numbers, 30 Nov" and "Practical value": BOARD_WIDER counted 0 (no board postings enter); ZipRecruiter switched off (`ZIPRECRUITER` not on); USAJOBS not reading: no key set (owner action); CareerOneStop/NLx Jobs API needs governance approval (owner option) |

## Tests (synthetic)

- `node unit.mjs`: 608 passed (baseline 601; 7 new checks; 2 expectations
  changed on purpose: the production round's reason wording, and a staffing
  posting now set aside by its list's own type before it is read).
- `loadtest/discover/e2e.mjs` (ports 56550-56552 via new env overrides, DB
  disc_e2e from disc_x): 12 of 12 passed (one new check: the hand-on writes).
- `npx eslint ... "*.mjs"`: clean. `npx vitest run src/lib/sync-scripts.test.ts`: 28 passed.

## The gate change, exactly (discogate.mjs `gateFor`)

- Before: the kind's newest four rounds were judged, audited or not; any
  round without the run's own audit (`by_source[kind].run`, written by
  every run since the audit existed) failed the kind outright.
- After: only audited rounds are judged (the newest four of them); a round
  without an audit is not counted at all, neither as evidence nor against.
  Every threshold is unchanged: at least two report rounds, the newest
  within 36 h, at least one eligible posting summed across the report
  rounds, no reader or run stopped, 0 robots violations, robots consulted,
  at most two at once to a host, failures at most 25%, slow-downs at most
  10%. A kind with only unaudited rounds still fails.
- Why person 1 passes "over 3 rounds, eligible 5": the eligible rule has
  always been a sum across the report rounds, not per round. Person 1's
  audited rounds, from the public logs: 30 Nov 00:37 (run 46330021903)
  eligible 0; 06:30 (46366833271) eligible 0; 12:30 (46419341985)
  `"eligible":5`, `"additional_eligible":3`. Sum 5. No count was re-read
  or changed. The one round left out is 29 Nov 21:00 (46309676730, commit
  19fa1cc, before the audit existed).
- What it changes in practice: timing only. Main's own rule lets the
  unaudited round fall out once four audited rounds exist; the report round
  of 13:46 (46431728436) is the fourth, so main's gate also passes person
  1's employer sites at its next run (newest four: 13:46, 12:30, 06:30,
  00:37; eligible 0+5+0+0). The hunk can be dropped without touching the
  rest of the branch (and the unit expectation for the production round
  reverts with it).

## Selftest

`APPLY_SELFTEST=1 node selftest.mjs`: the full run was stopped by a SIGTERM
from outside after 21 of 37 passed (0 failed); the rest were run by name
groups: all pass except "stop: autopilot switched off while the form was
being filled", which fails identically on main d677e18 (an untouched copy of
main run the same way): not from this branch (it touches no applier code).
