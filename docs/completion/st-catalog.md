# st-catalog: bulk cold catalogue, selective verification, active hiring (agent A)

Branch st/catalog from main 803b0ad. Reconciles mx-catalog.md (agent I): natcat.mjs, natcat.yml, cold tier artifact. No migration.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Bulk cold ingestion | real public records in bulk, Parquet by state (zip3 order), dedup employer/location, licence+provenance per record, incremental | in progress | natcold.py + natcold.yml |
| 2 | Permanent free home | no billing, public business data only, incremental | in progress | release `catalogue-cold` assets, publish=true replaces only changed files |
| 3 | Selective verification | natcat top-up draws from the cold tier, budgeted | in progress | |
| 4 | Active hiring / monitoring | only verified careers page + recent postings = actively hiring; cadence.mjs | pending | |
| 5 | Benchmark (real records) | per source/state, size, time, bandwidth, query, minutes | pending | |
