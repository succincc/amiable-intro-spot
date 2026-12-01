# fc-njsrc: New Jersey employer coverage in the cold tier (agent N)

Branch fc/njsrc from fc/int 619b09d. No migration. New: njsources.py. Edits: natcold.py (NJ sources, employer signal, county_area, dedup, shortlist split, research probe, synthetic mode), natcold.yml (inputs nj_sources/nj_states, synthetic check before each run, 120 min, publish refuses a run over fewer than 18 states), natcat.mjs (allocation 60/20/15/5, NJ county groups, demand), unit.mjs (one block at the end; one existing check updated to the new split), .gitignore (Python caches).

Status words: implemented = code on the branch; tested (synthetic) = unit/selftest on made-up rows; run on GitHub = measured on a runner with real public data (report only, nothing published, natcat not run with apply=true).

RESULTS_PLACEHOLDER
