# st-bench: power, speed and reliability benchmark (30 Nov 2026), SYNTHETIC

Branch st/bench from main 803b0ad. Ports 56821-56829. No migrations.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Per-size benchmark (1/5/10/20/30) | per size: round s, apps/min, CPU s, peak memory, DB rows/bytes per person, phases, model questions, isolation; on GitHub runners | implemented (loadtest/e2e/bench.mjs, e2e.yml input `bench`) | runs below |
| 1b | Recovery, quota, mail, onboarding | existing run.mjs (stopped round + rerun at size 1), ai-quota scenario, mail pipeline, noextension | dispatched on GitHub | e2e run 46516606584 |
| 2 | Unseen form families vs the fall-back reader | >=5 new shapes neither was tuned on; fields right, wrong values 0, presses, s, model calls | implemented (benchforms.mjs, AGENTBENCH_SET=unseen) | local + GitHub |
| 3 | Lever choice-card defect (coordinator, run 46511981184) | fixture fails on 803b0ad with "cards[<id>][field0]" note, passes after; "lever cards" keeps passing | tested-synthetic | selftest "lever c": 2/2 PASS after; FAIL before |
| 4 | Scheduler one-clock rule | sim of watch.yml decision logic | pending | |
| 5 | Report | tables per size and per form family, SYNTHETIC | pending | |
