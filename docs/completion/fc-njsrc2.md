# fc-njsrc2: the Census objective and website enrichment (agent N, round 2)

Branch fc/njsrc2 from fc/int2 cde097d. The owner's decision (1 Dec 2026): "Accept the Census-based New Jersey employer coverage objective. Continue expanding relevant employer coverage and website enrichment." No migration.

New: njenrich.py, docs/completion/fc-njsrc2.md. Edits: natcold.py (enrich stage, CMS User-Agent, NCES CCD hook), njsources.py (nces_ccd licence, probe), natcat.mjs (byCountyReport, njCountyOf, county lines in the report), natcold.yml (enrich input, emp-NJ snapshot for the cache, sealed hand-check sample, synthetic enrich check), unit.mjs (one block at the end).

Status words: implemented / tested (synthetic) / run on GitHub (report only: nothing published, natcat not run with apply).

RESULTS
