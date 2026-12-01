# CI/CD audit: every failed, cancelled, timed-out and skipped run, 30 Nov – 1 Dec 2026 (UTC)

Repository succincc/amiable-intro-spot. Read through the GitHub REST API on
1 Dec 2026 at about 05:00 UTC: runs (`actions/runs?created=...&status=...`),
the jobs of each run, the annotations of each job (which name the cause of a
cancellation: a newer request in the group, the time limit, or a person),
and the log of every failed or cancelled job. Times are UTC; ET is UTC − 5.

## Totals

From 30 Nov 00:00 to 1 Dec 05:00 UTC: **607 runs; 519 succeeded, 55 failed,
28 cancelled, 0 timed out** (a job over its time limit is reported as
cancelled, and is counted below by its annotation), **0 skipped runs**,
5 still running at the time of reading. Every one of the 83 is classified
below, with the evidence in the appendix.

| Class | Runs | On main | On branches |
|---|---:|---:|---:|
| Production outage (9:02–9:57 PM ET; first failed read 01:59:24 UTC) | 24 | 14 | 10 |
| Cancelled or superseded | 21 | 8 | 13 |
| Workflow configuration defect (invalid workflow file) | 7 | 0 | 7 |
| Runtime incompatibility (Node 20 vs 22; Python 3.14 vs a pinned wheel) | 7 | 1 | 6 |
| Integration regression (a merge broke what passed on its parts) | 7 | 0 | 7 |
| Code defect (on the branch being developed) | 7 | 0 | 7 |
| Dependency download failure (PostgREST, HTTP 618) | 3 | 0 | 3 |
| Infrastructure failure (production sign-in answered 504) | 2 | 0 | 2 |
| Test-environment defect | 2 | 0 | 2 |
| Other verified cause: job time limit (phones, 15 min) | 2 | 2 | 0 |
| Resource exhaustion (DuckDB out of memory) | 1 | 0 | 1 |
| **Total** | **83** | **25** | **58** |

## Main, and what is still open

Of the 25 on main:

- **14: the production outage.** Every one failed at its first sign-in
  (Cloudflare 522 from the database's edge) or at a read; one (sweep) got
  the panel's 403 "not a person with a workspace", which is the panel's
  route failing to read the database, not a real refusal (a misleading
  message: see "Open" below). One measure run hung on person 2 and hit its
  30-minute limit at 02:09. Resolved at 02:57 (9:57 PM ET); no main
  workflow has failed since.
- **8: main's checks cancelled by a newer push.** checks.yml had
  `cancel-in-progress: true` for every ref, so 8 commits on main were
  never fully checked (13:29, 15:52, 17:25, 19:07, 19:25, 19:29, 19:43 on
  30 Nov; 02:26 on 1 Dec). **Fixed** on this branch: cancel-in-progress is
  now `github.ref != 'refs/heads/main'` (a newer main push waits; branch
  pushes still supersede). No production workflow cancels a run in
  progress (`wfcheck.mjs` fails the build if one does).
- **2: phones hit its 15-minute limit** (30 Nov 06:30 and 18:30); in the
  first, all 40 lookups for person 1 failed. The 12:30 and 00:21 runs
  succeeded. **Open, intermittent**; not a CI defect (an outside lookup
  that fails slowly). Owner of phones.mjs: bound each lookup's wait.
- **1: natcat on 30 Nov 20:52**: `duckdb==1.1.3` has no wheel for the
  runner image's Python 3.14 and its source build failed. **Fixed** before
  this audit (setup-python 3.12 in natcat.yml and natcold.yml).

**Unresolved defects affecting main: none failing now.** Open items that
affect main without failing a run today:

1. **health.yml's own schedule (`7,37 * * * *`) has never fired**: every
   health run in the window was `workflow_dispatch`. GitHub's scheduler
   started only 15 scheduled runs repo-wide in 29 hours. Fixed on this
   branch: watch.yml (which keeps its own time) starts health.yml on every
   clock run and the breaker reads its record (docs/RESILIENCE.md).
2. **The sweep's misleading 403** while the database is unreachable
   ("not a person with a workspace"): the panel's discover route answers a
   failed database read as a refusal. Owner of src/routes/api/public
   (discover): answer 503 when the read fails. Not changed here.
3. **The actions this repository uses (checkout@v4, setup-node@v4,
   cache@v4) target Node 20** and GitHub already forces them onto Node 24
   with a warning in every job. Not failing; when GitHub removes the
   override they will. Recommendation: move to their Node 24 majors in one
   commit, through checks first.
4. **phones** (above).

## Branch runs: superseded, fixed, or open

- **Superseded** (13 cancellations): 6 branch checks replaced by a newer
  dispatch on the same branch (by design), 2 universal runs replaced by a
  newer push in their group, 5 cancelled by hand (an agent reading a log
  mid-run, or a re-dispatch). Not defects.
- **Runtime incompatibility, Node 20 vs 22** (6): unit.mjs imported the
  panel's `.ts` files on checks' Node 20 (`ERR_UNKNOWN_FILE_EXTENSION`, mx/
  integrate ×2 and fc/int2), or compared the panel copy Node 20 cannot read
  ("provenance", fc/relc ×2, fc/resilience ×2). **Fixed**: those blocks are
  guarded by `process.features?.typescript`, and checks.yml's new
  `applier-node22` job runs unit.mjs on Node 22 with `UNIT_REQUIRE_TS=1`, so
  a TypeScript block that could not run fails that job instead of passing
  by a skip. First run: 46577218457, 897 passed on Node 22 (893 on Node 20,
  where 3 blocks are not run and say so).
- **Workflow configuration defects** (7): natcat.yml with two
  `concurrency:` keys (fc/resilience, 5 pushes) and measure.yml with bad
  indentation (st/activate, 2 pushes). GitHub showed each as a run named
  after the file, with no jobs, and emailed a failure. **Fixed** in
  natcat.yml (897c85a); **prevented**: `wfcheck.mjs` (checks.yml, panel
  job, "Every workflow file is valid") reads every workflow with a strict
  YAML parser; run against the two st/activate commits it reports
  `measure.yml: yaml: bad indentation (line 85)`.
- **Dependency download failure** (3): e2e on fc/int (00:53), fc/answers
  (02:21) and fc/hot (02:50) failed at `curl -fsSL` of PostgREST v12.2.3,
  which answered **HTTP 618** once; nothing retried and nothing was cached,
  and four later steps then failed on the missing binary. **Fixed**:
  `fetchpin.mjs` (cache restored by actions/cache; otherwise up to 5 tries
  with exponential backoff and full jitter on no answer, timeouts, 408,
  429, 5xx and any status ≥ 600; the sha256 is checked on the cached copy
  and on every download, and a copy that does not hash right is never
  kept), and the steps that need PostgREST wait on it. Unit-checked against
  a 618-then-success sequence.
- **Integration regressions** (7): fc/int's merge (e2e "what cannot wait"
  and fair-share), st/integrate's comms test expecting notices live while
  their migration is held, held-fact's seed colliding with Release C's
  review_marks (fc/answers, fc/relc), the "workday sign-in step" fixture on
  fc/int2 (fixed on main by the cf45230 hotfix), and this branch's extension
  zip after merging main (fixed 3a14429). Each was a merge passing on its
  parts and failing together: the case for certifying the exact commit
  (docs/CERTIFY.md).
- **Code defects** (7), **test-environment defects** (2), **resource
  exhaustion** (1): branch work in progress, each superseded except one
  open test-environment item: loadtest's claims test at 30 workers
  (fc/int, 23:49) failed because the worker it stops held nothing at that
  moment, so "what a stopped worker held is set out" had nothing to show;
  nothing was taken twice. Non-deterministic: the test must stop a worker
  while it holds a posting. Owner of loadtest claims.
- **Infrastructure** (2): production sign-in answered 504 to two branch
  verify runs (30 Nov 20:07).

## The outage, as CI saw it

The first failed production read was at **01:59:24 UTC** (8:59 PM ET:
`cohorts: fetch failed`, a verify run from a branch), three minutes before
the reported start. At that moment these runs that read production were in
progress: verify ×4 (fc/thru2 ×2, fc/setup2, main), apply from branch
fc/thru2, measure (main), resolve (main, running for 50 minutes), and
universal (fc/universal). Four of the eight were development runs reading
production. That is a correlation in one event, not a cause; it is why
branch runs now wait in one `dev-prod` group, never get production secrets
except the read-only verify path, and are held by the breaker
(docs/RESILIENCE.md). At 02:07 four branch runs (audit, verify, mail ×2)
were cancelled by hand.

## The owner's failure emails, 9:49–10:59 PM ET

GitHub emails a failed run to the account that started it; every run here
is started under the owner's account (by the clock, by an agent, or by
hand), so each failed run is one email. **24 runs ended failed between
02:49 and 03:59 UTC.** Cancelled runs are not failures and send none.

| # | ET | UTC | Run | Workflow | Branch | Why |
|---:|---|---|---|---|---|---|
| 1 | 9:49 PM | 02:49 | 46562817215 | checks | fc/relc | runtime incompatibility |
| 2 | 9:51 PM | 02:51 | 46564092357 | e2e | fc/hot | dependency download failure |
| 3 | 9:52 PM | 02:52 | 46561083115 | quick | main | production outage |
| 4 | 9:53 PM | 02:53 | 46561101090 | oracle | main | production outage |
| 5 | 9:53 PM | 02:53 | 46561125364 | boards | main | production outage |
| 6 | 9:54 PM | 02:54 | 46561106211 | successfactors | main | production outage |
| 7 | 9:54 PM | 02:54 | 46561114327 | discover | main | production outage |
| 8 | 9:55 PM | 02:55 | 46561110138 | jobposting | main | production outage |
| 9 | 9:56 PM | 02:56 | 46561087049 | sweep | main | production outage |
| 10 | 9:56 PM | 02:56 | 46561120625 | ukg | main | production outage |
| 11 | 9:56 PM | 02:56 | 46561532497 | measure | main | production outage |
| 12 | 9:57 PM | 02:57 | 46562113688 | apply (timed) | main | production outage |
| 13 | 10:01 PM | 03:01 | 46564085529 | checks | fc/relc | runtime incompatibility |
| 14 | 10:04 PM | 03:04 | 46562823761 | e2e | fc/relc | integration regression |
| 15 | 10:13 PM | 03:13 | 46566877273 | natcat.yml (invalid file) | fc/resilience | workflow configuration defect |
| 16 | 10:13 PM | 03:13 | 46566968297 | natcat.yml (invalid file) | fc/resilience | workflow configuration defect |
| 17 | 10:17 PM | 03:17 | 46566023872 | checks | fc/relc | code defect |
| 18 | 10:21 PM | 03:21 | 46566529006 | checks | fc/resilience | runtime incompatibility |
| 19 | 10:23 PM | 03:23 | 46568142844 | natcat.yml (invalid file) | fc/resilience | workflow configuration defect |
| 20 | 10:35 PM | 03:35 | 46569633139 | natcat.yml (invalid file) | fc/resilience | workflow configuration defect |
| 21 | 10:36 PM | 03:36 | 46568387595 | checks | fc/int2 | integration regression |
| 22 | 10:37 PM | 03:37 | 46569893178 | natcat.yml (invalid file) | fc/resilience | workflow configuration defect |
| 23 | 10:46 PM | 03:46 | 46569641235 | checks | fc/resilience | runtime incompatibility |
| 24 | 10:59 PM | 03:59 | 46571113533 | checks | fc/int2 | integration regression |

So: **10 were the outage on main** (the clock's 02:26 round of readers and
the 02:30/02:34 applying rounds, each waiting through its sign-in tries
until the database came back at 02:57 and then failing), and **14 were
development**: 5 the invalid natcat.yml on this branch (each push), 4
checks on Node 20 that could not read TypeScript, 3 integration
regressions (fc/relc e2e held-fact, fc/int2 workday sign-in ×2), 1 stale
extension zip (fc/relc), 1 PostgREST download (fc/hot). Every one of the
14 is now fixed or prevented as described above. Before 9:49 PM ET, 12 more
runs had failed during the outage (02:02–02:30 UTC: verify ×4, apply ×3,
audit, tailor, checks fc/hot, e2e fc/answers ×2).

## What changed, to keep this from recurring

| Fix | Where | Tested |
|---|---|---|
| Strict workflow validation before anything runs | `wfcheck.mjs`, checks.yml (panel job) | unit; catches the measure.yml and natcat.yml files of this window |
| Node 22 job runs every TypeScript unit block; a skip fails it | checks.yml `applier-node22`, `UNIT_REQUIRE_TS=1` | runs 46577218457, 46578600674 |
| PostgREST: cache + sha256 + bounded retries with jitter | `fetchpin.mjs`, e2e.yml | unit (618 → success; 404 stops; bad hash never kept); e2e on this branch |
| Steps needing PostgREST do not run on after it failed | e2e.yml `steps.pgrst.outcome` | e2e on this branch |
| Main's checks are never cancelled; branch pushes still supersede | checks.yml concurrency | wfcheck rule |
| No production workflow cancels a run in progress; branch runs in one `dev-prod` group | every production workflow | wfcheck rule |
| Production secrets only to runs from main (read-only verify excepted) | every production workflow | wfcheck rule |
| Certification of the exact commit, refusing skips | `certify.mjs`, docs/CERTIFY.md | unit; first use on fc/relc |
| Health probe on watch.yml's clock (GitHub's schedule never fired it) | watch.yml, breaker.mjs | unit, outage scenario |

Not done here, by owner: phones lookup waits; the discover route's 403;
actions' Node 24 majors; the claims test's stop moment.

## Appendix: every run

Created (UTC), run id, workflow, branch, conclusion, class, evidence,
status, ended (UTC).

| Created | Run | Workflow | Branch | Conclusion | Class | Evidence | Status | Ended |
|---|---|---|---|---|---|---|---|---|
| 11-30T06:30 | 46366845962 | phones | main | cancelled | other verified cause: job time limit | phones: 15-minute job limit; person 1: 40 looked up, 40 failed | open (main) | 06:46 |
| 11-30T13:29 | 46428966093 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push (cancel-in-progress on main) | fixed (main no longer cancels) | 13:30 |
| 11-30T14:21 | 46437970458 | e2e | ov/integrate | failure | code defect | scenario signin-refused: refusedSetOutWithTheRightReason failed | superseded | 14:38 |
| 11-30T15:52 | 46455382882 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 15:54 |
| 11-30T16:43 | 46465118978 | checks | ef/integrate | cancelled | cancelled or superseded | branch checks superseded by a newer dispatch | by design | 16:46 |
| 11-30T17:25 | 46473085537 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 17:40 |
| 11-30T18:30 | 46485080335 | phones | main | cancelled | other verified cause: job time limit | phones: 15-minute job limit | open (main) | 18:45 |
| 11-30T18:40 | 46486835184 | checks | fx/integrate | cancelled | cancelled or superseded | branch checks superseded by a newer dispatch | by design | 18:42 |
| 11-30T19:07 | 46491806047 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 19:25 |
| 11-30T19:25 | 46495054847 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 19:29 |
| 11-30T19:29 | 46495790748 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 19:44 |
| 11-30T19:38 | 46497410934 | checks | mx/speed | failure | code defect | fixture "stop: autopilot switched off while the form was being filled" failed in 3 of 4 parts | superseded | 19:45 |
| 11-30T19:43 | 46498400602 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 19:44 |
| 11-30T20:07 | 46502709697 | verify | mx/speed | failure | infrastructure failure | production sign-in answered 504 (trialpool) for a branch verify run | transient | 20:12 |
| 11-30T20:08 | 46502792827 | verify | mx/assess | failure | infrastructure failure | production sign-in answered 504 (trialpool) for a branch verify run | transient | 20:12 |
| 11-30T20:25 | 46505946721 | checks | mx/integrate | failure | runtime incompatibility | unit.mjs imported src/lib/classify.server.ts on Node 20: ERR_UNKNOWN_FILE_EXTENSION | fixed (TypeScript blocks guarded; Node 22 job) | 20:33 |
| 11-30T20:33 | 46507362675 | checks | mx/integrate | failure | runtime incompatibility | same as above | fixed (TypeScript blocks guarded; Node 22 job) | 20:40 |
| 11-30T20:52 | 46510681573 | natcat | main | failure | runtime incompatibility | duckdb==1.1.3 has no wheel for the runner's Python 3.14; source build failed | fixed (setup-python 3.12 in natcat.yml) | 21:02 |
| 11-30T21:32 | 46517860052 | natcat | st/catalog | failure | resource exhaustion | DuckDB out of memory (9.3 GiB of 9.3 GiB) reading public records | branch work, superseded | 21:47 |
| 11-30T21:32 | 46517884051 | e2e | st/bench | cancelled | cancelled or superseded | e2e cancelled by hand after a newer dispatch | by hand | 22:00 |
| 11-30T21:32 | 46517888444 | checks | st/bench | cancelled | cancelled or superseded | branch checks superseded by a newer dispatch | by design | 21:38 |
| 11-30T21:33 | 46517936653 | (invalid file) measure.yml | st/activate | failure | workflow configuration defect | measure.yml invalid YAML (bad indentation, line 85): run with no jobs | superseded (branch) | 21:33 |
| 11-30T21:38 | 46518855295 | (invalid file) measure.yml | st/activate | failure | workflow configuration defect | measure.yml invalid YAML (bad indentation, line 85): run with no jobs | superseded (branch) | 21:38 |
| 11-30T22:19 | 46525932803 | checks | st/integrate | cancelled | cancelled or superseded | branch checks superseded by a newer dispatch | by design | 22:21 |
| 11-30T22:19 | 46525936982 | loadtest | st/integrate | failure | code defect | loadtest archival: "clean run: nothing failed, nothing left half done" FAIL | superseded | 22:26 |
| 11-30T22:34 | 46528487307 | loadtest | st/integrate | failure | code defect | loadtest archival: same | superseded | 22:43 |
| 11-30T23:02 | 46532933415 | loadtest | st/integrate | failure | integration regression | loadtest comms.test.sql "notices are live as shipped" against the held urgent_notices_live migration | superseded | 23:12 |
| 11-30T23:38 | 46538380453 | loadtest | fc/rank | failure | test-environment defect | loadtest read docs/completion/20261202130000_fit_rank_order.sql, not on the branch (plus the archival FAIL) | superseded | 23:45 |
| 11-30T23:43 | 46539062552 | natcold | fc/catconv | failure | code defect | careersprobe --bench exited 13 (a top-level await never settled) | branch work | 23:44 |
| 11-30T23:48 | 46539784712 | loadtest | fc/rank | cancelled | cancelled or superseded | loadtest cancelled by hand after 1 minute | by hand | 23:49 |
| 11-30T23:49 | 46539999354 | loadtest | fc/int | failure | test-environment defect | claims test at 30 workers: the stopped worker held nothing at the stop, so "what it held is set out" could not be shown; nothing taken twice | open (non-deterministic test) | 00:01 |
| 11-30T23:49 | 46540003080 | e2e | fc/int | failure | integration regression | e2e "what cannot wait" 4 of 8 checks and scenario fair-share failed on the fc/int merge | superseded | 00:14 |
| 12-01T00:53 | 46548883469 | e2e | fc/int | failure | dependency download failure | PostgREST release download answered HTTP 618; later steps failed on the missing binary (ENOENT) | fixed (fetchpin.mjs: cache + retries + sha256) | 00:54 |
| 12-01T01:00 | 46549874937 | universal | fc/universal | cancelled | cancelled or superseded | universal: a waiting push run replaced it in its concurrency group | by design | 01:07 |
| 12-01T01:37 | 46554776792 | verify | fc/thru2 | failure | production outage | cohorts "fetch failed" 01:59:24, receiptgap sign-in 522 02:02:57 (branch verify reading production) | resolved 02:57 | 02:02 |
| 12-01T01:37 | 46554871954 | verify | fc/setup2 | failure | production outage | answeraudit "fetch failed" 02:00:07, receiptgap sign-in 520 (branch verify reading production) | resolved 02:57 | 02:02 |
| 12-01T01:38 | 46554996220 | measure | main | cancelled | production outage | measure (main) hung at person 2 and hit its 30-minute limit 02:09 | resolved 02:57 | 02:09 |
| 12-01T01:42 | 46555417805 | universal | fc/universal | cancelled | cancelled or superseded | universal: a waiting push run replaced it in its concurrency group | by design | 01:44 |
| 12-01T01:46 | 46556000726 | verify | main | failure | production outage | assessreport and autonomy: sign-in 522 (main verify) | resolved 02:57 | 02:07 |
| 12-01T01:52 | 46556805700 | verify | fc/thru2 | failure | production outage | latency "fetch failed" 01:59:32, autonomy sign-in 522 (branch verify reading production) | resolved 02:57 | 02:04 |
| 12-01T01:55 | 46557150607 | apply | fc/thru2 | failure | production outage | apply from branch fc/thru2: sign-in answered a 522 page | resolved 02:57 | 02:04 |
| 12-01T02:00 | 46557820249 | audit | fc/answers | failure | production outage | resolveall: sign-in 522 (branch audit reading production) | resolved 02:57 | 02:03 |
| 12-01T02:01 | 46557884194 | tailor | main | failure | production outage | pretailor: sign-in 522 (main) | resolved 02:57 | 02:28 |
| 12-01T02:01 | 46557891520 | apply (timed) | main | failure | production outage | apply (timed), all 14 lanes: sign-in 522 (main) | resolved 02:57 | 02:30 |
| 12-01T02:03 | 46558174989 | audit | fc/answers | cancelled | production outage | branch audit cancelled by hand at 02:07, during the outage | by hand | 02:07 |
| 12-01T02:04 | 46558252002 | verify | fc/setup2 | cancelled | production outage | branch verify cancelled by hand at 02:07, during the outage (sign-in 522 already) | by hand | 02:07 |
| 12-01T02:04 | 46558304352 | apply | fc/thru2 | failure | production outage | apply from branch fc/thru2: sign-in 522 | resolved 02:57 | 02:08 |
| 12-01T02:06 | 46558544520 | mail | fc/mail | cancelled | production outage | branch mail run cancelled by hand at 02:07, during the outage | by hand | 02:07 |
| 12-01T02:06 | 46558547709 | mail | fc/mail | cancelled | production outage | branch mail run cancelled by hand at 02:07, during the outage | by hand | 02:07 |
| 12-01T02:07 | 46558689011 | checks | fc/hot | failure | code defect | panel test "names every server function there is" (docs/UI-OVERHAUL.md inventory) failed | superseded | 02:16 |
| 12-01T02:21 | 46560446226 | e2e | fc/answers | failure | dependency download failure | PostgREST release download HTTP 618 | fixed (fetchpin.mjs) | 02:22 |
| 12-01T02:22 | 46560534896 | natcold | fc/njsrc2 | cancelled | cancelled or superseded | natcold cancelled by hand and dispatched again | by hand | 02:31 |
| 12-01T02:22 | 46560620938 | e2e | fc/answers | failure | integration regression | e2e scenario held-fact: its seed's review_marks insert hit the unique key Release C's migration fills | superseded | 02:28 |
| 12-01T02:26 | 46561083115 | quick | main | failure | production outage | quick: not read (sign-in 522) | resolved 02:57 | 02:52 |
| 12-01T02:26 | 46561087049 | sweep | main | failure | production outage | sweep: the panel's discover route answered 403 "not a person with a workspace" while the database was unreachable (a misleading message) | resolved 02:57 | 02:56 |
| 12-01T02:26 | 46561091126 | checks | main | cancelled | cancelled or superseded | main checks cancelled by a newer push | fixed (main no longer cancels) | 02:30 |
| 12-01T02:26 | 46561101090 | oracle | main | failure | production outage | oracle: sign-in 522 | resolved 02:57 | 02:53 |
| 12-01T02:26 | 46561106211 | successfactors | main | failure | production outage | successfactors: sign-in 522 | resolved 02:57 | 02:54 |
| 12-01T02:26 | 46561110138 | jobposting | main | failure | production outage | jobposting: sign-in 522 | resolved 02:57 | 02:55 |
| 12-01T02:26 | 46561114327 | discover | main | failure | production outage | discover: not read (sign-in 522) | resolved 02:57 | 02:54 |
| 12-01T02:26 | 46561120625 | ukg | main | failure | production outage | ukg: sign-in 522 | resolved 02:57 | 02:56 |
| 12-01T02:26 | 46561125364 | boards | main | failure | production outage | boards: sign-in 522 | resolved 02:57 | 02:53 |
| 12-01T02:30 | 46561532497 | measure | main | failure | production outage | measure: employment, sign-in 522 | resolved 02:57 | 02:56 |
| 12-01T02:31 | 46561712324 | natcold | fc/njsrc2 | cancelled | cancelled or superseded | natcold cancelled while waiting, before any job started | by hand | 02:41 |
| 12-01T02:34 | 46562113688 | apply (timed) | main | failure | production outage | apply (timed), all 14 lanes: sign-in 522 | resolved 02:57 | 02:57 |
| 12-01T02:40 | 46562817215 | checks | fc/relc | failure | runtime incompatibility | unit "provenance" compares the panel copy, which Node 20 cannot import | fixed (TypeScript block; Node 22 job) | 02:49 |
| 12-01T02:40 | 46562823761 | e2e | fc/relc | failure | integration regression | e2e scenario held-fact (review_marks unique key) | fixed on fc/relc later | 03:04 |
| 12-01T02:50 | 46564085529 | checks | fc/relc | failure | runtime incompatibility | unit "provenance" on Node 20 | fixed (TypeScript block; Node 22 job) | 03:01 |
| 12-01T02:50 | 46564092357 | e2e | fc/hot | failure | dependency download failure | PostgREST release download HTTP 618 | fixed (fetchpin.mjs) | 02:51 |
| 12-01T03:06 | 46566023872 | checks | fc/relc | failure | code defect | extension zip STALE: background.js changed, zip not rebuilt | fixed (66cb371) | 03:17 |
| 12-01T03:07 | 46566198757 | e2e | fc/answers | cancelled | cancelled or superseded | e2e cancelled by hand, dispatched again 16 s earlier | by hand | 03:11 |
| 12-01T03:10 | 46566513007 | e2e | fc/resilience | cancelled | cancelled or superseded | e2e cancelled by hand after the outage step to read its log (fc/resilience) | by hand | 03:22 |
| 12-01T03:10 | 46566529006 | checks | fc/resilience | failure | runtime incompatibility | unit "provenance" on Node 20 | fixed (897c85a) | 03:21 |
| 12-01T03:13 | 46566877273 | (invalid file) natcat.yml | fc/resilience | failure | workflow configuration defect | natcat.yml: a second concurrency key, invalid for GitHub: run with no jobs | fixed (897c85a) | 03:13 |
| 12-01T03:13 | 46566968297 | (invalid file) natcat.yml | fc/resilience | failure | workflow configuration defect | natcat.yml duplicate concurrency key | fixed (897c85a) | 03:13 |
| 12-01T03:22 | 46568094571 | e2e | fc/resilience | cancelled | cancelled or superseded | e2e cancelled by hand after the outage step (fc/resilience) | by hand | 03:33 |
| 12-01T03:23 | 46568142844 | (invalid file) natcat.yml | fc/resilience | failure | workflow configuration defect | natcat.yml duplicate concurrency key | fixed (897c85a) | 03:23 |
| 12-01T03:25 | 46568387595 | checks | fc/int2 | failure | integration regression | fixture "workday sign-in step" ended needs_help/login (merge interaction) and unit imported .ts on Node 20 | fixed on main (cf45230 hotfix); fc/int2 itself still failed checks at 7354125 (05:02, another cause, after this window) | 03:36 |
| 12-01T03:35 | 46569633139 | (invalid file) natcat.yml | fc/resilience | failure | workflow configuration defect | natcat.yml duplicate concurrency key | fixed (897c85a) | 03:35 |
| 12-01T03:35 | 46569641235 | checks | fc/resilience | failure | runtime incompatibility | unit "provenance" on Node 20 | fixed (897c85a) | 03:46 |
| 12-01T03:37 | 46569893178 | (invalid file) natcat.yml | fc/resilience | failure | workflow configuration defect | natcat.yml duplicate concurrency key | fixed (897c85a) | 03:37 |
| 12-01T03:47 | 46571113533 | checks | fc/int2 | failure | integration regression | fixture "workday sign-in step" (merge interaction) | fixed on main (cf45230 hotfix); fc/int2 itself still failed checks at 7354125 (05:02, another cause, after this window) | 03:59 |
| 12-01T04:38 | 46577218457 | checks | fc/resilience | failure | integration regression | extension zip STALE after merging main into a branch carrying fc/relc's background.js | fixed (3a14429) | 04:49 |
