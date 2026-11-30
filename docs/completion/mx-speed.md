# mx-speed — Workstream B: speed and computational power (30 Nov 2026)

Branch `mx/speed` from main f27c370. No migration.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Pre-flight checks wall time (checks.yml) | Same fixtures, same hostile pages, nothing skipped; wall time well under the 37 min of run 46487149159; proof cache still keyed on the applying code | implemented, tested-synthetic (local subset) | before: applier job 18:42:18→19:19:54 UTC (37.6 min): fixtures 22m12s, engine window 12m52s, booking 21s, fall-back hostile 58s, setup ~1 min. After: see hand-back (checks dispatch on mx/speed) |
| 2 | `shards.mjs`: a long synthetic check in parts at once | every case exactly once (parts are a partition; counts added up or the run fails); same-posting cases together and in order | implemented, unit-tested | unit.mjs `shards:` checks |
| 3 | Stage latency per hiring system + share of actionable fast-lane postings sent within 1 h | latency.mjs prints medians/p90 per stage per system; actionable = not held from timed rounds and not closed | in progress | production baseline below |
| 4 | Rounds with an error: by cause (<1% target) | scorecard breaks the 7-day errored rounds down by kind and cause, counts only | in progress | baseline 3% (50 of 1773), other person 6% (40 of 651) |
| 5 | Why queued postings are not attempted each hour | reporter says, per system, how many queued postings a timed round leaves unopened (holds) vs claimable | in progress | 74 queued, 5 sent in 24 h (coordinator) |

## Production baseline (verify run 46487607109, owner, 14 days; read-only)

- posted→found: fresh median 4 min (p90 24 h, n=1554); backlog 10 d.
- found→qualified: fresh median 5 min (p90 3.0 h, n=887).
- qualified→claimed: fresh median 6 min (p90 25 min, n=106): waiting for a round 4 min, inside the round 0 min.
- claimed→sent (the application itself): fresh median 3 min (p90 4 min, n=12); backlog 2 min.
- sent→confirmed: fresh median 1 min (p90 1.0 h, n=20).
- fast lane: 790 postings; sent within 1 h of qualification 21, 1-3 h 1, after 3 h 12, set out for the person 108, still queued 47, closed otherwise 601. Within an hour 3% of the whole lane; 21 of 34 sent (62%).
- Second person: fast lane 477, sent 9 (5 within 1 h), still queued 408 (179 no longer fresh).

Conclusion so far: once a posting is claimed it is applied to in ~2-3 min and the queue wait is minutes, so the hour is lost to postings that a timed round never opens (holds, answers, human checks) rather than to browser speed.
