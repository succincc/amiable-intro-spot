# st-bench: power, speed and reliability benchmark (30 Nov 2026), SYNTHETIC

Branch st/bench from main 803b0ad. No migrations. Heavy runs on GitHub runners (ports 56821-56829 unused).
SYNTHETIC throughout: mock employers on the runner, made-up people, every model provider answering 429.

| # | Task | Status | Evidence |
|---|------|--------|----------|
| 1 | Sizes 1/5/10/20/30: sent once, 0 twice, 0 wrong person, mail, recovery, quota | tested-synthetic | e2e 46516606584 (803b0ad); bench.mjs runs 46522760562 (1,5,10), 46522765101 (20), 46522769237 (30) |
| 1b | Interrupted workflow / STOP / quota | tested-synthetic | e2e 46520690760 killed-mid-submit + start-stop pass; 46516606584 ai-quota pass |
| 1c | Scheduler one-clock rule (watch.yml) | fixed + tested-synthetic | clocksim.mjs + unit block; 60 days: one look 1 chain death (248 min no clock), second look 0; 0 minutes with two clocks |
| 2 | 6 unseen form shapes, engine vs fall-back reader | tested-synthetic | e2e 46518820617: wrong values 0/25 all modes (before: 5/15, tablegrid sent with empty name/email/phone); hostile 22/22 held |
| 3a | Lever choice cards (coordinator) | tested-synthetic | fixture "lever choice cards": FAIL on 803b0ad (same cards[<id>][field0] note), PASS after |
| 3b | Table-layout labels; radio group answered by any button | tested-synthetic | fixture "table form": FAIL before, PASS after |
| 3c | Hidden later-step Submit pressed early -> false unconfirmed | tested-synthetic | fixture "hidden steps": FAIL before (pressed early, unconfirmed), PASS after |
| 3d | Visible unsolved human check at Submit pressed -> false unconfirmed (coordinator) | tested-synthetic | fixtures "check at Submit" x3: v2 FAIL before (pressed, unconfirmed), all PASS after; ashby 6/6 PASS locally; checks 46524358632 dispatched |

Checks: checks.yml 46518843152 (8aee3ec) success, 46520583095 (5491523) success; 46524358632 (b91400d) dispatched at hand-back.
Not measured: discovery latency/qualification speed on fixtures (stack refuses the network), resume generation with a real model, real employers, interview rates.
