# Maintenance: the queue watchdog, the maintenance registry and the day's operations report

Built on fc/ops (Operation Overdrive, 1-2 Dec 2026). Three read-first tools; none of them adds a recovery action of its own.

| Tool | Module | Where it runs | Writes |
|---|---|---|---|
| Queue watchdog (Workstream 24) | `watchdog.mjs` | `stuck.yml` (by hand, `part: watchdog`), `measure.yml` (after the Companies numbers, only while the variable `WATCHDOG_SAVE` is 1) | nothing; with `WATCHDOG_SAVE=1` and `APPLY=true`, the person's `panel_summary.body.watchdog`; with `--apply` (by hand only, never from a workflow), the existing recovery paths below |
| Maintenance registry (Workstream 16) | `maintreg.mjs` | `stuck.yml` (by hand, `part: maintenance`), `summary.yml` (once a day) | the run's summary (JSON); with `MAINT_SAVE=1` and `APPLY=true`, the owner's `panel_summary.body.maintenance` |
| The day's operations report (Workstream 27) | `maintreg.mjs --daily` | the same steps | the run's summary (Markdown); with `MAINT_SAVE=1` and `APPLY=true`, each person's `panel_summary.body.daily` |

Every log line is counts, classes and kinds: employers as `employer-xxxxx`, never a title, a question's words, an answer, an address, a token or a person. Every process runs under `AP_DB_MAX_REQUESTS` (`dbuse.mjs`).

## The queue watchdog

For each person (through `forusers.mjs`), every otherwise-eligible posting that has not been sent (queued, in hand, or set out; job-board postings the person applies to themselves left out) gets exactly one class, the first that fits, in this order:

| Class | What it means | Recovery |
|---|---|---|
| `stale_claim` | claimed (`applying`) over 90 minutes ago with no outcome: the run stopped | no press on record: `left-in-hand`; a press on record: never (the applier's round start sets it out as sent-unconfirmed) |
| `in_hand` | claimed by a round running now | the round |
| `held_may_be_sent` | Submit was or may have been pressed (`submitted_at`, `send_hold`, `submitting`, `unconfirmed`, `interrupted`) | never resent; the person checks for a receipt |
| `wrongly_blocked` | set out by the employer-wide human-check rule while fewer than two challenges were seen on opened postings (`ruleheld.mjs`) | `rule-evidence` once; already offered once: none |
| `cooldown_overdue` | a rest window that has passed: an emailed code waited over 30 minutes (attempts < 3), a question that waited on the free model allowance over 6 hours | `mail-wait`, `model-allowance` |
| `cooldown_unwarranted` | the SmartRecruiters system-wide rule on evidence older than a week | the next round opens one as a probe |
| `cooldown_warranted` | a rest window its evidence supports (two or more challenges seen; within its wait; employer resting on three challenges seen in three days) | none needed |
| `requeue_loop` | put back again and again: attempts spent on a sign-in wall, three attempts spent, requeued after a wall or a page still drawn, the same stop after a retry | wall: `wall-second-pass` once; the rest none (reported) |
| `answer_wait` | a required question has no answer on file | the person's answer |
| `never_claimed` | claimable by the rules but nothing takes it: autopilot off (the person's switch), the day's cap reached, no claim for this person in 24 hours (rounds not running or held), a lane starved (nothing claimed in its lane in 24 hours while others claimed), queue order (claimable over 48 hours, others first), or a claim rule (no distance measured, outside freshness, held system, the employer's day) | none: the cause is reported |
| `claimable` | waiting for the next round | the round |
| `waiting_external` | a genuine human check, a sign-in, a handed-over system, an assessment, as `stuck.mjs` reads it | the person, or none |

Per person it also reports: the switches (autopilot, cap, pressed today, hours since the last claim), counts by class and by class and reason, claimable and never-claimed by lane, what each existing path would recover now, repeated answer-resolution failures (a question key holding three or more of the person's postings, by kind only, `answerpath.mjs leftKind`), and how many queued postings have no tailored resume yet (applied with the person's own resume until one is written).

### Recovery (`--apply`, by hand only)

Only the applier's own, already-validated paths, each with its own filter and guards (`sentPerhaps`, `mayOfferAgain`, `mayRetryMail`, `submitted_at is null`, no receipt state):

| Key | The applier's path | The PATCH |
|---|---|---|
| `rule-evidence` | `ruleheld.mjs ruleEvidenceOffers` (`apply.mjs ruleEvidenceBack`) | back to the queue, `reoffered_for = rule-evidence` |
| `wall-second-pass` | `apply.mjs wallSpentBack` | attempts 3 to 2, `reoffered_for = wall-second-pass` |
| `left-in-hand` | `apply.mjs` round start (`submitgate.mjs leftInHand`, no press on record) | back to the queue with the applier's note |
| `mail-wait` | `apply.mjs requeueAwaitingMail` | back to the queue, attempts kept |
| `model-allowance` | `apply.mjs requeueStaleParked` (the six-hour wait) | back to the queue, attempts kept |

Nothing past `begin_submit` is ever moved; the workflows never pass `--apply`. The applier runs these same paths at the start of every leading round, so `--apply` only brings them forward.

### Kept for the owner's dashboard (O(1))

`panel_summary.body.watchdog` (migration 20261204101000; no new migration): `{ v, as_of, source, eligible, headline, switches, by_class, by_reason, by_lane, recoverable_now, answer_loops, resume_pending }`, a few KB; never an id or a name. Written by read-merge-write through `save_panel_summary`; `catsummary.mjs` keeps the `watchdog`, `maintenance` and `daily` parts when it saves (`KEPT_PARTS`). Two writers at the same second can lose one part until its next run; both run at different times (measure.yml order).

## The maintenance registry

Sources: GitHub's record of production's runs (the default branch only; up to 1,000 runs over the window, the window shortened to what was read and said so), the workflow files' live crons, and per person a handful of exact counts (HEAD) and one-column row sets (`ats`, `status`). Entry: `{ id, area, severity, cause, recoverability, affected_people, evidence, auto, recommendation }`.

| Area | Signal | Severity (default threshold, environment variable) |
|---|---|---|
| scheduler | a timed workflow's cron fired fewer times than it calls for (`expected` from its crons, `timed` from GitHub); none at all with 2 or more expected | high if none fired, else medium (below `MAINT_SCHEDULE_FLOOR` 0.5 of expected) |
| workflow | failure or timeout share of completed runs | high for apply/mail/measure, else medium (`MAINT_FAIL_RATE_HIGH` 0.25) |
| workflow | apply rounds cancelled (a claim may be left without an outcome) | medium; recovered automatically by the applier's round start |
| queue | stale claims; runs stopped mid-application; queued untouched over `MAINT_STALE_QUEUE_H` (72) hours | medium / low / high at 50 or more |
| adapter | no-form or error stops of one hiring system (`MAINT_ADAPTER_STOPS` 5) with nothing sent on it | high (none sent) or medium |
| sign-in | parked at a portal's sign-in (`MAINT_LOGIN_STOPS` 3); portal accounts not active | medium / low |
| credentials | a mailbox grant with an error on record (count only) | high |
| mail | the mailbox pass in error, or not run for `MAINT_MAIL_STALE_H` (6) hours | high |
| discovery | 20% or more of monitored employers' sources failing on their last read | medium, high at 50% |
| database | health probes failed | high, critical at 25% |
| storage | Actions cache at `MAINT_CACHE_RISK` (0.8) of its 10 GB | medium |

The registry performs nothing (`auto_performed: []`). Where an existing automatic path already recovers an entry it is named in `auto`. Without GitHub's record it judges no schedule (no evidence is not a missed run).

First reading of public run metadata (1 Dec 2026, not production data): `health.yml`'s cron (`7,37 * * * *`) never fired in the window read (every health run was a dispatch), and the other timed workflows fired once each in about 13 hours against 2 to 81 expected. Recommendation: confirm each is enabled, move minutes off busy marks, and keep the dispatch fallback from `watch.yml`.

## The day's operations report

`maintreg.mjs --daily`, from the same counts and the kept summaries (no new heavy query): submissions by ApplyNow, employer-confirmed, qualified opportunities queued, not progressing by watchdog class, candidate interventions needed, repeated answer-resolution failures, resumes not yet tailored, workflow failure rates, mail accuracy (not measured: no labelled sample), employer records with the change since the last report, database health and uptime (estimate: health probes passed over probes), AI use and cost ($0 unless premium calls are on record), security incidents (not measured: no incident source wired). Each figure is labelled production, estimate or not measured; nothing synthetic is included. One Markdown summary per day in `summary.yml`'s run summary.

## Isolated certification

`loadtest/ops/watch.mjs` (in `e2e.yml`): an isolated database with every migration, PostgREST, the counting gate, two synthetic people and `loadtest/ops/watchdog-fixtures.json` (one or more postings per class). It checks that the report changes nothing, that the summary is kept beside the Companies numbers and survives `catsummary.mjs`, that `--apply` moves exactly the five existing paths' postings and nothing past begin_submit, and that the registry and the day's figures are kept. `unit.mjs` classifies every fixture.
