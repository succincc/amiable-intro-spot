# st-catalog: bulk cold catalogue, selective verification, active hiring (agent A)

Branch st/catalog from main 803b0ad. Reconciles mx-catalog.md (agent I): natcat.mjs, natcat.yml, the cold artifact. New: natcold.py, .github/workflows/natcold.yml. Edits: natcat.mjs (cold shortlist reader, regions report, licence line), natcat.yml (bulk, cold_in, backlog inputs; bulk's own concurrency group), unit.mjs (one new block). No migration. Discovery and its hook into the catalogue (fromPostings over jobs) are unchanged.

Three stages, kept apart:
1. COLD (natcold.py): public records in bulk, no per-employer check; Parquet by licence class and state, ordered by zip3 (row groups of 20,000, so a zip3 filter skips the rest); one employer (own domain, else name+state), many locations; source, licence, attribution and dataset on every record. Candidates only.
2. SELECTIVE VERIFICATION (natcat.mjs, CATALOGUE_COLD_IN): the shortlist (25,000 employers with a website, by promise: website, NJ > NY/PA > rest of East Coast, locations, size, kind, confidence) joins the FDIC/IPEDS lists, deduplicated against what is held, ordered by the people's states (priorityOf/allocate), within the per-run budget (max/backlog), into company_candidates -> resolve.yml -> companies -> catalogue_sync.
3. ACTIVE HIRING: only a verified careers page with a posting placed in the state in 30 days counts (byRegionReport); reading cadence stays cadence.mjs's (rate-based, ETag/Last-Modified, 429 Retry-After, per-host pacing).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Bulk cold ingestion | real public records in bulk, Parquet by state, employer/location dedup, licence+provenance per record; 100k+ | production-verified (public data, artifact only) | run 46522799797 (East Coast, 18 states, a657038's parent 752fc79): 5,227,774 locations, 3,366,853 unique employers, 2,166,919 with a website; 538 MB + 125 MB; 320 s. By source: Overture 5,190,531, FDIC 27,392, NCUA 7,658, IPEDS 2,193. NJ+NY+PA alone 1,676,250 / 1,118,254 / 716,926 (run 46520410745) |
| 1b | Sources | Overture places, FDIC, IPEDS, NCUA, CMS; OSM only with ODbL handled | Overture, FDIC (institutions + 27,392 East Coast branches), IPEDS, NCUA (7,658 branches) read; CMS blocked; OSM not read | CMS metastore answered HTTP 403 to the runner (every run): recorded, not retried. OSM: ODbL share-alike would bind the published release, so not mixed in (`loc-odbl-*` file class reserved). IPEDS ids were hidden by a byte-order mark (857 records folded to 1 by the id dedup in runs 46520410745/46520690609): fixed in 752fc79, rerun 46522799797: IPEDS 2,193 East Coast, duplicate ids 0 (Overture has none; all earlier duplicates were the IPEDS ids) |
| 1c | Licence | confirm the release's licence | production-verified | Overture release from the bucket listing (2026-11-18.0); attribution page checked each run: "confirmed" (natcat 46524002826); CDLA-Permissive-2.0 + attribution on each Overture record and in the release notes |
| 2 | Incremental | only changed records | production-verified (artifact snapshots) | rec_hash per location; per state new/changed/unchanged/gone; `delta-<ST>.parquet` = new+changed; publish replaces only files whose content hash changed. Same Overture release twice (run 46520410745 vs 46519757220): NJ 362,259 / NY 810,087 / PA 503,904 unchanged, 0 new, 0 changed. East Coast after East Coast (46522799797): NJ 362,337 / NY 810,271 / PA 504,107 / FL 1,061,697 unchanged, 0 changed; new only the IPEDS records the fix restored (NJ 148, NY 403, PA 306) |
| 3 | Permanent free home | no billing, public business data only | implemented, off until the coordinator publishes | release `catalogue-cold` of this public repo (no expiry, 2 GB a file, no billing): natcold.yml publish=true (job-level contents: write only then). Data branch rejected: every update adds hundreds of MB of binary history. Until published: the last `catalogue-coldtier` artifact (90 days) |
| 4 | Top-up from cold | natcat reads the cold tier back, budgeted | production-verified (report only) | natcat run 46524002826 (apply=false, cold_in, max 1200, backlog 1500): shortlist 24,993; already catalogued 1,701; new 23,290 (home state 15,035, around it 5,872, elsewhere 2,383); this run would add 1,200 (cold tier 1,095, fdic 105; nj 519, ny_pa 262, northeast 157, midatlantic_southeast 157, other 105). No row written |
| 5 | Regions counted apart | NJ, NY, PA, East Coast | production-verified (report only) | same run: see table below |
| 6 | Resource protection | per-run byte/request/time budgets, 429 back-off | implemented | Overture read interrupted at --seconds (2400); a state set reads only its box (NJ+NY+PA: 0.87 GB, 64-100 s; East Coast: 2.37 GB, 290-495 s); each HTTP file capped 400 MB; 429/5xx waited for (Retry-After, else 5 s doubling, 60 s max), never past a refusal (0 x 429 seen); memory: on-disk DuckDB, 8 GB limit, spill (the in-memory East Coast run 46517860052 ran out of memory: fixed) |

Counted apart (production, natcat report 46524002826 on the fixed East Coast tier, 22:09 UTC; cold = public records, candidates only):

| region | business locations | unique employers | with a website | verified careers pages | actively hiring |
|---|---|---|---|---|---|
| NJ | 362,485 | 249,174 | 165,223 | 36 | 57 |
| NY | 810,674 | 567,459 | 361,236 | 35 | 63 |
| PA | 504,413 | 321,390 | 210,148 | 24 | 43 |
| East Coast (18) | 5,227,774 | 3,366,853 | 2,166,919 | 156 | 146 |

Verified careers pages by region counts only those placed in a state (origin words, else the state of a posting): 156 of 2,961 verified overall; most verified records came from the panel/seed with no state. Actively hiring = verified careers page AND a posting placed in that state in 30 days (519 employers overall have a posting in 30 days).

Benchmark (real records, GitHub runner, 4 vCPU):

| | NJ+NY+PA | East Coast |
|---|---|---|
| locations / employers | 1,676,250 / 1,118,254 | 5,225,582 / 3,366,666 |
| Parquet (zstd) locations + employers | 172 + 41 MB | 538 + 125 MB (about 108 B a location, 39 B an employer) |
| Overture read (bytes in, s) | 0.87 GB, 64-100 s (state box) | 2.37 GB, 290-495 s |
| FDIC + IPEDS + NCUA | 25 MB, 7 requests, ~10 s | 36 MB, 22 requests, ~18 s |
| combine + write | 11-14 s + 5-7 s | 53 s + 29 s |
| whole job (Actions minutes; free on a public repo) | ~2-2.5 min | ~6-10.5 min |
| count by state / NJ zip3 / NJ top 500 / one domain / with website | 84 / 11 / 18 / 19 / 24 ms | 186-195 / 19-23 / 24-30 / 56-73 / 52-64 ms |

Extrapolated: 500k locations ~54 MB + ~13 MB, queries under 30 ms; 3M ~323 MB + ~75 MB (between the two measured points); the lower 48 (est. 15M places) ~1.6 GB + 0.4 GB, largest state file well under the 2 GB asset limit.

Review: code-review (low) on the branch: 2 findings (half-written Overture file read after the time budget; NCUA quarter order), both fixed in a657038. Security by hand: workflow inputs only through env; states/sources validated before any SQL; file names quoted; publish job alone has contents: write.

Tests: `node unit.mjs` 760 passed (759 + 1 new). eslint clean on natcat.mjs, unit.mjs. natcold.py combine/write/incremental/dedup checked locally on synthetic rows (DuckDB 1.1.3); the sandbox cannot reach DuckDB's extension host, the gov hosts or the artifact store, so reading is measured on GitHub.
