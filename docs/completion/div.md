# Application diversity (ef/div) — completion tracker

Branch `ef/div` from main 20a5b1f. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers from public Actions logs
(counts only). No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | iCIMS (6) and Eightfold (11) re-offers verified | Each re-offer's outcome from a lane log | in progress | Fixes 5343c55/6a6d744 are in 646e1fc/20a5b1f only; no apply round ran on them before 15:54 UTC (15:00 round on 78de53b: needs_help icims 6, eightfold 22, no re-offer line) |
| 2 | Why working platforms send few | Supply / stops by kind / starvation per platform | in progress | verify 46423677814 (main, 12:58) platforms/attempts; apply 46445326958 (15:00) all 8 lanes "nothing was waiting" |
| 3 | Catalogue reporter | system x band x reader x found/eligible/sent; last step of verify.yml | tested-synthetic | `catalogue.mjs`, unit 6 checks |
| 4 | BambooHR / JazzHR hand-offs | Only if Submit is answered by a human check | in progress | |
