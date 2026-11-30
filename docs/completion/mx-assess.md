# mx/assess — assessment execution lane (agent H)

Branch `mx/assess` from main 8f2b1e3. No migration (range 20261201180000–20261201184999 unused).
Lane is OFF by default (`ASSESS_LANE` unset = off); `.github/workflows/assess.yml` is dispatch-only.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Provider × type research | per provider: what, AI/delegation terms, sign-in/proctoring, verdict | research (code catalogue + production counts); provider pages NOT fetched | WebFetch to hirevue.com, testgorilla.com, criteriacorp.com, candidatesupport.hackerrank.com, codility.com: `getaddrinfo ENOTFOUND` (session network allowlist). Verdicts below rest on the engine's catalogue (src/lib/assessagent.ts PROVIDERS) and the rule, not on fetched terms |
| 2 | Execution engine | open link in an outbound-held window; read type/requirements; decide; fill from verified facts (model only for written answers, de-identified); begin_submit gate; verify; record with evidence; resume the application; once only; STOP; per person | implemented, tested-synthetic | `assessexec.mjs` (rules), `assessrun.mjs` (lane + REST db), `assesstest.mjs` 18/18 |
| 3 | Synthetic fixtures | questionnaire sent; sensitive left; timed w/o permission handed (nothing typed); permitted completed; proctored, video, sign-in handed; resume path | tested-synthetic | `node assesstest.mjs`: 18 passed, 0 failed (also STOP, off, rehearsal sends nothing, never twice, model sees no identifiers) |
| 4 | OFF-by-default lane | env/input switch; bounded rehearsal from a workflow | implemented (not dispatched) | `assess.yml` inputs mode=off/rehearse/on, limit<=10, model=off/on |
| 5 | Real coverage | per provider/kind: executed / handed off / left, why | reporter built; production numbers from verify run (below) | `assesscover.mjs`, step after assessreport in verify.yml |
| 6 | Hand-off | link + deadline in the existing feed | unchanged existing feed (assessments card / notices); lane writes executor=person + executor_reason | no Lovable change needed |

Checks: `node unit.mjs` all 700 passed; eslint engine clean on the new files.
