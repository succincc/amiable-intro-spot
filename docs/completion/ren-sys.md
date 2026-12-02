# ren/sys tracker (Operation Renaissance, 2 Dec 2026)

Agent SYS: integration, scheduling, security, audit. Branch `ren/sys` from `ren/night` `97bd0fb`.
Status words: built / tested (isolated) / on main / published / proven in production. Nothing here is on main.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | Why resolve and natcat are still held; restore as the other five | the reason stated; each restored in its own commit after one measured run; unit check on the hold list | built; restore commits `d9f9d1b`, `e610290` **await their measured runs** | held on purpose by `b8cbe05` ("until a day of measured catalogue yield"), then recorded as restored; `clockjobs.mjs holdList`; unit "clock (ren/sys)" |
| 1b | Resolve All pass on the clock, sustainable, behind the breaker, never beside a round or itself | every 6 h; gives way in the clock and in its own job | tested (isolated: the clock's script with a stand-in GitHub, 5 cases) | `watch.yml`, `answers.yml` (`pass` input, gate, `giveway`); unit |
| 1c | Scheduler resilience | backup path visible, missed runs, duplicate dispatch, token expiry; owner's items listed | tested (isolated) | backup wake in fixed words and one issue; `late-job`; main-only turns; SYSTEM-MAP section 2 |
| 2a | Production alarm in the health job, counts only, told once a change | four signs; one issue | tested (isolated stack, end to end) | `prodalarm.mjs`, `health.yml`; unit (6); `loadtest/ops/watch.mjs` step 6 |
| 2b | Daily counts survive log deletion | kept in the database | tested (isolated) | `panel_summary.body.days`; `catsummary.mjs KEPT_PARTS` |
| 2c | What removed runs before 1 Dec; guard cleanup.yml | cause named or stated unknown; typed confirmation; 14 days kept | guard built and unit-tested; **cause not established** | runs vanish at about 28 h continuously; not `cleanup.yml`, not log retention (SYSTEM-MAP B1) |
| 3a | "Today" in the person's zone | additive idempotent migration; engine works without it | tested (isolated; applied twice; loadtest 46940253944 green) | `20261210100000_person_day.sql`, `loadtest/person-day.test.sql` |
| 3b | Provenance signs explained; read-only breakdown | each class from code; nothing deleted or resent | built; unit; **needs one production read** | `secaudit.mjs provenanceBreakdown`; paged reads; SYSTEM-MAP section 3 |
| 4 | System map | every subsystem traced with a run; breaks flagged; the five unexamined areas | written | `docs/SYSTEM-MAP.md` (11 breaks) |
| 5 | Uninvoked modules | each wired, consolidated or retired with a reason; unit check | built and tested | SYSTEM-MAP section 5; unit "modules (ren/sys)" |
| 6 | Historical verification | PROVEN rows re-verified; section 11 | written | `docs/MASTER-REQUIREMENTS-AUDIT.md` section 11: 19 proven as written, 15 after, 7 shown from a run that still exists |
| 7a | Migrations #23, #24 verified | order, idempotency, twice | tested (isolated) | both orders twice, identical schemas; #24 alone installs nothing |
| 7b | Owner and member equal under #24 | isolated test | tested (isolated) | `loadtest/capability-equality.test.sql`: 6/6, 6/6, member 0/4, owner 3/4 reported |
| 7c | Owner-only execution dependencies | each reported | reported | SYSTEM-MAP section 6 |
| 7d | Remaining security concerns | each with its state | reported | SYSTEM-MAP section 7 |

## Not done, and how to continue

- The two restore commits are merged only after their measured runs (SYSTEM-MAP section 9, rows 1 and 2). If a run fails, revert that one commit; the dated hold line comes back with it.
- `begin_submit` and `claim_next_job` still count the UTC day. To move them: recreate both from their newest bodies (20261206140000, 20261202130000) with `person_day_start()`, after confirming those migrations are the ones live.
- `calendar.server.ts` line 200 reads only `profile.timezone`, which does not exist; it should take the zone from `scheduling_prefs` as line 232 does.
- A pass that gives way inside its own job (a round began in the seconds after the clock looked) still counts as the pass's turn, so the next is 6 hours on. Rare; to remove it, have the clock read the pass's own log line or count only passes that ran.
- No production run was made: the alarm, the pass on the clock, the provenance breakdown and the restored jobs are all unproven in production.

## Mistake made in this operation

Two pushes of this branch (`2b7fab9`, `d3a8cdc`) carried a `watch.yml` GitHub could not read (a step's script
over 21,000 characters with an expression in it). Each made a failed run named after the file and a failure
mail to the owner. `wfcheck.mjs` did not know the limit; it does now, and the script carries no expression.
Main was not affected.
