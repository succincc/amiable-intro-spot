# Resilience: the database breaker, budgets and restoration

Written after the outage of 1 Dec 2026, from 02:02 UTC. The database's edge
(Cloudflare) answered 522 to every sign-in and every query. The gateway's own
401 answers still came back in 0.1 s. The last good sign-in was at 01:46
UTC. Lovable restarted the backend and the database answered again from
02:57 UTC. At recovery Lovable reported memory 54%, disk 22%, database
126.2 MB, connections 6 of 60, pool clients 1 of 200, and no locks, long
queries or deadlocks. Lovable also found an earlier disk-I/O budget alert at
22:05 UTC on 30 Nov.

The branch is `fc/resilience`. Its status and next steps are in
`docs/completion/fc-resilience.md`.

## The parts

| Module | What it does |
|---|---|
| `dbhealth.mjs` | One health check: two anonymous requests and no sign-in. The first asks the data API for one row's id (`companies?select=id&limit=1`); only the database itself can answer that, and the edge answers 522 when it cannot reach it. The second reads the sign-in service's health page. A first answer that says "down" gets one more try after a short jittered wait. The verdict is `up`, `degraded` (slow, or the sign-in service unwell) or `down`. `record` keeps each verdict as an annotation on the health run, and `trend` reads those back as latency over time. |
| `breaker.mjs` | The circuit breaker. `clock` runs at the start of watch.yml, `wait` during its 25-minute wait, and `gate <workflow>` runs first in any production workflow. |
| `restore.mjs` | The rules for staged restoration. These are pure functions. |
| `signinretry.mjs` | Exponential backoff with full jitter, seeded per job, with a per-run retry cap. It returns "suspended" at once while the breaker is open, and fences branch runs off production. |
| `budget.mjs` | The guard on `fetch` that every job started by `forusers.mjs` runs under. It enforces the budgets, records query timing, runs an in-process breaker, keeps the per-round ledger and supplies backpressure for the claim loop. |
| `forusers.mjs` | Suspends a round when the database cannot be reached, prints the round's timing line, and ends a round that could not persist as degraded (exit 75), never as a success. |

## Where the breaker keeps its state across runs

The state lives in the clock's own chain. Each watch run hands on with
`inputs[link]=true` and `inputs[breaker]=<stage>.<count>.<since>.<next probe>`.
The run's title carries the same token, for example
`watch [breaker=open.3.1764554520.1764555600]`. Any other workflow reads the
newest titled watch run with one REST call (`breaker.mjs readClock`).

Why this and not the alternatives:

- **No repository variable.** The variables API is refused.
- **Nothing in the database.** The database is the thing that is down.
- **Not the latest health run's result.** health.yml runs on GitHub's
  timer, which fires rarely (3 times in 23.5 hours on 28 Nov). Its result is
  a single bit, so it cannot carry a stage, a probe count or a backoff.
- **Not an Actions cache entry.** Cache entries cannot be changed once
  written, are scoped by branch and are evicted on their own schedule. Each
  state would need a new entry, plus clean-up as in `quick.yml`.

The chain already runs every 25 minutes and is the thing that has to keep
going through an outage. A stage only moves forward when a run hands on, so
the title of the run acting on a stage always names that stage. Any probe
that says the database is down sends the breaker back to open at once.

If the chain breaks, the run GitHub's timer starts reads the last titled run.
If there is none, it starts from `closed` and probes.

## States and the clock

1. **closed → open.** A probe says down. The clock dispatches no work that
   needs the database and does not call the panel's tick route. It says why
   in one line (`breaker: OPEN: suspended: database unreachable (...)`) and
   keeps handing on.
2. **While open.** Probes back off exponentially with full jitter: after n
   failed probes, the next comes 30 s to min(20 min, 60 s × 2^(n−1)) later.
   That works out to about two or three probes an hour in a long outage, two
   or three requests each. The wait step probes when each probe is due. When
   the database answers, the clock hands on early with `canary`.
3. **canary.** One round of applying with at most 5 postings
   (`as_scheduled=true`, so autopilot, the daily cap and every gate apply).
   Nothing else runs.
4. **lanes.** Starts once the canary finished healthy. The ordinary lanes
   (applying, the quick reader, writers, light readers, mail) run. The heavy
   readers (sweep, natcat, natcold, resolve, measure, storage, indexes,
   crawl, nearby, rebuild) are held.
5. **heavy.** Starts once the lanes' round finished healthy. Everything
   runs.
6. **closed.** Starts once the heavy readers finished healthy, or after
   120 minutes with nothing to judge.

**What "healthy" means.** A run is healthy if it succeeded. A round of
applying also counts as healthy if its gate passed and at most two portal
lanes failed, because one portal's own trouble is not the database's.

**When a stage's run fails.** If a run fails while the database answers, the
stage is tried again and is never skipped. Failed runs are restarted only
once the breaker is closed, and only runs that began after it closed. This
prevents a burst of reruns from the outage window when the database comes
back.

## Retries and retry storms

**What is retried.** Only no answer or a 5xx is retried, never a 4xx.

**Sign-in.** Waits are full jitter between 0.25 s and min(cap,
10 s × 3^n): first at most 10 s, then at most 30 s, three tries in all. This
is the same envelope as before.

**Jitter seed.** The generator is seeded with run, attempt, job, lane,
person and process. Across 200 simulated outages, at most 6 of 14 lanes ever
retried in the same second. Without jitter, all 14 would.

**Per-run caps.**

- Sign-in retries: 4 (`AP_RETRY_CAP`), shared by every process of a lane
  through a ledger file.
- Other requests: 40 a process (`AP_REST_RETRY_CAP`).

**While the breaker is open.** No sign-in is tried. The run stops at once
with "suspended: database unreachable".

**Inside a run.** The in-process breaker (budget.mjs) trips after 5
unreachable answers in a row. After that, every database request fails at
once (`DB_SUSPENDED`), with one trial request a minute. The applier's claim
loop stops claiming.

## Budgets and limits

**Shared budget across the account.**

- Every production-touching workflow's top-level concurrency group is
  `${{ github.ref == 'refs/heads/main' && <as before> || 'dev-prod' }}`.
- Runs from main keep their groups and their priority.
- Every run from a branch that may touch production shares one group,
  `dev-prod`. One runs at a time across all branches and all agents
  (N = 1), so development agents cannot reconnect to production together.
- A newer pending run in that group replaces an older pending one, which
  GitHub's concurrency rules do on their own.

**Branch fence.**

- A branch run's sign-in to the production host is refused unless
  `AP_PROD_FROM_BRANCH=1` (`signinretry.mjs prodFence`).
- This is enforced in the guard on fetch for every job forusers starts, in
  `signInWithRetry`, and in `breaker.mjs gate`.
- No workflow sets that variable yet, so from a branch it is impossible.
- `gate` also holds development runs until the breaker is closed.

**Per-worker limits** (per process, `budget.mjs`):

| Limit | Variable | Default |
|---|---|---|
| Requests a minute (token bucket) | `AP_DB_PER_MIN` | 600 |
| Requests in flight at once (each holds a pooled connection) | `AP_DB_IN_FLIGHT` | 6 |
| Rows read a minute (the disk-I/O budget) | `AP_DB_ROWS_PER_MIN` | 30,000 |
| Pause after every full page of 1,000 rows | `AP_DB_PAGE_PAUSE_MS` | 250 ms |

## Thresholds

Every threshold that decides "healthy", "degraded" or "failed" is a
variable with a default in the code. The owner sets them as repository
variables; agents never do. Unset or empty means the default.

**How they reach the runs.** `RESTORE_*` and `AP_DB_SLOW_PROBE_MS` are
handed by name to watch.yml, health.yml and every gate step. The guard's
and the retries' thresholds travel in one variable, `AP_DB_LIMITS`, which
every production workflow passes at workflow level and `forusers.mjs`
expands for every job it starts (`dblimits.mjs`; only the keys below,
numbers only, a variable set on its own wins). Example:
`AP_DB_LIMITS=AP_DB_STOP_P95_MS=6000,AP_DB_STOP_ERR=0.2`.

| What it decides | Variable | Default | Where |
|---|---|---|---|
| Probe: **down** (no answer) | (timeout) | 8 s, two tries | dbhealth.mjs `PROBE.timeoutMs` |
| Probe: **down** (edge 5xx, e.g. 522) | (status) | any 5xx, twice | dbhealth.mjs `verdictOf` |
| Probe: **degraded** (slow) | `AP_DB_SLOW_PROBE_MS` | 4,000 ms | dbhealth.mjs, breaker.mjs |
| Trend: **red** / **amber** over the last 12 records | `AP_DB_SLOW_PROBE_MS` | red: newest down or 1 in 3 down; amber: p95 over the slow line | dbhealth.mjs `trendVerdict` |
| Widening a restoration stage | `RESTORE_HEALTHY_N` | 3 "up" in a row, and the stage's runs healthy | restore.mjs |
| Seconds between measurements while restoring | `RESTORE_PROBE_S` | 300 | restore.mjs |
| Canary round size (postings a person) | `RESTORE_CANARY_MAX_JOBS` | 5 | restore.mjs |
| Probes while open: backoff | (code) | full jitter, 60 s base, 30 s floor, 20 min cap | breaker.mjs `PROBE_BACKOFF` |
| Round **degraded**: claim more slowly | `AP_DB_SLOW_P95_MS` / `AP_DB_SLOW_ERR` | p95 2,500 ms / 8 % errors (after 20 calls) | budget.mjs `pressure` |
| Round **failed**: stop claiming | `AP_DB_STOP_P95_MS` / `AP_DB_STOP_ERR` | p95 8,000 ms / 25 % errors | budget.mjs `pressure` |
| A call counted slow | `AP_DB_SLOW_MS` | 2,000 ms | budget.mjs |
| In-process breaker trips | `AP_DB_TRIP` / `AP_DB_COOL_MS` | 5 unreachable in a row / one trial a minute | budget.mjs |
| Per-process budgets | `AP_DB_PER_MIN`, `AP_DB_IN_FLIGHT`, `AP_DB_ROWS_PER_MIN`, `AP_DB_PAGE_PAUSE_MS` | 600 / 6 / 30,000 / 250 ms | budget.mjs |
| Retries a run | `AP_RETRY_CAP` / `AP_REST_RETRY_CAP` | 4 sign-in (a lane) / 40 other (a process) | signinretry.mjs |
| A round of applying is healthy | (code) | succeeded, or gate passed and at most 2 portal lanes failed | restore.mjs `healthyRun` |

**The evidence behind the defaults (few measurements; revisit as records
accumulate).** health.yml's seven runs to 1 Dec 05:00 UTC: while the
database answered, the data API took 0.1 s, 0.1 s and 2.1 s and sign-in
0.2–0.7 s; during the outage (02:26–02:50 UTC) both answered 522 after
19.3–19.9 s. The 8 s timeout and the 4 s slow line sit between the two, with
room for the 2.1 s seen at 04:34 (after the restart, under the backlog).
Lovable's diagnostics after the restart put the costliest reads at about
1.2 s a call (fitwrite descriptions, 14.56 s over 12), so a round p95 of
2.5 s is past the costliest normal read, and 8 s is past anything but a
database that is not keeping up. Three healthy measurements at five-minute
spacing are 15 minutes of good answers, against an outage of 55 minutes
with no flapping seen in the record. The error shares are a judgement, not
a measurement: one request in twelve failing is already unusual for this
database; one in four means the round is doing harm. Every one of these is
a variable so that it can follow the record.

## Disk I/O, connections and latency: what the engine can see

| Signal | Seen by the engine | Seen only on the hosting dashboard |
|---|---|---|
| Latency per call (p50/p95, slow > 2 s) | yes (guard; `dbhealth trend`) | |
| 5xx, timeouts, no answer | yes | |
| Rows read per process and round | yes (Content-Range) | |
| Requests in flight per process | yes (most at once) | |
| Connections in use (6 of 60), pool clients | no | yes |
| Disk I/O budget, IOPS, throughput | no | yes |
| Memory, disk used, locks, long queries | no | yes |

The free tier's disk-I/O budget is not exposed to the engine. It is
approximated by rows read and by latency. Rows read are paced per minute.
When p95 latency rises above 2.5 s or more than 8% of calls fail, the
applier claims more slowly. Above 8 s, or 25% failing, it stops claiming
(`budget.mjs pressure`).

**Connections.** Concurrent requests are bounded by:

concurrency groups × processes per job (FORUSERS_PARALLEL ≤ 6) ×
`AP_DB_IN_FLIGHT` (6).

## No false success

| Place | Before | Now |
|---|---|---|
| mail.yml | green on any 200 (02:27 UTC: 200 with the reading "failed") | non-success unless `.ok` is true and mail is done or not due |
| every forusers job (tailor, measure's steps, verify, audit, …) | green if the job's own exit was 0 | degraded (exit 75) if any write got 5xx or no answer, or the database became unreachable; one timing line per round |
| apply.mjs | sign-in failure was an uncaught throw | `suspended: database unreachable` (exit 75); stops claiming on the breaker or backpressure |

Optional steps stay optional (`|| echo "..."` lines in measure.yml for
blocks, places, fit order and the fast lane). Those lines are now only for
the step itself, because the job underneath reports a degraded round on its
own.

## Recovery: nothing lost, nothing sent twice

- **The press is written first.** `begin_submit` writes the press before
  Submit is pressed. If the database cannot be reached, that write fails and
  the verdict is `unknown`, so the button is not pressed (`apply.mjs
  beforeFinalSubmit`). A press that was written but whose answer was lost
  leaves `submitted_at` set. The posting is then held and never resent.
- **Pressed, then the database went.** A posting pressed just before the
  outage, whose result could not be written, stays `applying` with
  `submitted_at`. After 90 minutes the interrupted rule sets it out as sent
  and unconfirmed (`send_hold`), and it is never resent. This holds for an
  outage of any length: the rule compares `updated_at` with now and never
  counts how long the outage was.
- **Claimed, never pressed.** A posting claimed but not pressed (no
  `submitted_at`) goes back to the queue after 90 minutes and is sent once.
- **Queued applications.** These are rows in the database and are not
  lost. A suspended round claims nothing.
- **Reconciliation of uncertain submissions with receipts.** The mailbox
  pass matches receipts to held postings (receiptmatch.ts). After recovery
  it needs only the mailbox to read the outage window (next section).
  `reconcile.mjs` is not built.

### Gmail during downtime

There is no stored sync cursor (finding confirmed by fc/mail,
`src/lib/mail-downtime.test.ts` on fc/mail).

- **No sync point to advance.** Each reading asks Gmail for a rolling
  window: the cron tick reads `in:inbox newer_than:6h`, at most 30 messages,
  newest first. Mail is filed by message id, so a repeat reading files
  nothing twice. A failed reading cannot move a sync point past mail,
  because there is none.
- **The gap.** An outage or a failing mailbox longer than 6 hours, or more
  than 30 messages in 6 hours, loses the older mail for the cron.
- **This outage.** It lasted 55 minutes, so the next reading per person
  covers it.
- **The fix, not built.** Keep a last-good time that advances only when a
  reading filed everything with 0 errors. When that time is older than 6
  hours, read `after:<last-good − 30 min>`, capped at 7 days, and page past
  30 messages.
- **One-off catch-up.** POST `/api/public/email/sync` with
  `{"query":"in:inbox newer_than:2d","max":200}` per person, in a granted
  slot. This route also sends approved replies.

## Heavy readers: smaller pages and indexed filters

These readers are paced by the guard now: rows a minute, a pause after each
full page, and requests a minute. Each could also read less:

- **verify / unsent.** Read all job rows (about 14k) through `allRows`. Use
  `select=` of the needed columns only, filters on the indexed `status` and
  `updated_at`, and counts with `Prefer: count=exact` and `limit=1` where
  only a count is printed.
- **natcat / resolve shards.** Already sharded. Keep shards at 1,000-row
  pages with the guard's pause, and filter on the checked-at column so each
  pass reads only rows due.
- **archive / sweep.** Read by `updated_at` or `found_at` windows, not
  whole tables.

These are code changes in modules that are not mine. They are listed for
their owners.

## Database load: the heaviest readers, and what to change (1 Dec, after the 03:30 UTC high-load notice)

Measured numbers come from public run logs. Everything else is read from the
code and marked as an estimate. Nothing here was run against production.

### The top five readers

**1. A timed apply round.**

- **Measured.** Run 46564997711: 66 to 188 database calls per lane, about
  25 s of database time in the busiest lane. The most frequent calls were
  `GET jobs` (28 to 50), `POST answers` (7 to 51), `PATCH jobs` (8 to 25),
  `GET archive_stubs` (4 to 11), `GET profile` and
  `rpc/applications_today` (5 to 9 each).
- **Estimate.** 14 lanes, each repeated per person, so about 1.5k to 2.6k
  calls an hour for the owner alone. The "standing" lines at the end of every
  lane and every person's run read up to 4,000 queued and 4,000 held job
  rows, plus a day of sent rows. That is the largest row reader, repeated
  14 × people times a round.
- **Fixes.**
  - Print the standing lines only in the lane that leads the round
    (`LEADS_THE_ROUND`), and count with `Prefer: count=exact` and `limit=1`.
  - Read `profile`, `search_config` and `archive_stubs` once per person per
    lane, cached in the process.
  - Batch `POST answers` into one array per application.
  - Ask `applications_today` once per claim, not per check.

**2. verify (03:03 to 03:20 UTC).**

- **What it does.** `unsent`, `stuck`, `platforms` and `outcomes` read job
  rows by status in pages of 1,000 for every person (forusers). The natcat
  report reads a 30-day window.
- **Fixes.**
  - Counts as `HEAD` with `count=exact`.
  - `select=` only the columns printed, never `description`, whose TOAST
    reads are the disk I/O.
  - Filters on indexed columns (below).
  - Done tonight: audits run in the shared `prod-audit` group, one at a time,
    and never start beside an apply, measure, quick or heavy-reader run
    (verify.yml, audit.yml).

**3. measure.**

- **What it does.** `allRows(jobs?status=in.(queued,review,new)&distance_miles=is.null)`,
  plus `allRows(jobs?distance_miles=not.is.null&select=company,location…)`.
  The second reads every measured row each run, to reuse places already
  measured.
- **Fix.** Keep the place-to-distance map as a sealed Actions cache entry,
  as quick.yml keeps its state, and read only the unmeasured rows.

**4. natcat.**

- **What it does.** Four `allRows` reads of `jobs?found_at=gte.<30 days>`
  per run.
- **Fixes.** One read with the needed columns, shared by the four reports.
  An index on `found_at` per person.

**5. sweep and resolve (held on main since 9ff56e8).**

- **What they do.** Read whole employer lists to find the ones due.
- **Fixes.** Filter on the checked-at column with an index, in pages of
  1,000 under the guard's pause and rows-a-minute budget, so each pass reads
  only rows that are due.

### Indexes proposed (text only: no migration added or applied tonight)

Row-level security adds `user_id = app_uid()` to every person's query. The
existing single-column indexes (`jobs_status_idx`, `jobs_updated_idx`) then
return every person's matching rows, which are filtered by user afterwards,
with a heap visit for each. Composite indexes led by `user_id` serve the
policy and the filter in one range scan. Partial indexes keep them small.
EXPLAIN could not be run against production (the hold), so this is reasoning
from the schema and the query shapes. Run EXPLAIN (ANALYZE, BUFFERS) on the
isolated rebuild (`rebuild.mjs sql`) with seeded volume before proposing any
of them.

```sql
-- The interrupted rule, unsent/stuck, the claim's status checks:
--   status=eq.applying&updated_at=lt.X ; status=in.(queued,needs_help)
create index if not exists jobs_user_status_updated_idx on public.jobs (user_id, status, updated_at);
-- Reports over a window: natcat, platforms (found_at=gte.X)
create index if not exists jobs_user_found_idx on public.jobs (user_id, found_at);
-- Sent in a window and the day's cap (applied_at=gte.X)
create index if not exists jobs_user_applied_idx on public.jobs (user_id, applied_at) where applied_at is not null;
-- Set-out postings by reason (stuck, the SmartRecruiters wall, reconcile)
create index if not exists jobs_user_help_idx on public.jobs (user_id, help_reason) where status = 'needs_help';
-- Measuring: only the unmeasured
create index if not exists jobs_user_unmeasured_idx on public.jobs (user_id, status) where distance_miles is null;
```

All of these are additive and idempotent. The code would not need to
feature-detect them, because an index changes no answer.

## Queue watchdog (Workstream 24)

`queuewatch.mjs` (verify.yml, after reconcile; `node forusers.mjs
queuewatch.mjs`) says, for each posting a person has that is neither sent
nor finished, why it is not moving and which existing, validated mechanism
moves it on. It reads only. It never re-queues, presses, or resends; a
posting whose Submit was or may have been pressed is classed
`held_uncertain` and nothing here touches it.

| Class | Meaning | What moves it (existing) |
|---|---|---|
| `held_uncertain` | pressed or may have been | never resent; the person's `reconsiderPosting` only |
| `stale_claim` | in hand past 90 min, not pressed | the next apply round's interrupted rule; **overdue** past 3 h |
| `in_hand` | in hand inside 90 min | the round holding it |
| `out_of_attempts` | queued with 3 attempts | nothing (claim_next_job needs attempts < 3); a person decides |
| `repeatedly_requeued` | queued after 2 attempts | one more attempt |
| `not_measured` | not remote, no distance | measure.yml |
| `outside_radius` | farther than the radius (+3) | never |
| `outside_window` | posted before the freshness window (30 days), or undated outside Workday | never claimed by the lanes |
| `employer_paused` | 3 human checks at its employer in 3 days, nothing sent there in 24 h | clears itself |
| `resume_pending` | claimable, no resume of its own yet | pretailor (tailor.yml) |
| `eligible_waiting` | claimable | the next apply round; **overdue** ("unprocessed") past 24 h |
| `ai_spent_overdue` | parked while the free models were spent, past 6 h + 2 h | the applier's six-hourly re-offer did not run |
| `repeated_answer_failure` | set out for an answer, the same again after a retry | the person's answer, or a defect (unsent.mjs kinds) |
| `needs_person` | any other wait on the person | stuck.mjs / unsent.mjs |

Per lane (hiring system): the claimable postings and the oldest wait; a
lane is **starved** when it has claimable postings and the oldest has waited
more than 6 hours. For one posting: `QUEUEWATCH_WHY=<id>`.

Tested on the isolated stack (res_x, PostgREST on 3102, a synthetic person
with one posting per class): every class came out as seeded, the workday
lane starved (30 h), overdue 2; nothing written. Interrupted workflows are
in docs/CI-AUDIT.md and the clock's own summary (watch.yml).
