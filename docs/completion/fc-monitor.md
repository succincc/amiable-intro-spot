# fc-monitor: the catalogue as a continuously monitored job-discovery network (agent W)

Branch `fc/monitor` from `fc/int` 619b09d. Scope: catalogue activation (the owner's request), plus "Operation Limitless Coverage" network resilience and reconsideration (coordinator, 1 Dec 00:50 UTC). New: `monitor.mjs` (the monitor: shards, dedup, cache, back-off, shares, resilient access), `discoknow.mjs` (discovery knowledge and reconsideration), `monitorlist.py` (the cold tier's list with ZIP3), migration `supabase/migrations/20261202160000_discovery_knowledge.sql` (one nullable jsonb column, additive and idempotent; the code works without it), this file. Edits: `careersprobe.mjs` (paced() passes validators through), `resolve.mjs` (the monitor's hand-on; knowledge written and read; gone-for-good left alone unless reconsidered; a refused or robots-no site never opened but the off-site ways still tried; robots.txt obeyed by the browser; the CALL POINT for agent U's `discoverEmployer`), `.github/workflows/resolve.yml` (plan / monitor matrix / report jobs, two monitor crons, a branch-scoped concurrency group), `unit.mjs` (one block at the end). Not touched: `natcold.py`, `natcold.yml`, natcat's allocation, `apply.mjs`, adapters, `employerintel.mjs`/`rootcause.mjs` (agent U), `src/`.

Status words: **implemented** (in the code), **tested (synthetic)** (unit.mjs against fake sites), **run on GitHub (report-only)** (dispatched on fc/monitor with apply=false, no database read or written), **not run** (nothing has measured it yet).

## 1. The lifecycle, stage by stage

| # | Stage | Where it is done today | What it writes | Gap, and what this branch does |
|---|---|---|---|---|
| 1 | Official website | `natcold.py` (Overture places' website -> registrable domain; FDIC/IPEDS/NCUA/CMS records) into the release `catalogue-cold` (`emp-ST.parquet`: one row an employer, domain kept); `natcat.mjs` for the panel's own lists | release assets (public records only, minimised) | Employers without a website in the records (NJ: 244,108 employers, 154,045 with a domain in `emp-NJ.parquet`) have no website step: finding one would mean asking a search engine, which the rules forbid. **Not closed** (owner decision 3). |
| 2 | Careers page | `careersprobe.probe` (plain requests: robots.txt, listed address, front page and its careers links, usual paths, sitemap); `resolve.mjs look()` (browser); **new** `monitor.mjs runShard` (the same probe over the whole cold tier, by shard) | `company_candidates.resolved_url`; **new** the shard cache's `u` (the page that answered) | Before: only what natcat handed on (400 a run, the shortlist's top 25,000) was ever looked at. Now every NJ employer with a domain is in a shard. **Implemented; tested (synthetic); run on GitHub (report-only).** |
| 3 | Hiring platform | `resolve.mjs atsFrom` + `atsid.mjs`, `careersprobe.readPage`; the board's own list checked (`bestFeed`, name check `boardIsTheirs`) | `companies` (ats, token, pod, site), `company_candidates` ats/token/note ("runs on X at host") | **New** one-letter verdict per domain (`verdictOf`: B board with openings, b board empty/unconfirmed, S a system with its own reader, A ADP/Paylocity/UKG, O another system, J own-site JobPosting within 30 d, C careers page only, N nothing, R refused, X robots.txt no, D no answer). The board check stays the resolver's. **Implemented; tested (synthetic).** |
| 4 | Vacancy extraction | `quick.mjs` (Workday, Greenhouse, Lever, Ashby; hourly from the watch clock, each board on its own cadence 1-12 h, `cadence.mjs`); the sweep (`sweep.yml` -> `src/lib/discover.server.ts`, every enabled `companies` board, 4 h); `smartrecruiters.mjs` (12 h); `icims.mjs`, `oracle`, `successfactors`, `adp`, `ukg`, `boards.mjs` (4 h, from the candidates' notes); `jobposting.mjs` (own-site JSON-LD, 4 h, from failed candidates); `discover.mjs` (own sites, 2 h) | `jobs` rows, status `new` | None in the path itself. A board found by the resolver is a new `companies` row of the owner; the panel's tick (every 10 min, `watch.yml`) copies it to every person (`catalogue_sync`); `quick.mjs` re-counts the boards each hour (HEAD count=exact) and reads a never-read board at once (`dueness`: never read = due), 3 days back. So a found board's postings are read within about an hour, with no human step. |
| 5 | Geographic and employment eligibility | `quick.mjs`/`wdfresh.mjs` keepFor/placeOf (titles, exclusions, home), `measure.mjs` (distance; out of reach set aside), `employment.mjs`, `eligibility.mjs` | `jobs.distance_miles`, skip reasons | Unchanged. The monitor never writes a job. |
| 6 | Adaptive continuous monitoring | Boards: `cadence.mjs` (rate-based, ETag/Last-Modified, Retry-After). Catalogue employers: **none before** (a failed employer was retried weekly by the browser) | **new** shard cache (Actions cache, one line a domain, sealed) | **New** `monitor.mjs`: due by verdict (hiring near somebody daily, elsewhere 3 days; a careers page, another system or no answer 7, 14, 30, 60 days; refused 30 then 60, or the Retry-After; gone for good per section 2c, unless reconsidered), conditional re-looks (validators + page fingerprint), hiring first, then NJ priority counties, around them, rest of NJ, NY/PA, East Coast; the owner's 60/20/15/5 shares with unused share passed on. **Implemented; tested (synthetic); run on GitHub (report-only).** |
| 7 | Candidate matching | `src/lib/score.server.ts` via `/api/public/cron/sweep` (measure.yml "score" after measuring), `fitrank.mjs` | `jobs.score`, `score_reason` | Unchanged. |
| 8 | Resume tailoring | `tailor.mjs` (tailor.yml, hourly from the clock), `resumecraft.mjs` | tailored resume per job | Unchanged. |
| 9 | Application submission | `apply.mjs` (apply.yml, hourly; caps, STOP, human-check rules, `submitgate.mjs`) | `jobs.applied_at`, attempts | Unchanged; the monitor submits nothing. |
| 10 | Submission verification | `submitgate.mjs` (what a Submit is filed as), mail.yml (receipts hourly, `receiptmatch.ts`), `evidence.mjs`, `verify.mjs` | receipts, evidence counts | Unchanged. |

**The gap closed: the catalogue feeds discovery continuously.** `resolve.yml` gains a `plan` job (the cold tier's employers with a website from the release, one row per registrable domain, partitioned by state and ZIP3, packed into at most 6 shards), a `monitor` matrix (one shard a runner, its cache restored and saved), a `monitor-report` job (counts), and the existing `resolve` job now runs after them with `MONITOR_FOUND`: `resolve.mjs` reads what the shards handed on, adds it to `company_candidates` through natcat's own dedup (`heldFrom`, `freshFromList`) and record shape (`asCandidate`, note `list: cold-monitor NJ; catalogue priority …`), puts those first (settled without a browser first, then hiring signs, then careers pages), and gives the worker the plain look already made (no site asked twice). From there it is the existing path: `bestFeed` (the board's own list and the name) -> `companies` -> tick/catalogue_sync -> quick reader -> measure -> score -> tailor -> apply -> receipts. Nothing bypasses scoring, eligibility, places, caps, STOP, the human-check rules or the submit gate. **Implemented; tested (synthetic) for the reading and ordering; the database write is the existing natcat/resolver path and has not been run with apply=true (by rule).**

What is handed on (`handOn`, `pickForResolver`): B, b, S, A, J when new or changed since the last look; C (a careers page the plain look could not read) up to `--browser-room` (50) a shard a run; and R (401/403, not a 429) and X (robots.txt no) up to 50 more, marked so that only the ways that never touch the site are tried (section 2b); the priority counties and the most promising first, each offered once until its page changes. O, N and D stay in the sealed cache only. So the database grows by what the resolver can act on, not by the catalogue's size.

## 2. Throughput: what was built

| Lever | What | Status |
|---|---|---|
| Parallel plain requests | each shard 32 employers at once, one request at a time per host, 1.5 s apart (careersprobe.paced) | implemented; run on GitHub (report-only) |
| Geographic partitioning | `partitionKey` state-ZIP3; `planShards` packs whole partitions into at most n shards (cap 8, the workflow caps 6), the largest first into the emptiest, so the shards are about equal (NJ, 4 shards: 35,861 to 36,532 domains) and each holds partitions of every region; inside each shard `orderLooks` puts hiring first, then the priority counties, and spreads the regions by the shares; deterministic (ties broken by name; ZIP3 ties to the lowest). `NJ_ZIP3` puts each NJ ZIP3 in the county most of it lies in (tier 0: 077 Monmouth, 087 Ocean, 088/089 Middlesex-Somerset, 085/086 Mercer, 070/072 Union-Middlesex; tier 1: 079, 071, 073, 080, 078; tier 2 the rest) | implemented; tested (synthetic); run on GitHub (runs 1-3 used the earlier priority-first packing; run 4 this one) |
| Domain-level dedup | `registrableDomain` (subdomains, www, two-part suffixes, US locality names `x.nj.us`, `k12`), `dedupByDomain` keeps the most promising record and counts the rest. NJ: 154,045 records with a domain -> 145,207 domains (8,822 share one; 16 hiring-system or job-board domains left out by natcat's `coldEmployers`) | implemented; tested; measured locally on the release |
| Career-page cache, incremental change detection | per domain: page that answered, ETag, Last-Modified, `pageHash` (addresses named, JobPosting count/date and visible words; long numbers, hex nonces, scripts and styles left out), robots.txt validator and verdict for the page's path, the day robots.txt was read, verdict, back-off step, day looked, day offered to the browser. A re-look sends the validators back; 304, the same ETag or the same fingerprint is "unchanged" | implemented; tested (synthetic); run on GitHub (second run) |
| Shared platform feeds | see section 4 | checked on GitHub (robots.txt and sitemaps, counts only); terms: owner decision |
| Adaptive browser allocation | the browser gets only b, J and a bounded number of C, hiring signs first (`handedRank`, `browserRank`); B/S/A are settled without it | implemented; tested (synthetic); not run with apply=true |
| Shared employer knowledge | one cache line per domain shared by every location and employer on it; the resolver is handed the plain look (no second probe) | implemented; tested |
| Efficient legitimate bulk discovery | the cold tier itself (public records, release assets) is the bulk source; no search engine is asked anything | implemented |
| Rules | robots.txt obeyed (its own UA, then `*`), 401/403/429 ends the visit and backs it off 30 then 60 days, never re-asked early (not even by the benchmark's re-look), 1.5 s per host; the board lists' hosts (shared by every shard) paced at 1.5 s x shards so the hosts see at most one request each 1.5 s from all shards; honest User-Agent (`UA_PROBE`), no proxy, no stealth, no CAPTCHA, no Google/Bing | implemented; tested |

Known limit: a careers address that redirects to a shared host (an ATS's own domain) is paced by the address asked, not by where it lands, as in the existing cheap pass.

## 2b. Resilient access (Operation Limitless Coverage)

| Item | What | Status |
|---|---|---|
| Per-domain scheduling | one request at a time per host, 1.5 s apart (careersprobe.paced); a Retry-After on a 5xx of up to 120 s is waited for and the request tried again; a longer one defers: the domain's next look is set (`x`) to the day after it; a 429 ends the round for that host (its circuit opens) and sets the next look from its Retry-After (a day if none) | implemented; tested (synthetic) |
| Bounded retries with jitter | `resilient()`: at most 2 retries, 1 s x 2^n x (0.5 to 1.5), only for timeouts (headers, body, abort) and connect timeouts, and 5xx without a wall; never for DNS, TLS, refused, reset, 401/403/429 or a wall's challenge (CAPTCHA) | implemented; tested (synthetic) |
| Circuit breaker | per host (employer sites and each hiring system's list host): opens after 3 failures in a row (errors after retries, 5xx after retries, deferrals) or at once on a 429; then requests to it fail at once (code CIRCUIT) for the rest of the round, and the employer is looked at again the next day | implemented; tested (synthetic) |
| Conditional requests, incremental cache | section 2 | implemented; run on GitHub |
| Runner connectivity measured | `errorKind` (dns, tls, connect-timeout, refused, reset, timeout, circuit, other), status buckets, `wallOf` (Cloudflare, Akamai, Imperva, DataDome, PerimeterX, Sucuri, AWS WAF by header and the first 16 kB of a refusal), and `blocked` split into bot wall / site policy / robots.txt / rate limit / network; counts only | implemented; tested (synthetic); run on GitHub (section 3) |
| Fall-through when a source is closed | a site that refused (401/403, not a 429) or said no in robots.txt is handed to the resolver (up to 50 a shard a run) marked "never open": the resolver asks the hiring systems by name (`askFeedsByName`, `askByName`) and agent U's layers with `offsite: true`, and never opens the browser on it. In the resolver itself a refusal or robots.txt "no" from the cheap pass no longer skips the ask by name; and the browser now checks robots.txt before every page it opens (it did not before) | implemented; tested (synthetic) for the marking and the reading; not run with apply=true |
| CALL POINT for agent U | `resolve.mjs` worker, after the cheap pass and the ask by name, before the browser: when `./employerintel.mjs` exists, `discoverEmployer({ id, name, careers_url, offsite }, { fetch, budget: { requests: 12, ms: 30000 } })`; its evidence counts only as a board whose own list answers for the employer (`bestFeed`) or a named system | implemented (guarded dynamic import; inert until the file exists) |
| Trusted infrastructure | research only, nothing activated: owner decision 5 | not run |

## 2c. Discovery knowledge and reconsideration

Per employer (`discoknow.mjs`): `method` that worked (probe, browser, byname, intel), `system`, `page` (verified careers page), `cadence` (openings at the last check), `submit` (adapter, reader, queued-adapter, unsupported), `fail` {`cat`, `stage`, `conf`, `n` in a row}, `fresh` (date), `next` {`action`, `at`}, `tried` (bitmask of the methods available when judged: probe 1, browser 2, byname 4, intel 8, sitemap 16, commoncrawl 32), `sys` (fingerprint of the systems the applier could use), `perm` (gone for good).

| Failure category | Stage | Gone for good after |
|---|---|---|
| domain-gone (DNS fails) | website | 2 in a row |
| no-careers-page | careers page | 2 in a row |
| policy-refusal (401/403 without a wall) | careers page | 2 in a row |
| robots-no | careers page | 1 |
| bot-wall, rate-limited, timeout, unreachable | careers page / website | never (backs off 30/60 days, or the Retry-After) |
| no-system, board-empty, board-mismatch | platform / verification | never (7, 14, 30, 60 days) |
| unsupported-system, adapter-pending | submission | never; reconsidered when the system is supported |

Where it lives: for employers on the shared list, `company_candidates.discovery` (jsonb, migration `20261202160000_discovery_knowledge.sql`), written by the resolver's `save()` and read with the list; the code asks for the column once (`select=discovery&limit=1`) and, until it is there, reads the same record from the note the resolver already writes (`knowledgeFromNote`), with no repeat counting, so nothing is put away for good before the column exists. For the cold tier (not in the database), the monitor's sealed cache line per domain (`f`, `fn`, `p`, `mt`, `s`, `x`).

Reconsideration is automatic: each record is compared with the running code's capabilities. An employer whose system is now one the applier reads or applies on (READ_SYSTEMS, the feeds, an adapter added there) is looked at again; one judged before a method existed (for example once `employerintel.mjs` is present the intel bit is new) is looked at again; for a site that refused or said no in robots.txt only the off-site methods (by name, Common Crawl) are used. Gone for good is never retried otherwise. **Implemented; tested (synthetic); the column path not run (no apply=true; migration not applied).**

## 2d. What leaves the runner

Artifacts of this public repository are public. The monitor's hand-on (names, domains, addresses) is sealed (AES-256-GCM, `cadence.seal`, a key derived from the repository secret `QUICK_STATE_KEY`, else `ENGINE_API_KEY`, with its own label) before it is uploaded; without the key nothing is handed on and nothing is kept. The shard cache (domains and validators) is sealed the same way before it goes into the Actions cache (which other runs, a fork's pull request included, can restore). The list is never uploaded: each shard builds it again from the release. Stats artifacts and logs hold counts only; an employer appears only as employer-xxxxx (`label`). Run 1 (46544074340) predates this rule: its artifacts `monitor-list` (15437561829, the list and plan: public-record names and domains from the release `catalogue-cold`) and `monitor-s0..s3` (15439533107, 15440186809, 15439702605, 15439727623: the unsealed hand-on) are public until they expire at 00:18 UTC on 2 Dec (the repository clamps retention to 1 day). I did not delete them (rule); the coordinator may.

## 3. Benchmark on GitHub (report-only, fc/monitor, apply=false, resolver=off, no database)

All four runs: `resolve.yml` dispatched on `fc/monitor` with `apply=false`, `resolver=off`, `monitor=4`, `monitor_states=NJ`: no database read or written, no browser, nothing submitted. Four shards at a time (the plan job and the report job run before and after them), so at most 4 of this account's 20 concurrent jobs. These are production measurements against real employer sites from public records; the unit checks are the synthetic ones.

| | Run 1: first looks | Run 2: look again (cache) | Run 3: first looks, resilient layer | Run 4: first looks, final code |
|---|---|---|---|---|
| Run | 46544074340 (e2bb426), 00:18-00:55 UTC | 46549640521 (560283f), 00:59-01:04 | 46550162663 (2eb6380), 01:04-01:39 | 46555212093 (ea701f8), 01:40-01:59; plan saw 9 runs going, kept 4 shards |
| Budget a shard | 35 min, 32 at once | 15 min, 32 at once, every cached employer with a known page | 20 min, 32 at once (that version had no hard stop: the shards ran 26.5 to 34 min finishing the looks in flight) | 15 min + 1 min grace (hard stop), 32 at once, one retry a request; shards 35,860 to 36,534 domains (size-balanced packing) |
| Domains looked at | 17,198 (s0 4,809, s1 3,963, s2 4,240, s3 4,186) | 5,118 (4,899 conditional re-looks, 219 full passes where the page had gone) | 11,668 | 9,209 |
| Per shard-hour | 6,562 to 7,949 (2,162-2,178 s each) | 29,700 (620 shard-seconds) | 5,990 (7,010 shard-seconds) | 8,397 (3,948 shard-seconds) |
| All shards, per hour | 28,426 | 77,415 | 20,981 over the longest shard's 2,002 s (23,960 by shard-hours) | 31,544 over the longest shard's 1,051 s (33,588 by shard-hours) |
| Requests | 117,674 (6.84 a domain; 126 to boards' own lists) | 5,614 (1.10 a domain) | 80,462 (6.90 a domain); 72,180 sent through the resilient layer, 10,987 not sent because a host's circuit was open; 2,734 retries, 65 Retry-After waits, 62 deferrals | 63,396 (6.88 a domain); 56,839 sent, 7,627 not sent (circuit open); 1,151 retries, 33 Retry-After waits, 56 deferrals |
| Unchanged on the second look | - | 4,354 of 5,118 (85.1%); 304 "not modified" on 1,194 of 5,624 requests (21%); the rest unchanged by ETag or fingerprint | - | - |
| Refusals honoured | 946 refused (5.5%), 263 robots.txt no (1.5%); each ended at its first refusal | 387 refused on the second visit (7.6%: 360 without a wall's signature, 25 behind a wall, 2 rate limits) | 711 refused (6.1%: 530 behind a wall, 147 without one, 34 rate limits), 195 robots.txt no (1.7%) | 571 refused (6.2%: 405 behind a wall, 146 without, 20 rate limits), 118 robots.txt no (1.3%) |
| Runner minutes | about 147 (4 x 36.6 min + plan + report) | about 13 | about 120 | about 67 |

What the plain look found in run 1 (17,198 NJ domains, the priority counties first in s0; most are small businesses): a board the applier reads with openings on its own list (B) 113 (0.66%), such a board empty or unconfirmed (b) 13, a system with its own reader (S) 132, ADP/Paylocity/UKG (A) 229, another system (O) 356, own-site JobPosting within 30 days (J) 6, a careers page with nothing recognised (C) 4,553 (26.5%), nothing (N) 7,561 (44.0%), no answer (D) 3,026 (17.6%), refused (R) 946, robots.txt no (X) 263. Settled without a browser (B, b, S, A, O, J, R, X): 2,058 (12.0%); handed on to the resolver when it runs with apply=true: 493 (2.9%) plus at most 50 careers pages and 50 refused/robots sites a shard a run. The top-300 bench of agent C (natcold run 46539447244: boards 8%, other systems 34%) was the most promising 300 of the shortlist; the whole cold tier is far thinner, which is why the monitor hands on by evidence rather than by count.

Runs 3 and 4 found the same shape on the next 20,877 domains (run 4: B 39 (0.4%), b 6, S 52, A 74, O 125, J 3, C 2,239 (24.3%), N 4,115 (44.7%), D 1,867 (20.3%), R 571, X 118; 574 handed on). Run 3: B 25 (0.2%), b 4, S 46, A 64, O 81, J 4, C 2,472 (21.2%), N 5,399 (46.3%), D 2,667 (22.9%), R 711 (6.1%), X 195 (1.7%); 543 handed on (143 found + 200 careers pages + 200 off-site).

These are counts of looks, not employers verified: a B is "a board seen whose own list answered with openings"; it becomes a verified careers page only once the resolver's name check (bestFeed) accepts it with apply=true, which none of these runs did.

### Runner connectivity: what "blocked" is

From run 3 (11,668 first looks, NJ; counts only):

| What happened | Count | Whose doing |
|---|---|---|
| Requests answered | 2xx 28,187; 404 31,870 (the usual careers paths that do not exist); 410 20; 3xx 18; other 4xx 106 | - |
| Refused behind a bot wall (by header and page) | 530 employers (Cloudflare 515 responses, Akamai 14, Imperva 3, DataDome 3, Sucuri 1) | the wall's bot score, in which the runner's data-centre address weighs: **the runner's network reputation, as far as can be told** (4.5% of looks) |
| Refused with no wall's signature (401/403) | 147 employers | **the site's own policy** (or a filter that does not say so) (1.3%) |
| Rate limited (429) | 34 employers (50 responses) | the site's policy on pace: deferred, never retried in the round |
| robots.txt says no | 195 employers | **the site's stated policy** (1.7%); gone for good |
| No answer at all (D) | 2,667 employers (22.9%) | mostly not the runner: DNS failures 3,855 requests (the domain is gone or misconfigured: the records' quality), TLS failures 2,731 (expired or wrong certificates), connect timeouts 2,528 and refused/reset connections 486 (a site down, or one that drops data-centre traffic without saying: the only part that may be the runner's reputation), timeouts after connecting 573 |
| 5xx | 964 responses | retried once (twice in run 3), Retry-After honoured |

Run 4 (the final code, 9,209 first looks) says the same: behind a wall 405 employers (4.4%; Cloudflare 380 responses, Akamai 24, DataDome 7, Imperva 5, PerimeterX 2), refused without a wall 146 (1.6%), rate limited 20, robots.txt no 118 (1.3%), no answer 1,867 (20.3%: DNS 2,711 requests, TLS 1,759, connect timeouts 1,638, refused/reset 335, timeouts 239).

So of everything that kept a look from an answer in run 3, the part that can be put down to the runner's network reputation is the bot walls (530 employers, 4.5% of looks) and an unknown share of the connect timeouts; the sites' own policies (robots.txt, plain refusals, rate limits) are 376 employers (3.2%); the rest of "no answer" is dead or broken sites (DNS, TLS). In run 2's look again on the same day, 387 sites that had answered 40 minutes earlier refused, and only 25 of them showed a wall: repeat visits within the hour are what those sites refuse, which the back-off already avoids (no look again within a week). None of this is got round: a wall is never retried, a refusal ends the visit, and the employer is handed only to the ways that never touch the site.



## 4. Shared platform feeds

Read from the GitHub runner (run 2's report job, `node monitor.mjs --platforms`: each system's job host's robots.txt and the first sitemap it names; counts only, nothing a sitemap lists was printed or kept). This session itself cannot reach these hosts; the terms were not read live.

| System | Job host's robots.txt | Sitemap named | Public read API per board (documented) | Bulk list of customers' boards |
|---|---|---|---|---|
| Greenhouse | 2 hosts: allowed | none | yes (Job Board API, per board token) | none published |
| Lever | allowed | none | yes (Postings API, per site) | none published |
| Ashby | allowed | none | yes (posting API, per board) | none published |
| SmartRecruiters | jobs host: no robots.txt, /sitemap.xml 404; careers host: allowed, none | none | yes (Posting API, per company) | none published |
| Workday | www host did not answer | - | no public documentation (the per-tenant list the readers use) | none |
| iCIMS | `/` disallowed | - | no public API without the customer | none (and robots.txt says no) |
| Recruitee | allowed | 1 sitemap, 1,149 entries | yes (Careers Site API, per company) | not established (the sitemap's entries were not inspected) |
| Workable | apply host: allowed, none; jobs host: 1 sitemap, 2,158 entries | jobs host | per-account widget list | not established (a job-search site; its terms not read) |
| BambooHR | allowed | an index of 12; first 58 entries | per-company list (undocumented); the API needs the customer's key | not established (likely the marketing site) |
| JazzHR | allowed | 1 sitemap, 553 entries | the API needs the customer's key | not established |
| Breezy | robots.txt refused (403) | - | per-company list (undocumented) | none (refused) |

So none of the eleven publishes a list of its customers' boards for bulk use that could be confirmed; the per-board public APIs (Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable's widget) are what the readers already use, one employer at a time, after the employer is found. Using a platform's sitemap in bulk is **owner decision 2** (read each platform's terms first, or ask the platform). Nothing was used in bulk.


## 5. Projection and the proposed schedule

From measured numbers only (run 4, the final code: 31,544 domains an hour with 4 shards by the longest shard; run 1 28,426; run 3, with two retries and no hard stop, 23,960 by shard-hours; run 2's 1.10 requests a re-look; NJ's own dedup), and saying where something is an estimate.

**The schedule proposed** (in `resolve.yml` now): the monitor twice a day at 02:41 and 14:41 UTC, between the resolver's own batches (09:17, 20:47) and away from the watch clock's hourly rounds; 4 shards of 40 minutes, 32 employers at once per shard; the plan job counts the runs already going in the repository and uses 2 shards when 10 or more are going and 1 when 14 or more, so applying rounds keep their runners; then the resolver in the same run takes what was handed on (settled-without-a-browser first, then hiring signs, then careers pages). The monitor's clock runs write nothing until `MONITOR_SCHEDULE_WRITES` is set to "true" (section 8).

| | Measured or estimated | Days |
|---|---|---|
| Daily first looks at that schedule | 2 runs x 40 min x 31,544 an hour = about 42,000 domains (run 4's rate; 31,900 at run 3's); assumes 4 shards are free | - |
| NJ cold tier: 244,108 employers; 154,045 with a domain in `emp-NJ.parquet` (the manifest's 165,223 "with website" counts every employer with an NJ location); 145,207 registrable domains | first look at every NJ domain: 145,207 / 42,000 | **about 3.5 days** (4.6 hours of 4-shard time; 4.5 days at run 3's rate), against about 305 days at 800 a day. Already looked at in the four runs: 38,075 cached domains (about 26%) |
| East Coast: 2,166,919 employers with a website; at NJ's dedup ratio (0.943, an assumption) about 2.04 million domains | at the same schedule, the shares (60% NJ) inside every shard | about 49 days (about 24 at four runs a day); NJ itself about 5.8 days when it shares the runs |
| A look again | 1.10 requests (run 2, same day, robots.txt not re-read); after a week robots.txt is asked again conditionally, so about 2.1 (estimate) | - |
| NJ once every domain has had its first look (estimate from run 1's verdict shares and the back-off) | nothing-found (44%) and robots-no (1.5%) are gone for good after two looks and one; careers page only, other systems, no answer and refusals (about 53%) settle at 60 days, about 1,300 looks a day; hiring (about 1.5%) daily near somebody, about 2,200 | about 3,500 looks, 7,000 requests a day: about 10 minutes of one shard |
| The browser | about 9 a minute (the resolver); the monitor offers it 50 careers pages a shard a run (400 a day); NJ's careers-page-only share (26.5%) is about 38,500 | about 96 days to offer every NJ careers page to the browser at that rate: the browser, not the plain look, is now the slow part (owner decision 4) |

Not measured: other states' sites (assumed like NJ's), the share of hand-ons the resolver's name check accepts (no apply=true run), and what the re-looks find a week later (the cache's second run was the same day).


## 6. Storage and infrastructure

| What | Where | Size (measured, else estimated) | Why there |
|---|---|---|---|
| The career-page cache (validators, fingerprint, verdict, back-off, knowledge for the cold tier) | Actions cache, one sealed file a shard (`monitor-cache-<shard>-<run>`) | 19.0 bytes a domain sealed (run 4: 722,048 bytes for 38,075); NJ about 2.8 MB; East Coast about 39 MB | the cache limit is 10 GB a repository; in the database the same would be one row a domain (about 0.45 kB with indexes: NJ 65 MB, the East Coast about 920 MB, over the 500 MB free plan). Evicted after 7 days unused (two runs a day keep it); losing it means looking again, no harm |
| The hand-on between the shards and the resolver | artifacts, sealed, one a shard a run | 10-40 kB a shard (run 2: 836 rows in 4 files); kept 1 day (the repository's maximum) | the resolver job reads them in the same run |
| What the resolver adds with apply=true (estimate from run 1) | `company_candidates` (natcat's path) | NJ's first pass: about 4,200 found (2.9%) + about 3,200 careers-page and off-site offers, about 7,400 rows, 3.3 MB, plus the knowledge column about 250 bytes a row (1.9 MB) | only what the resolver can act on enters the database |
| Boards found | `companies` | NJ about 950 boards (0.66%); 0.35 kB each, copied to each person by `catalogue_sync`: about 10 MB at 30 people; the East Coast about 140 MB at 30 people | the existing path (owner decision 6) |
| Runner time | GitHub Actions (public repository: free minutes) | run 1 about 147 runner-minutes (4 x 36.6 + plan + report), run 2 about 13, run 3 about 120, run 4 about 67; production about 6 runner-hours a day for the monitor + the resolver's job in its two runs (up to 75 min each) | peak 4 concurrent jobs of the account's 20, fewer when the account is busy |
| Network | the runners' own | run 1: 117,674 requests in 36 min, about 54 a second over 4 runners; at most one request each 1.5 s to any host, the boards' list hosts one each 1.5 s x shards | - |


## 7. Tests

`node unit.mjs`: all 849 passed (822 on fc/int + 27 new checks: registrable domains, domain dedup, priority by place, shard plan (whole partitions, bounded, every employer once, stable), the 60/20/15/5 shares with unused share passed on, the back-off schedule, the page fingerprint, change detection and validators, verdicts, routing, the cache file, a first run against fake sites (board handed on with its look, careers page offered to the browser, 403 honoured in one request), a same-day re-look costing one conditional request, a two-week re-look with robots.txt re-read and a changed page handed on, repeated nothing-found backing off, the order of looks, the resolver's reading of the hand-on, log labels, sitemap shape; resilient access (retries only for timeouts and 5xx, Retry-After waited up to 120 s and deferred beyond, a 429 closing the host, a circuit after three failures), wall signatures and error kinds, the sealed cache and hand-on (no domain in the bytes, unreadable with another key, an old unsealed cache read once), the knowledge record read from the resolver's notes, gone for good after a repeat, and reconsideration (a newly supported system; a new method; off-site only for a refusing site)). eslint (`eslint.engine.config.mjs`) clean on monitor.mjs, careersprobe.mjs, resolve.mjs, unit.mjs. `monitorlist.py` and `node monitor.mjs --plan` run locally on the release's NJ files (2 s and 1 s).

## 8. Dispatches for the coordinator

Nothing here was dispatched on `fc/int` or `main`. After integration:

1. Report-only on main, with the resolver reading the database but writing nothing (its log says what would be handed on: "monitor: N employer(s) handed on; already in the list …; new … by what the plain look saw …; report only"):
   `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/resolve.yml/dispatches -f ref=main -f 'inputs[apply]=false' -f 'inputs[monitor]=4' -f 'inputs[monitor_states]=NJ' -f 'inputs[monitor_minutes]=40' -f 'inputs[resolver]=on'`
2. The first applying run (the hand-on goes into `company_candidates` through natcat's dedup and record shape, then the resolver's checks and `companies`):
   same with `-f 'inputs[apply]=true'`.
3. Then set `MONITOR_SCHEDULE_WRITES: "true"` at the top of `resolve.yml`, so the 02:41 and 14:41 clock runs hand on too. Until then those two clock runs look and keep their caches, and their resolver job runs report-only (it reads, writes nothing).
4. The migration `supabase/migrations/20261202160000_discovery_knowledge.sql` for the Lovable prompt: "Apply migration 20261202160000_discovery_knowledge.sql: add the nullable jsonb column company_candidates.discovery (add column if not exists), with its comment; no policy or function changes." The code works without it (falls back to the note) and picks it up on its own.
5. When agent U's `employerintel.mjs` is integrated: nothing to dispatch; the resolver's CALL POINT imports it when present. Its evidence is read as `{ feeds: [{ ats, token, pod?, site? }], system?, host?, careersUrl? }`; wire U's shape there if it differs. Its presence also flips the "intel" method bit, so employers judged before it are reconsidered (gradually, inside each run's budget).
6. The benchmark again, report-only, on this branch: `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/resolve.yml/dispatches -f ref=fc/monitor -f 'inputs[apply]=false' -f 'inputs[monitor]=4' -f 'inputs[monitor_states]=NJ' -f 'inputs[monitor_minutes]=20' -f 'inputs[resolver]=off'` (add `-f 'inputs[monitor_relook]=true'` for the cache's second look).


## 9. Owner decisions

1. **Gone for good after no careers page twice** (the coordinator's rule) applies to the plain look's "nothing found" (44% of run 1's looks): after two looks a week apart they are not looked at again until a new method arrives (agent U's layers will reconsider them all). Keep, or prefer a 180-day look again?
2. **Platform sitemaps in bulk**: none of the eleven systems publishes a list of its customers' boards that could be confirmed (section 4). Using Workable's, JazzHR's, Recruitee's or BambooHR's sitemaps in bulk needs their terms read first, or the platforms asked. Nothing was used.
3. **Employers without a website** (NJ: 90,063 of the 244,108 have no domain in the cold tier): no search engine may be asked; only an open or licensed dataset, or agent U's Common Crawl index, can find them.
4. **The browser is now the slow part** (about 96 days to offer NJ's careers-page-only employers at 400 a day): more resolver runs (runner minutes, still free) or agent U's off-browser layers first.
5. **Trusted network infrastructure** (research only; nothing activated): (a) a self-hosted GitHub runner on the owner's own machine (free; one fixed address, not a rotation; the owner's address carries the reputation); (b) one static-address VM on a free tier (still a data-centre range, little gain expected, billable past its limits); (c) approved access: asking the hiring systems (partner or job-feed programmes) or employers for API access. On the measurements so far most refusals carry no wall's signature (run 2: 25 of 387; run 3 below), i.e. they are the sites' own policy or an unlabelled filter, which no other network should be used to get round; so no change is recommended now.
6. **Board copies per person** (`catalogue_sync` copies each board to each person): about 140 MB at 30 people at East Coast scale; a shared board table would avoid it (agent Y's scalability scope).
7. **Run 1's public artifacts** (section 2d) expire at 00:18 UTC on 2 Dec; delete them sooner if wanted.
8. The owner's 5% remote share: the cold tier has no remote employers, so the monitor passes that share to the other regions (the feeds keep serving remote postings, unchanged).

