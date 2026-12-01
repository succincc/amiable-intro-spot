# fc/ops: queue watchdog, maintenance registry, daily operations report

Branch `fc/ops` from `fc/rele` (main + fc/dbeff). Statuses: built / tested-isolated / production-verified / blocked / awaiting-owner. Nothing here is production-verified: the first report-only production pass is a slot request (below).

## Workstream 24: queue watchdog (`watchdog.mjs`)

| Requirement | Acceptance | Status | Evidence |
|---|---|---|---|
| Per eligible posting, why it is not progressing | one class each (12 classes), first that fits, reusing claimtrace `claimVerdict`, ruleheld, stuck `waitingClass`, submitgate guards | tested-isolated | `unit.mjs` "ops: watchdog: every fixture posting in its class" (30 fixtures); `loadtest/ops/watch.mjs` |
| Never claimed: starvation, lane starved, cap, autopilot off | sub-reasons of `never_claimed`, each from the person's own rows | tested-isolated | fixtures 26-29; unit "a claimable posting is held by the person's switch, the cap, or no claim in 24 hours" |
| Repeatedly requeued (attempts, same reason loop) | `requeue_loop` with the reason | tested-isolated | fixtures 15, 18-21, 24 |
| Stale claims | `stale_claim` at the applier's 90-minute threshold, pressed vs not | tested-isolated | fixtures 01-02 |
| Unnecessary cooldowns | `cooldown_overdue` / `cooldown_unwarranted` / `cooldown_warranted` | tested-isolated | fixtures 09, 12-14, 16-17 |
| Wrongly blocked (rule evidence gone) | `wrongly_blocked` via `ruleEvidenceOffers` | tested-isolated | fixtures 07-08 |
| Repeated answer-resolution failures | question keys holding 3+ postings, by kind only | tested-isolated | unit "a question holding three postings…" |
| Unprocessed resume generation | queued with no tailored resume (exact count; non-blocking) | tested-isolated | harness: 9 |
| Interrupted workflows | stale claims + `interrupted` (watchdog); cancelled apply rounds (registry) | tested-isolated | fixture 05; registry unit |
| Recovery only through existing paths, `--apply` default off, never past begin_submit | five paths, the applier's own PATCH and guards; workflows never pass `--apply` | tested-isolated | harness: moved exactly 01, 07, 13, 16, 18; 02/04/05/06 untouched |
| Per-person summary for O(1) dashboard | `panel_summary.body.watchdog`, no migration; catsummary keeps it | tested-isolated | harness: kept for both people, Companies numbers kept, survives catsummary, no ids |
| Request-budgeted, counts only in public logs | `AP_DB_MAX_REQUESTS` 60; ~5 requests a person on fixtures | tested-isolated | harness dbuse lines |
| Wired as a cheap read-only step | `stuck.yml` (`part`), `measure.yml` (step runs only while `WATCHDOG_SAVE=1`) | built | workflow diff |
| First production pass, report only | slot request | awaiting coordinator | hand-back |

## Workstream 16: maintenance registry (`maintreg.mjs`)

| Requirement | Acceptance | Status | Evidence |
|---|---|---|---|
| Classify failures by severity, cause, recoverability, affected users | 11 areas, documented thresholds, configurable | tested-isolated | unit "registry entries…", "thresholds are configurable"; harness |
| Scheduler interruptions (health.yml cron never fired) | crons parsed from the workflow files vs timed runs on main | tested-isolated; first read of public metadata | `docs/MAINTENANCE.md` (health.yml: 0 timed of 26 expected in the 13 h read) |
| Expired credentials: count only | mailbox grant errors counted by HEAD, never a value | tested-isolated | code |
| Machine-readable registry | JSON in the run summary; owner's `panel_summary.body.maintenance` | tested-isolated | harness |
| docs/MAINTENANCE.md with recommendations | per entry | built | file |
| Auto-perform only previously validated recovery | none performed; existing automatic paths named in `auto` | built | `auto_performed: []` |

## Workstream 27: daily operations report (`maintreg.mjs --daily`)

| Requirement | Acceptance | Status | Evidence |
|---|---|---|---|
| From precomputed / incremental counts | panel_summary parts + HEAD counts + GitHub's record | tested-isolated | harness |
| All listed figures, labelled production / estimate / not measured | mail accuracy and security incidents honestly "not measured" | tested-isolated | unit "daily report…" |
| One Markdown summary per day | `summary.yml` (daily) run summary; `daily` part kept with `MAINT_SAVE=1` | built | workflow diff |

## Not done / open

- Mail accuracy and security incidents have no source wired into the report (not measured, said so).
- Lane starvation reads the person's own rows (no GitHub job names); a lane whose round ran and found nothing it could claim reads as starved only when claimable postings wait in it.
