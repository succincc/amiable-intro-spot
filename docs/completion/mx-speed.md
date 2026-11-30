# mx-speed — Workstream B: speed and computational power (30 Nov 2026)

Branch `mx/speed` from main f27c370. No migration. Synthetic = GitHub runner on fixtures; production = verify.yml read-only reporters on mx/speed.

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | checks.yml wall time | same 47 fixtures + 27 hostile engine pages + every other step, nothing skipped; much under 37 min | tested-synthetic (2 dispatches) | before run 46487149159: 37m36s (fixtures 22m12s, engine window 12m52s). After run 46499071751: 7m11s wall (applier 2m29s, fixtures 7m11s = 403 s for 47 of 47, window 6m38s = 370 s for 27 of 27, panel 41 s); hostile-engine verdicts identical to before (22 of 27 left nothing, same 5 "seen", 27 of 27 held). Runner-minutes ~38 → ~17. |
| 2 | `shards.mjs` (TEST_SHARD=i/n in selftest.mjs, agentbench.mjs) | partition (each case once, counts added up or the run fails); cases sharing a posting or naming another case's posting kept together and in order | implemented, unit-tested, tested-synthetic | run 46497410934 found the one hidden dependency ("stop" reads "selftest-leaves"); linkedKeys() now groups by reference; run 46499071751 all pass |
| 3 | Round's gate self-test (apply.yml) | same proof, same key | implemented (needs a production round to observe) | gate Self-test was 1339 s before the 18:00 round (run 46479547483), whose fresh round then waited 33 min in the concurrency group. Now `node shards.mjs 4 selftest.mjs` (403 s on the same runner type) and checks.yml saves the proof under the gate's exact key after every push (cache saved in run 46499071751), so a round after a push normally skips it |
| 4 | Stage latency per hiring system, actionable fast-lane share, queue reasons | latency.mjs per system (qualified→claimed, claimed→sent, sent→confirmed, qualified→sent, within 1 h); actionable = not held, not set out/closed; queue by reason (Submit pressed, held, attempts, radius, freshness) | production-verified (verify 46497415902; radius reason in 46500319842) | see below |
| 5 | Rounds with an error by kind and cause | scorecard splits stopped / application threw / source unreadable, by kind and cause, fixed words only | production-verified (46497415902; causes in 46500319842) | owner 50 of 1780: discover 47 (72 source errors), apply 3; other person 40 of 658: discover 39, score 1 |
| 6 | Per-application phases in the round's log (phases.mjs) | opened / resume ready / form filled / Submit returned / ended, median p90 n, by system; nothing changed in behaviour | implemented, unit-tested, plain-form fixture passes | needs a production round |

## Production (verify 46497415902, 30 Nov 19:4x UTC, 14 days)

Owner: fast lane 851; actionable 89, sent within 1 h of qualification 22% (20 of 89); held from timed rounds 14. Per system: workday sent 169, within 1 h 42% (71 of 169), qualified→claimed median 5 min (p90 36 min), claimed→sent 2 min; greenhouse sent 53, within 1 h 9%, qualified→sent median 5.6 h; oracle 13 sent, 38%. Queued now 102: claimable 94, held own site 5, tried 3 times 3; claimable fast-lane 54.

Other person: fast lane 502, actionable 335, within 1 h 1% (5 of 335); queued 5529 (claimable 4084, held by system name 1121 [ashby], own site 122, >30 days 167, undated 35). Their rounds log "Autopilot is off" (apply run 46490515210, workday@0of3): the queue is not worked because the person's own switch is off, not for speed.

## Production (verify 46500319842, 30 Nov 19:56 UTC): why the queue waits, and the errored rounds

Owner queue 102: claimable 18 (eightfold 11, greenhouse 4, workday 3), no distance measured 60 (all Workday, 59 posted within 7 days, location "N Locations"; Workday's own data answered 429 to 33 of 40 asks in unplaced.mjs), beyond the radius 16, own site held 5, tried 3 times 3; claimable in the fast lane 2. So the round's MAX_JOBS 60 and the 300/day cap leave capacity unused (5 sent in 24 h): the claim is bound by placement and holds, not by budget.

Rounds with an error (owner 50 of 1778): rounds that stopped with an error 0; apply rounds where an application threw 3 (0.17%); discovery rounds that finished but could not read some source 47 (sources: whole-market 84, workable 46, lever 21, workday 5; causes (verify 46502709697): rate limit 47, timed out 22, 5xx 2, still unclassified 85 (no status code or error type in the text; the whole-market sources are named by code word from 54b7147 on). Other person 40 of 658: discover 39 (same shape), score 1 stopped. The <1% target is met for rounds that stop or throw; the 3%/6% is discovery sources failing inside rounds that finish.

Conclusion: claimed→sent is 2-3 min and the round wait minutes; the hour is lost to (a) postings no timed round may open (holds, autopilot off), (b) answers/human checks (most rounds "applied 0, need you N"), (c) after a code push, the 22-min gate self-test that also queued the fresh round behind it (fixed by 3).

## Verify dispatches on mx/speed (3 of 3 used)

- 46497415902 success (latency per system, actionable share, errored rounds by kind).
- 46500319842 success (queue reasons with the radius; causes).
- 46502709697 failure in an unrelated step: trialpool.mjs "Sign-in failed 504" for the second person (Supabase auth gateway timeout, transient); every reporter of this branch ran and printed.

## Checks dispatches on mx/speed (2 of 2 used)

- 46497410934: wall 7m12s; 46 of 47 fixtures passed, the 47th ("stop") failed because it reads another case's posting ("selftest-leaves") and the two landed in different parts: fixed by linkedKeys().
- 46499071751: success, wall 7m11s; 47 of 47 fixtures, 27 of 27 hostile pages, verdicts identical to the serial run; proof cache saved under the gate's key.

## Not done (research only)

- Browser context reuse, model-call batching, adaptive concurrency: claimed→sent is a median 2-3 min in production (n=55), so none of these is the bottleneck; not built.
- Each lane walks ~10 free models into their limits per run ("[answers] ... at its free limit") before resting 5 min: a shared "at limit until" note across lanes would save those requests; not built (needs shared state).
- Workday "N Locations" placement: 60 fresh postings unclaimable for want of a distance (Workday 429 on its own data). Next step for the coordinator: decide whether the Workday lane may claim such a posting and apply the radius on the posting's own page.
