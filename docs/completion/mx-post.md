# Workstream F: post-application effectiveness (mx/post)

Branch `mx/post` from main f27c370. Migration range 20261201160000-20261201164999 (none added).

| # | Task | Acceptance | Status | Tests / evidence |
|---|---|---|---|---|
| 1a | Confirmation rate per hiring system, four states, why unmatched | counts-only reporter from production: confirmed / evidenced (portal page) / uncertain (held) / by the person; per unconfirmed: receipt on file unmatched vs employer sends none | implemented | `receiptgap.mjs`, last step of verify.yml |
| 1b | Better receipt matching | receipts the name matcher misses placed only where exactly one application fits; never a resend | in progress | `src/lib/receiptmatch.ts` |
| 2 | Urgent notices gate | noticecheck on rows since 30 Nov: accuracy, duplicates | in progress | noticecheck.mjs breakdown of same-sender conversations |
| 3 | Interviews, scheduling, assessments, offers | measured on production mail; gaps fixed with tests | pending | |
| 4 | Follow-ups and outreach limits | enforced in code and tested | pending | |
| 5 | Factual screening questionnaires by email | verified facts only | pending | |
| 6 | Optional calling | off by default, disclosure, no commitments | pending | |
