# st-bench: power, speed and reliability benchmark (30 Nov 2026), SYNTHETIC

Branch st/bench from main 803b0ad. Ports 56821-56829 (unused: every heavy run went to GitHub runners). No migrations.
Everything below is SYNTHETIC (mock employers on the runner, made-up people, every model provider answering 429) unless it says production.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Per-size benchmark 1/5/10/20/30 | per size: round s, apps/min, sent once, none twice, none to the wrong person, peak memory; mail pipeline; recovery; quota | tested-synthetic | e2e run 46516606584 (803b0ad): all sizes 0 twice, 0 wrong person, 0 check/broken recorded sent |
| 1a | CPU, DB growth, phases, model questions per size | loadtest/e2e/bench.mjs (e2e.yml input `bench`) | implemented; run 46517884051 | numbers in the hand-back once the run finished |
| 1b | Interrupted workflow, STOP, quota exhaustion | killed-mid-submit, start-stop at 5 people; ai-quota at 5 | tested-synthetic | e2e 46520690760: killed-mid-submit pass (3 pressed filed unconfirmed, 0 sent again), start-stop pass (0 to stopped people); e2e 46516606584 ai-quota pass (30/30 model calls refused, 10/10 applied deterministically) |
| 1c | Scheduler one-clock rule | watch.yml's own decision lines run under bash with a stand-in gh; JS copy agrees; days simulated | implemented + fixed + tested-synthetic | clocksim.mjs; unit block; 60 days: one look 1 chain death (248 min without a clock), second look 0 deaths, 0 minutes with two clocks |
| 2 | Unseen form families (6 new shapes) vs fall-back reader | fields right, wrong values 0, presses, s, model calls | implemented (benchforms.mjs, AGENTBENCH_SET=unseen) | local engine: before 2/6 right (tablegrid sent with name/email/phone empty), after fixes 4/6 sent-or-correct, 0 wrong values |
| 3a | Lever choice cards (coordinator, run 46511981184) | fixture fails on 803b0ad with the cards[<id>][field0] note, passes after; "lever cards" passes | tested-synthetic | selftest "lever choice cards": FAIL before (same note), PASS after; checks 46520583095 success |
| 3b | Table-layout labels; radio group answered by any button | fixture fails before, passes after | tested-synthetic | selftest "table form": FAIL before (f1..f5), PASS after |
| 3c | Hidden later-step Submit pressed early (filed unconfirmed, posting lost) | fixture fails before, passes after | tested-synthetic | selftest "hidden steps": FAIL before (pressed early, unconfirmed), PASS after |
| 4 | Report | tables per size and per form family, SYNTHETIC | in hand-back | |

Not measured here (said plainly): discovery latency and qualification speed on fixtures (the e2e stack refuses the network; latency.mjs reads production), resume generation with a real model (no keys on the bench), real employers' acceptance, interview rates.
