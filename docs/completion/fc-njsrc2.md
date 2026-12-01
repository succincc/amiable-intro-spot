# fc-njsrc2: the Census objective and website enrichment (agent N, round 2)

Branch fc/njsrc2 from fc/int2 cde097d. The owner's decision (1 Dec 2026): "Accept the Census-based New Jersey employer coverage objective. Continue expanding relevant employer coverage and website enrichment." No migration.

New: njenrich.py, docs/completion/fc-njsrc2.md. Edits: natcold.py (enrich stage, CMS User-Agent, NCES CCD source, NOTICE lines for Form 990, NCES and the front-page check), njsources.py (nces_ccd licence, probe), natcat.mjs (byCountyReport, njCountyOf, county lines in the region report), natcold.yml (enrich input with `key=` and `cache=`, emp-NJ snapshot for the cache, sealed hand-check sample, synthetic enrich check), unit.mjs (one block at the end).

Status words: **implemented** = code on the branch; **tested (synthetic)** = unit, selftest or synthetic run with no network; **run on GitHub** = measured on a runner with real public data, report only (publish=false, nothing published, natcat not run). **Live: none.** Nothing in this round touched production: the hold covers natcat and verify, and natcold reads only public sources and the GitHub release.

## Summary

- **The objective (implemented, unit-tested; cold columns run on GitHub; production columns after the hold).** natcat's region report prints one line per NJ county, priority counties first, with six numbers kept apart and never added together: CBP employer establishments, employers with evidence of employees, of them with a website, verified careers pages, actively hiring, actionable vacancies. natcold measured the first three on a runner (table in section 1). The last three come from natcat's own production read, which waits for the coordinator's publish and a production slot.
- **Websites (run on GitHub, report only).** Pass 1 on the final code (run 46561685110) set **2,242 websites** for NJ employers that had none: 1,893 declared on the organisation's own Form 990 and 349 verified on the business's own front page. It also merged **1,599** employers into an employer already holding the same website, so each business is counted once. NJ employers with evidence of employees and a website went from **21,544 to 23,931** (East Coast runs, same counting: fc/njsrc run 46546702869, then 46561685110). Pass 2 (run 46565423765: the next 12,000 employers, with pass 1 carried) was still running when this was committed.
- **Precision (hand-checked, counts only in public logs).** **98.3%** on 120 front-page finds after the fixes (118 correct, 0 wrong, 2 uncertain), and **97.5%** on 40 Form 990 declarations (the one wrong one, a typo on a return, is now dropped by a DNS check). Before the fixes the front-page rate was 91.7%. A third sample, from pass 2's new finds only, is sealed in run 46565423765.
- **Better evidence.** Form 990 employee counts raised the evidence of 3,149 NJ employers. 1,985 employers whose only evidence was IRS revenue were lowered below the evidence bar, because their own return reports no employees ("do not inflate employer counts").
- **New genuine employers.** CMS reads again, with an honest User-Agent: 578 NJ nursing homes, home health agencies and dialysis facilities, 307 of them employers not held before (all with evidence), and CMS hospitals are back. NCES CCD school districts: the reader now tries pinned LEA file names; run 46565423765 is its first read on a runner. The evidence count overall moved from 148,321 to 147,454: the 307 CMS facilities came in, but 1,985 IRS-only organisations were lowered, because their own Form 990 reports no employees, and merges count a business once.
- **Nothing published, no natcat, no verify.**

## 1. The Census objective (CBP 2023) by NJ county

From run 46561685110 (East Coast, all 18 states, final enrichment code, report only, pass 1). "Employers" are NJ employers in the cold tier (each counted once, in the state of most of its locations). "Evidence" means an employer signal of 0.6 or more: a regulated institution, a filer reporting employees or revenue, a licensed facility, a government, a PPP borrower reporting 2+ jobs, or two independent sources. "Websites set this round" counts every NJ employer given a website by enrichment, whether or not it has evidence; merges into an employer that already had the website are not counted there.

| county | group | CBP 2023 employer establishments | employers with evidence of employees | of them with a website | evidence with a website / CBP | websites set this round: Form 990 + NCES / front page | verified careers pages | actively hiring | actionable vacancies |
|---|---|---|---|---|---|---|---|---|---|
| **Monmouth** | priority | 19,883 | 12,989 | 2,165 | 10.9% | 159 / 70 | after the hold | after the hold | after the hold |
| **Middlesex** | priority | 22,314 | 12,824 | 2,270 | 10.2% | 137 / 81 | after the hold | after the hold | after the hold |
| **Ocean** | priority | 15,020 | 8,525 | 1,250 | 8.3% | 88 / 68 | after the hold | after the hold | after the hold |
| **Mercer** | priority | 9,683 | 6,601 | 1,249 | 12.9% | 217 / 38 | after the hold | after the hold | after the hold |
| **Somerset** | priority | 9,831 | 5,784 | 999 | 10.2% | 80 / 32 | after the hold | after the hold | after the hold |
| **Union** | priority | 14,276 | 9,375 | 1,654 | 11.6% | 113 / 60 | after the hold | after the hold | after the hold |
| Burlington | around | 10,703 | 5,902 | 893 | 8.3% | 81 / 0 | after the hold | after the hold | after the hold |
| Hunterdon | around | 3,672 | 2,039 | 338 | 9.2% | 36 / 0 | after the hold | after the hold | after the hold |
| Morris | around | 16,518 | 10,025 | 1,834 | 11.1% | 152 / 0 | after the hold | after the hold | after the hold |
| Essex | around | 19,392 | 12,402 | 2,103 | 10.8% | 180 / 0 | after the hold | after the hold | after the hold |
| Atlantic | around | 6,192 | 3,641 | 526 | 8.5% | 26 / 0 | after the hold | after the hold | after the hold |
| Hudson | around | 14,119 | 7,278 | 1,081 | 7.7% | 62 / 0 | after the hold | after the hold | after the hold |
| Bergen | rest | 31,818 | 20,940 | 3,265 | 10.3% | 195 / 0 | after the hold | after the hold | after the hold |
| Camden | rest | 11,541 | 6,902 | 1,138 | 9.9% | 69 / 0 | after the hold | after the hold | after the hold |
| Cape May | rest | 3,816 | 1,879 | 231 | 6.1% | 15 / 0 | after the hold | after the hold | after the hold |
| Cumberland | rest | 2,826 | 1,532 | 281 | 9.9% | 10 / 0 | after the hold | after the hold | after the hold |
| Gloucester | rest | 6,298 | 3,422 | 449 | 7.1% | 50 / 0 | after the hold | after the hold | after the hold |
| Passaic | rest | 12,406 | 7,632 | 1,177 | 9.5% | 70 / 0 | after the hold | after the hold | after the hold |
| Salem | rest | 1,137 | 607 | 92 | 8.1% | 6 / 0 | after the hold | after the hold | after the hold |
| Sussex | rest | 3,184 | 1,784 | 305 | 9.6% | 21 / 0 | after the hold | after the hold | after the hold |
| Warren | rest | 2,286 | 1,306 | 230 | 10.1% | 18 / 0 | after the hold | after the hold | after the hold |
| (county not settled) |  | n/a | 4,065 | 401 | n/a | 108 / 0 | after the hold | after the hold | after the hold |
| **total** | | 236,915 | 147,454 | 23,931 | 10.1% | 1,893 / 349 | after the hold | after the hold | after the hold |

- The production columns are filled by natcat.mjs `byCountyReport` once the hold is lifted. It places each verified employer by its domain's county from the cold shortlist, else by its first NJ posting's city through the Census city-to-county table. Each county's log line reads "by county <group> <county>: CBP employer establishments ...; employers with evidence of employees ...; with a website ...; verified careers pages ...; actively hiring ...; actionable vacancies ...".
- Status: implemented, unit-tested (synthetic), not run. It needs (a) the coordinator's publish, so natcat's cold_in manifest carries `yardstick`, `nj.by_county` and `nj_city_county` (the release still holds the manifest from before fc/njsrc), and (b) a production slot from the coordinator for natcat.yml cold_in=true, apply=false.
- Reading the table: "evidence" is not "covered". Our employers are firms, keyed by website or by name and city. CBP counts establishments, and PPP evidence dates from 2020-21. The column that matters for the warm tier is "with a website": only an employer with a website can be checked for a careers page.

## 2. Website enrichment: how, and what each source gives

njenrich.py, called by natcold.py (`--enrich`). Each website is either the organisation's own declaration or verified on its own front page. A website already held by another employer means the same business, so the two are **merged**: locations, evidence and sources are combined, and the employer is counted once.

| source | licence / access | how a website is accepted | pass 1: run 46561685110 (12,000 employers tried) | pass 2: run 46565423765 (the next 12,000) |
|---|---|---|---|---|
| IRS Form 990 e-file (2025 and 2026 releases, 22 zips) | U.S. government work; irs.gov downloads page, no key | WebsiteAddressTxt on the organisation's own return, matched by EIN to held IRS records; the name must resolve in DNS | 11,802 EINs, 8,765 returns, 4,191 declared websites that resolve (231 declared and not resolving, dropped). **Set 1,893**, merged 1,162. Employees: 3,325 report a count (3,149 employers' evidence raised); 2,843 report none (1,985 IRS-only employers lowered to 0.3). 94 s | running |
| Same business in Overture under another name or postal city (same ZIP3) | CDLA-Permissive-2.0 (already held) | the Overture record's own website, then the same front-page check | 338 verified; nearly all were already that Overture employer, so **merged 333** (dedup), set 0 | running |
| Domains formed from the name (acmetool.com, acmetool.net, acmetoolnj.com, acme-tool.com; .org first for nonprofits; none for a name with no distinctive word) | the business's own site; robots.txt first; one request per host every 1.5 s at most; honest User-Agent; no search engine | the front page names the business **and** its place (a ZIP in its ZIP3, or its city, not taken from the business name, together with NJ / New Jersey), or Organization JSON-LD with the name and NJ. Parked or placeholder pages are rejected, and so is a redirect to another registrable domain | 42,733 candidate domains, 6,872 resolve, 20,841 requests; robots.txt refused 379 hosts, 403 refused 933, 429 on 10. Verdicts: name and place 620, JSON-LD 173, name without its place 1,548, redirected to another site 758, parked 242, empty 899, name not on the page 612. **Set 349**, merged 104. 915 s | running |
| NCES CCD LEA directory (school districts, with websites) | U.S. government work | the district's own listed website | not read: files.asp lists no file to a plain request. Fixed after this run: the reader now tries pinned file names, newest first (2023-24, 2022-23, 2021-22) | running |
| FDIC / NCUA | U.S. government work | FDIC websites are already read (WEBADDR); the NCUA files read carry no website | nothing new | nothing new |
| CMS | U.S. government work | CMS publishes no website field. It gives employers, not websites | see section 4 | see section 4 |
| Common Crawl | U's layer (employerintel.mjs on fc/universal) | **not used:** U's layer looks up careers addresses for a host already known, from the index only, and is off until the owner confirms Common Crawl's terms | hand-off below | |

Hand-off to U (Common Crawl), described rather than built: for an employer whose name-formed domains do not resolve, or whose front page refuses us, the Common Crawl index could confirm that a candidate host exists and was crawled, without contacting the business. Verification would still need the page text, which means WARC reading. U's layer deliberately never reads WARCs. Owner decision with U.

### Precision (hand-checked; counts only in public logs)

The sample (business name, city, website, page title, the matched snippets) is sealed on the runner with an RSA public key (the `enrich` input's `key=`). Only ciphertext reaches the public log; it was opened in this agent's scratchpad and never committed. Each find was judged from the page's own title and snippets (this sandbox cannot reach the sites).

| sample | rules | finds checked | correct | wrong | uncertain | precision |
|---|---|---|---|---|---|---|
| run 46555271613 | first rules | 120 front-page (79 name, 41 other-name) | 110 | 8 | 2 | 91.7% |
| run 46557430900 | after the fixes | 120 front-page (66 name, 54 other-name) | 118 | 0 | 2 | 98.3% |
| run 46557430900 | Form 990 declared | 40 | 39 | 1 (a typo on the return; since dropped by the DNS check) | 0 | 97.5% |

- **Wrong in the first sample, and the fix for each:**
  - The city word was part of the business name (a golf club and a senior-care business, both in other states). Fix: the city is now looked for with the business name taken out.
  - A same-named town in another state (Lakewood, Colorado). Fix: the city must appear together with NJ / New Jersey.
  - A city that is also a person's first name (Elizabeth). Fix: the same NJ requirement.
  - Redirects to a parent health system's subdomain (2), a payment page and a donation platform. Fix: a redirect to another registrable domain is rejected.
- **Uncertain in the second sample:** a one-word gym name listed at another town, and a business whose name matches a gym's.
- **Bias:** samples 1 and 2 are the first 120 finds in priority order, not random, and they overlap. The 30 finds new to the second sample were all correct or uncertain.

## 3. Throughput, and what remains

- **Remaining:** 127,117 NJ employers with evidence had no website before this round; after pass 1, 123,523 still have none (147,454 with evidence, 23,931 of them with a website).
- **Yield:** in priority-county order, name-formed domains set a website for about 3% of the employers tried and merge about 1% more. Form 990 is a one-time gain (re-read each run, nothing new until the IRS publishes more returns).
- **Pace:** 12,000 employers a run (the default; 915 s of front-page checks). One pass over all 127,000 takes about 10 runs. Each employer is tried once in 30 days. emp-NJ.parquet carries `website_source` / `website_how` ("tried", "none found <date>"), and the next run reads it back as its cache: from the release once published, or from one run's artifact with `enrich ...;cache=<run id>` (tested synthetic; run on GitHub in pass 2).
- **Ceiling:** at these yields the free methods add roughly 4,000-6,000 more websites. The rest are mostly small businesses whose website is not their name. Common Crawl's index (U) and owner-approved directories are the remaining levers.
- **Next expansion, not built (no new features at this checkpoint):** Form 990 filers in NJ that report employees but are not held (the IRS master file put their revenue under $100,000 or left it out). This needs every return's header read for its state, because the 990 index carries no state. The yield is unknown, probably hundreds.

## 4. New genuine employers this round

- **CMS works again.** data.cms.gov answers 403 to any User-Agent that does not start with a known client. Measured on runners (probe runs 46555323642, 46557464859): "ApplyNow/1.0 (...)" gets 403; "Python-urllib/3.12 (ApplyNow catalogue; public employer lists)" gets 200. That User-Agent is the client in use and names this tool, so CMS requests now send it.
  - CMS hospitals are back in the base (79 NJ hospital locations).
  - cms_more read 578 NJ facilities (348 nursing homes, 38 home health agencies, 192 dialysis facilities). **307 are employers not held before**, all with evidence. 242 named an employer already held (corroboration) and 13 repeated one another.
- **Form 990 employee counts** replace PPP's 2020-21 evidence where present. 3,149 NJ employers have a reported employee count (signal 0.75-0.95 by size). 1,985 IRS-only employers whose return reports no employees were lowered to 0.3, so they no longer count as genuine employers. Net: IRS-added NJ employers with evidence went from 5,790 to 3,987.
- **NCES CCD school districts:** not read in pass 1, because files.asp lists no file to a plain request. The reader now tries pinned LEA file names, newest first (tested synthetic); run 46565423765 is its first read on a runner.
- **What this means for the count:** NJ employers with evidence 148,321 → 147,454. That is honest, not a loss: the drop is 1,985 organisations their own returns show have no staff, plus duplicates merged.

## 5. Runs (GitHub, report only, at most 2 of mine at once)

| run | what | result |
|---|---|---|
| 46555271613 | NJ, enrichment, first rules, sealed sample | 834 s; sample 1 (91.7%) |
| 46555323642, 46557464859 | probes | CMS User-Agent forms (section 4) |
| 46557430900 | NJ, precision fixes, 14,000 tried, sealed sample | 1,319 s; sample 2 (98.3% / 97.5%) |
| 46557631522 | East Coast, 12,000 tried, CMS fixed (before the Form 990 DNS check) | 1,765 s; restore test 46562998093 PASS |
| **46561685110** | **East Coast, final enrichment code (pass 1)** | **1,627 s** (Overture 186 s, enrichment 1,157 s); 5,294,018 locations / 3,422,387 employers / 2,169,161 with a website (was 2,166,919 on fc/njsrc's 46546702869: +2,242); NJ region 484,890 / 359,874 / 167,543; files 431.7 + 102.7 + 0.72 MiB; synthetic check and restore on write PASS |
| 46565426472 | restore test on the 46561685110 artifact | **PASS**: 76/76 checksums, 54/54 record hashes, 5,294,018 / 3,422,387 match, personal columns 0, 7 s |
| 46565423765 | East Coast, pass 2 (`cache=46561685110`: pass 1's finds carried, its 12,000 tried skipped), NCES CCD pinned files, sealed sample 3 | running when this was committed |
| (next) | restore test on the 46565423765 artifact | not yet run |
| 46561712324, 46560534896 | cancelled duplicates | none |

## 6. Storage and run time

- **Data files (run 46561685110):** 431.7 MiB locations + 102.7 MiB employers + 0.72 MiB shortlist = 535.1 MiB, against 534.8 MiB on fc/njsrc's final run 46546702869. This round adds about 0.3 MiB (the emp columns website_source and website_how, and the websites found).
- **The release** holds 516.1 MiB today. The first publish of both rounds together brings it to about 535 MiB (+19 MiB, almost all from fc/njsrc's NJ sources and columns). Delta files are never published.
- **Run time:** about 27-30 min for the East Coast job (timeout 120 min). The enrichment takes about 19 min of it: Form 990 94 s, front-page checks 915 s. `enrich` accepts `max=` and `seconds=`, so the coordinator can shorten it.

## 7. Tests

- `node unit.mjs`: **865 passed** (fc/int2's 857 plus 8 new checks this round).
- New checks cover:
  - njenrich's candidate domains;
  - the front-page rules, including both precision fixes;
  - registrable domains, own domains, Form 990 parsing and its evidence;
  - the NCES CCD reader: the newest pinned LEA file that answers, NJ and open districts only, no phone or street read out;
  - natcat byCountyReport and njCountyOf.
- `python3 -m py_compile natcold.py njsources.py njenrich.py`: ok.
- `njenrich.py --selftest` and `njsources.py --selftest`: pass.
- `natcold.py --synthetic --enrich ...` runs the whole pipeline with network stubs, locally and on every runner before the real read: a Form 990 website set and its employees applied, a verified name domain set, an other-name match merged into the Overture employer, a parked page and an other-state page rejected; restore PASS.
- eslint not run (no node_modules here).

## 8. Dispatches for the coordinator (after integration)

The production hold applies: steps 1-3 are report-only or publish of public data (no production sign-in); step 4 needs a production slot from the coordinator.

1. Report-only first, carrying this branch's finds: `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/natcold.yml/dispatches -f ref=<integrated> -f 'inputs[publish]=false' -f 'inputs[enrich]=irs_990,overture_other_name,name_candidate;max=12000;seconds=1500;cache=46561685110'`. Defaults otherwise: 18 states; NJ sources incl. nces_ccd. About 30 min. The artifact keeps 90 days.
2. Restore test: `... -f 'inputs[states]=NJ' -f 'inputs[restore]=artifact:<run id from 1>'`. The NJ state gives it its own concurrency group, so it is not queued behind a running East Coast job.
3. Publish: `-f 'inputs[publish]=true' -f 'inputs[enrich]=irs_990,overture_other_name,name_candidate;max=12000;seconds=1500;cache=<run id from 1>'` over all 18 states. This also publishes the enrichment cache (emp-NJ website_source / website_how), so later runs need no `cache=`.
4. With a production slot: natcat.yml cold_in=true, apply=false. Read the "by county" lines for the verified, hiring and actionable columns of section 1.
5. Later passes: the same natcold dispatch, without `cache=` once published (12,000 new employers tried a run; the cache skips the rest).

## 9. Owner decisions

1. **Merging on a shared website:** two employers holding the same website are merged as one business. Hand-checked finds support it. A Form 990 that lists a parent organisation's site (a housing entity listing its parent agency's) also merges into the parent. Accept, or keep those apart?
2. **Front-page checks at scale:** about 21,000 requests a run to small-business sites, robots.txt honoured, 1.5 s per host. Accept 12,000 employers a run (about 10 runs for a full pass), more, or less?
3. **Form 990 "no employees":** 1,985 IRS-only organisations whose own return reports no employees no longer count as employers with evidence. Accept (recommended), or keep revenue as evidence?
4. **Common Crawl:** confirm its terms if U's index layer should help find websites (index only; verification would need WARC reading, which U's layer does not do).
5. **SEC User-Agent contact email** (from round 1) is still open; SEC still answers 403.
6. **Reading all approved people's places for county demand** (from round 1) is still open.
