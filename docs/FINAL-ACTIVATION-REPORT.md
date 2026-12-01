# Operation Final Activation: readiness report (1 Dec 2026, 11:30 AM ET)

States used throughout: **built**, then **tested** (isolated: local or CI
copies, never production), **on main**, **published** (live on
applynow.lol through Lovable), and **proven** (production evidence).
**Blocked** means waiting on something outside this repository. Synthetic
results are never counted as production results.

## 1. The short version

- **Applications sent today: 0 of 21 tried** in the three healthy rounds
  (9:36, 9:55 and 10:10 AM ET). Every stop was legitimate, and nothing was
  sent twice or guessed:
  - questions only the owner can answer: 15;
  - a human check after Submit was pressed: 3, recorded and never resent;
  - portal sign-in: 2;
  - a program defect: 1;
  - one more listing had gone.
- **The limit is supply, not machinery.** Most lanes had nothing waiting.
  - Of the 168 queued postings, 104 are SmartRecruiters ones held by the
    employer-system rule.
  - 235–244 postings are parked on questions.
  - The rest wait for a distance or a score.
- **The database is healthy:** no database error was reported in any lane
  today. Each lane made 78–238 requests, and the 8:45 AM round measured p95
  317 ms with 0 5xx.
  - Saving an answer no longer times out: about 60 s before migration 17,
    0.15–1.2 s after.
  - No answer save has been refused since migration 17 was applied.
- **Released today:**
  - least-privilege unsealing (main `4ded796`);
  - catalogue reading from the east release (main `3076c4e` + `8a33183`);
  - the retained submission evidence release (below);
  - a three-try browser install for application rounds.
- **The owner's single biggest lever** is the one-time checklist in
  section 5: 11 answers free 46 parked postings at once.

## 2. Status of each Final Activation requirement

| Requirement | State | Evidence |
|---|---|---|
| Live build on applynow.lol | proven | verify 46692452587 (11:32 AM ET): "release marker: live 2026-12-01-2630c383c903; main 2026-12-01-2630c383c903; main's sources match its marker; published". This includes migration 18 (Lovable 5119d19: applied, mirrored identically, types regenerated, schemacheck 0 behind, unit 1,176/1,176, panel tests 1,066 passed, basic security scan 0 findings; a deep scan was not run). |
| Main reconciled with Lovable `905411f` | on main | 905411f, then 84537e7, baf39c9 … b231be1, then the evidence release |
| Full certification on the final commit | tested | checks 46672385484, all 5 jobs incl. Node 22, success (one job re-run after an Ubuntu package-server timeout); loadtest 46672409151 success; e2e 46672414775 success; all 15 certification scenarios 46673278506 success (cap-at-submit included), all on `ec76aac`. |
| Every migration and interface piece against production | proven for 1–17 | schemacheck 0 errors / 0 behind; the engine read every migrated column in today's rounds; the answer audit ran fully migrated (46663625085) |
| 40 skipped tests | explained, not hidden | 8 test files need a database, a REST endpoint or a secret and skip without them. They run in e2e.yml, which passed. |
| `authorizeIntroduction` unused | intentional | records an authorization only; no sender exists (owner decision open) |
| Answer saves persist; latency | proven | 8:45 AM round: 10 saved, 0 refused, p95 317 ms; later rounds: 3 and 2 saved, 0 refused |
| Question backlog reconciled | proven | 205 on the panel = unnecessary 1 + duplicate 17 + answerable 1 + needs the person 186. Rounds keep it clean: 324 → 305 waiting today, after 3+7, 2+8 and 10+6 settled or removed. Nothing hidden; accuracy rules unchanged. |
| Resolved applications return to the queue | proven in code, 0 so far in production | the trigger releases a posting only when every question on it is settled; today 0 were fully settled by the engine's answers (see 3.3) |
| Controlled rounds measured | proven | section 3 |
| Breaker and interrupted writes | proven earlier today | after the crash fix there have been no uncaught breaker errors in any lane; every press is written down before it is made |
| Retained submission evidence | tested, on main at the end of this operation; production needs migration 18 | section 4 |
| Historical Workday accuracy | measured | at most 97 of 170 Workday applications in 30 days could have had "currently work here" on a past role. This is an upper bound: per-block values are not stored. The fix shipped. No employer is contacted and nothing is resent. |
| Email verification for access requests | blocked | public sign-up is off on Lovable Cloud and the panel has no mail-sending path. A verification code needs one of them, so the change was reverted rather than break requests. |
| Scoped engine credentials | partly on main | unsealing now needs its own key (main `4ded796`; live after the next Lovable publish). `SEAL_UNSEAL_KEY` stays unset. Every other use of stored credentials is unchanged: the engine opens them with its own key, locally. Per-person engine keys remain a design. |
| Mailbox reconciliation | ready, not run with `--apply` | report-only run: 11 safe status changes, 13 rows to write, 12 flagged for the person, 0 other-person rows. Its migration is now applied. Continue: `mail.yml` reconcile `--apply` once, then read it back. |
| Urgent notices | certified as held, never activated | `20261201150000_urgent_notices_live.sql` is unapplied, as instructed |
| Deep security audit | on main | S1–S4 and S10 fixed. S5 is the email verification above. S6 is the unsealing key, now on main. |
| Signed-in interface verification | not done from here | the proxy blocks the live site. Continue: the owner, or Lovable's preview, walks the Questions, Companies and Queue-watch pages. |
| Held jobs restored one at a time | 3 of 7 restored | sweep 46664381479, natcat 46674976254 and resolve 46675280583 (running). Still held: discover, crawl, indexes, nearby. |
| Catalogue feeds discovery, NJ first | proven, at a low yield | section 3.4 |

## 3. Production measurements today

### 3.1 Rounds (ET)

| Round | Sent | Tried | Why not sent |
|---|---|---|---|
| 8:45 AM 46659772891 | 0 | 21 | 8 program's to fix (an Oracle e-mail step), 8 answers, 3 sign-in, 2 provider refused |
| 9:21 AM 46666515670 | — | 0 | stopped at its safety gate: my catalogue commit broke one unit check; fixed in `8a33183`. Nothing attempted. |
| 9:36 AM 46669245410 | 0 | 2 | 2 portal sign-in |
| 9:55 AM 46670952786 | 0 | 8 | 5 answers, 3 human check after the press, plus 1 listing gone; 2 lanes lost to an Ubuntu package-server timeout before claiming anything (now retried three times) |
| 10:10 AM 46675957985 | 0 | 11 | 10 answers (2 of them questions nothing on file answers), 1 program defect |

Last 7 days (verify 46663994183):
- qualified 105, attempted 111, sent 42;
- set out for the person 95;
- employer-confirmed 33;
- interviews 0, offers 0, rejections 1.

These counts are too few to say what causes any outcome.

### 3.2 Database

- Every lane today: no database error reported, and no sign-in beyond the
  one per round.
- The breaker stayed closed.
- The sweep made 43 panel calls, 0 failed, the longest 94 s.

### 3.3 Did the ten saved answers release and send anything?

**No.**
- The 8:45 AM round saved 10 answers from the profile and the rules, and
  reported: "every question now answered on the record for 0; put back in
  the queue: 0".
- The read-only audit afterwards (46663625085) found 0 releasable postings.
- Every one of those postings still waits on at least one question only the
  owner can answer.
- So nothing was released, and nothing was submitted.

### 3.4 Catalogue and NJ

- **Release read:** `catalogue-cold-east-20261201`.
  - SHA256SUMS were verified in the run ("from the release").
  - It is a superset of the old catalogue: every old column is kept.
  - NJ employers rose from 232,930 to 350,167.
- **Incremental, and history preserved:**
  - Of the 24,992 shortlisted employers, 3,148 were already catalogued and
    were not touched.
  - Inserts ignore duplicates on (person, careers address), so nothing
    already verified is overwritten.
- **This run** added 143 employers to the resolver's queue (94 NJ): 137 from
  the catalogue and 6 from FDIC. 143 is exactly the room left in that queue,
  so the 600 limit is what bounds each run.
- **New eligible opportunities, measured, 30 days:**

  | Origin | Eligible postings per 1,000 employers added |
  |---|---|
  | Catalogue | 11 (12 eligible postings at 6 employers, 0 sent yet) |
  | FDIC | 33 |
  | Discovery's own finds | 271 |
  | Public job feeds | 466 |

- **NJ funnel:**
  - 616 employers in the catalogue;
  - careers pages found for 589, a hiring system for 251, postings at 107;
  - 57 eligible.
  - The main loss: hiring systems not supported, 389.
- **Sustainable throughput:** at its current pace the resolver needs about
  17 days to look at the 32,069 employers now listed, roughly 1,900 a day.
  natcat's own estimate of the load at that size is about 23,000 reads a
  day. The
  catalogue's size is not the limit.
- **Sweep:** 368 new postings stored from 43,000 employer reads.
- **NJ catalogue monitor** (resolve 46675280583, one shard, 43 min). It
  reads employers' own websites with plain requests and writes nothing to
  the database per site.
  - 6,042 of NJ's 147,806 employer websites read: 8,473 an hour, 6.8 web
    requests each.
  - Handed on to the resolver: 230 (3.8%): 48 with a job board, 115 on a
    system with an adapter, 57 on a system with its own reader, 10 others.
  - On a system the applier does not handle: 194.
  - Undecided, waiting for a browser look: 2,002.
  - Nothing found, to look at again later: 2,494.
  - Refused: 279, and 92 that ask not to be read (robots.txt). Both are
    left alone.
  - **Throughput:** one shard covers NJ in about 17 hours; the six allowed
    shards in about 3 hours.
- **Resolver** (same run, 10:51–11:29 AM ET, finished after the handover):
  - The monitor handed on 330 employers: 143 already listed, 187 new, all
    added.
  - The quick first pass looked at all 400 employers in 186 s: a hiring
    system at 49, another system at 164, a refusal at 54.
  - The browser pass confirmed careers pages for **51 employers listing
    25,817 openings** across every location: 32 Workday, 7 Greenhouse,
    4 Workable, 3 Lever, 3 SmartRecruiters, 2 Ashby.
  - Not confirmed: 50 refused the visit, 68 showed nothing recognised, and
    the rest timed out or had a broken secure connection.
  - Openings are not eligible postings. The quick reader and the scoring
    decide eligibility in the next hours. Continue: rerun the natcat report
    tomorrow and compare "eligible per 1,000 added" for the catalogue.
  - Database: 524 calls, p50 139 ms, p95 296 ms, 0 5xx, 0 timeouts,
    0 writes lost, the breaker closed throughout.

## 4. Retained submission evidence (implemented, not a design)

- **What it records** (`formstate.mjs`, hooked into `apply.mjs` just before
  the Submit button is made ready):
  - every visible field and its answer, up to 150 fields;
  - long answers up to 4,000 characters.
- **What it never records:**
  - passwords and verification codes;
  - social security, date of birth, bank and card fields;
  - files, hidden fields and invisible fields.
- **Where it is kept:** `public.application_evidence`, migration 18
  (`20261205120000`).
  - The person reads and adds only their own rows; nobody can change or
    delete one.
  - Rows go with the posting and with the person; nothing is granted to
    anonymous visitors.
  - It references `public.profile`, with grants before row level security.
- **Safety:**
  - Recording never delays or prevents a press.
  - On a database without the table, the engine notices once and carries on.
- **Tests:**
  - unit blocks;
  - a real-browser read of a form (kept 6 answers; dropped the password,
    SSN, hidden, file and invisible fields);
  - `loadtest/evidence.test.sql` on the partly migrated production schema:
    "own rows only, unchangeable, gone with the posting and the person";
  - checks, loadtest, e2e and all 15 scenarios green on `ec76aac`.
- **In production:** migration 18 is applied and published (Lovable
  5119d19; live marker confirmed). What remains is the first pressed
  application, whose lane log will show "application evidence
  (formstate.mjs): 1 kept".

## 5. One-time confirmation checklist (owner only, about 5 minutes)

Nothing here is guessed or filled in for you. Answer on the Questions page
("Resolve All"). The numbers come from the read-only audit 46663625085.

| # | Item | Postings it appears on | Frees on its own |
|---|---|---|---|
| 1 | "My resume is complete": a statement you confirm once | 122 | 21 |
| 2 | Will you need visa sponsorship (U.S.)? Currently unknown | 45 | 7–10 |
| 3 | Availability on your profile: start date and hours | 9 | 2 (6 with others) |
| 4 | Citizenship, as you state it | 2 | 2 |
| 5 | Age 21 or over: a standing answer | 2 (4 questions) | 2 |
| 6 | Veteran status: you may decline | 3 | 1 |
| 7 | Licences listed are complete: a statement | 3 | 1 |
| 8 | Over 18: held for your confirmation | 2 | 1 |
| 9 | Relatives employed at the employer: a statement | 11 | 0 alone (2 with others) |
| 10 | Years of experience for one named skill | 1 | — |
| 11 | Background check: willing? Relocate: willing? Both held facts | — | with the above |

- All eleven together free **46 postings**.
- The remaining 135 items are questions in an employer's own words (98) or
  about one employer (35). Each is answered once, on the Questions page,
  most urgent first. That page already sorts by how many postings each
  frees.

## 6. Defects found and what was done

1. **cap-at-submit scenario** (e2e 46661242520, on baf39c9). The check
   "held line written" failed.
   - The cause is a timing race in the test's own setup: the form it meant
     to catch had already been recorded before the cap moved. Every safety
     check passed (nothing beyond the cap, nothing lost, nothing twice).
   - The test is unchanged. The full set re-run on `ec76aac` passed 15 of
     15, cap-at-submit included (46673278506).
2. **Ubuntu package-server timeouts** cost two application lanes and one
   check job today. A three-try install for application rounds is on main.
   The other 13 workflows that install the browser keep a single try; they
   are not on the application path.
3. **My catalogue commit (3076c4e) skipped the local unit run** and stopped
   one round at its gate. Rule restated for Apex: run `node unit.mjs` before
   every push to main, without exception.

## 7. Continuation instructions for Operation Apex

1. **Next held jobs:** resolve ran healthy (section 3.4). Restore
   `discover` next, then `crawl`, `indexes` and `nearby`, one per measured
   run, by editing `held_for_db_load` in watch.yml. Put `natcat` and
   `resolve` back on the clock only after a day of measured catalogue
   yield.
2. **Migration 18:** applied, published and confirmed live. After the next
   pressed application, look for its evidence line in the lane log.
3. **Unsealing key:** after the next Lovable publish, seal.yml's unseal mode
   answers 403 without the key. That is intended; report, seal and reseal
   are unchanged.
4. **Mailbox reconciliation:** run `--apply` once (owner-approved,
   idempotent), then read it back.
5. **Supply:**
   - SmartRecruiters' 104 held postings: owner decision on the rule;
   - the resolver's queue limit of 600: raise only with measured database
     headroom;
   - hiring systems not supported: 389 NJ employers (ADP, UKG, Paylocity
     first by count).
6. **Interface check:** the live build is confirmed. Still to do: open the
   Questions, Companies and Queue-watch pages signed in, and ask Lovable for
   a deep security scan.

The complete inventory of open items across every tracker follows in
section 8.

## 8. Everything still open (Operation Apex inventory)

`docs/APEX-INVENTORY.md` is a read-only inventory across every tracker. Its
note at the top corrects what production showed after it was taken.

- **96 open work items.** 17 of them are switched off or held on purpose.
  None is counted as production-verified unless a run id says so.
- **34 owner decisions.** The main ones: website merge policy (11.3% false
  merges), the UKG controlled test, iCIMS partner eligibility, security
  finding S5, resilience thresholds, FIT_RANK_BATCH, follow-ups and
  introductions, and the one-time answers in section 5.
- **15 outside blockers.** Among them: iCIMS refuses runners, UKG and Ashby
  human checks, an existing ADP account, the free AI allowance, and CMS and
  SEC refusals.
- **Biggest bottleneck:** answers the record does not hold, then supply.
  Every production round since release B has sent 0, nearly always for an
  answer.
- **Accuracy item to keep in view:** Workday past roles marked "currently
  work here" (fixed on main in 2b6bdb0; up to 97 applications could have
  been affected; reviewing them is the owner's decision; nothing resent).
- **Trackers disagree in four places.** Each is listed with both versions.
