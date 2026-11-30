# mx-catalog: national employer catalogue (agent I)

Branch mx/catalog from main 8f2b1e3. Module: natcat.mjs (new). Small edits: origin.mjs (two origin words), unit.mjs (new block), workflows (new natcat.yml, one schedule line in watch.yml, one report step in verify.yml).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Sources | legitimate, free, terms recorded | implemented | FDIC BankFind (US gov work, open API, no key), NCES IPEDS HD (public domain). Researched, not read: CMS (no web address), SEC (no web address; UA contact email), NCUA (next), USAJOBS (already read). Not reachable from the dev sandbox (proxy 403): measured on GitHub via verify |
| 2 | Discovery hook | employer found by any discovery path lands in the catalogue once; discovery unchanged | in progress | |
| 3 | Integration | company_candidates (shared list), resolver routes to adapters; own-site hold unchanged | in progress | |
| 4 | Adaptive priority | geography/yield/freshness/size/health score; cadence.mjs keeps real intervals | in progress | |
| 5 | Measure | verify report on branch | pending | |
| 6 | Free-tier budget | rows/MB/reads per day at 20,000 | in progress | |
