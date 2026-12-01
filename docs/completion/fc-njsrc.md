# fc-njsrc: New Jersey employer coverage in the cold tier (agent N)

Branch fc/njsrc from fc/int 619b09d. No migration. New: njsources.py. Edits: natcold.py (NJ sources, employer signal, county_area, dedup, shortlist split, research probe, synthetic mode), natcold.yml (inputs nj_sources/nj_states, synthetic check before each run, 120 min, publish refuses a run over fewer than 18 states), natcat.mjs (allocation 60/20/15/5, NJ county groups, demand), unit.mjs (one block at the end; one existing check updated to the new split), .gitignore (Python caches).

Status words: implemented = code on the branch; tested (synthetic) = unit/selftest on made-up rows; run on GitHub = measured on a runner with real public data (report only, nothing published, natcat not run with apply=true).


## Summary

- **The yardstick (production, Census, run 46546120909):** NJ has **237,968 employer establishments** (County Business Patterns 2023; 236,915 placed in counties plus 1,053 statewide), about **103,000 of them with 5 or more employees**, and **924,331 nonemployer firms** (Nonemployer Statistics 2024). So any "one million NJ business records" is about 80% businesses with no employees. Adding 700,000 records would mean adding mostly sole proprietors and shells, which the owner's rule rules out.
- **What this branch adds (production, NJ-only run 46546120909, report only):** 116,961 NJ employers not held before, each with evidence of employees. By source: SBA PPP 92,912, NPPES 14,910, IRS 8,877, Census 262. A further 37,532 records named an employer already held (PPP 31,192, NPPES 4,742, IRS 1,598) and 7,450 repeated one another. All were folded in as corroboration, not counted again. NJ cold employers went from 269,477 to 360,987. 149,722 NJ employers (41.5%) now carry evidence of employees. Without the NJ sources only the FDIC/IPEDS/NCUA institutions (about 2,700 NJ locations) would; an Overture listing alone never counts as evidence. Website count is unchanged at 165,169: none of the new public sources publishes a website.
- **Recommended NJ target:** measure against the CBP establishments rather than a record count. That means about 238,000 employer establishments, about 103,000 of them with 5+ staff. The warm tier only gains from employers that have a website (22,941 NJ employers have a website and evidence today), so the next step is finding websites, not more records (section 4).
- **Allocation:** natcat now uses 60/20/15/5 (NJ / NY+PA / rest of East Coast / national-remote). NJ's share goes first to the six priority counties, then the counties around them, then the rest. Demand from people's stated places and from eligible postings moves a county into the first group. Discovery's own finds still go first and are never capped.
- **Nothing published, natcat not run with apply=true.**

## 1. Sources investigated

Research from this session could not reach government hosts directly (the session's network refuses them); terms were checked by web search and every count below was measured on a GitHub runner by the code on this branch. "Read" sources go through natcold.py's minimisation, PERSON_RULE, dedup, manifest, NOTICE and --verify.

### Read (implemented, tested synthetic, run on GitHub)

| source | licence / terms | fields kept (never kept) | cadence, access | non-employer filter |
|---|---|---|---|---|
| irs_eo: IRS Exempt Organizations Business Master File | IRS SOI public data, U.S. government work (public domain) | name, city, state, ZIP3, NTEE kind, revenue as signal (never: ICO "in care of" person, street, EIN published only as record id) | monthly; one CSV per state, irs.gov/pub/irs-soi/eo_nj.csv, no key | kept only revenue >= $100,000; under that (or not reported) dropped as likely no paid staff |
| sba_ppp: SBA Paycheck Protection Program loan data | data.sba.gov (CKAN), U.S. government work; licence read from the catalogue each run | name, city, state, ZIP3, NAICS kind, jobs reported as size (never: address, race, ethnicity, gender, veteran, lender, amounts) | final 2020-21 release, no updates; CSV files listed by the CKAN API, read column-selected with DuckDB | jobs reported 2+; sole proprietors, self-employed individuals, independent contractors dropped; first/second draw folded |
| nppes: CMS NPPES NPI organisation records | U.S. government work | name, city, state, ZIP3, taxonomy kind (never: entity type 1 lines are skipped before parsing; authorized official, phones, mailing address never read) | monthly full file (about 1 GB zip), download.cms.gov, no key | facility/group taxonomies only; a single practitioner's organisation (individual specialty) dropped; deactivated NPIs dropped |
| sec: SEC EDGAR submissions bulk | U.S. government work; SEC fair-access policy (declared User-Agent, 10 requests/s) | name, city, state, ZIP3, SIC kind, website domain when given | nightly submissions.zip, one request | operating companies with a 10-K/10-Q/20-F/S-1/8-K/proxy in two years; individuals, funds, blank-check shells dropped |
| cms_more: CMS nursing homes, home health agencies, dialysis facilities | U.S. government work | name, city, state, ZIP3, beds as size | monthly/quarterly; Provider Data Catalog metastore | all are certified facilities (employers) |
| census_gov: Census 2020 codes, NJ counties and municipalities | U.S. government work | government name, municipality, county | decennial codes; www2.census.gov text files | all are local governments (employers) |
| yardstick: Census County Business Patterns and Nonemployer Statistics | U.S. government work | county totals only (no records) | annual | n/a |

### Not read, and why

| source | finding |
|---|---|
| NJ Division of Revenue (DORES) business entity data | Bulk access is governed by N.J.A.C. 17:34 with a published fee schedule (a third-party page quotes about $0.0185 a record; not confirmed with the state). Paid, so excluded by the zero-expense rule. The free name search is per record and not for bulk copying, and registrations name registered agents and officers (personal data we must not publish). Registrations are also mostly non-employers (see the yardstick). |
| OpenCorporates | ODbL (share-alike). The API needs a key; free bulk data only for permitted public-benefit users (journalists, NGOs, academics), with corporations excluded. Share-alike would bind the published cold tier. Not used. |
| OpenStreetMap | ODbL. Using it obliges: attribution to OpenStreetMap contributors; any publicly used derivative database containing OSM-derived records (our release assets are public) offered under ODbL, with the database or the changes available; it may sit beside the CDLA/public-domain files only as a separate file of a collective database, never mixed into the same files; works produced from it (the shortlist the resolver reads) carry the attribution. Not used. Owner decision if wanted. |
| NJ Department of Health licensed facilities | healthapps.nj.gov offers search pages (ASP.NET) with no bulk download or open-data terms found; robots.txt answer in the probe. Not scraped. The Medicare-certified subset (hospitals, nursing homes, home health, dialysis) comes from CMS. |
| NJ Department of Banking and Insurance | Per-entity search only; no free bulk list found. Banks and credit unions come from FDIC/NCUA; insurer bulk lists (NAIC) are paid. Not used. |
| Chambers of commerce, industry associations, SBA directories | Member directories are for members' or personal use and commonly forbid bulk copying or compiling; several sit behind logins. Not used. SBA's own open data (PPP) is used. |
| NCES CCD public schools and districts; Census of Governments special districts/authorities | Public domain and worth adding next (about 600 NJ districts, several hundred authorities); not done this round for time. NCES IPEDS (colleges) is already read. |
| data.nj.gov (NJOIT open data) | Catalogue probed on the runner (dataset names, licences, personal-looking columns): see the probe below. |


### Probe of data.nj.gov (production, run 46545057552)
The catalogue answers with no licence for almost every dataset found (licence: null). The exceptions are "Public Domain" on two that are not employer lists (GUDPA funds certificates, construction permits). Findings:
- **NJSAVI / NJ Certified Businesses:** state-certified small, minority, women and veteran-owned businesses. Includes CONTACT NAME, EMAIL ADDRESS and PRIMARY PHONE (personal data), no licence. Not read.
- **Acute-Care Facilities (DOH, updated 2026-06):** licensed hospitals. Includes licensed-owner name, address and email columns, no licence. Not read. A candidate if NJ confirms terms, with those columns never read.
- **RBHS Facility List, Licensed Child Care Centers (2019), vehicle inspection facilities, accredited career and technical institutions:** small, mostly no licence, some phones. Not read.
- **Pension and payroll datasets (YourMoney):** name individuals. Never to be used.
- **robots.txt:** healthapps.nj.gov answers 404 (no robots file). njportal.com has no rules. data.nj.gov disallows only search/browse pages.

The DOH Acute-Care list is the one NJ open dataset worth an owner question: a licence statement from NJOIT/DOH would let it be read with the owner columns never read.

## 2. What "one million NJ records" means (CBP 2023 / NES 2024 by county, against the cold tier after this branch)

| county | group | CBP 2023 employer establishments | of them 5+ employees | NES 2024 nonemployer firms | cold employers | with website | with genuine-employer evidence | added by NJ sources |
|---|---|---|---|---|---|---|---|---|
| Monmouth | priority | 19,883 | 8,858 | 69,392 | 31,273 | 14,825 | 13,198 | 10,428 |
| Middlesex | priority | 22,314 | 9,988 | 82,101 | 30,174 | 13,793 | 13,081 | 9,843 |
| Ocean | priority | 15,020 | 6,244 | 56,836 | 19,450 | 8,387 | 8,694 | 7,178 |
| Mercer | priority | 9,683 | 4,474 | 35,660 | 16,589 | 7,624 | 6,752 | 5,434 |
| Somerset | priority | 9,831 | 4,328 | 34,553 | 12,913 | 5,881 | 5,866 | 4,647 |
| Union | priority | 14,276 | 6,089 | 61,956 | 23,224 | 10,596 | 9,522 | 7,222 |
| Burlington | around | 10,703 | 5,179 | 37,263 | 14,228 | 6,492 | 6,007 | 4,701 |
| Hunterdon | around | 3,672 | 1,540 | 13,155 | 5,360 | 2,686 | 2,061 | 1,672 |
| Morris | around | 16,518 | 7,387 | 52,973 | 23,278 | 11,254 | 10,117 | 7,760 |
| Essex | around | 19,392 | 7,832 | 92,261 | 30,920 | 13,872 | 12,580 | 9,593 |
| Atlantic | around | 6,192 | 2,929 | 21,798 | 10,106 | 4,609 | 3,681 | 2,807 |
| Hudson | around | 14,119 | 5,640 | 78,158 | 19,675 | 9,163 | 7,347 | 5,639 |
| (county not settled) | rest | n/a | n/a | n/a | 11,052 | 4,510 | 4,141 | 3,845 |
| Bergen | rest | 31,818 | 12,831 | 120,489 | 47,450 | 21,694 | 21,342 | 16,386 |
| Camden | rest | 11,541 | 5,692 | 41,655 | 17,932 | 8,491 | 7,006 | 5,427 |
| Cape May | rest | 3,816 | 1,354 | 9,271 | 5,747 | 2,792 | 1,886 | 1,474 |
| Cumberland | rest | 2,826 | 1,481 | 8,503 | 4,415 | 1,944 | 1,543 | 1,140 |
| Gloucester | rest | 6,298 | 3,218 | 21,145 | 8,518 | 3,897 | 3,473 | 2,837 |
| Passaic | rest | 12,406 | 5,050 | 61,349 | 18,386 | 7,813 | 7,724 | 5,979 |
| Salem | rest | 1,137 | 493 | 3,818 | 1,863 | 801 | 607 | 482 |
| Sussex | rest | 3,184 | 1,318 | 13,094 | 4,830 | 2,342 | 1,779 | 1,428 |
| Warren | rest | 2,286 | 979 | 8,901 | 3,604 | 1,703 | 1,315 | 1,039 |
| total | | 236,915 | 102,904 | 924,331 | 360,987 | 165,169 | 149,722 | 116,961 |

Cold "employers" (360,987) are more than CBP's employer establishments (236,915 placed in counties). So even before this branch the cold tier held many records that are not employer establishments: Overture listings of nonemployers, closed or duplicate places, and branches counted under separate names. The number to watch is the "genuine-employer evidence" column (149,722). It is closest to CBP in the priority counties (Monmouth 13,198 against 19,883 establishments; Middlesex 13,081 against 22,314). It is an upper bound on current employers: PPP evidence dates from 2020-21.

**Recommendation:** do not target 1M records. Target **NJ employers with evidence of employees, measured against CBP's 238,000 establishments by county**, and grow the share of them that has a website. The 1M figure could only be reached with DORES registrations (paid; mostly non-employers; officer and agent names) or nonemployer listings. Both are excluded by the owner's rules.

## 3. Built (implemented; tested synthetic; run on GitHub, report only)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | njsources.py: readers + pure parsers for irs_eo, sba_ppp, nppes, sec, cms_more, census_gov; CBP/NES yardstick; data.nj.gov probe | implemented; tested synthetic (selftest via unit.mjs); run on GitHub | runs 46544519449, 46545057552, 46546120909 (NJ), 46544525372 (East Coast, first commit) |
| 2 | Same minimisation: PERSON_RULE now also covers irs_eo, sba_ppp, nppes, sec; personal columns never read (ICO, officials, demographics, type-1 NPIs); verify also refuses ico/street/officer/agent/race/gender/veteran columns | implemented; tested synthetic; run on GitHub | NJ person-like drops 6,681 of 536,063 (1.25%) in run 46546120909, up from 5,434 (Overture only), so about 1,250 PPP/IRS/NPPES names were dropped as person-like; restore test PASS, personal columns 0 |
| 3 | Non-employer filters | implemented; tested synthetic; run on GitHub | IRS: 42,266 under $100k revenue dropped, 16 not exempt-active; PPP: 89,054 sole proprietors/self-employed/contractors, 44,396 with 0-1 jobs, 37,830 second loans folded; NPPES: type 1 never parsed, 36,218 single practitioners' organisations dropped |
| 4 | Dedup against the cold tier: normalised name (legal suffixes, case, punctuation) + city + state, or same domain + city; corroboration kept on the held employer; one record per name+city+county among the NJ sources | implemented; tested synthetic; run on GitHub | folded into held employers: PPP 31,192, NPPES 4,742, IRS 1,598; among NJ sources: NPPES 6,085, PPP 960, IRS 405 |
| 5 | Genuine-employer signal per record (emp_signal 0-1, signal_kind) and per employer (strongest + 0.1 per further independent source; corroborated_by); promise uses it (20%) | implemented; tested synthetic; run on GitHub | Overture listing alone 0.25-0.6 (never "evidence" alone); FDIC/IPEDS 0.9, NCUA 0.85; IRS by revenue 0.45-0.95; PPP by jobs 0.6-0.9; NPPES by taxonomy 0.6-0.9; governments 0.9-0.95; SEC 0.9. Threshold for "evidence": 0.6 |
| 6 | county_area (NJ): from city + ZIP3 only (Census 2020 county subdivisions and places; a ZIP3 settles a name used in two counties; never a guess) | implemented; tested synthetic; run on GitHub | NJ records with a county: all but 11,052 employers ("not settled"); no 5-digit ZIP, address or coordinates read for it |
| 7 | Shortlist split 60/20/15/5 with county and signal on each entry; NJ priority counties weighted in promise | implemented; run on GitHub | East Coast run 46544525372: NJ 15,000 of 25,000 (priority counties 9,210), NY 3,390, PA 2,191 |
| 8 | natcat allocation 60/20/15/5; NJ part 65% priority counties / 25% around / 10% rest; demand from people's places and eligible postings via the manifest's nj_city_county | implemented; tested synthetic (unit) | not run on GitHub (natcat needs the published release's manifest for county demand; coordinator) |
| 9 | natcold.yml: nj_sources / nj_states inputs; synthetic pipeline run before every real run; restore=artifact:<run id>; publish refuses a run over fewer than 18 states (it would remove other states' files) | implemented; run on GitHub | verify run 46546124145 on artifact of 46544525372: PASS 76/76 checksums, 54/54 record hashes, 5,195,989 / 3,330,921, personal columns 0, 7 s |

Not read in production (reported, not worked around):
- **SEC EDGAR:** HTTP 403. SEC's fair-access policy expects a User-Agent with a contact email, and we send none. Owner decision: give a contact address for the SEC User-Agent, or leave it out. Public companies are mostly already held (Overture domains).
- **CMS (hospitals, already in natcold, and cms_more):** data.cms.gov answers HTTP 403 to every request from the runner, the existing hospitals read included. This is not caused by this branch, but it means NJ hospitals from CMS are missing from this run; NPPES hospital organisations cover most of them. To check: whether CMS blocks this User-Agent or GitHub's addresses.

## 4. Measured (production, GitHub runners, report only)

| run | what | result |
|---|---|---|
| 46544519449 | NJ only, first commit | 121 s; PPP 404 (catalogue id), SEC/CMS 403; IRS + NPPES + Census: 25,370 NJ employers added; restore PASS |
| 46545057552 | NJ only + probe | 218 s; PPP read; probe of data.nj.gov; CBP parse error (fixed after) |
| 46546120909 | **NJ only, final code** | **205 s**; 484,400 NJ locations / 360,987 employers / 165,169 with website; added by NJ sources 116,961 (PPP 92,912, NPPES 14,910, IRS 8,877, Census 262); genuine-employer evidence 149,722 (41.5%); with website and evidence 22,941; corroborated 36,855; person-like dropped 6,681; files 36.3 MB locations + 10.7 MB employers + 0.67 MB shortlist (85 MB directory); restore PASS |
| 46544525372 | East Coast (18 states), first commit (no PPP) | 530 s; 5,195,989 locations / 3,330,921 employers / 2,166,919 with website; NJ region 388,247 / 269,477 / 165,223; files 426.6 MB locations + 100.1 MB employers (release now 418 + 97); restore PASS |
| 46546124145 | restore test on that artifact | PASS (see #9) |
| **46546702869** | **East Coast (18 states), final code**: the run the coordinator will repeat | **779 s** (Overture 495 s, PPP 36 s, NPPES 92 s); 5,292,276 locations / 3,422,509 employers / 2,166,919 with website (was 5,165,053 / 3,305,552 / 2,166,919 on the release); NJ region 484,534 / 361,065 / 165,223 (was 357,311 / 244,108 / 165,223); NJ genuine-employer evidence 148,321 of NJ-state employers 349,868 (42.4%), with website and evidence 21,544; added by NJ sources PPP 92,906, NPPES 14,894, IRS 8,895, Census 262; person-like dropped 64,231 of 5,401,493 (NJ 6,684); shortlist NJ 16,250 of 25,000 (priority counties 8,340); files 431.6 MB locations + 102.5 MB employers + 0.7 MB shortlist; restore PASS |
| 46548591459 | restore test on artifact of 46546702869 | **PASS**: 76/76 checksums, 54/54 record hashes, 5,292,276 / 3,422,509 match, personal columns 0, rebuilt NJ 484,534 / 361,065, 5 s |

Storage: the release holds 541 MB. NJ's files go from 37.9 MB (loc-cdla 30.6 + loc-pd 0.09 + emp 7.2) to 47 MB (+9 MB with PPP). Every other state's files also grow slightly from the three new columns (emp_signal, signal_kind, county_area), about +12 MB across the East Coast (run 46544525372). Measured on the final East Coast run: 534.8 MB of data files against 515 MB now (418 + 97), so the release goes from about 541 MB to about 560 MB (+19 MB, +3.5%). Every file stays far under the 2 GB limit. The first publish replaces every file once, because the record hash now covers the new columns.

The 'changes' block shows NJ new 127,199, changed 357,172 (the new columns), gone 139. Most of "gone" is CMS hospitals that were not read (403).

Why the warm tier gains less than the record count: the shortlist (what natcat hands to the resolver) takes only employers with their own website. All 116,961 added employers lack one, because none of these public sources carries a website. Their value today is (a) the honest count and county coverage, and (b) corroboration: 22,941 NJ employers that have a website now also carry evidence of employees, and promise ranks them first. **Next (not done):** find websites without Google. Options are IRS Form 990 e-file data (public domain; WebsiteAddressTxt and TotalEmployeeCnt for nonprofits), NCES CCD school districts, and matching added records to Overture domains by name and ZIP3 across cities.

## 5. Tests

- `node unit.mjs`: **837 passed** (822 on fc/int + 15 new; one existing allocation check updated to the owner's new split: same structure, new numbers).
- `python3 -m py_compile natcold.py njsources.py`: ok.
- `python3 -I njsources.py --selftest`: parsers, dedup key, signal, county and CBP rules (run inside unit.mjs).
- `python3 -I natcold.py --out DIR --states NJ,NY,PA,GA --synthetic`: the whole pipeline on synthetic rows, locally (DuckDB 1.1.3) and on every runner before the real read. 3 person-like dropped ("Mary Smith", "Dr. John Roe DDS", a PPP borrower "Michael Brown"). Non-employers dropped: an IRS club with no revenue, a sole-proprietor PPP loan, a 1-job LLC, a single dentist's NPI organisation, a type-1 NPI. 3 NJ-source records folded into held employers. Two Washington townships kept apart. Restore PASS.
- eslint not run (no node_modules in this sandbox).

## 6. Exact dispatches for the coordinator (after integrating fc/njsrc)

1. Cold tier, East Coast with NJ sources (report only first):
   `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/natcold.yml/dispatches -f ref=<integrated branch> -f 'inputs[publish]=false'`
   Defaults: 18 states; base sources; nj_sources irs_eo,sba_ppp,nppes,sec,cms_more,census_gov; nj_states NJ. About 13 min (measured 779 s plus setup). The artifact of fc/njsrc run 46546702869 is already a verified report-only result of this exact dispatch, if the coordinator integrates without code changes.
2. Restore test on that artifact: `... -f 'inputs[restore]=artifact:<run id from 1>'`.
3. Publish (owner approval already given for permanent storage): `... -f 'inputs[publish]=true'`. Always over all 18 states; publish now refuses a smaller run. The first publish replaces every file once.
4. natcat report with the cold tier: natcat.yml with cold_in=true, apply=false. Check the log line "regions' shares ...; county groups ..." before any apply=true.

## 7. Owner decisions

1. **The target:** accept "NJ employers with evidence of employees against CBP's 238,000 establishments" in place of "1M records". If 1M is still wanted, it can only be reached with nonemployers (NES 924k) or paid DORES data. Neither is recommended.
2. **SEC User-Agent contact:** SEC expects a contact email. Provide one (a role address), or leave SEC out.
3. **PPP evidence is from 2020-21:** it is kept as a signal, not proof the business still operates. Keep it, or weight it lower?
4. **NPPES single practitioners** (36,218 NJ organisations, mostly one clinician's practice) are dropped. Many employ a few staff. Keep them (`--nppes-practices`) or not?
5. **OpenStreetMap (ODbL):** not used. It would need a separate ODbL file and attribution, with share-alike on that file.
6. **People's home places:** natcat reads the signed-in account's search_config (one row under RLS), so county demand covers that person plus eligible postings. Reading all approved people's places needs a service-side summary (counts by county, no names). Describe it, do not add it: a SECURITY DEFINER function returning counts by state/county from search_config, schema-qualified, search_path set, revoked from public/anon. Owner/coordinator decision.

