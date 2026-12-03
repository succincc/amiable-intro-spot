# Operation Certification: acceptance record (3 Dec 2026, 19:10 UTC / 2:10 PM EST)

Main: 9936ca15 (all certification branches merged). Evidence levels: PROVEN (production), TESTED (CI or the isolated
stack with synthetic members), OPEN.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| CT1 | START end to end, fully onboarded member; STOP; no submission during test | TESTED (18/18) | loadtest/e2e/startcert.mjs on 4f1f347b and c54fbbf6: Start writes autopilot ON, persists across reload and a second device; the engine prints "Autopilot is on." for that member; Stop writes OFF and the engine prints "Autopilot is off"; DRY_RUN, MAX_JOBS=0, netguard 0 outbound. Production STOP proven earlier (47093526480) |
| CT2 | No old-style UI on consumer screens | TESTED | Global glass rule; cert/ui + cert/ui2 sweeps; smoke old-UI detector: no square-bordered boxes or ALL-CAPS buttons remain; last lowercase labels and native selects fixed in cert/ui2 |
| CT3 | Tap targets and accessible labels | TESTED | cert/ui2: 44px+ hit areas for switches, logo link, setup links, chips, practice list; named switches; Connected Intelligence rows are 44px labels (the box itself 16px) |
| CT4 | One consistent count definition | TESTED | journey.ts attentionCount drives the badge and Needs your attention; Questions and Resolve all count questions and say so; attention.test.ts proves equality per unit |
| CT5 | Questions page title, wording, presentation | TESTED | Title + explanation; order Confirm these once → Needs you → Confirmed → Handled by ApplyNow; plain wording |
| CT6 | "Submitted — additional information needed" | TESTED | Shown under Needs your attention and its own chip; counted once (appstatus.ts, homestats.ts, tests) |
| CT7 | Assessment execution | TESTED (isolated) / PROVEN (rehearsal, partial) | Lane re-checks STOP before every item and at the press; completion recorded; application re-queued (assesstest 31/31; e2e). Production rehearsal 47180844712 (autopilot off, nothing pressed): 12 open, 9 personal handed over unopened, 1 factual opened with 0 fields (an intro page; rehearsals never press Next). OPEN: live completion of a real questionnaire, first possible with ASSESS_SCHEDULED_MODE=on and autopilot on |
| CT8 | "Never show me assessments" (owner request) | TESTED | Set aside at the stop and at claim time, never shown, reopenable; switch persists (smoke). Migration 20261213141500 pending publish |
| CT9 | Question Zero 2.0 | PROVEN (diagnostic) / TESTED | Production 47170691245: 1,518 wordings → 356 underlying facts. Accuracy 195 cases, 0 wrong; parity 48/48; held-out 200/200; benchmark 44/145, 0 wrong. DOB never typed (unit check) |
| CT10 | Complete employment history with exceptions | PROVEN (measured) | Production 47180893847: standing:unlisted_employers first in Confirm these once; on 323 postings; if "none": at least 118 questions settled, 54 postings wholly settled, 53 releasable (135 of 323 read within the budget) |
| CT11 | Answer once, applies to every wording (self-identification) | TESTED | 6 accuracy cases (three wordings, stated and declined); never guessed |
| CT12 | No stalling while away | TESTED | Unit check: the clock runs the full pass every 6 h, a round holds it back 6 h at most, release is automatic |
| CT13 | "Couldn't save" | TESTED (fix) / OPEN (live) | Causes: version skew (live panel older than the engine) and self-ID saves refused; requestPass best-effort; getFoundation hides asks the panel cannot save; reasons shown. savekinds.test.ts saves every kind. Live confirmation after publish |
| CT14 | Onboarding redirect | PROVEN (fix) | prodcheck found every page sent to /onboarding; fixed; prodcheck 47174136439: every signed-in route renders |
| CT15 | Smoke and quality | TESTED (417/451 on 4f1f347b; remaining items fixed in cert/ui2) | loadtest/e2e/smoke-ui.mjs, classified failures in docs/completion/asr-smoke.md |
| CT16 | Regression, isolation, security | TESTED | Main CI green; e2e 47156414087 (migrations) and loadtest 47156420661 (2 and 5 members, isolation, support-reports isolation, rollout) green; shared_intel refuses members in production (403) |
| CT17 | Production deployment | PROVEN (schema, routes) / OPEN (latest release) | prodcheck 47174136439: all Genesis migrations live, every route renders at 375 and 1440 with 0 errors; live release is 64f00c20, latest main awaits publish |

## Owner setup (one list)
1. Lovable: apply 20261213141500 and publish latest main.
2. Confirm these once: "employers not on your resume" first (releases at least 53).
3. Optional: ASSESS_SCHEDULED_MODE=on; "Never show me assessments" in Settings.
4. docs/genesis/OWNER-SETUP.md: engine login, ZipRecruiter, free feed keys, the OpenAI interest form (applied).
5. START when ready.

## Recommendation
CONDITIONAL GO for a controlled beta of 3–5 members. Conditions: the publish of latest main with a passing prodcheck
on it (CT13, CT17); live assessment completion remains unproven (CT7) and is not a beta blocker because personal
assessments are never automated and factual ones fall back to the person.
