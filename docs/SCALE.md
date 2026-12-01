# Scale: 30 people today, designed and benchmarked for 100, 500 and 1,000

Operation Limitless Coverage, part 6. The owner asked that the engine stay at
zero mandatory cost for the 30 approved people, that its architecture admit
100, 500 and 1,000, and that every point where growth would need paid
capacity be named and left to the owner. Nothing billable was switched on.

Three kinds of number appear below, always labelled:

- **PRODUCTION**: read from the live engine's own runs and the database's own
  read-only report (two people: the owner and one approved person).
- **DOCUMENTED**: a provider's published free limit.
- **SYNTHETIC**: made-up people on a throwaway Postgres
  (`loadtest/e2e/scale.mjs`). Not production, and not a promise about it.

Everything new is off until its switch is set, except one change that is the
same as before for up to 100 people (approved members are read a page at a
time; see "What was built").

## 1. The architecture today, with its evidence

| Part | How it works now | Where |
| --- | --- | --- |
| The clock | `watch.yml` runs as a chain (the panel wakes it about every 30 min; a cron 6 times an hour is the way back in) and dispatches each workflow when it is due: apply hourly, quick hourly, tailor hourly, measure and discover every 2 h, the sweep and most employer readers every 4 h. It hands on to itself with `inputs[link]=true`. | `.github/workflows/watch.yml` (the `jobs_list` table; the hand-on at the end). Unchanged by this work. |
| A round of applying | `apply.yml`: a `gate` job (unit checks, form self-test once a version, which lanes have work: `lanes.mjs`) then one job per lane: 14 lanes by portal (`workday@0of3..2of3`, `greenhouse@0of2..1of2`, oracle, ...). Each lane runs `forusers.mjs apply.mjs`. | `apply.yml`, `lanes.mjs` |
| People in a lane | `forusers.mjs` signs in as the owner, lists approved members with a workspace, turns the line one place an hour (`turnOrder`), gives each person an even part of the job's time (`shareOfTime`, never under 8 min), and runs up to 6 people side by side (`parallelLimit`: memory at 600 MB each, load, at most 3 at once on the shared model key). Each person's run is told whose round it is with `AP_ACT_AS`; the database then shows it that person's rows only. | `forusers.mjs` |
| How people are sharded today | By portal lane (14 jobs), Workday and Greenhouse lanes split by posting (`@iofn`), mailboxes in 6 groups (`watch.yml` MAIL_GROUPS, the panel's tick), the sweep one job a person (4 at a time). Not by person within a lane: every lane serves every person. | `lanes.mjs`, `watch.yml`, `sweep.yml` |
| Claims | `claim_next_job()`: takes a per-person advisory lock (`pg_advisory_xact_lock(20261129, hashtext(me))`), counts what was pressed today and what is in hand, stops at the person's `daily_cap`, alternates fresh qualified postings with the backlog (every fourth claim is the backlog's), orders by score plus fit, and moves one row from `queued` to `applying` with `for update skip locked`. `begin_submit()` is the last word before a press: the same lock, the row still `applying` and never pressed, autopilot (START/STOP) still on, today's presses under `coalesce(daily_cap, 50)`; only then `submitted_at` is written. A held or uncertain posting is never handed out again (`send_hold`, `submitted_at`). | `supabase/migrations/20261202130000_fit_rank_order.sql`, `20261130170000_sent_by.sql`, `20261129171000_send_hold.sql` |
| Shared discovery | The quick reader (`quick.yml`, hourly) reads Workday, Greenhouse, Lever and Ashby lists: "every board someone follows, once" (`quick.mjs`, `new Set(people.flatMap(p => [...p.boards]))`), each employer as often as it posts what somebody wants (`cadence.mjs`), conditional requests, a polite per-host client. What is new is then judged and saved per person. The shared employer list (`companies`), places (`geo_cache`) and one copy of each description (`posting_texts`) serve everyone. `forusers.mjs` runs list-building jobs (resolve, indexes, crawl, nearby, feeds) once, for the owner. | `quick.mjs`, `cadence.mjs`, `wdfresh.mjs` (FRESH_SHARED), `forusers.mjs` ONE_LIST |
| Per-person discovery | The sweep (`sweep.yml`, every 4 h) is one job per person, 4 at a time: the panel's search by that person's titles. This is the part that grows with people. `discover.mjs` (every 2 h) shares about 70 minutes among people, at least 1 each. | `sweep.yml`, `forusers.mjs` |
| Private data | Every person's table has the row rule `own_rows`: `user_id = app_uid() and is_active_member()`. `app_uid()` is the signed-in person, or, only when the signed-in person is the owner, the person named in `x-act-as`. Secrets are sealed (AES-256-GCM, key on the runner and the panel's server only): `google_tokens`, `user_keys`, `call_keys`, `site_accounts.password`, `site_accounts.session_state`. Logs carry counts only (`quiet.mjs`). | `supabase/baseline/rebuild.sql` (app_uid, own_rows), `docs/SEALING.md`, `quiet.mjs` |
| Models | Provider-independent already: `provision.mjs` / `src/lib/provision.ts` pool the shared free keys (Gemini, Groq, OpenRouter, a local model where one is set), track each provider's health from its own answers, give each active person an equal share of the day, cache identical questions, and carry on without a model when nothing is left (saved answers, the record, the options' own meaning; written answers wait for the person). Nothing new was needed here. | `provision.mjs`, `src/lib/provision.ts`, `answers.mjs` |

### Shared and private, kept apart

Shared: the employer list, employer reads (once each, whoever is interested),
places, one copy of each posting's description. Private: each person's
postings, scores, queue, applications, answers, mail, keys and sign-ins,
behind `own_rows` and sealing. The synthetic benchmark checks both sides
(sections 4 and 5): each employer read once at every size, and 0 rows of
another person visible through any of 39 tables with a `user_id`.

## 2. The limits that bind

| Limit | Free value (DOCUMENTED) | Today (PRODUCTION, 2 people, 1 Dec 2026) | First crossed at (projection, `capacity.mjs`) |
| --- | --- | --- | --- |
| GitHub Actions concurrent jobs | 20 per account (Free plan) | an hourly round is 9-15 jobs; a 4-hourly sweep 1 job a person | about 91 people (today's per-person sweep); about 366 with a shared sweep |
| GitHub job length | 6 h (apply lanes stop at 330 min) | longest lane 20.5 min (workday@0of3, 00:20 round) | an apply lane's round passes 60 min at about 1,072 people with 6 side by side (SCALE_SHARDS=4: 14 min at 1,000) |
| GitHub minutes | free on a public repository | about 1,700-2,400 job-min a day (estimate from run lengths) | not a limit while the repository is public |
| Supabase database | 500 MB (`usage.mjs` ALLOWANCES) | **125.5 MB (25.1%)**; `jobs` 14,086 rows for 2 people (7,043 a person), `posting_texts` 7,160 shared; file store 0.5 MB of 1 GB (storage.yml report, run 46549675906, read only) | about 39 people after a year, 48 after 3-6 months (growth.mjs, the adaptive archival policy on, rates measured live) |
| Supabase connections | 60 direct, 200 pooled (Nano) | the engine talks over the REST API; 6 appliers a lane at most | not reached: 14 lanes x 6 = 84 short requests at once at most, through the API's own pool |
| Supabase egress | 5 GB a month | not measured here | estimate: the line read alone (one profile read a person a lane a round) is ~0.3 GB a month at 30 people and ~10 GB at 1,000 |
| Supabase Auth | 50,000 monthly active users | 2 | not reached at 1,000 |
| Free models | Gemini 500, Groq 1,000, OpenRouter 50 requests a day (`provision.mjs`); 10% kept for the panel | "a share of 450 requests today across 1 person, 7 used" (workday@0of3, 1 Dec 00:46) | 7 people at the measured 14 applications a day and 16.5 requests each; past that the share falls and the rest is answered without a model |
| Gmail API | 15,000 units a minute a user, 1.2 M a project | a few units a mailbox a read | not reached at 1,000 (about 1,200 units a minute) |
| Google sign-in for Gmail | an app asking for `gmail.readonly` (a restricted scope) may sign in 100 users before Google's verification | not known here whether the panel's app is verified | 101 people, if it is not |
| Runner memory and CPU | ubuntu-latest: 4 vCPU, 16 GB | one person's browser about 320 MB end to end (600 MB budgeted); e2e on a runner: 30 people at 3 side by side 0.67 GB, at 6 1.47 GB, at 10 2.23 GB | 6 side by side is set; memory would allow about 26 at 600 MB |

Job lengths behind the GitHub numbers (PRODUCTION, 1 Dec 2026): sweep 30.1
and 47.3 min a person (run 46525168185); measure 237 s for 2 people
(46537582648); tailor 203 s (46544442006); discover 301 s (46544457474);
quick 396 s, shared (46547867852); watch 14 s; an hourly apply round 9 jobs,
64 job-min (46544449190).

## 3. Projection for 30, 100, 500 and 1,000 people

`node capacity.mjs` (pure, from the numbers above; each assumption is marked
in the file). Job-minutes are runner-minutes; "avg jobs" is job-minutes a day
over 1,440, the floor of what must run at once.

| | 30 | 100 | 500 | 1,000 |
| --- | --- | --- | --- | --- |
| job-minutes a day (today's per-person sweep) | 10,617 | 31,833 | 155,127 | 309,243 |
| avg concurrent jobs (limit 20) | 7.4 | **22.1** | **107.7** | **214.8** |
| the same with a shared sweep (not built) | 2.6 | 6.0 | **27.2** | **53.6** |
| per-person sweep comes round every | 5.2 h (not 4) | 16 h | 3.4 days | 6.7 days |
| apply: busiest lane, one round | 2 min | 6 min | 28 min | 56 min |
| measure: one run (30-min job) | 56 min **est.** | 186 min | 15.5 h | 31 h |
| tailor: one run (20-min job) | 42 min **est.** | 139 min | 11.5 h | 23 h |
| discover: one run (90-min job) | 61 min | 101 min | 501 min | 1,001 min |
| database after a year (growth.mjs, archival on) | 425 MB | 7.0 GB | 47 GB | 99 GB |
| model requests wanted / free pool usable a day | 6,930 / 1,395 (20%) | 23,100 (6%) | 115,500 (1.2%) | 231,000 (0.6%) |
| Gmail units a minute (limit 1.2 M a project) | 36 | 120 | 600 | 1,200 |
| Google sign-in (100 before verification) | ok | **101st** | over | over |

"est.": measure and tailor were 237 s and 203 s at two people; whether that
time grows with each person or with the owner's large queue was not measured,
so the projection takes the pessimistic reading. Watch these two jobs' length
as people are added: if they near their limits, FORUSERS_BACKPRESSURE=1 stops
starting turns that cannot finish, and part-runs (FORUSERS_SHARD) are the fix.

### When each free limit is crossed, and what it would take

| Limit | Crossed at | The free way | The paid way (owner decision; not activated) |
| --- | --- | --- | --- |
| Free model pool | ~7 people | carry on without a model (built in); each person's own free key, in their own name (Advanced Settings) | a paid model tier |
| Per-person sweep every 4 h | ~25 people | share the sweep's employer reads as the quick reader does (recommended; discovery's owners) | none needed |
| Supabase 500 MB | ~39 people (a year) | the adaptive archival policy (in place); shorter retention (the owner's setting) | Supabase Pro, **$25 a month** (8 GB database, 250 GB egress, 100,000 users); disk past 8 GB about $0.125 a GB a month; a larger compute size likely at 500+ (Supabase's price page) |
| GitHub 20 concurrent jobs | ~91 people (~366 with a shared sweep) | partitioned lanes (built, SCALE_SHARDS) use the 20 well but do not add to them; a self-hosted runner on a machine the owner already has (no GitHub charge) | GitHub Team or Enterprise for more concurrency, or larger runners (billed per minute even on a public repository) |
| Google sign-in, 100 users | 101 people (if unverified) | each person's own Apps Script bridge (`gmail-bridge/Code.gs`, in their own account) | Google's verification of the restricted Gmail scope, which requires a security assessment by an approved assessor (a fee) |
| Supabase egress 5 GB | estimated ~600-1,000 people | read the line once a round, not once a lane (recommended) | included in Pro (250 GB) |

At **30 people the engine stays at zero mandatory cost**: no hard free limit is
crossed (`node capacity.mjs servable`: 38 people with today's configuration,
bound by the database at a year's growth). The soft limits at 30 are the model
share (20% of model work paid by the free pool; the rest deterministic or
waiting for the person, as today) and the sweep's cadence (every ~5 h rather
than 4).

## 4. Benchmark: 30, 100, 500, 1,000 people (SYNTHETIC)

`node loadtest/e2e/scale.mjs 30,100,500,1000 <workers>` (or e2e.yml with
`bench=scale:30,100,500,1000`). Production structure (the baseline and every
migration since, as `stack.mjs` builds it), the real `claim_next_job` and
`begin_submit`, the real row rules; employers answer at once, no browser, no
mail, no model, no network. 24 queued postings a person, 40 more for those who
never set a cap; caps 300 (owner), 10, 30 or never set (50).

Run on GitHub (e2e.yml run 46550352399 on fc/scale, ubuntu-latest, Postgres
16.16 service, 6 workers; the step took 96 s for all four sizes):

| people | 30 | 100 | 500 | 1,000 |
| --- | --- | --- | --- | --- |
| people a worker (6 parts, stable hash) | 4-8 | 14-19 | 80-88 | 164-171 |
| claims taken and sent (6 a person) | 174 | 594 | 2,994 | 5,994 |
| claims a second, all workers | 501 | 680 | 765 | 754 |
| claim + press latency p50 / p95 | 6.8 / 12.3 ms | 7.0 / 11.0 ms | 7.2 / 11.0 ms | 7.4 / 11.4 ms |
| applications a worker-minute (database share only) | 5,014 | 6,796 | 7,648 | 7,536 |
| contention: 6 workers on the same 20 people, claim p95 (vs. partitioned) | 11.6 ms (4.6) | 11.6 ms (3.5) | 12.8 ms (3.4) | 11.8 ms (3.4) |
| sent twice | **0** | **0** | **0** | **0** |
| held at the press by the cap (never set: 50) | 30 | 30 | 30 | 30 |
| anybody past their own cap; postings left in hand | **0; 0** | **0; 0** | **0; 0** | **0; 0** |
| fair share: capacity a third of demand (slots/wanted) | 62/186 | 558/1,676 | 3,358/10,076 | 6,858/20,576 |
| Jain's index, least served first vs. the old fixed order | 0.73 vs 0.70 | 0.77 vs 0.56 | 0.91 vs 0.51 | 0.94 vs 0.51 |
| least-served person's applications, fair vs. fixed order | 10 vs 6 | 10 vs 6 | 10 vs 6 | 10 vs 6 |
| queue depth before / after | 1,000 / 344 | 3,400 / 1,828 | 17,000 / 10,228 | 34,000 / 20,728 |
| database bytes a person a day (62 finds, 14 applications, hot, before lean storage) | 525 KB | 525 KB | 504 KB | 505 KB |
| shared discovery: requests to the busiest employer | **1** | **1** | **1** | **1** |
| people interested in an employer (median) | 2 | 6 | 31 | 62 |
| reads if each person read their own (vs. 394-400 shared) | 750 | 2,500 | 12,500 | 25,000 |
| GitHub jobs a round starts: apply / sweep | 15 / 32 | 15 / 102 | 15 / 502 | 15 / 1,002 |
| database requests to read the line, a round (14 lanes) | 448 | 1,428 | 7,084 | 14,154 |
| isolation: rows of another person seen (39 tables, up to 99 people each; naming the owner without being the owner; every person through the owner) | **0 / 0 / 0** | **0 / 0 / 0** | **0 / 0 / 0** | **0 / 0 / 0** |

Run again at the branch's head (e2e.yml run 46552691400): the same safety
results at every size, 574-925 claims a second, p95 9.0-10.8 ms.
The same benchmark on a local machine (Postgres 16.15, 4 CPUs, 8 workers) gave the
same safety results and 621-1,092 claims a second, p95 10.6-15.5 ms.

What the benchmark says, and what it does not:

- The database's claim path is not the constraint at any of these sizes: the
  engine needs about 14 applications a person a day (PRODUCTION average),
  0.16 a second at 1,000 people, against hundreds a second here. Supabase's
  free instance is smaller than these machines; that was not measured.
- Applications a runner-minute end to end are set by the employer's form,
  not the database: 25-131 s an application (PRODUCTION, `scale.mjs`), so at
  most about 4.6 a runner-minute with 6 side by side. The synthetic figure
  above is the database's share only.
- Fan-out is flat for applying (15 jobs a round at any size) and grows with
  people for the sweep (one job a person) and for reading the line (one
  request a person a lane).
- Shared discovery stays flat: one request per employer whether 2 or 62
  people want it.

## 5. What was built, and its switches

Every switch is off while unset; each can only make a round do less, never
more. The daily cap, STOP, `begin_submit`, never sending twice, held and
uncertain postings never resent, and the test-account fence
(`AP_TEST_ACCOUNT`, `testfence.mjs`) are untouched: they live in the database
and in `apply.mjs`, which this work does not change.

| What | Switch (where set) | Default | Status |
| --- | --- | --- | --- |
| **Partition by person.** `partition.mjs`: FNV-1a over the person's id, part = hash mod n; the owner is part 0. Stable (the same on every machine and run), disjoint and complete (unit checks). | `FORUSERS_SHARD=i/n` (env of forusers.mjs) | unset: everyone | implemented, unit-tested, synthetic-benchmarked (each worker its own part) |
| **Partitioned lanes.** apply.yml's gate splits every lane into n parts (`lane#i/n`); each part's job serves only its people. 14 x n jobs; GitHub still runs 20 at once. | repository variable `SCALE_SHARDS` (2-8) | 1: lanes exactly as before | implemented; YAML parses; the lane split itself not run on GitHub (a real round would apply for real); the part-by-person rounds it starts: e2e scenario `partition` |
| **Backpressure.** `backpressure.mjs`: before each person's turn, the job's time left against the turn (5 min kept back; `FORUSERS_JOB_MIN`, `ROUND_STARTED_AT`), the database's size (`storage_report`, read only) against the 425 MB critical line (85% of `SCALE_DB_BYTES` on a larger plan), and the shared model pool when told (`MODEL_POOL_LEFT`; said, or a stop with `BACKPRESSURE_MODEL=stop`). Stops starting turns and says why in one line of counts. | `FORUSERS_BACKPRESSURE=1` (vars in apply.yml, measure.yml) | off | implemented, unit-tested; e2e scenario `backpressure` (real engine, synthetic people) |
| **Fair share.** `fairshare.mjs`: least served today first (`applications_today`), people at their own cap not started; `allot` shares slots round-robin by least served, never past own cap (50 if never set) or the owner's 300. | `FORUSERS_FAIR=1` (vars in apply.yml) | off (the hour's turn, as before) | implemented, unit-tested, synthetic-benchmarked (Jain 0.94 vs 0.51 at 1,000); e2e scenario `fair-order` |
| **Capacity.** `capacity.mjs`: the people a configuration serves before a hard free limit, and what each size crosses. forusers.mjs serves at most that many, in approval order, and counts the rest ("not started until capacity is raised"). | `FORUSERS_CAPACITY=<n>` or `auto` (vars in apply.yml, measure.yml) | off | implemented, unit-tested |
| **Members a page at a time.** forusers.mjs read one page of 100 approved members, so a 101st was never reached. Now pages of 100; for 100 or fewer the same single read as before (unit-checked). | none | on | implemented, unit-tested |
| **Synthetic benchmark.** `loadtest/e2e/scale.mjs`; `bench.mjs scale:<sizes>` runs it from e2e.yml. | e2e.yml input `bench` | - | implemented; run locally and on GitHub (run 46550352399) |
| **Scenarios on the real engine** (synthetic people, mock employers): `partition` (two part-rounds: part 0 serves the owner and its own people only; between them everybody once), `fair-order` (a person at their cap not started, the rest served), `backpressure` (database line and too little time each stop every turn and say why; with room the round is as before). Asked for by name; not in "all". | e2e.yml input `scenarios` | - | implemented |
| Provider-independent models | already present (`provision.mjs`, `provision.ts`) | - | nothing new needed |

The three scenarios on GitHub (e2e.yml run 46551678791 on fc/scale, 5
synthetic people, mock employers, the real engine; 3 of 3 passed):
`partition`: part 0 served the owner and its 2 people and nobody else, the
two parts between them all 5, 10 of 10 ordinary postings sent, none twice;
`fair-order`: the person already at their cap was not started (0 sent), the
other 4 sent 2 each, none twice; `backpressure`: 0 sent with the database past
its line, 0 with too little time (each round said why), 10 of 10 with room,
nothing twice, nothing left in hand. The same run's other steps (job-board
routing, a whole round with no extension, the assessment lane) passed with
every switch off.

`node capacity.mjs check <n>` exits 1 when n people are past what the
configuration serves: the check an approval step can call. Refusing an
approval in the panel itself is not built (the approval screen is outside this
work's files; a database rule would need a migration): an owner decision.

## 6. Decisions for the owner

Each is the owner's; nothing here was activated.

1. **Supabase Pro ($25 a month)** when the database nears 425 MB (the
   critical level): at about 39-48 people at the measured rates. Not needed
   for 30.
2. **More concurrent jobs** past about 90 people (today's sweep) or about 366
   (with a shared sweep): a self-hosted runner on a machine the owner has (no
   GitHub charge), or a paid GitHub plan or larger runners.
3. **Google verification of the Gmail scope** (a paid security assessment)
   before a 101st mailbox, or the free Apps Script bridge for those people.
4. **A paid model tier**, or each person's own free key, if more than about a
   fifth of model work at 30 people (6% at 100) should be done by a model.
5. Turning on the switches: `SCALE_SHARDS`, `FORUSERS_FAIR`,
   `FORUSERS_BACKPRESSURE`, `FORUSERS_CAPACITY` (repository variables).
   Recommended first: `FORUSERS_BACKPRESSURE=1` and `FORUSERS_CAPACITY=auto`.

## 7. Not done here, for the owners of those parts

- Share the sweep's employer reads (discovery): the largest per-person cost
  (232 job-minutes a person a day) and the first cadence to slip (~25 people).
- Part-runs for measure and tailor (FORUSERS_SHARD as a matrix, the hand-on to
  applying once, after the last part).
- Read the line once a round (the gate) instead of once a lane: 14x fewer
  database requests.
- Backpressure inside a turn (apply.mjs, X's): the patch is in
  `docs/completion/fc-scale.md`.
