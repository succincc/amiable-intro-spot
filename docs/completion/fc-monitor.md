# fc-monitor: the catalogue as a continuously monitored job-discovery network (agent W)

Branch `fc/monitor` from `fc/int` 619b09d. No migration. New: `monitor.mjs`, `monitorlist.py`, this file. Edits: `careersprobe.mjs` (paced() passes validators through), `resolve.mjs` (the monitor's hand-on), `.github/workflows/resolve.yml` (plan / monitor matrix / report jobs, two monitor crons, a branch-scoped concurrency group), `unit.mjs` (one block at the end). Not touched: `natcold.py`, `natcold.yml`, natcat's allocation, `apply.mjs`, adapters, `src/`.

Status words: **implemented** (in the code), **tested (synthetic)** (unit.mjs against fake sites), **run on GitHub (report-only)** (dispatched on fc/monitor with apply=false, no database read or written), **not run** (nothing has measured it yet).

## 1. The lifecycle, stage by stage

| # | Stage | Where it is done today | What it writes | Gap, and what this branch does |
|---|---|---|---|---|
| 1 | Official website | `natcold.py` (Overture places' website -> registrable domain; FDIC/IPEDS/NCUA/CMS records) into the release `catalogue-cold` (`emp-ST.parquet`: one row an employer, domain kept); `natcat.mjs` for the panel's own lists | release assets (public records only, minimised) | Employers without a website in the records (NJ: 244,108 employers, 154,045 with a domain in `emp-NJ.parquet`) have no website step: finding one would mean asking a search engine, which the rules forbid. **Not closed** (owner decision 3). |
| 2 | Careers page | `careersprobe.probe` (plain requests: robots.txt, listed address, front page and its careers links, usual paths, sitemap); `resolve.mjs look()` (browser); **new** `monitor.mjs runShard` (the same probe over the whole cold tier, by shard) | `company_candidates.resolved_url`; **new** the shard cache's `u` (the page that answered) | Before: only what natcat handed on (400 a run, the shortlist's top 25,000) was ever looked at. Now every NJ employer with a domain is in a shard. **Implemented; tested (synthetic); run on GitHub (report-only).** |
| 3 | Hiring platform | `resolve.mjs atsFrom` + `atsid.mjs`, `careersprobe.readPage`; the board's own list checked (`bestFeed`, name check `boardIsTheirs`) | `companies` (ats, token, pod, site), `company_candidates` ats/token/note ("runs on X at host") | **New** one-letter verdict per domain (`verdictOf`: B board with openings, b board empty/unconfirmed, S a system with its own reader, A ADP/Paylocity/UKG, O another system, J own-site JobPosting within 30 d, C careers page only, N nothing, R refused, X robots.txt no, D no answer). The board check stays the resolver's. **Implemented; tested (synthetic).** |
| 4 | Vacancy extraction | `quick.mjs` (Workday, Greenhouse, Lever, Ashby; hourly from the watch clock, each board on its own cadence 1-12 h, `cadence.mjs`); the sweep (`sweep.yml` -> `src/lib/discover.server.ts`, every enabled `companies` board, 4 h); `smartrecruiters.mjs` (12 h); `icims.mjs`, `oracle`, `successfactors`, `adp`, `ukg`, `boards.mjs` (4 h, from the candidates' notes); `jobposting.mjs` (own-site JSON-LD, 4 h, from failed candidates); `discover.mjs` (own sites, 2 h) | `jobs` rows, status `new` | None in the path itself. A board found by the resolver is a new `companies` row of the owner; the panel's tick (every 10 min, `watch.yml`) copies it to every person (`catalogue_sync`); `quick.mjs` re-counts the boards each hour (HEAD count=exact) and reads a never-read board at once (`dueness`: never read = due), 3 days back. So a found board's postings are read within about an hour, with no human step. |
| 5 | Geographic and employment eligibility | `quick.mjs`/`wdfresh.mjs` keepFor/placeOf (titles, exclusions, home), `measure.mjs` (distance; out of reach set aside), `employment.mjs`, `eligibility.mjs` | `jobs.distance_miles`, skip reasons | Unchanged. The monitor never writes a job. |
| 6 | Adaptive continuous monitoring | Boards: `cadence.mjs` (rate-based, ETag/Last-Modified, Retry-After). Catalogue employers: **none before** (a failed employer was retried weekly by the browser) | **new** shard cache (Actions cache, one gzipped line a domain) | **New** `monitor.mjs`: due by verdict (hiring near somebody daily, elsewhere 3 days; nothing found 7, 14, 30, 60 days; refused 30 then 60; robots no 60), conditional re-looks (validators + page fingerprint), hiring first, then NJ priority counties, around them, rest of NJ, NY/PA, East Coast; the owner's 60/20/15/5 shares with unused share passed on. **Implemented; tested (synthetic); run on GitHub (report-only).** |
| 7 | Candidate matching | `src/lib/score.server.ts` via `/api/public/cron/sweep` (measure.yml "score" after measuring), `fitrank.mjs` | `jobs.score`, `score_reason` | Unchanged. |
| 8 | Resume tailoring | `tailor.mjs` (tailor.yml, hourly from the clock), `resumecraft.mjs` | tailored resume per job | Unchanged. |
| 9 | Application submission | `apply.mjs` (apply.yml, hourly; caps, STOP, human-check rules, `submitgate.mjs`) | `jobs.applied_at`, attempts | Unchanged; the monitor submits nothing. |
| 10 | Submission verification | `submitgate.mjs` (what a Submit is filed as), mail.yml (receipts hourly, `receiptmatch.ts`), `evidence.mjs`, `verify.mjs` | receipts, evidence counts | Unchanged. |

**The gap closed: the catalogue feeds discovery continuously.** `resolve.yml` gains a `plan` job (the cold tier's employers with a website from the release, one row per registrable domain, partitioned by state and ZIP3, packed into at most 6 shards), a `monitor` matrix (one shard a runner, its cache restored and saved), a `monitor-report` job (counts), and the existing `resolve` job now runs after them with `MONITOR_FOUND`: `resolve.mjs` reads what the shards handed on, adds it to `company_candidates` through natcat's own dedup (`heldFrom`, `freshFromList`) and record shape (`asCandidate`, note `list: cold-monitor NJ; catalogue priority …`), puts those first (settled without a browser first, then hiring signs, then careers pages), and gives the worker the plain look already made (no site asked twice). From there it is the existing path: `bestFeed` (the board's own list and the name) -> `companies` -> tick/catalogue_sync -> quick reader -> measure -> score -> tailor -> apply -> receipts. Nothing bypasses scoring, eligibility, places, caps, STOP, the human-check rules or the submit gate. **Implemented; tested (synthetic) for the reading and ordering; the database write is the existing natcat/resolver path and has not been run with apply=true (by rule).**

What is handed on (`handOn`): B, b, S, A, J when new or changed since the last look; and C (a careers page the plain look could not read) only up to `--browser-room` a shard a run, the priority counties and the most promising first, each offered once until its page changes. O, N, R, X, D are kept in the cache only. So the database grows by what the resolver can act on, not by the catalogue's size.

## 2. Throughput: what was built

| Lever | What | Status |
|---|---|---|
| Parallel plain requests | each shard 32 employers at once, one request at a time per host, 1.5 s apart (careersprobe.paced) | implemented; run on GitHub (report-only) |
| Geographic partitioning | `partitionKey` state-ZIP3; `planShards` packs whole partitions into at most n shards (cap 8, the workflow caps 6), priority first, about equal sizes, deterministic; `NJ_ZIP3` puts each NJ ZIP3 in the county most of it lies in (tier 0: 077 Monmouth, 087 Ocean, 088/089 Middlesex-Somerset, 085/086 Mercer, 070/072 Union-Middlesex; tier 1: 079, 071, 073, 080, 078; tier 2 the rest) | implemented; tested (synthetic); run on GitHub |
| Domain-level dedup | `registrableDomain` (subdomains, www, two-part suffixes, US locality names `x.nj.us`, `k12`), `dedupByDomain` keeps the most promising record and counts the rest. NJ: 154,045 records with a domain -> 145,207 domains (8,822 share one; 16 hiring-system or job-board domains left out by natcat's `coldEmployers`) | implemented; tested; measured locally on the release |
| Career-page cache, incremental change detection | per domain: page that answered, ETag, Last-Modified, `pageHash` (addresses named, JobPosting count/date and visible words; long numbers, hex nonces, scripts and styles left out), robots.txt validator and verdict for the page's path, the day robots.txt was read, verdict, back-off step, day looked, day offered to the browser. A re-look sends the validators back; 304, the same ETag or the same fingerprint is "unchanged" | implemented; tested (synthetic); run on GitHub (second run) |
| Shared platform feeds | see section 4 | checked on GitHub (robots.txt and sitemaps, counts only); terms: owner decision |
| Adaptive browser allocation | the browser gets only b, J and a bounded number of C, hiring signs first (`handedRank`, `browserRank`); B/S/A are settled without it | implemented; tested (synthetic); not run with apply=true |
| Shared employer knowledge | one cache line per domain shared by every location and employer on it; the resolver is handed the plain look (no second probe) | implemented; tested |
| Efficient legitimate bulk discovery | the cold tier itself (public records, release assets) is the bulk source; no search engine is asked anything | implemented |
| Rules | robots.txt obeyed (its own UA, then `*`), 401/403/429 ends the visit and backs it off 30 then 60 days, never re-asked early (not even by the benchmark's re-look), 1.5 s per host; the board lists' hosts (shared by every shard) paced at 1.5 s x shards so the hosts see at most one request each 1.5 s from all shards; honest User-Agent (`UA_PROBE`), no proxy, no stealth, no CAPTCHA, no Google/Bing | implemented; tested |

Known limit: a careers address that redirects to a shared host (an ATS's own domain) is paced by the address asked, not by where it lands, as in the existing cheap pass.

## 3. Benchmark on GitHub (report-only, fc/monitor, apply=false, resolver=off, no database)

BENCH_PLACEHOLDER

## 4. Shared platform feeds

PLATFORM_PLACEHOLDER

## 5. Projection and the proposed schedule

PROJECTION_PLACEHOLDER

## 6. Storage and infrastructure

STORAGE_PLACEHOLDER

## 7. Tests

`node unit.mjs`: all 842 passed (822 on fc/int + 20 monitor checks: registrable domains, domain dedup, priority by place, shard plan (whole partitions, bounded, every employer once, stable), the 60/20/15/5 shares with unused share passed on, the back-off schedule, the page fingerprint, change detection and validators, verdicts, routing, the cache file, a first run against fake sites (board handed on with its look, careers page offered to the browser, 403 honoured in one request), a same-day re-look costing one conditional request, a two-week re-look with robots.txt re-read and a changed page handed on, repeated nothing-found backing off, the order of looks, the resolver's reading of the hand-on, log labels, sitemap shape). eslint (`eslint.engine.config.mjs`) clean on monitor.mjs, careersprobe.mjs, resolve.mjs, unit.mjs. `monitorlist.py` and `node monitor.mjs --plan` run locally on the release's NJ files (2 s and 1 s).

## 8. Dispatches for the coordinator

DISPATCH_PLACEHOLDER

## 9. Owner decisions

DECISIONS_PLACEHOLDER
