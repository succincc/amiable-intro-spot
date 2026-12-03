# System map (Operation Renaissance, 2 Dec 2026)

Branch `ren/sys`. Traced from what runs, not from imports: each row names what starts the subsystem, and the
newest run of that starter on main in GitHub's record (read 18:35 UTC, 2 Dec, REST only). No production
workflow was started for this document. Words used: **built** (code exists), **wired** (a starter reaches
it), **enabled** (no switch holds it off), **deployed** (on main; panel parts: published by Lovable),
**invoked** (a production run on record). "On record" means the last 28 hours only: see break B1.

## 0. Breaks found (each is flagged again in its row)

| # | Break | Evidence | State |
|---|---|---|---|
| B1 | **Run history is being deleted at about 28 hours.** Not the 1 Dec event the pre-flight assumed: it is continuous. | Run 46576443947 (1 Dec 04:40 UTC), cited overnight, answers 404 now; the oldest run on record is 1 Dec 14:44 UTC; 613 runs in all. `cleanup.yml` ran once (25 Nov, 3 runs deleted) and its own run and log are still there, so this is neither that workflow nor log retention (which keeps the run). Nothing in the repository deletes runs. | **Not established who or what deletes.** Owner: Settings, Actions (retention), and the account's security log for run deletions; any outside tool holding a token. Code: `cleanup.yml` guarded; daily counts now kept in the database (section 2). Every run id cited in the audit is gone within a day of its run |
| B2 | watch.yml was unreadable to GitHub on this branch for two pushes | Runs 46939277242, 46940234921 ("`.github/workflows/watch.yml`", push, failure, no jobs): the look step's script had passed 21,000 characters with an expression in it | Fixed on this branch (`93709bd`: the script carries no expression; `wfcheck.mjs` refuses one over the limit). Main was never affected. Two failure mails went to the owner |
| B3 | The timed audit almost never runs | `audit.yml` 46846733530 (schedule, 2 Dec 09:00): "held: 1 production run(s) in progress", exit 75 in seconds; with a round every hour this is most days, and each one mails the owner | Fixed on this branch: a timed run waits up to 40 minutes for a gap |
| B4 | A job's "turn" on the clock was any branch's run | `watch.yml` took `.workflow_runs[0]` whatever its branch: a certification run of `measure.yml` from a branch put production's off a period, and a failed branch run was started again by the clock | Fixed on this branch (main's runs only) |
| B5 | The panel's backup wake could fail unseen | The clock's log struck out the panel's answer (`"watch":"[…]"`), so an expired or missing `GITHUB_TOKEN` in the panel showed nowhere | Fixed on this branch: said in fixed words; one issue (`clock-backup`) when the token is missing or refused. Last proof the token worked: run 46939204295 (`tick`, 18:22 UTC) |
| B6 | `secaudit provenance` read one page | `limit=20000` in one request; the database answers 1,000 at most, so receipts past the first thousand read as absent | Fixed on this branch (paged). The 17 / 11 / 24 of the last run may be overstated: run it again (section 9) |
| B7 | The health check called 0 sent "well" | Clock log 17:29 UTC: `"health":"well"` on a day with 0 sent; `healthCheck` asks only "anything in 72 hours?" | The production alarm (section 2) is the answer; the panel's check is unchanged |
| B8 | Lanes report "nothing was waiting" while postings are queued | Round 46933481608 (17:29 UTC), lanes greenhouse@0of2 and oracle: "verdict: 0 sent of 0 tried - nothing was waiting in this lane"; holds report: about 2,150 queued postings held by the owner's rules | Not a defect by itself (owner settings); the alarm's "starved" sign will say so once, with the count |
| B9 | `assesslane.e2e.mjs` had never run, and failed 5 of 19 when it did | With migrations 22 to 24 applied the test's own session could not claim: it signed in as the member, not as the engine | Test corrected (the engine acts for the person, as production does) and wired into `e2e.yml`; 21 of 21 with the guards, 20 of 20 without. No engine defect |
| B10 | `calendar.server.ts` line 200 reads only `profile.timezone`, a column no migration makes | grep: only `scheduling_prefs.timezone` exists; the second reader (line 232) prefers the preferences and is right | That one reader always falls back to America/New_York, whatever zone the person set. Small; not changed here. Route: coordinator |
| B11 | The engine signs in as the owner for everybody | `ENGINE_EMAIL` is empty in every run (mail 46933718596); `engine_identity` (#23) is not applied | Owner's password change or lock-out stops every person's rounds; section 8 |
| B12 | **A job that runs less often than daily is started again whenever its run leaves GitHub's record** (found by `asr/life`) | `watch.yml`: no run on record is "never run; started". Clock 46972368176 (2 Dec 21:15): "indexes.yml: never run -> never run; started", "nearby.yml: never run -> never run; started". With runs deleted at a day (B1), `indexes.yml` (every 720 hours) and `nearby.yml` (72) run about daily | Fixed on `asr/life`: the clock keeps its own note (`clocknote.mjs`: one issue's body, read only where GitHub has no run for a job of a day or more). Every failure is "start", as before. Its own look script run with stand-ins: indexes "not due", nearby started and noted |
| B13 | **The tailored resume never reached an employer** (found by `asr/life`) | `apply.yml` runs Node 20; `pdfjs-dist@6.5.438` needs Node 22 (`Promise.withResolvers`). Every read-back threw and was counted as about ten problems with the resume; with none passing, the person's own resume goes. Rounds 46945373165, 46958440993, 46966428578, 46983934974: 50 of 50 read-backs failed, 0 passed, 38 sent as "own". Since `05d5d38` (30 Nov). `checks.yml` never read a real file on Node 20 | Fixed on `asr/life` (`resumeverify.mjs`: the standard's definition where missing; a reader that breaks falls to the next and is "not checked", never a failed resume). Reproduced and verified on Node 20.20.2; a unit check now reads a real file on both Nodes |

## 1. Subsystems

Columns: starter · input · output · consumer · enabled · deployed · invoked in production (newest run on main)
· on failure.

| Subsystem | Starter | Input | Output | Consumer | Enabled | Deployed | Invoked in production | On failure |
|---|---|---|---|---|---|---|---|---|
| Onboarding | The person, in the panel (`journey.functions.ts getJourney`, `review.functions.ts`); engine side `onboarding.mjs` only in `verify.yml` | profile, resume, the eight one-time confirmations | `review_marks`, confirmed facts, START allowed | `factgate.mjs heldFacts` in every round | yes | yes | Panel: not observable from here. Round 46933481608: "default facts held: 3 (over_18, can_background_check, willing_to_relocate); statements answered: 0 of 4" | Nothing fails; held facts stop forms. **This is the largest present stop** (awaiting the owner) |
| Candidate knowledge | `apply.mjs` imports `knowledge.mjs` (`knowledgeAnswer`) each round; panel `knowledge.functions.ts` | profile, resume, `candidate_knowledge` | an answer with its provenance, or "unknown" | answer resolution | yes (`CANDIDATE_INTEL` default 1) | yes | every apply round (46938610762 in progress 18:19) | unknown is parked for the person, never guessed |
| Resume | `tailor.yml` (clock, hourly: `pretailor.mjs`); in the round `inhousefirst.mjs`, `resumecraft.mjs`, `resumeverify.mjs` | resume text, posting | tailored resume on the posting, PDF/DOCX at send | applier | yes | yes | tailor 46935016574 (17:54, success), 33 runs on record | falls back to the person's own resume; `resumeverify` refuses unsupported claims |
| Catalogue | `natcat.yml` (clock, 6 h, **held**), `resolve.yml` (clock, 6 h, **held**), `indexes.yml` (720 h), `crawl.yml` (24 h), `nearby.yml` (72 h), `natcold.yml` (by hand) | public lists, discovery's finds | `companies`, `company_candidates` | discovery readers | **natcat and resolve held since 1 Dec** (`held_for_db_load`) | yes | natcat 46674976254 and resolve 46675280583 (1 Dec 15:05, by hand, their only runs); crawl 46931271716 (17:04) | breaker gate first; held jobs logged every look. **Break:** recorded as restored, were not. Restored on this branch pending one measured run each (section 9) |
| Discovery | clock: `quick.yml` (1 h), `sweep.yml` (4 h), per-system readers `oracle`, `successfactors`, `icims`, `adp`, `ukg`, `jobposting`, `boards`, `major-boards` (4 to 6 h), `feeds`, `smartrecruiters`, `usajobs` (12 h), `discover.yml` (2 h) | catalogue, search settings | `jobs` rows `new` | scoring | yes | yes | quick 46935013143 (17:54), sweep 46914048236 (15:23), discover 46938631780 (18:19); all success, 0 failures on record | failed run started again once by the clock; breaker holds heavy readers when the database is slow |
| Eligibility | `measure.yml` (clock 2 h, and handed on by the sweep): `measure.mjs`, `eligibility.mjs`, `geo.mjs`, `fresh.mjs` | new postings, the person's radius and rules | `distance_miles`, `skip_reason`, status `queued` / `review` / `skipped` | ranking, claim | yes | yes | measure 46941071674 (18:30, success), 36 on record | unmeasured postings are passed over by the claim ("no distance measured"), counted by `verify` |
| Ranking | `measure.yml` step `fitwrite.mjs` (batched rank writes) | scores, fit signals | `fit_rank` | `claim_next_job` order | yes (migrations 20261202130000, 20261204100000) | yes | as measure | without the rank the claim orders by score, as before |
| Queue | status `queued` in `jobs`; `answerback.mjs`, `refixed.mjs` (`requeueStaleParked`), `reconsider_posting` put back | parked postings, fixes, answers | queued postings | claim | yes | yes | every round | never one pressed or held (`submitted_at`, `send_hold`) |
| Claim | `apply.yml` lanes (`lanes.mjs`, `claimpage.mjs`, `claim_next_job`), `fastlane.mjs` from `measure.yml` | queued postings, lane, rules (`HOLD_SYSTEMS`, radius, freshness, rests) | status `applying` | execution | yes | yes | apply (timed) 46933481608 (17:29): 10 lanes, 0 failed; 61 runs on record, 0 failures | stale claims (90 min, no press) go back at the next round's start |
| Answer resolution | in the round: `apply.mjs answerQuestion` and its chain, `answerback.mjs`; whole pass `answers.yml` (`resolveall.mjs pass`) by the panel's button only | questions, knowledge, standing answers | answers, released postings, `resolve_passes` | execution | yes | yes | answers 46809686346 (2 Dec 04:25, the button): its only run. **Break:** no schedule. On this branch: on the clock every 6 h, never beside a round | unanswered is parked `incomplete`; the pass releases through the same guards. Two chains still disagree (handover cause 2: agent INT) |
| Execution | `apply.yml` (clock hourly `as_scheduled=true,max_jobs=60`; also handed on by measure) | claimed posting, answers, resume | filled form, press | submission verification | yes; `AGENT_FALLBACK` off, `ZB_FIELD_RELEASE` off | yes | 46933481608: owner "0 of 300 sent today"; lanes "nothing was waiting" or stops on held facts | 667 discarded errors in the fill path (pre-flight P3-A: agent EXE); stops are parked with a note |
| Submission verification | in the round: `submitgate.mjs` (`begin_submit` before the press), `formverify.mjs`, `uncertain.mjs`; after: `verify.yml`, `receiptgap.mjs`, `reconcile.mjs` | the press, the page after it | `submitted_at`, `applied_at`, `send_hold`, `application_evidence` | accounting, mail matching | yes | yes | in every round; `verify.yml` 46743168142 (1 Dec 20:55, by hand; no schedule) | uncertain is held and never pressed again |
| Mail ingestion | `watch.yml` asks the panel every look (`/api/public/cron/tick`, engine key), `mail.yml` (GitHub's timer, hourly when it fires) and `mailcatchup.mjs` | each person's Gmail (panel's `google_tokens`) | `emails` rows | classification | yes | yes (panel) | clock 17:29: "read 19, stored 15, people 2 of 2"; mail 46933718596 (17:33, schedule): catch-up "listed 9, read 2, filed 1, errors 0; 2 h behind" and "listed 1, read 1; 7 h behind" | a mailbox not reached is first in line next time; breaker open: not asked. **Limit:** the second person's mailbox was 7 hours behind |
| Classification | panel, at ingestion: `classify.server.ts`, `mailtransition.ts`; database trigger `sync_job_from_email` moves the posting | a message | category, kind, posting status (interview, offer, rejected, confirmed) | panel, outcomes, alarm | yes | yes | not visible in logs (counts only: "stored 15"); isolated measure `lifecycleaudit.mjs`: 71 of 75 read right, 42 of 42 status-moving readings right (now a unit check); production audit `mail.yml audit=` by hand only | a low-confidence reading moves nothing. **Gap:** no production accuracy figure since the last by-hand audit; `secaudit provenance` signs (section 3) |
| Correspondence | panel tick: drafts, `reply_switches` (six kinds), `outreach.yml` (clock 6 h, `mode=send`) | classified mail, switches | drafts; sends only where switched on | the person | drafting yes; **sending off**: `OUTREACH_SEND_KEY` unset on purpose, every reply switch off by default | yes | outreach 46935026873 (17:54, success: nothing to send without the key); tick "drafted 0, sent 0" | nothing is sent without the key and the switch |
| Interview scheduling | panel tick ("booked" count), `booklinks.yml` (by hand only), `scheduling.functions.ts`, `calendar.server.ts` | scheduling links in mail, `scheduling_prefs`, calendar | `booking_requests`, a booked time | the person | **off by default** (`book_from_links` false per person) | yes | `booklinks.yml`: never run on record; tick: "booked 0" | one step at a time (migration #22); uncertain is the person's. Break B10 |
| Assessments | panel tick (`assessagent.server.ts`, hourly after the mailbox); `assess.yml` (by hand only, with a mode) | invitations in mail, portal stops | `assessments` rows, permitted completions | the person | records: yes; the lane: **off unless started** | yes | `assess.yml`: never run on record. Isolated: `assesstest.mjs` and now `assesslane.e2e.mjs` in `e2e.yml` | handed to the person unless permitted in writing |
| Recruiter intelligence | `outreach.yml` (lists and notes), `employerintel.mjs` (`universal.yml`, by hand), `recruiter_visibility` (opt-in) | employer pages, mail | notes, visibility records | correspondence | opt-in only (owner decision); sending off | yes | outreach as above; `universal.yml` never run on record | nothing sent |
| Continuous improvement | `improve.mjs` (`stuck.yml`, by hand), `maintreg.mjs` (`summary.yml`, daily), `refixed.mjs` in every round | stops on record, GitHub's run record | registry, the day's report, one retry per registered fix | engineers | `MAINT_SAVE` 0, `WATCHDOG_SAVE` 0 (repository variables): reports only, nothing kept | yes | summary 46864378423 (10:45, schedule, success); `stuck.yml` never run on record | none needed. **Break:** fixes of 2 Dec are not in `REFIXED` (pre-flight P1-A: agent EXE) |
| Workers | GitHub runners; `forusers.mjs` (each person in turn), `session.mjs` (one sign-in a round), `budget.mjs`, `dbuse.mjs` | the owner's login, the member list | each person's round | every job | yes | yes | round 46933481608: "2 people's rounds done; 0 ended in an error"; 80 database calls, p95 132 to 153 ms, 0 of 5xx, 0 sign-ins in a child | round ends "degraded" (exit 75) when writes were lost |
| Schedules | `watch.yml` (the clock: a chain of runs 25 minutes apart, GitHub's own timer six times an hour as the way back in, the panel's wake as backup) | GitHub's record of each job's last run, the breaker | dispatches | every timed job | yes | yes | watch 46935000741 (17:54, chain) and 46939204295 (18:22, the panel's `tick`); 98 on record, 0 failures | section 2 |
| Recovery | start of every round (stale claims, `requeueAwaitingMail`, `requeueStaleParked`), `watchdog.mjs --apply` (by hand), breaker restoration (`restore.mjs`) | parked and stale postings, the breaker's state | postings back in the queue | claim | yes | yes | every round; breaker "closed" all day (clock logs) | never anything pressed or held |
| Admin | panel (owner only: members, `admin_overview`, reset), `block.yml`, `setting.yml`, `seal.yml`, `tenancy.yml`, `rebuild.yml`, `cleanup.yml` (all by hand) | the owner's action | members, blocks, settings | everything | yes | yes | none of the by-hand workflows has a run on record in the window | each refuses without the owner's login |

## 2. Scheduling and the production alarm (what changed on this branch)

- **Hold list.** `held_for_db_load` is empty on this branch (two separate commits, one per job, so either can be
  reverted alone if its measured run fails). Any entry must carry `# hold: <job> | since <day> | <why>`;
  `clockjobs.mjs holdList` and a unit check refuse one without it, and a reason without its hold.
- **The whole Resolve All pass** is the clock's last job, every 6 hours, behind the breaker's gate, and gives
  way to an application round twice: the clock does not start it while a round is queued, running or was
  started in the same look, and the job itself ends without doing anything if a round is running when it
  starts. Its concurrency group already keeps it from running beside itself.
- **Single point of failure.** The chain is self-keeping; GitHub's timer (six chances an hour) and the panel's
  wake are the ways back in. The clock's own token is the workflow's and does not expire. The panel's
  `GITHUB_TOKEN` can: now said and raised once (B5). Missed runs: the alarm's `late-job` sign. Duplicate
  dispatch: "running now" on main's own runs (B4), and each production job's own concurrency group.
  **Owner's:** the panel's `GITHUB_TOKEN` and `GITHUB_REPO` (set, dated, renewed before expiry), `ENGINE_API_KEY`.
- **Production alarm** (`prodalarm.mjs`, in `health.yml`, about once an hour, main only, never failing the
  probe): `low-sending` (sent in 24 h under half the daily mean of the seven days before, with at least 5
  tried and a mean of at least 2), `starved` (three finished rounds with every lane empty while postings are
  queued), `no-rounds`, `late-job` (a clock job not run within twice its period), and the top stop reason.
  One issue labelled `production-alarm`: opened at the first sign, one comment when the set changes, closed
  when it clears. On 29 Nov's figures (2 sent against 30 a day, 40 tried) it raises `low-sending` the same
  day (unit check).
- **History that outlives the logs.** Each person's day (sent, tried, queued, top stop) is kept in
  `panel_summary.body.days`, 120 days, by `save_panel_summary` (already on production; nothing new to apply).
  The first run reads 30 days back from `jobs.applied_at`. `catsummary.mjs` keeps the part when it saves.

## 3. Accounting

- **Today.** `applications_today()` counted the UTC day (the count turned over at 19:00 Eastern). Migration
  `20261210100000_person_day.sql` makes it the person's own day (`scheduling_prefs.timezone`, else
  America/New_York). `begin_submit` and `claim_next_job` are untouched: the limit still holds in the UTC day
  as well, so nothing is loosened. Moving those two to the same day needs both functions recreated from
  bodies whose applied state in production is unverified: left for the coordinator's decision.
- **Provenance signs** (`secaudit provenance`; read-only, now with a breakdown). From code:
  - *Receipt older than its application (17).* A receipt is put with a posting by employer and role; times are
    not compared, and `sync_job_from_email` confirms whatever the order. Expected for `found_applied` (written
    when the engine found the earlier application) and `by_hand` ("I applied" is stamped when said). For an
    engine send, the receipt belongs to an earlier application to the same employer and role. The breakdown
    says how many of each, and by gap.
  - *Confirmed with no receipt (11).* `alerts.server.ts` records a job board's own receipt as an application
    already confirmed, with no mail row of the posting's (`by_hand`); a receipt filed again under another
    kind keeps the confirmation (only a move to another posting takes it back); a receipt's row removed by
    retention. The audit also read one page only (B6), which alone produces this sign.
  - *Sent with no press record (24).* The press column began with migration 20261129090000 and is written
    only where the database has it; the sign counts from 29 Nov 00:00 UTC, so sends of the hours before the
    column was live carry none. A posting parked "unconfirmed" and made applied by its receipt is the other
    path. The breakdown prints them by day.
  - Nothing is deleted or sent again on any of these.

## 4. Areas the pre-flight did not examine

| Area | What the code does | Evidence | Open |
|---|---|---|---|
| Mail ingestion and classification, end to end | Section 1 rows. Trigger order: classify, then `sync_job_from_email` moves status; a low-confidence reading moves nothing | Isolated: 71 of 75, status-moving 42 of 42 (interval 91.6 to 100%). Production: ingestion counts each look; no accuracy figure | Run `mail.yml audit` (section 9). The second mailbox 7 h behind. Email-ownership proof (I11) still open |
| Sign-in expiry in long rounds | A lane may run 330 minutes; a session lasts an hour. `session.mjs`: one sign-in a round, children are handed the session without its refresh token and sign in for themselves when it runs short; `signinretry.mjs` backs off | e2e scenario `session-expired` (isolated). Production: every child shows "0 sign-in(s), 0 refresh(es)" in rounds of a few minutes; no long round on record | **Unproven in production** for a round past an hour. All of it rests on the owner's login (B11) |
| Claim races with more than two people | `claim_next_job` takes one row `for update skip locked` under the person's own id; `begin_submit` holds an advisory lock per person | `loadtest/fastlane.race.sh`, e2e sizes to 30 people (isolated). Production has 2 people | Unproven above 2 in production (audit G3); nothing suggests a defect |
| Database cost and caches | `dbuse.mjs` counts and caps each process (`AP_DB_MAX_REQUESTS`), `budget.mjs` guards, `descache.mjs`, `panel_summary` for the panel | Round 46933481608: 80 calls, 4,890 rows, about 1 MB a lane, p95 132 to 153 ms, 0 errors; ten lanes a round | Each lane reads the same 4,890 rows: about 49,000 rows an hour for a round that tries nothing. `peek.mjs` exists to end such a lane early; whether it is in effect here was not traced. Route to agent EXE |
| The browser extension | Optional. `extension/` (manifest, background, content, popup), zipped to `public/applypilot-extension.zip`; `checks.yml` fails when the zip and the source differ; `extension-test.mjs` | checks 46810005343 (main, success) | Signs in with the panel's email and password (no narrower credential exists). No production use is measurable from the engine. Not needed for autopilot (`docs/EXTENSION-FREE.md`) |

## 5. Modules nothing invoked (pre-flight P3-B)

The pre-flight counted references; eight of the eleven are imported by `unit.mjs`, which `checks.yml` runs on
every push, so they do run. Each, in one line:

| Module | Now | Reason |
|---|---|---|
| `certify.mjs` | unit (its functions); its command by hand | the coordinator's certification record: a tool for a person, by design |
| `clocksim.mjs` | unit | runs the clock's own shell lines on every push; was already wired |
| `answerbench.mjs`, `boardbench.mjs`, `proseb.mjs`, `resumeheldout.mjs`, `stopbench.mjs` | unit | each feeds a unit check on every push; were already wired |
| `archivebench.mjs` | **wired:** `storagebench.yml` | was mentioned only in comments; a 77-second reproducible benchmark belongs with the storage benchmark |
| `fallbackaudit.mjs` | **wired:** the daily `audit.yml` | the old fallback writer is still live and its answers are never saved; the public logs it reads last about a day (B1), so it must run daily or not at all |
| `lifecycleaudit.mjs` | **wired:** unit (Node 22) | the mail reader's held-out measure, with a floor: no status-moving reading wrong, never under 71 of 75 |
| `assesslane.e2e.mjs` | **wired:** `e2e.yml` through `loadtest/assesslane.run.mjs` | corrected first (B9) |

A unit check now fails when a root module is invoked by nothing and is not listed as standing alone on purpose.

## 6. Owner-only branches in the engine (grep of `ownerRound` / `memberActAs`)

| Where | Difference | Kind |
|---|---|---|
| `apply.mjs` 17353 (`SEND_REVIEW`) | the owner's review band is sent unasked in the owner's round; a member's stays held for their yes | **throughput differs by person**; the owner's standing order. Decision for the owner: offer members the same switch |
| `apply.mjs` 16788, `lanes.mjs` 74, `peek.mjs` 150 | autopilot is always read for a member; for the owner only in a timed round (a run by hand may apply with it off) | safety, in the owner's favour only for the owner's own applications |
| `agent.mjs` 223, `apply.mjs` 16827 | the fall-back reader's trial: the owner's round only | trial scope |
| `ukgflow.mjs` 41 | the UKG controlled test: the owner's only | trial scope |
| `setting.mjs` 42 | flips the owner's own search only | admin |
| `forusers.mjs ONE_LIST`, `sysprobe.mjs`, `catsummary.mjs` 126 | the shared catalogue is built once, in the owner's round | shared data, by design |
| `enginecreds.mjs` (`OWNER_RIGHTS`), every workflow | every round signs in with the owner's login | **B11:** one login for everybody |

## 7. Security: state of each material concern

| Concern | State |
|---|---|
| Migrations #23 (`engine_identity`) and #24 (`trusted_evidence`) | On main, **not applied** in production. Verified here on the production structure: in the documented order (22, 23, 24) and in file order (23, 22, 24), each twice: no error, identical schemas. #24 without #23 stops at its first statement (`is_engine` missing) having installed nothing. `sec-isolation`, `engine-identity` (40 of 40 identity answers unchanged with the list empty) and `trusted-evidence` pass on the result |
| Owner and member under #24 | `loadtest/capability-equality.test.sql`: 6 of 6 manual controls equal; 6 of 6 engine steps equal for a member and the owner; a member's own session does 0 of 4 engine steps. **The owner's own session does 3 of 4** (its login is the engine's): closes only with a listed engine login and the owner's branch taken out of `ap_trusted_writer` |
| Fabricated confirmations and outcomes by a member (deep scan C2, C3) | Open in production until #24 is applied |
| Engine login (#23) | Inert until the owner provisions it; `ENGINE_EMAIL` empty in every run |
| Owner's panel password in portal accounts; 17 portal accounts; password rotation | Open (owner): documented in section 10.5 of the audit; not re-examined |
| Access requests need email verification | Blocked: no mail path on Lovable Cloud; public sign-up off |
| `SEAL_UNSEAL_KEY`, `OUTREACH_SEND_KEY` | Unset on purpose; verified unset in the outreach run's behaviour (nothing sent) |
| Public logs | Counts only; checked in the runs read for this document. `mail.yml` prints the panel's answer when it is the short "not due" form: fixed words only |
| Run history deleted (B1) | Open: an actor or setting outside the repository |
| `cleanup.yml` | Guarded: typed confirmation, 14 days always kept, counts first |
| `20261201150000_urgent_notices_live` | Never applied; excluded in every local build here |

## 8. What only the owner can do

1. The eight confirmations on the Review page (three facts still held: `over_18`, `can_background_check`,
   `willing_to_relocate`; statements 0 of 4).
2. Find what deletes workflow runs after about a day (B1).
3. The panel's `GITHUB_TOKEN`: confirm its expiry date; renew before it.
4. Decide `WATCHDOG_SAVE` and `MAINT_SAVE` (both 0: the panel's queue watch and the maintenance registry stay empty).
5. Provision the engine login (#23), then have #24 applied.

## 9. Production runs requested (coordinator; main only; one at a time)

| # | Workflow | Inputs | Why | Reads / writes | About |
|---|---|---|---|---|---|
| 1 | `resolve.yml` | `apply=true`, `max=500` | the measured run before its hold is lifted | reads `company_candidates` and public pages; writes resolved employers | about 80 min (its one run, 46675280583, took 82). Pass: 0 of 5xx, "writes that could not be persisted 0", breaker closed after |
| 2 | `natcat.yml` | `apply=true`, `cold_in=true`, `max=400` | the same for natcat | reads discovery's finds and public lists; writes at most 400 candidates | minutes (its one run, 46674976254, ended in 23 seconds: read its log to see that it did work this time). Same pass rule |
| 3 | `secaudit.yml` | `check=provenance` | the breakdown, and the paged read (B6) | reads `emails` and `jobs`, every page; writes nothing | 2 min |
| 4 | `health.yml` | none | first alarm run after merge: the day's line kept, signs printed | about 10 requests a person; writes `panel_summary` (one row a person); may open one issue | 2 min; start it in the first half of an hour |
| 5 | `answers.yml` | `pass=true` | the clock's pass, once by hand, with no round running | as the button's pass | under 10 min |
| 6 | `mail.yml` | `audit=mailaudit` | a production accuracy figure for classification | reads only | 5 min |

## 10. Assurance (branch `asr/life`, 2 Dec 2026, 22:35 to 23:20 UTC): each break, today

Read from GitHub's record only; no production workflow was started. Classes and every requirement:
`docs/MASTER-REQUIREMENTS-AUDIT.md` section 13.

| Break | State | Evidence |
|---|---|---|
| B1 run history deleted | the owner's; narrowed | three readings of the oldest run: 27.9 h (18:35), 24.3 h (22:47), 24.0 h (23:13); the only older survivor is the cleanup run of 25 Nov; `verify.yml`'s one run is gone. Consistent with a one-day retention period set after 25 Nov. The setting cannot be read with this session's token (403). Owner: Settings, Actions, General, "Artifact and log retention" |
| B2 unreadable workflow | closed | `wfcheck.mjs`: 55 files, 0 problems; the look's script is at 19,980 of 20,000 characters: nothing more fits in it |
| B3 timed audit | on main, unproven | no timed audit since the release |
| B4 main-only turns | on main, unproven by a counter-case | clock 46981395354 |
| B5 backup wake | proven | "backup clock: the panel woke the clock (its token works)" (46981395354). Expiry ahead of time is not said: audit row L21 |
| B6 provenance paged | on main, needs its read | request 1 (audit 13.9) |
| B7 "well" at zero sent | answered by the alarm, proven | run 46981440858, issue #1 |
| B8 "nothing was waiting" | true by rule | audit 13.4: 334 queued and tried; the rest under the person's rules |
| B9 assessment lane test | wired (isolated) | e2e 46955364373 |
| B10 calendar zone | fixed on `asr/life`, awaits publish | `calendar-standin.test.ts`: Pacific for a person whose preferences say so, Eastern otherwise |
| B11 one login | the owner's | `ENGINE_EMAIL` empty (46981440858) |
| B12, B13 | fixed on `asr/life` | section 0 |

Held jobs: none. Clock 46981395354 lists 28 jobs, each with its own age; `resolve.yml`, `natcat.yml`,
`indexes.yml`, `nearby.yml`, `crawl.yml`, `discover.yml` all have a run on main today.
