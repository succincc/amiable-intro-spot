# st-catalog: bulk cold catalogue, selective verification, active hiring (agent A)

Branch st/catalog from main 803b0ad. Reconciles mx-catalog.md (agent I): natcat.mjs, natcat.yml, the cold artifact. New: natcold.py, .github/workflows/natcold.yml. Edits: natcat.mjs (cold shortlist reader, regions report), natcat.yml (bulk, cold_in, backlog inputs; bulk's own concurrency group), unit.mjs (one new block). No migration. Discovery and its hook into the catalogue (fromPostings over jobs) are unchanged.

Three stages, kept apart:
1. COLD (natcold.py): public records in bulk, no per-employer check; Parquet by licence class and state, ordered by zip3; one employer (own domain, else name+state), many locations; source, licence, attribution and dataset on every record. Candidates only.
2. SELECTIVE VERIFICATION (natcat.mjs, CATALOGUE_COLD_IN): the shortlist (employers with a website, by promise: website, NJ > NY/PA > rest of East Coast, number of locations, size, kind, confidence) joins the FDIC/IPEDS lists, deduplicated against what is held, ordered by the people's states (priorityOf/allocate), within the same per-run budget (max/backlog), into company_candidates, then resolve.yml -> companies -> catalogue_sync.
3. ACTIVE HIRING: only a verified careers page with a posting placed in the state in 30 days counts (byRegionReport); reading cadence stays cadence.mjs's (rate-based, ETag/Last-Modified, 429 Retry-After, per-host pacing).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Bulk cold ingestion | real public records in bulk, Parquet by state (zip3 order), employer/location dedup, licence+provenance per record | production-verified (public data, artifact only) | run 46517851183 (NJ,NY,PA): 1,677,572 locations, 1,118,586 unique employers, 717,170 with a website; 532 s; see benchmark |
| 1b | Sources | Overture places, FDIC, IPEDS, NCUA, CMS; OSM only with ODbL handled | Overture, FDIC (institutions + every branch), IPEDS, NCUA (branches) read; CMS blocked; OSM not read | CMS metastore answered HTTP 403 to the runner (run 46517851183): recorded, not retried. OSM: ODbL share-alike would bind the published release; not mixed in (a separate `loc-odbl-*` file class is reserved) |
| 1c | Licence | confirm the release's licence | each run | Overture release read from the bucket listing (2026-11-18.0); `confirmed_on_attribution_page` in manifest.json; CDLA-Permissive-2.0 recorded on each Overture record |
| 2 | Incremental | only changed records | tested-synthetic; GitHub run pending | rec_hash per location; new/changed/unchanged/gone per state; `delta-<ST>.parquet` holds new+changed; publish replaces only files whose content hash changed. Local: 1 changed, 1 new, 2 gone found exactly |
| 3 | Permanent free home | no billing, public business data only | implemented, off until the coordinator publishes | release `catalogue-cold` of this public repo (no expiry, 2 GB a file, no billing): natcold.yml publish=true (job-level contents: write only then). Data branch rejected: binary history grows every update |
| 4 | Top-up from cold | natcat reads the cold tier back, budgeted | tested-synthetic; report run dispatched | CATALOGUE_COLD_IN; natcat.yml cold_in=true takes the release's shortlist, else the last `catalogue-coldtier` artifact |
| 5 | Regions counted apart | NJ, NY, PA, East Coast: locations, employers, with website, verified careers pages, actively hiring | tested-synthetic; production via natcat report | byRegionReport; unit "natcat: the cold tier's shortlist becomes candidates ..." |
| 6 | Resource protection | per-run byte/request/time budgets, 429 back-off | implemented | Overture read interrupted at --seconds (2400); each HTTP file capped 400 MB; 429/5xx waited for (Retry-After, else 5 s doubling, 60 s max), never past a refusal; natcat max/backlog unchanged in kind |

Tests: `node unit.mjs` 760 passed (759 + 1 new). eslint clean on natcat.mjs, unit.mjs. natcold.py combine/write/incremental checked locally on synthetic rows (DuckDB 1.1.3); the sandbox cannot reach DuckDB's extension host or the gov hosts, so reading is measured on GitHub.
