# Application diversity (ef/div) — completion tracker

Branch `ef/div` from main 20a5b1f. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers from public Actions logs
(counts only). No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | iCIMS (6) and Eightfold (11) re-offers verified | Each re-offer's outcome from a lane log | waiting on the first round on 20a5b1f | The fixes (5343c55, 6a6d744) are in 646e1fc and 20a5b1f only. No apply round ran on 646e1fc; the 15:00 round ran on 78de53b (before them): its census still shows needs_help icims 6, eightfold 22, and no "offered once more, a human check nobody saw" line. The first rounds on 20a5b1f (46455604513 by hand 15:54, 46456873943 timed 16:00) were still in their gate (self-test) at 16:10 |
| 2 | Why working platforms send few | Supply / stops by kind / starvation per platform | done (analysis) | verify 46423677814 (main 12:58) platforms/attempts/coverage; verify 46457991402 (ef/div) catalogue; apply 46445326958 (15:00): all 8 lanes "nothing was waiting" |
| 3 | Catalogue reporter | system x band x reader x found/eligible/tried/sent; last step of verify.yml; underserved named | production-verified (reporter) | `catalogue.mjs`; verify 46457991402 on ef/div printed it for both people; unit 7 checks |
| 4 | BambooHR / JazzHR hand-offs | Held by name and handed to the person unopened only where Submit meets a human check | implemented, tested-synthetic | Production record (verify 46423677814 attempts, 7 d): BambooHR 9 tried, 7 "filled N fields and pressed submit; the portal answered with a captcha challenge", 2 error, 0 sent; JazzHR 3 tried, 3 needs_help/captcha (one "please verify." after the press), 0 sent. apply.yml HOLD_SYSTEMS and HANDOFF_SYSTEMS "ashby,bamboohr,jazzhr"; syshandoff.mjs HANDED_BEFORE so lifting a hold offers the handed-over ones again. unit 3 checks + 2 expectations updated to the new value |

## Tests (synthetic)

- `node unit.mjs`: 680 passed (baseline 670 on main; 10 new checks; the two
  checks that read `HOLD_SYSTEMS: "ashby"` now read the new exact value).
