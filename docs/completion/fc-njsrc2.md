# fc-njsrc2: the Census objective and website enrichment (agent N, round 2)

Branch fc/njsrc2 from fc/int2 cde097d. The owner's decision (1 Dec 2026): "Accept the Census-based New Jersey employer coverage objective. Continue expanding relevant employer coverage and website enrichment." No migration.

New: njenrich.py, docs/completion/fc-njsrc2.md. Edits: natcold.py (enrich stage, CMS User-Agent, NCES CCD source, NOTICE lines for Form 990, NCES and the front-page check), njsources.py (nces_ccd licence, probe), natcat.mjs (byCountyReport, njCountyOf, county lines in the region report), natcold.yml (enrich input with `key=` and `cache=`, emp-NJ snapshot for the cache, sealed hand-check sample, synthetic enrich check), unit.mjs (one block at the end).

Status words: **implemented** = code on the branch; **tested (synthetic)** = unit, selftest or synthetic run with no network; **run on GitHub** = measured on a runner with real public data, report only (publish=false, nothing published, natcat not run). **Live: none.** Nothing in this round touched production: the hold covers natcat and verify, and natcold reads only public sources and the GitHub release.

## Summary

- **The objective (implemented, unit-tested; cold columns run on GitHub; production columns after the hold).** natcat's region report prints one line per NJ county, priority counties first, with six numbers kept apart and never added together: CBP employer establishments, employers with evidence of employees, of them with a website, verified careers pages, actively hiring, actionable vacancies. natcold measured the first three on a runner (table in section 1). The last three come from natcat's own production read, which waits for the coordinator's publish and a production slot.
- **Websites (run on GitHub, report only).** Pass 1 on the final code (run 46561685110) set **2,242 websites** for NJ employers that had none: 1,893 declared on the organisation's own Form 990 and 349 verified on the business's own front page. It also merged **1,599** employers into an employer already holding the same website, so each business is counted once. NJ employers with evidence of employees and a website went from **21,544 to 23,931** (East Coast runs, same counting: fc/njsrc run 46546702869, then 46561685110). Pass 2 (run 46565423765: the next 12,000 employers, pass 1 carried) set 409 more from front pages and merged 392 more (84 name, 308 other-name). After both passes NJ employers with evidence and a website: **25,215** (+3,671 this round, +17%); websites set 2,651 (Form 990 1,893, front page 758), merges 1,991.
- **Precision (hand-checked, counts only in public logs).** **98.3%** on 120 front-page finds after the fixes (118 correct, 0 wrong, 2 uncertain), and **97.5%** on 40 Form 990 declarations (the one wrong one, a typo on a return, is now dropped by a DNS check). Before the fixes the front-page rate was 91.7%. Pass 2's sealed sample: of its 120 front-page finds, 62 had been judged before (samples 1-2); the 58 new ones: 57 correct, 0 wrong, 1 uncertain (**98.3%**).
- **Better evidence.** Form 990 employee counts raised the evidence of 3,149 NJ employers. 1,985 employers whose only evidence was IRS revenue were lowered below the evidence bar, because their own return reports no employees ("do not inflate employer counts").
- **New genuine employers.** CMS reads again, with an honest User-Agent: 578 NJ nursing homes, home health agencies and dialysis facilities, 307 of them employers not held before (all with evidence), and CMS hospitals are back. NCES CCD now reads (pinned 2023-24 LEA file): 698 NJ districts, **60 new employers** (44 with a website), 597 confirmed as employers already held. The evidence count overall moved from 148,321 to 147,454 after pass 1 (147,969 after pass 2, with the school districts): the 307 CMS facilities came in, but 1,985 IRS-only organisations were lowered, because their own Form 990 reports no employees, and merges count a business once.
- **Nothing published, no natcat, no verify.**

## 1. The Census objective (CBP 2023) by NJ county

From run 46565423765 (East Coast, all 18 states, final code, report only: enrichment pass 2 with pass 1 carried, NCES CCD read). Pass 1 alone (run 46561685110) gave 23,931 with evidence and a website; before this round, 21,544 (fc/njsrc run 46546702869). "Employers" are NJ employers in the cold tier (each counted once, in the state of most of its locations). "Evidence" means an employer signal of 0.6 or more: a regulated institution, a filer reporting employees or revenue, a licensed facility, a government, a PPP borrower reporting 2+ jobs, or two independent sources. "Websites set this round" counts every NJ employer given a website by enrichment in pass 1 or pass 2, whether or not it has evidence; merges into an employer that already had the website are not counted there.

| county | group | CBP 2023 employer establishments | employers with evidence of employees | of them with a website | evidence with a website / CBP | websites set this round: Form 990 / front page | verified careers pages | actively hiring | actionable vacancies |
|---|---|---|---|---|---|---|---|---|---|
| **Monmouth** | priority | 19,883 | 12,997 | 2,400 | 12.1% | 158 / 170 | after the hold | after the hold | after the hold |
| **Middlesex** | priority | 22,314 | 12,820 | 2,424 | 10.9% | 139 / 156 | after the hold | after the hold | after the hold |
| **Ocean** | priority | 15,020 | 8,541 | 1,371 | 9.1% | 88 / 134 | after the hold | after the hold | after the hold |
| **Mercer** | priority | 9,683 | 6,608 | 1,353 | 14.0% | 215 / 84 | after the hold | after the hold | after the hold |
| **Somerset** | priority | 9,831 | 5,790 | 1,101 | 11.2% | 79 / 86 | after the hold | after the hold | after the hold |
| **Union** | priority | 14,276 | 9,386 | 1,801 | 12.6% | 114 / 126 | after the hold | after the hold | after the hold |
| Burlington | around | 10,703 | 5,936 | 931 | 8.7% | 81 / 0 | after the hold | after the hold | after the hold |
| Hunterdon | around | 3,672 | 2,059 | 360 | 9.8% | 38 / 0 | after the hold | after the hold | after the hold |
| Morris | around | 16,518 | 10,065 | 1,879 | 11.4% | 152 / 1 | after the hold | after the hold | after the hold |
| Essex | around | 19,392 | 12,405 | 2,127 | 11.0% | 180 / 0 | after the hold | after the hold | after the hold |
| Atlantic | around | 6,192 | 3,675 | 555 | 9.0% | 25 / 0 | after the hold | after the hold | after the hold |
| Hudson | around | 14,119 | 7,298 | 1,085 | 7.7% | 62 / 0 | after the hold | after the hold | after the hold |
| Bergen | rest | 31,818 | 21,052 | 3,353 | 10.5% | 195 / 1 | after the hold | after the hold | after the hold |
| Camden | rest | 11,541 | 6,957 | 1,187 | 10.3% | 70 / 0 | after the hold | after the hold | after the hold |
| Cape May | rest | 3,816 | 1,893 | 245 | 6.4% | 15 / 0 | after the hold | after the hold | after the hold |
| Cumberland | rest | 2,826 | 1,553 | 300 | 10.6% | 11 / 0 | after the hold | after the hold | after the hold |
| Gloucester | rest | 6,298 | 3,432 | 453 | 7.2% | 48 / 0 | after the hold | after the hold | after the hold |
| Passaic | rest | 12,406 | 7,662 | 1,195 | 9.6% | 69 / 0 | after the hold | after the hold | after the hold |
| Salem | rest | 1,137 | 619 | 104 | 9.1% | 6 / 0 | after the hold | after the hold | after the hold |
| Sussex | rest | 3,184 | 1,797 | 316 | 9.9% | 22 / 0 | after the hold | after the hold | after the hold |
| Warren | rest | 2,286 | 1,332 | 250 | 10.9% | 18 / 0 | after the hold | after the hold | after the hold |
| (county not settled) |  | n/a | 4,092 | 425 | n/a | 108 / 0 | after the hold | after the hold | after the hold |
| **total** | | 236,915 | 147,969 | 25,215 | 10.6% | 1,893 / 758 | after the hold | after the hold | after the hold |

- The production columns are filled by natcat.mjs `byCountyReport` once the hold is lifted. It places each verified employer by its domain's county from the cold shortlist, else by its first NJ posting's city through the Census city-to-county table. Each county's log line reads "by county <group> <county>: CBP employer establishments ...; employers with evidence of employees ...; with a website ...; verified careers pages ...; actively hiring ...; actionable vacancies ...".
- Status: implemented, unit-tested (synthetic), not run. It needs (a) the coordinator's publish, so natcat's cold_in manifest carries `yardstick`, `nj.by_county` and `nj_city_county` (the release still holds the manifest from before fc/njsrc), and (b) a production slot from the coordinator for natcat.yml cold_in=true, apply=false.
- Reading the table: "evidence" is not "covered". Our employers are firms, keyed by website or by name and city. CBP counts establishments, and PPP evidence dates from 2020-21. The column that matters for the warm tier is "with a website": only an employer with a website can be checked for a careers page.

## 2. Website enrichment: how, and what each source gives

njenrich.py, called by natcold.py (`--enrich`). Each website is either the organisation's own declaration or verified on its own front page. A website already held by another employer means the same business, so the two are **merged**: locations, evidence and sources are combined, and the employer is counted once.

| source | licence / access | how a website is accepted | pass 1: run 46561685110 (12,000 employers tried) | pass 2: run 46565423765 (the next 12,000) |
|---|---|---|---|---|
| IRS Form 990 e-file (2025 and 2026 releases, 22 zips) | U.S. government work; irs.gov downloads page, no key | WebsiteAddressTxt on the organisation's own return, matched by EIN to held IRS records; the name must resolve in DNS | 11,802 EINs, 8,765 returns, 4,191 declared websites that resolve (231 declared and not resolving, dropped). **Set 1,893**, merged 1,162. Employees: 3,325 report a count (3,149 employers' evidence raised); 2,843 report none (1,985 IRS-only employers lowered to 0.3). 94 s | same returns (re-read each run): set 1,893, merged 1,162; 91 s |
| Same business in Overture under another name or postal city (same ZIP3) | CDLA-Permissive-2.0 (already held) | the Overture record's own website, then the same front-page check | 338 verified; nearly all were already that Overture employer, so **merged 333** (dedup), set 0 | 645 verified; **merged 308** more, set 0 |
| Domains formed from the name (acmetool.com, acmetool.net, acmetoolnj.com, acme-tool.com; .org first for nonprofits; none for a name with no distinctive word) | the business's own site; robots.txt first; one request per host every 1.5 s at most; honest User-Agent; no search engine | the front page names the business **and** its place (a ZIP in its ZIP3, or its city, not taken from the business name, together with NJ / New Jersey), or Organization JSON-LD with the name and NJ. Parked or placeholder pages are rejected, and so is a redirect to another registrable domain | 42,733 candidate domains, 6,872 resolve, 20,841 requests; robots.txt refused 379 hosts, 403 refused 933, 429 on 10. Verdicts: name and place 620, JSON-LD 173, name without its place 1,548, redirected to another site 758, parked 242, empty 899, name not on the page 612. **Set 349**, merged 104. 915 s | 41,711 candidates, 7,345 resolve, 22,163 requests; robots refused 395, 403 856, 429 on 7. Verdicts: name and place 983, JSON-LD 260, name without its place 1,542, redirected 709, parked 238, empty 1,009. **Set 409** more, merged 84 more. 889 s |
| NCES CCD LEA directory (school districts, with websites) | U.S. government work | the district's own listed website | not read: files.asp lists no file to a plain request. Fixed after this run: the reader now tries pinned file names, newest first (2023-24, 2022-23, 2021-22) | **read**: 698 NJ districts from the 2023-24 file; 60 new employers (44 with a website), 597 corroborations |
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
| run 46565423765 | pass 2 (new employers only) | 58 front-page finds not judged before (of 120; 62 overlap samples 1-2) | 57 | 0 | 1 (a behavioural hospital whose page snippet did not show its town) | 98.3% |

- **Wrong in the first sample, and the fix for each:**
  - The city word was part of the business name (a golf club and a senior-care business, both in other states). Fix: the city is now looked for with the business name taken out.
  - A same-named town in another state (Lakewood, Colorado). Fix: the city must appear together with NJ / New Jersey.
  - A city that is also a person's first name (Elizabeth). Fix: the same NJ requirement.
  - Redirects to a parent health system's subdomain (2), a payment page and a donation platform. Fix: a redirect to another registrable domain is rejected.
- **Uncertain in the second sample:** a one-word gym name listed at another town, and a business whose name matches a gym's.
- **Bias:** samples 1 and 2 are the first 120 finds in priority order, not random, and they overlap. The 30 finds new to the second sample were all correct or uncertain.

## 3. Throughput, and what remains

- **Remaining:** 127,117 NJ employers with evidence had no website before this round; after pass 2, 122,754 still have none (147,969 with evidence, 25,215 of them with a website).
- **Yield:** in priority-county order, name-formed domains set a website for about 3% of the employers tried and merge about 1% more. Form 990 is a one-time gain (re-read each run, nothing new until the IRS publishes more returns).
- **Pace:** 12,000 employers a run (the default; 915 s of front-page checks). One pass over all 127,000 takes about 10 runs. Each employer is tried once in 30 days. emp-NJ.parquet carries `website_source` / `website_how` ("tried", "none found <date>"), and the next run reads it back as its cache: from the release once published, or from one run's artifact with `enrich ...;cache=<run id>` (tested synthetic; run on GitHub in pass 2).
- **Ceiling:** at these yields the free methods add roughly 4,000-6,000 more websites. The rest are mostly small businesses whose website is not their name. Common Crawl's index (U) and owner-approved directories are the remaining levers.
- **Next expansion, not built (no new features at this checkpoint):** Form 990 filers in NJ that report employees but are not held (the IRS master file put their revenue under $100,000 or left it out). This needs every return's header read for its state, because the 990 index carries no state. The yield is unknown, probably hundreds.

## 4. New genuine employers this round

- **CMS works again.** data.cms.gov answers 403 to any User-Agent that does not start with a known client. Measured on runners (probe runs 46555323642, 46557464859): "ApplyNow/1.0 (...)" gets 403; "Python-urllib/3.12 (ApplyNow catalogue; public employer lists)" gets 200. That User-Agent is the client in use and names this tool, so CMS requests now send it.
  - CMS hospitals are back in the base (79 NJ hospital locations).
  - cms_more read 578 NJ facilities (348 nursing homes, 38 home health agencies, 192 dialysis facilities). **307 are employers not held before**, all with evidence. 242 named an employer already held (corroboration) and 13 repeated one another.
- **Form 990 employee counts** replace PPP's 2020-21 evidence where present. 3,149 NJ employers have a reported employee count (signal 0.75-0.95 by size). 1,985 IRS-only employers whose return reports no employees were lowered to 0.3, so they no longer count as genuine employers. Net: IRS-added NJ employers with evidence went from 5,790 to 3,987.
- **NCES CCD school districts:** not read in pass 1 (files.asp lists no file to a plain request). With pinned names, run 46565423765 read ccd_lea_029_2324_w_1a_073124.zip (the first name tried): 698 NJ local education agencies, open. **60 employers not held before** (all with evidence, 44 with their own website); 597 named an employer already held (corroboration); 92 locations.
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
| 46565423765 | East Coast, pass 2 (`cache=46561685110`: pass 1's finds carried, its 12,000 tried skipped), NCES CCD pinned files, sealed sample 3 | 1,840 s; enrichment cache from 46561685110 (349 finds carried, its 12,000 tried skipped); 12,000 new employers tried; NCES CCD read; 5,294,109 / 3,422,054 / 2,169,614 with a website; NJ with evidence 147,969, with evidence and a website 25,215; files 431.7 + 102.7 + 0.72 MiB; sealed sample 3; synthetic and restore on write PASS |
| 46569360419 | restore test on the 46565423765 artifact | **PASS**: 76/76 checksums, 54/54 record hashes, 5,294,109 / 3,422,054 match, personal columns 0, 5 s |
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

1. Report-only first, carrying this branch's finds: `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/natcold.yml/dispatches -f ref=<integrated> -f 'inputs[publish]=false' -f 'inputs[enrich]=irs_990,overture_other_name,name_candidate;max=12000;seconds=1500;cache=46565423765'`. Defaults otherwise: 18 states; NJ sources incl. nces_ccd. About 30 min. The artifact keeps 90 days.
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
